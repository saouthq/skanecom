-- ============================================================================
-- LA FIDÉLITÉ — un bon de réduction personnel tous les N dinars d'achats
--
-- Réglage fidelite.actif (coupé par défaut) : chaque fois que les commandes
-- LIVRÉES d'un client franchissent un palier (fidelite.palier_millimes,
-- 500 TND par défaut), un code de réduction à usage unique est créé pour lui
-- (fidelite.remise_pourcentage, 5 % par défaut, valable 90 jours). Le client
-- le voit dans « Mon compte », avec ce qui lui manque pour le suivant ;
-- l'équipe le voit sur sa fiche. Rien d'autre à apprendre : c'est un code
-- promo comme les autres (Promotions), limité à une utilisation.
-- ============================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('fidelite.actif', 'booleen', null, 'false', 'commande', null, false,
     'Fidélité',
     'Oui = chaque fois que les achats livrés d''un client franchissent un palier, il reçoit un code de réduction personnel (à usage unique, 90 jours), visible dans « Mon compte ». Il faut le module Promotions (les bons sont des codes promo). Non = pas de programme de fidélité.', 43),
  ('fidelite.palier_millimes', 'entier', null, '500000', 'commande', null, false,
     'Palier de fidélité',
     'Le montant d''achats livrés (en millimes) qui donne droit à un bon.', 44),
  ('fidelite.remise_pourcentage', 'entier', null, '5', 'commande', null, false,
     'Remise de fidélité',
     'Le pourcentage du bon de fidélité (de 1 à 30).', 45);

create table public.fidelite_bons (
  boutique_id   uuid not null references plateforme.boutiques (id) on delete cascade,
  client_id     uuid not null,
  palier        integer not null check (palier >= 1),
  code_promo_id uuid not null,
  cree_le       timestamptz not null default now(),
  primary key (boutique_id, client_id, palier),
  foreign key (boutique_id, client_id) references public.clients (boutique_id, id) on delete cascade,
  foreign key (boutique_id, code_promo_id) references public.codes_promo (boutique_id, id) on delete cascade
);
alter table public.fidelite_bons enable row level security;
create policy "fidélité : l'équipe lit" on public.fidelite_bons for select
  using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.fidelite_bons from anon, authenticated;
create trigger fidelite_bons_boutique_immuable before update of boutique_id on public.fidelite_bons
  for each row execute function private.boutique_immuable();

create function private.fidelite_reglages(p_boutique_id uuid, out actif boolean, out palier bigint, out remise integer)
language sql
stable
security definer
set search_path = ''
as $$
  -- Un bon de fidélité est un code promo : sans le module Promotions, la vitrine ne le prendrait pas.
  select coalesce((private.reglage(p_boutique_id, 'fidelite.actif'))::text::boolean, false) and private.promotions_actif(p_boutique_id),
         greatest(coalesce((private.reglage(p_boutique_id, 'fidelite.palier_millimes'))::text::bigint, 500000), 10000),
         least(greatest(coalesce((private.reglage(p_boutique_id, 'fidelite.remise_pourcentage'))::text::integer, 5), 1), 30);
$$;
revoke execute on function private.fidelite_reglages(uuid) from public, anon, authenticated;

-- Les achats livrés d'un client.
create function private.fidelite_cumul(p_boutique_id uuid, p_client_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(c.total_millimes), 0)::bigint from public.commandes c
   where c.boutique_id = p_boutique_id and c.client_id = p_client_id and c.statut = 'livree';
$$;
revoke execute on function private.fidelite_cumul(uuid, uuid) from public, anon, authenticated;

-- Une commande livrée : les paliers franchis donnent leurs bons.
create function private.fidelite_suivre()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r        record;
  v_paliers integer;
  v_faits   integer;
  v_code    text;
  v_id      uuid;
