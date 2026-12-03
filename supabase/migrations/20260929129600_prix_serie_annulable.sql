-- ============================================================================
-- PRIX EN SÉRIE : ANNULABLE, ET LES PRIX PRO AU CHOIX
-- (revue de Luna, document 3, C1 et C2)
--
-- C1 · « Prix en série » ne se défaisait pas : +5 % sur le mauvais rayon,
--      il fallait rouvrir chaque fiche. Chaque série appliquée est gardée
--      (public.prix_series, et ses lignes : avant, après) et s'annule d'un
--      geste pendant 24 heures. Une déclinaison dont le prix a encore changé
--      depuis (à la main, une autre série) n'est pas touchée : l'annulation
--      le dit.
-- C2 · Les prix pro ne suivaient pas, et l'écran ne le disait pas : la série
--      peut les emmener (p_avec_pro, coupé par défaut) ; l'aperçu compte
--      ceux qui ont un prix pro.
-- ============================================================================

create table public.prix_series (
  id           uuid primary key default gen_random_uuid(),
  boutique_id  uuid not null references plateforme.boutiques (id) on delete cascade,
  motif        text not null check (char_length(motif) <= 200),
  pourcent     numeric not null,
  avec_pro     boolean not null default false,
  declinaisons integer not null check (declinaisons >= 0),
  produits     integer not null check (produits >= 0),
  auteur_id    uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  annulee_le   timestamptz,
  annulee_par  uuid references auth.users (id) on delete set null,
  unique (boutique_id, id)
);
create index prix_series_boutique_idx on public.prix_series (boutique_id, created_at desc);
comment on table public.prix_series is
  'Chaque « Prix en série » appliqué : le pourcentage, ce qu''il a touché, qui, quand ; annulable 24 heures.';
create trigger prix_series_boutique_immuable before update of boutique_id on public.prix_series
  for each row execute function private.boutique_immuable();
alter table public.prix_series enable row level security;
create policy "prix_series : l'équipe lit celles de sa boutique"
  on public.prix_series for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.prix_series from anon, authenticated;
grant select on public.prix_series to authenticated;

create table public.prix_serie_lignes (
  id          uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  serie_id    uuid not null,
  variante_id uuid not null,
  prix_avant  bigint not null,
  prix_apres  bigint not null,
  barre_avant bigint,
  barre_apres bigint,
  pro_avant   bigint,
  pro_apres   bigint,
  unique (boutique_id, id),
  unique (serie_id, variante_id),
  foreign key (boutique_id, serie_id) references public.prix_series (boutique_id, id) on delete cascade,
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade
);
create index prix_serie_lignes_serie_idx on public.prix_serie_lignes (boutique_id, serie_id);
comment on table public.prix_serie_lignes is
  'Les déclinaisons d''une série de prix : avant, après (prix, prix barré, prix pro), pour l''annuler.';
create trigger prix_serie_lignes_boutique_immuable before update of boutique_id on public.prix_serie_lignes
  for each row execute function private.boutique_immuable();
alter table public.prix_serie_lignes enable row level security;
create policy "prix_serie_lignes : l'équipe lit celles de sa boutique"
  on public.prix_serie_lignes for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.prix_serie_lignes from anon, authenticated;
grant select on public.prix_serie_lignes to authenticated;

-- ---------------------------------------------------------------------------
-- La série elle-même : la même, plus les prix pro au choix, et la trace.
-- ---------------------------------------------------------------------------
drop function public.gestion_prix_en_serie(uuid, text, uuid, text, uuid[], numeric, text, boolean);

