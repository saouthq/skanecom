-- ============================================================================
-- PRIX EN SÉRIE ET HISTORIQUE DES PRIX
--
-- Joué le 30/11 sur DeWalt : le fournisseur annonce +6 % sur toute une
-- marque, il fallait ouvrir chaque fiche et retaper chaque prix. Et personne
-- ne pouvait dire « ce prix-là, il était à combien le mois dernier ? ».
--
-- 1. public.prix_historique : chaque changement du prix (ou du prix barré)
--    d'une déclinaison, avec l'avant, l'après, qui, quand et pourquoi. Écrit
--    par un déclencheur : aucun chemin (fiche, import, série, simulation)
--    n'y échappe. Le « pourquoi » vient du réglage de transaction
--    skanecom.motif_prix quand le geste le pose.
-- 2. public.gestion_prix_en_serie : la même hausse (ou baisse) en % sur une
--    marque, un rayon (sous-rayons compris), une recherche ou une liste de
--    produits, avec un arrondi au choix. Sans p_appliquer : l'aperçu seul.
--    Un prix barré qui ne serait plus au-dessus du nouveau prix s'efface
--    (une promotion à l'envers n'en est pas une).
-- ============================================================================

create table public.prix_historique (
  id          uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  variante_id uuid not null,
  prix_avant  bigint,
  prix_apres  bigint not null,
  barre_avant bigint,
  barre_apres bigint,
  motif       text check (length(motif) <= 200),
  auteur_id   uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default clock_timestamp(),
  unique (boutique_id, id),
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade
);
comment on table public.prix_historique is
  'Chaque changement de prix d''une déclinaison (déclencheur sur variantes) : avant, après, qui, quand, pourquoi.';
create index prix_historique_variante_idx on public.prix_historique (boutique_id, variante_id, created_at desc);
create trigger prix_historique_boutique_immuable before update of boutique_id on public.prix_historique
  for each row execute function private.boutique_immuable();

alter table public.prix_historique enable row level security;
create policy "prix : l'équipe lit" on public.prix_historique for select
  using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.prix_historique from anon, authenticated;

create or replace function private.trace_prix()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.prix_millimes is distinct from old.prix_millimes or new.prix_barre_millimes is distinct from old.prix_barre_millimes then
    insert into public.prix_historique (boutique_id, variante_id, prix_avant, prix_apres, barre_avant, barre_apres, motif, auteur_id)
    values (new.boutique_id, new.id, old.prix_millimes, new.prix_millimes, old.prix_barre_millimes, new.prix_barre_millimes,
            left(nullif(current_setting('skanecom.motif_prix', true), ''), 200), auth.uid());
  end if;
  return null;
end;
$$;
revoke execute on function private.trace_prix() from public, anon, authenticated;

create trigger variantes_trace_prix after update of prix_millimes, prix_barre_millimes on public.variantes
  for each row execute function private.trace_prix();

-- L'arrondi d'un prix en millimes : au dinar, au demi-dinar, ou « en ,900 ».
create or replace function private.arrondi_prix(p_millimes numeric, p_arrondi text)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select greatest(case p_arrondi
    when 'dinar'  then round(p_millimes / 1000) * 1000
    when 'demi'   then round(p_millimes / 500) * 500
    when 'neuf'   then ceil((p_millimes + 100) / 1000) * 1000 - 100   -- au ,900 au-dessus : 199,340 → 199,900
    else round(p_millimes)
  end, 100)::bigint;
$$;
revoke execute on function private.arrondi_prix(numeric, text) from public, anon, authenticated;

create or replace function public.gestion_prix_en_serie(
  p_boutique_id uuid,
  p_marque      text,
  p_categorie_id uuid,
  p_recherche   text,
  p_produits    uuid[],
  p_pourcent    numeric,
  p_arrondi     text,
  p_appliquer   boolean default false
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
  v_avant    bigint;
  v_apres    bigint;
  v_motif    text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_pourcent is null or p_pourcent = 0 or p_pourcent < -90 or p_pourcent > 300 then
    raise exception 'Le pourcentage va de -90 à +300 (et pas 0)' using errcode = 'check_violation', hint = 'pourcent';
  end if;
  if coalesce(p_arrondi, 'aucun') not in ('aucun', 'dinar', 'demi', 'neuf') then
    raise exception 'Arrondi inconnu' using errcode = 'check_violation', hint = 'arrondi';
  end if;

  create temp table if not exists pg_temp.serie (variante_id uuid, produit_id uuid, produit text, sku text, options jsonb,
                                                  avant bigint, apres bigint, barre bigint) on commit drop;
  truncate pg_temp.serie;
  insert into pg_temp.serie
  select v.id, p.id, p.nom_fr, v.sku, v.options, v.prix_millimes,
         private.arrondi_prix(v.prix_millimes * (1 + p_pourcent / 100), coalesce(p_arrondi, 'aucun')),
         v.prix_barre_millimes
  from public.variantes v
  join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
  left join public.categories c on c.boutique_id = p.boutique_id and c.id = p.categorie_id
  where v.boutique_id = p_boutique_id
    and (nullif(btrim(p_marque), '') is null or lower(btrim(p.marque)) = lower(btrim(p_marque)))
    and (p_categorie_id is null or p.categorie_id = p_categorie_id or c.parent_id = p_categorie_id)
    and (nullif(btrim(p_recherche), '') is null
         or p.nom_fr ilike '%' || btrim(p_recherche) || '%' or v.sku ilike '%' || btrim(p_recherche) || '%')
    and (p_produits is null or cardinality(p_produits) = 0 or p.id = any (p_produits));

  select count(*), count(distinct produit_id), coalesce(sum(avant), 0), coalesce(sum(apres), 0)
    into v_n, v_produits, v_avant, v_apres from pg_temp.serie;

  if p_appliquer and v_n > 0 then
    v_motif := format('En série : %s%s %%', case when p_pourcent > 0 then '+' else '' end, replace(trim(trailing '.' from to_char(p_pourcent, 'FM990.99')), '.', ','));
    perform set_config('skanecom.motif_prix', v_motif, true);
    update public.variantes v set
      prix_millimes = s.apres,
      prix_barre_millimes = case when v.prix_barre_millimes is not null and v.prix_barre_millimes <= s.apres then null else v.prix_barre_millimes end
    from pg_temp.serie s
    where v.boutique_id = p_boutique_id and v.id = s.variante_id and s.apres <> s.avant;
    perform private.rafraichit_prix_min(p_boutique_id, x.produit_id) from (select distinct produit_id from pg_temp.serie) x;
    perform set_config('skanecom.motif_prix', '', true);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'produit_id', produit_id, 'produit', produit, 'sku', sku, 'options', options,
           'avant', avant, 'apres', apres, 'barre_efface', barre is not null and barre <= apres)
           order by produit, sku), '[]'::jsonb)
    into v_lignes
  from (select * from pg_temp.serie order by produit, sku limit 60) s;

  return jsonb_build_object('declinaisons', v_n, 'produits', v_produits, 'total_avant', v_avant, 'total_apres', v_apres,
                            'applique', coalesce(p_appliquer, false) and v_n > 0, 'lignes', v_lignes);
end;
$$;
revoke execute on function public.gestion_prix_en_serie(uuid, text, uuid, text, uuid[], numeric, text, boolean) from public, anon;
grant execute on function public.gestion_prix_en_serie(uuid, text, uuid, text, uuid[], numeric, text, boolean) to authenticated;