begin
  if new.statut <> 'livree' or old.statut = 'livree' or new.client_id is null then
    return new;
  end if;
  select * into r from private.fidelite_reglages(new.boutique_id);
  if not r.actif then
    return new;
  end if;
  v_paliers := (private.fidelite_cumul(new.boutique_id, new.client_id) / r.palier)::integer;
  select coalesce(max(b.palier), 0) into v_faits from public.fidelite_bons b
   where b.boutique_id = new.boutique_id and b.client_id = new.client_id;
  -- Un bon au plus par livraison : allumer la fidélité ne déverse pas d'un coup les paliers d'un client
  -- de longue date ; il reçoit le bon du palier atteint, le suivant au palier d'après.
  if v_faits < v_paliers then
    v_faits := v_paliers;
    loop
      v_code := 'MERCI-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
      exit when not exists (select 1 from public.codes_promo p where p.boutique_id = new.boutique_id and p.code = v_code);
    end loop;
    insert into public.codes_promo (boutique_id, code, type, valeur, debut, fin, limite_utilisations, une_fois_par_client, note)
    values (new.boutique_id, v_code, 'pourcentage', r.remise, now(), now() + interval '90 days', 1, true,
            left('Fidélité · ' || coalesce(new.contact_nom, 'client') || ' · palier ' || v_faits, 200))
    returning id into v_id;
    insert into public.fidelite_bons (boutique_id, client_id, palier, code_promo_id) values (new.boutique_id, new.client_id, v_faits, v_id);
  end if;
  return new;
end;
$$;
revoke execute on function private.fidelite_suivre() from public, anon, authenticated;
create trigger commandes_fidelite after update of statut on public.commandes
  for each row execute function private.fidelite_suivre();

-- La fidélité d'un client : ses bons, ce qui lui manque pour le suivant.
create function private.fidelite_de(p_boutique_id uuid, p_client_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r       record;
  v_cumul bigint;
begin
  select * into r from private.fidelite_reglages(p_boutique_id);
  if not r.actif then
    return jsonb_build_object('actif', false);
  end if;
  v_cumul := private.fidelite_cumul(p_boutique_id, p_client_id);
  return jsonb_build_object(
    'actif', true, 'palier', r.palier, 'remise', r.remise, 'cumul', v_cumul,
    'reste', r.palier - (v_cumul % r.palier),
    'bons', coalesce((select jsonb_agg(jsonb_build_object(
                        'code', p.code, 'remise', p.valeur, 'fin', p.fin, 'cree_le', b.cree_le,
                        'utilise', exists (select 1 from public.commandes c where c.boutique_id = p.boutique_id and upper(c.code_promo) = p.code
                                            and c.statut not in ('annulee')),
                        'expire', p.fin is not null and p.fin < now()) order by b.palier desc)
                       from public.fidelite_bons b join public.codes_promo p on p.boutique_id = b.boutique_id and p.id = b.code_promo_id
                      where b.boutique_id = p_boutique_id and b.client_id = p_client_id), '[]'::jsonb));
end;
$$;
revoke execute on function private.fidelite_de(uuid, uuid) from public, anon, authenticated;

-- Pour le client connecté (« Mon compte »).
create function public.ma_fidelite(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_client uuid;
begin
  if auth.uid() is null then
    return null;
  end if;
  select c.id into v_client from public.clients c where c.boutique_id = p_boutique_id and c.user_id = auth.uid();
  if v_client is null then
    return jsonb_build_object('actif', (private.fidelite_reglages(p_boutique_id)).actif, 'cumul', 0, 'bons', '[]'::jsonb);
  end if;
  return private.fidelite_de(p_boutique_id, v_client);
end;
$$;
revoke execute on function public.ma_fidelite(uuid) from public, anon;
grant execute on function public.ma_fidelite(uuid) to authenticated;

-- Pour l'équipe (la fiche du client).
create function public.gestion_fidelite_client(p_boutique_id uuid, p_client_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return private.fidelite_de(p_boutique_id, p_client_id);
end;
$$;
revoke execute on function public.gestion_fidelite_client(uuid, uuid) from public, anon;
grant execute on function public.gestion_fidelite_client(uuid, uuid) to authenticated;