create function public.gestion_prix_en_serie(
  p_boutique_id  uuid,
  p_marque       text,
  p_categorie_id uuid,
  p_recherche    text,
  p_produits     uuid[],
  p_pourcent     numeric,
  p_arrondi      text,
  p_appliquer    boolean default false,
  p_avec_pro     boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lignes   jsonb;
  v_n        integer;
  v_produits integer;
  v_pro      integer;
  v_avant    bigint;
  v_apres    bigint;
  v_motif    text;
  v_serie    uuid;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_pourcent is null or p_pourcent = 0 or p_pourcent < -90 or p_pourcent > 300 then
    raise exception 'Le pourcentage va de -90 à +300 (et pas 0)' using errcode = 'check_violation', hint = 'pourcent';
  end if;
  if coalesce(p_arrondi, 'aucun') not in ('aucun', 'dinar', 'demi', 'neuf') then
    raise exception 'Arrondi inconnu' using errcode = 'check_violation', hint = 'arrondi';
  end if;
  create temp table if not exists pg_temp.serie (variante_id uuid, produit_id uuid, produit text, sku text, options jsonb,
                                                  avant bigint, apres bigint, barre bigint, pro_avant bigint, pro_apres bigint) on commit drop;
  truncate pg_temp.serie;
  insert into pg_temp.serie
  select v.id, p.id, p.nom_fr, v.sku, v.options, v.prix_millimes,
         private.arrondi_prix(v.prix_millimes * (1 + p_pourcent / 100), coalesce(p_arrondi, 'aucun')),
         v.prix_barre_millimes,
         pp.prix_millimes,
         case when coalesce(p_avec_pro, false) and pp.prix_millimes is not null
              then private.arrondi_prix(pp.prix_millimes * (1 + p_pourcent / 100), coalesce(p_arrondi, 'aucun')) end
  from public.variantes v
  join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
  left join public.categories c on c.boutique_id = p.boutique_id and c.id = p.categorie_id
  left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
  where v.boutique_id = p_boutique_id
    and (nullif(btrim(p_marque), '') is null or lower(btrim(p.marque)) = lower(btrim(p_marque)))
    and (p_categorie_id is null or p.categorie_id = p_categorie_id or c.parent_id = p_categorie_id)
    and (nullif(btrim(p_recherche), '') is null
         or p.nom_fr ilike '%' || btrim(p_recherche) || '%' or v.sku ilike '%' || btrim(p_recherche) || '%')
    and (p_produits is null or cardinality(p_produits) = 0 or p.id = any (p_produits));
  select count(*), count(distinct produit_id), count(pro_avant), coalesce(sum(avant), 0), coalesce(sum(apres), 0)
    into v_n, v_produits, v_pro, v_avant, v_apres from pg_temp.serie;
  if p_appliquer and v_n > 0 then
    v_motif := format('En série : %s%s %%', case when p_pourcent > 0 then '+' else '' end, replace(trim(trailing '.' from to_char(p_pourcent, 'FM990.99')), '.', ','));
    insert into public.prix_series (boutique_id, motif, pourcent, avec_pro, declinaisons, produits, auteur_id)
    values (p_boutique_id, v_motif, p_pourcent, coalesce(p_avec_pro, false), v_n, v_produits, auth.uid())
    returning id into v_serie;
    insert into public.prix_serie_lignes (boutique_id, serie_id, variante_id, prix_avant, prix_apres, barre_avant, barre_apres, pro_avant, pro_apres)
    select p_boutique_id, v_serie, s.variante_id, s.avant, s.apres, s.barre,
           case when s.barre is not null and s.barre <= s.apres then null else s.barre end,
           s.pro_avant, s.pro_apres
      from pg_temp.serie s
     where s.apres <> s.avant or (s.pro_apres is not null and s.pro_apres <> s.pro_avant);
    perform set_config('skanecom.motif_prix', v_motif, true);
    update public.variantes v set
      prix_millimes = s.apres,
      prix_barre_millimes = case when v.prix_barre_millimes is not null and v.prix_barre_millimes <= s.apres then null else v.prix_barre_millimes end
    from pg_temp.serie s
    where v.boutique_id = p_boutique_id and v.id = s.variante_id and s.apres <> s.avant;
    update public.prix_pro pp set prix_millimes = s.pro_apres, updated_by = auth.uid()
      from pg_temp.serie s
     where pp.boutique_id = p_boutique_id and pp.variante_id = s.variante_id
       and s.pro_apres is not null and s.pro_apres <> s.pro_avant;
    perform private.rafraichit_prix_min(p_boutique_id, x.produit_id) from (select distinct produit_id from pg_temp.serie) x;
    perform set_config('skanecom.motif_prix', '', true);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'produit_id', produit_id, 'produit', produit, 'sku', sku, 'options', options,
           'avant', avant, 'apres', apres, 'barre_efface', barre is not null and barre <= apres,
           'pro_avant', pro_avant, 'pro_apres', pro_apres)
           order by produit, sku), '[]'::jsonb)
    into v_lignes
  from (select * from pg_temp.serie order by produit, sku limit 60) s;
  return jsonb_build_object('declinaisons', v_n, 'produits', v_produits, 'avec_prix_pro', v_pro,
                            'total_avant', v_avant, 'total_apres', v_apres,
                            'applique', coalesce(p_appliquer, false) and v_n > 0, 'serie_id', v_serie, 'lignes', v_lignes);
