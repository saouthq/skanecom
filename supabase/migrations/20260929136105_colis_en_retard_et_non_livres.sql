-- =====================================================================
-- Ce que le client lit quand son colis tarde ou n'arrive pas (alpha,
-- clients N066, N071, N072 ; lot « suivi », points 2, 4, 5, 7 et 9).
--
-- · En retard (N071) : la date prévue disparaissait le lendemain, et la page
--   disait « En route » depuis trois semaines. La date reste (l'application la
--   calcule, lib/livraison.ts) ; la base sait la même (private.arrivee_prevue)
--   pour ouvrir, trois jours plus tard, « Je n'en veux plus » : une demande à
--   la boutique, jamais une annulation, le colis est dehors.
-- · Confirmée comment (N072) : par téléphone, par WhatsApp, ou partie sans
--   appel alors que la page en annonçait un.
-- · Non livrée (N066, point 7) : « revenu à la boutique » ne se dit que si
--   l'équipe l'a noté (« Colis revenu ») ; et une commande annulée après son
--   départ le dit.
-- · gestion_repondre_demande prend la commande avant la demande, comme les
--   autres gestes : dans l'autre ordre, répondre pendant qu'un collègue
--   confirme pouvait bloquer les deux.
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Le dernier jour annoncé, et ce qu'il ouvre
-- ---------------------------------------------------------------------

-- La même fenêtre que lib/livraison.ts (fenetreLivraison) : du lundi au vendredi, sans les fêtes à date fixe ni les
-- jours fermés de la boutique, comptée depuis la confirmation. Le test 431 compare les deux.
create function private.arrivee_prevue(p_c public.commandes)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v        jsonb := private.livraison_prevue(p_c);
  v_jour   date;
  v_iso    text;
  v_reste  integer;
  v_lignes text[];
begin
  if v is null then return null; end if;
  v_jour := ((v ->> 'depuis')::timestamptz at time zone 'Africa/Tunis')::date;
  v_reste := greatest(1, (v ->> 'min')::integer, (v ->> 'max')::integer);
  v_lignes := regexp_split_to_array(coalesce(v ->> 'fermes', ''), E'\n');
  -- (mille jours : une fermeture sans fin ne doit pas tourner sans fin)
  for i in 1 .. 1000 loop
    v_jour := v_jour + 1;
    v_iso := to_char(v_jour, 'YYYY-MM-DD');
    continue when extract(isodow from v_jour) > 5
      or ((v ->> 'feries')::boolean and substr(v_iso, 6) in ('01-01', '03-20', '04-09', '05-01', '07-25', '08-13', '10-15', '12-17'))
      or exists (select 1 from unnest(v_lignes) l cross join lateral regexp_match(btrim(l, E' \t\r'), '^(\d{4}-\d{2}-\d{2})/(\d{4}-\d{2}-\d{2})( .{1,40})?$') m
                  where m[1] <= v_iso and v_iso <= m[2]);
    v_reste := v_reste - 1;
    if v_reste = 0 then return v_jour; end if;
  end loop;
  return null;
end;
$$;
revoke execute on function private.arrivee_prevue(public.commandes) from public, anon, authenticated, service_role;
comment on function private.arrivee_prevue(public.commandes) is
  'Le dernier jour annoncé au client pour une commande confirmée ou en route ; null si la boutique n''annonce pas de délai.';

-- « Je n'en veux plus » : trois jours après la date annoncée ; sans date, dix jours après le départ.
create function private.plus_voulue_des(p_c public.commandes)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_c.sur_place or p_c.mode_livraison <> 'domicile' or p_c.statut not in ('confirmee', 'expediee') then return null; end if;
  return coalesce(private.arrivee_prevue(p_c) + 3, (p_c.expediee_at at time zone 'Africa/Tunis')::date + 10);
end;
$$;
revoke execute on function private.plus_voulue_des(public.commandes) from public, anon, authenticated, service_role;