end;
$$;
revoke execute on function public.gestion_prix_en_serie(uuid, text, uuid, text, uuid[], numeric, text, boolean, boolean) from public, anon;
grant execute on function public.gestion_prix_en_serie(uuid, text, uuid, text, uuid[], numeric, text, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Annuler une série (24 heures) : chaque déclinaison revient à son prix
-- d'avant — sauf celles dont le prix a changé depuis, laissées telles quelles.
-- ---------------------------------------------------------------------------
create function public.gestion_annuler_prix_serie(p_boutique_id uuid, p_serie_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s      public.prix_series;
  v_rendus integer;
  v_pro    integer;
  v_total  integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_s from public.prix_series s where s.boutique_id = p_boutique_id and s.id = p_serie_id for update;
  if not found then
    raise exception 'Ce changement de prix est introuvable' using errcode = 'no_data_found', hint = 'serie';
  end if;
  if v_s.annulee_le is not null then
    raise exception 'Ce changement de prix est déjà annulé' using errcode = 'check_violation', hint = 'annulee';
  end if;
  if v_s.created_at < now() - interval '24 hours' then
    raise exception 'Un changement de prix s''annule dans les 24 heures : au-delà, corrigez les fiches, l''historique garde les anciens prix'
      using errcode = 'check_violation', hint = 'delai';
  end if;

  select count(*) into v_total from public.prix_serie_lignes l where l.boutique_id = p_boutique_id and l.serie_id = v_s.id;
  perform set_config('skanecom.motif_prix', left('Annulé : ' || v_s.motif, 200), true);
  with rendus as (
    update public.variantes v set prix_millimes = l.prix_avant, prix_barre_millimes = l.barre_avant
      from public.prix_serie_lignes l
     where l.boutique_id = p_boutique_id and l.serie_id = v_s.id
       and v.boutique_id = p_boutique_id and v.id = l.variante_id
       and l.prix_apres <> l.prix_avant
       and v.prix_millimes = l.prix_apres and v.prix_barre_millimes is not distinct from l.barre_apres
    returning v.id
  )
  select count(*) into v_rendus from rendus;
  with rendus as (
    update public.prix_pro pp set prix_millimes = l.pro_avant, updated_by = auth.uid()
      from public.prix_serie_lignes l
     where l.boutique_id = p_boutique_id and l.serie_id = v_s.id
       and pp.boutique_id = p_boutique_id and pp.variante_id = l.variante_id
       and l.pro_apres is not null and l.pro_avant is not null and l.pro_apres <> l.pro_avant
       and pp.prix_millimes = l.pro_apres
    returning pp.id
  )
  select count(*) into v_pro from rendus;
  perform private.rafraichit_prix_min(p_boutique_id, x.produit_id)
     from (select distinct v.produit_id from public.prix_serie_lignes l
             join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
            where l.boutique_id = p_boutique_id and l.serie_id = v_s.id) x;
  perform set_config('skanecom.motif_prix', '', true);

  update public.prix_series set annulee_le = now(), annulee_par = auth.uid() where id = v_s.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'prix.annuler_serie', v_s.motif, null,
    jsonb_build_object('rendus', v_rendus, 'pro', v_pro, 'lignes', v_total));
  return jsonb_build_object('rendus', v_rendus, 'pro_rendus', v_pro,
    'laisses', v_total - v_rendus - (select count(*) from public.prix_serie_lignes l
                                       where l.boutique_id = p_boutique_id and l.serie_id = v_s.id and l.prix_apres = l.prix_avant));
end;
$$;
revoke execute on function public.gestion_annuler_prix_serie(uuid, uuid) from public, anon;
grant execute on function public.gestion_annuler_prix_serie(uuid, uuid) to authenticated;