-- Ce que la liste accepte déjà, et ce genre en plus : un autre chantier a pu en ajouter un avant celui-ci.
do $$
declare
  v_avant text := (select pg_get_constraintdef(k.oid) from pg_constraint k
                    where k.conrelid = 'public.commande_demandes'::regclass and k.conname = 'commande_demandes_genre_check');
  v_apres text := replace(v_avant, '''non_recue''::text', '''non_recue''::text, ''plus_voulue''::text');
begin
  if v_apres is null or v_apres = v_avant then raise exception 'commande_demandes_genre_check : liste inattendue (%)', v_avant; end if;
  alter table public.commande_demandes drop constraint commande_demandes_genre_check;
  execute 'alter table public.commande_demandes add constraint commande_demandes_genre_check ' || v_apres;
end $$;

select pg_temp.retouche('private.demande_refusee(public.commandes, text)',
  $a$    when p_genre = 'retard' then case when p_c.statut <> 'expediee' or p_c.mode_livraison <> 'domicile' then 'etape' when$a$,
  $b$    -- Il n'en veut plus : le reste de ce qu'il a à dire s'écrit en message.
    when p_genre = 'plus_voulue' then case when private.plus_voulue_des(p_c) is null then 'etape' when (now() at time zone 'Africa/Tunis')::date < private.plus_voulue_des(p_c) then 'tot' end
    when p_genre in ('retard', 'relance') and private.demande_refusee(p_c, 'plus_voulue') = 'deja' then 'autre'
    when p_genre = 'retard' then case when p_c.statut <> 'expediee' or p_c.mode_livraison <> 'domicile' then 'etape' when$b$);
select pg_temp.retouche('private.demandes_pour_acheteur(public.commandes)',
  $a$'{relance,non_recue,retard,message,echange}'$a$, $b$'{relance,non_recue,retard,plus_voulue,message,echange}'$b$);
-- Livrée, revenue ou annulée : la demande a eu sa suite.
select pg_temp.retouche('private.relance_servie()',
  $a$'{a_corriger,a_annuler}'$a$, $b$'{a_corriger,a_annuler,plus_voulue}'$b$);

-- ---------------------------------------------------------------------
-- 2. Confirmée comment
-- ---------------------------------------------------------------------
create function private.confirmation_dite(p_c public.commandes)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_z public.confirmations;
begin
  -- Passée au téléphone, au comptoir, un échange, payée d'avance : aucun appel n'était annoncé.
  if p_c.origine <> 'vitrine' or p_c.sur_place or p_c.echange_de is not null or p_c.mode_paiement = 'konnect'
     or p_c.statut not in ('confirmee', 'expediee') then return null; end if;
  select * into v_z from public.confirmations z
   where z.boutique_id = p_c.boutique_id and z.commande_id = p_c.id and z.resultat = 'confirmee' order by z.created_at desc limit 1;
  if v_z.id is not null then return jsonb_build_object('par', v_z.canal, 'le', v_z.created_at); end if;
  if p_c.statut = 'expediee' and p_c.expediee_at is not null and private.reglage(p_c.boutique_id, 'commande.mode_confirmation') #>> '{}' = 'telephonique' then
    return jsonb_build_object('par', null, 'le', p_c.expediee_at);
  end if;
  return null;
end;
$$;
revoke execute on function private.confirmation_dite(public.commandes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Non livrée, annulée après son départ
-- ---------------------------------------------------------------------
-- « Revenu » : seulement quand l'équipe le note (réglage stock.retour_au_colis_revenu) ; éteint, le stock revient au refus
-- et personne ne sait où est le colis.
select pg_temp.retouche('private.commande_pour_acheteur(uuid, uuid)',
  $a$    'annulee_le',     case$a$,
  $b$    'colis_revenu',   c.statut = 'refusee' and c.colis_perdu_le is null and c.stock_reintegre
                        and coalesce((private.reglage(c.boutique_id, 'stock.retour_au_colis_revenu') #>> '{}')::boolean, false),
    'confirmation',   private.confirmation_dite(c),
    'annulee_le',     case$b$);

select pg_temp.retouche('private.annulation_dite(public.commandes)',
  $a$    when p_c.motif_annulation like 'Annulée par le client%'$a$,
  $b$    -- Déjà partie : le colis est dehors, ou perdu.
    when p_c.expediee_at is not null and p_c.mode_livraison = 'domicile' then jsonb_build_object('par', 'boutique', 'partie', true, 'motif', p_c.motif_annulation,
      'cause', case when p_c.colis_perdu_le is not null then 'perdue' end)
    when p_c.motif_annulation like 'Annulée par le client%'$b$);

-- ---------------------------------------------------------------------
-- 4. La commande d'abord, puis la demande
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_repondre_demande(uuid, uuid, text, text)',
  $a$  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id;$a$,
  $b$  -- La commande d'abord, comme confirmer ou annuler, qui closent ses demandes ensuite ; puis la demande, relue.
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.id = (select d.commande_id from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id)
     for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;$b$);
