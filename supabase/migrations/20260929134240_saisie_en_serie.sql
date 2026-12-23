-- ============================================================================
-- LA SAISIE EN SÉRIE, ET LE PRIX PRO D'UN COUP
--
-- Vécu le 23/12 : 54 prix d'achat à saisir demandent 54 fiches à ouvrir, un
-- onglet, une case, « Enregistrer ». Les prix pro de même : 13 faits sur 59, et
-- rien ne dit lesquels manquent ; « Prix en série » ne sait que hausser ou
-- baisser le prix public.
--
-- 1. Une grille : les articles d'une liste (rayon, marque, recherche, ou « ceux
--    qui n'ont pas de prix pro »), et leurs prix de vente, prix pro, prix
--    d'achat, poids et TVA, à saisir à la file. Un seul envoi, tout passe ou
--    rien ; un article changé par un autre entre-temps ne se fait pas écraser.
-- 2. « 8 % sous le prix public pour les professionnels » : pour toute une liste,
--    en une fois, avec son aperçu. Il s'annule comme un prix en série, et ceux
--    qui n'avaient pas de prix pro n'en ont plus.
-- ============================================================================

-- La liste commune aux deux : un article par ligne, avec ce qui lui manque.
create function private.grille_articles(p_boutique_id uuid, p_recherche text, p_rayon text, p_marque text)
returns table (variante_id uuid, produit_id uuid, produit text, publie boolean, declinaison text, sku text, prix bigint, barre bigint,
               pro bigint, achat bigint, poids integer, tva smallint, actif boolean, rang bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive rayon as (
    select c.id from public.categories c where c.boutique_id = p_boutique_id and c.slug = nullif(btrim(p_rayon), '')
    union
    select c.id from public.categories c join rayon r on c.parent_id = r.id where c.boutique_id = p_boutique_id
  )
  select v.id, p.id, coalesce(p.nom_fr, p.nom_ar), p.publie, private.libelle_variante(p_boutique_id, p.id, v.options), v.sku,
         v.prix_millimes, v.prix_barre_millimes, pp.prix_millimes, c.prix_achat_millimes, v.poids_grammes, p.tva, v.actif,
         row_number() over (partition by p.id order by v.position, v.sku)
    from public.variantes v
    join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
    left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
    left join public.couts_variantes c on c.boutique_id = v.boutique_id and c.variante_id = v.id
   where v.boutique_id = p_boutique_id
     and (nullif(btrim(p_rayon), '') is null or p.categorie_id in (select id from rayon))
     and (nullif(btrim(p_marque), '') is null or lower(btrim(p.marque)) = lower(btrim(p_marque)))
     and (nullif(btrim(p_recherche), '') is null
          or public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '') || ' ' || coalesce(p.marque, '')) ilike '%' || public.sans_accents(btrim(p_recherche)) || '%'
          or v.sku ilike '%' || btrim(p_recherche) || '%');
$$;
revoke execute on function private.grille_articles(uuid, text, text, text) from public, anon, authenticated;

create function public.gestion_grille(p_boutique_id uuid, p_recherche text default null, p_rayon text default null, p_marque text default null,
                                      p_manque text default null, p_limite integer default 50, p_decalage integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_achats boolean := private.achats_actif(p_boutique_id);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if coalesce(p_manque, '') not in ('', 'pro', 'achat', 'poids', 'tva') then
    raise exception 'Choix inconnu : %', p_manque using errcode = 'check_violation', hint = 'manque';
  end if;
  return (
    with g as (select * from private.grille_articles(p_boutique_id, p_recherche, p_rayon, p_marque)),
    f as (
      select * from g
       where case coalesce(p_manque, '') when 'pro' then pro is null when 'achat' then achat is null when 'poids' then poids is null when 'tva' then tva is null else true end)
    select jsonb_build_object(
      'total', (select count(*) from f),
      'manques', (select jsonb_build_object('tous', count(*), 'pro', count(*) filter (where pro is null), 'achat', case when v_achats then count(*) filter (where achat is null) end,
                                            'poids', count(*) filter (where poids is null), 'tva', count(*) filter (where tva is null)) from g),
      'achats', v_achats,
      'pros', exists (select 1 from plateforme.modules_actifs m where m.boutique_id = p_boutique_id and m.module = 'comptes_pro' and m.actif),
      'tva_defaut', private.tva_defaut(p_boutique_id),
      'lignes', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', x.variante_id, 'produit_id', x.produit_id, 'produit', x.produit, 'publie', x.publie, 'declinaison', x.declinaison, 'sku', x.sku,
                          'prix', x.prix, 'barre', x.barre, 'pro', x.pro, 'achat', case when v_achats then x.achat end, 'poids', x.poids, 'tva', x.tva, 'actif', x.actif)
                        order by lower(public.sans_accents(x.produit)), x.produit_id, x.rang), '[]'::jsonb)
                   from (select * from f order by lower(public.sans_accents(f.produit)), f.produit_id, f.rang
                          limit greatest(1, least(coalesce(p_limite, 50), 200)) offset greatest(0, coalesce(p_decalage, 0))) x)));
end;
$$;

-- Une ligne : {"id", "avant": {…}, puis seulement ce qui a changé : "prix", "pro", "achat", "poids", "tva"} (null : vider).
create function public.gestion_enregistrer_grille(p_boutique_id uuid, p_lignes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set statement_timeout = '30s'
as $$
declare
  v_fautes text;
  v_n      integer;
  v_barres integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Rien n''a changé' using errcode = 'check_violation', hint = 'vide';
  end if;
  if jsonb_array_length(p_lignes) > 200 then
    raise exception 'Deux cents lignes au plus à la fois' using errcode = 'check_violation', hint = 'lignes';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lignes) x where x ? 'achat') then
    perform private.achats_exige(p_boutique_id);
  end if;

  perform 1 from public.variantes v where v.boutique_id = p_boutique_id and v.id in (select (x ->> 'id')::uuid from jsonb_array_elements(p_lignes) x) for update;
  drop table if exists pg_temp.grille;
  create temp table grille on commit drop as
  select x.j, x.n, g.*,
         case when x.j ? 'prix'  then (x.j ->> 'prix')::bigint   else g.prix  end as n_prix,
         case when x.j ? 'pro'   then (x.j ->> 'pro')::bigint    else g.pro   end as n_pro,
         case when x.j ? 'achat' then (x.j ->> 'achat')::bigint  else g.achat end as n_achat,
         case when x.j ? 'poids' then (x.j ->> 'poids')::integer else g.poids end as n_poids,
         case when x.j ? 'tva'   then (x.j ->> 'tva')::smallint  else g.tva   end as n_tva
    from jsonb_array_elements(p_lignes) with ordinality x(j, n)
    join private.grille_articles(p_boutique_id, null, null, null) g on g.variante_id = (x.j ->> 'id')::uuid;
  if (select count(*) from pg_temp.grille) <> jsonb_array_length(p_lignes) then
    raise exception 'Un de ces articles n''existe plus : rechargez la page' using errcode = 'no_data_found', hint = 'variante';
  end if;

  -- Ce qui ne tient pas, article par article : rien n'est enregistré, tout reste à l'écran.
  select string_agg(format('« %s » : %s', coalesce(sku, produit), motif), ' ; ' order by n) into v_fautes
    from (select n, sku, produit,
                 case when exists (select 1 from jsonb_each(j -> 'avant') a
                                    where a.value is distinct from (jsonb_build_object('prix', prix, 'pro', pro, 'achat', achat, 'poids', poids, 'tva', tva) -> a.key))
                        then 'changé par quelqu''un d''autre entre-temps, rechargez la page'
                      when n_prix is null or n_prix <= 0 or n_prix > 1000000000 then 'le prix de vente doit être au-dessus de zéro'
                      when n_pro is not null and (n_pro <= 0 or n_pro >= n_prix) then format('le prix pro (%s) doit être sous le prix de vente (%s)', private.dinars(n_pro), private.dinars(n_prix))
                      when n_achat < 0 or n_achat > 1000000000 then 'prix d''achat illisible'
                      when n_poids < 0 or n_poids > 1000000 then 'le poids va de 0 à 1 000 kg'
                      when n_tva is not null and n_tva not in (19, 13, 7, 0) then 'le taux de TVA est 19, 13, 7 ou 0 %'
                 end as motif
            from pg_temp.grille) f
   where motif is not null;
  if v_fautes is not null then
    raise exception '%', left(v_fautes, 600) using errcode = 'check_violation', hint = 'grille';
  end if;
  if exists (select 1 from pg_temp.grille where j ? 'tva' group by produit_id having count(distinct coalesce(n_tva, -1)) > 1) then
    raise exception 'La TVA est la même pour toutes les déclinaisons d''un article' using errcode = 'check_violation', hint = 'tva';
  end if;

  perform set_config('skanecom.motif_prix', 'Saisie en série', true);
  select count(*) into v_barres from pg_temp.grille where barre <= n_prix and n_prix <> prix;
  update public.variantes v
     set prix_millimes = g.n_prix, prix_barre_millimes = case when v.prix_barre_millimes <= g.n_prix then null else v.prix_barre_millimes end, poids_grammes = g.n_poids
    from pg_temp.grille g
   where v.boutique_id = p_boutique_id and v.id = g.variante_id and (g.n_prix, g.n_poids) is distinct from (g.prix, g.poids);
  delete from public.prix_pro pp using pg_temp.grille g where pp.boutique_id = p_boutique_id and pp.variante_id = g.variante_id and g.n_pro is null;
  insert into public.prix_pro (boutique_id, variante_id, prix_millimes, updated_by)
  select p_boutique_id, g.variante_id, g.n_pro, auth.uid() from pg_temp.grille g where g.n_pro is not null and g.n_pro is distinct from g.pro
  on conflict (boutique_id, variante_id) do update set prix_millimes = excluded.prix_millimes, updated_by = excluded.updated_by;
  delete from public.couts_variantes c using pg_temp.grille g where c.boutique_id = p_boutique_id and c.variante_id = g.variante_id and g.j ? 'achat' and g.n_achat is null;
  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)
  select p_boutique_id, g.variante_id, g.n_achat, auth.uid() from pg_temp.grille g where g.n_achat is not null and g.n_achat is distinct from g.achat
  on conflict (boutique_id, variante_id) do update set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
  update public.produits p set tva = g.n_tva
    from (select distinct on (produit_id) produit_id, n_tva from pg_temp.grille where j ? 'tva') g
   where p.boutique_id = p_boutique_id and p.id = g.produit_id and p.tva is distinct from g.n_tva;
  perform private.rafraichit_prix_min(p_boutique_id, x.produit_id) from (select distinct produit_id from pg_temp.grille where n_prix <> prix) x;
  perform set_config('skanecom.motif_prix', '', true);

  select count(*) into v_n from pg_temp.grille where (n_prix, n_pro, n_achat, n_poids, n_tva) is distinct from (prix, pro, achat, poids, tva);
  if v_n > 0 then
    -- (les prix d'achat ne vont pas au journal : l'équipe SkanEcom et le support le lisent)
    perform private.console_trace(auth.uid(), p_boutique_id, 'catalogue.saisie_serie', format('%s article%s', v_n, case when v_n > 1 then 's' else '' end),
      (select jsonb_object_agg(sku, jsonb_strip_nulls(jsonb_build_object('prix', prix, 'pro', pro, 'poids', poids, 'tva', tva))) from (select * from pg_temp.grille order by n limit 60) q),
      (select jsonb_object_agg(sku, jsonb_strip_nulls(jsonb_build_object('prix', n_prix, 'pro', n_pro, 'poids', n_poids, 'tva', n_tva))) from (select * from pg_temp.grille order by n limit 60) q));
  end if;
  return jsonb_build_object('changes', v_n, 'barres_tombes', v_barres);
end;
$$;

-- ---------------------------------------------------------------------
-- Le prix pro de toute une liste, tant de % sous le prix public
-- ---------------------------------------------------------------------
create function public.gestion_prix_pro_en_serie(p_boutique_id uuid, p_marque text, p_rayon text, p_recherche text, p_remise numeric, p_arrondi text,
                                                 p_vides boolean default true, p_appliquer boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_serie uuid;
  v_motif text;
  v_n     integer;
  v_r     jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_remise is null or p_remise <= 0 or p_remise > 90 then
    raise exception 'La remise des professionnels va de 0,1 à 90 %%' using errcode = 'check_violation', hint = 'remise';
  end if;
  if coalesce(p_arrondi, 'aucun') not in ('aucun', 'dinar', 'demi', 'neuf') then
    raise exception 'Arrondi inconnu' using errcode = 'check_violation', hint = 'arrondi';
  end if;
  drop table if exists pg_temp.serie_pro;
  create temp table serie_pro on commit drop as
  select g.*, private.arrondi_prix(g.prix * (1 - p_remise / 100), coalesce(p_arrondi, 'aucun')) as n_pro
    from private.grille_articles(p_boutique_id, p_recherche, p_rayon, p_marque) g
   where not coalesce(p_vides, true) or g.pro is null;
  -- Un arrondi peut rejoindre le prix public (« 7,900 ») : cet article garde le sien, et on le compte.
  select jsonb_build_object('laisses', count(*) filter (where n_pro >= prix), 'declinaisons', count(*) filter (where n_pro < prix and n_pro is distinct from pro),
                            'produits', count(distinct produit_id) filter (where n_pro < prix and n_pro is distinct from pro),
                            'sous_achat', case when private.achats_actif(p_boutique_id) then count(*) filter (where n_pro < prix and private.ht_de(n_pro, coalesce(tva, private.tva_defaut(p_boutique_id))) < achat) end,
                            'sans_pro', (select count(*) from private.grille_articles(p_boutique_id, p_recherche, p_rayon, p_marque) q where q.pro is null))
    into v_r from pg_temp.serie_pro;
  delete from pg_temp.serie_pro where n_pro >= prix or n_pro is not distinct from pro;
  v_n := (v_r ->> 'declinaisons')::integer;

  if coalesce(p_appliquer, false) and v_n > 0 then
    v_motif := format('Prix pro : %s %% sous le prix public', replace(trim(trailing '.' from to_char(p_remise, 'FM990.99')), '.', ','));
    insert into public.prix_series (boutique_id, motif, pourcent, avec_pro, declinaisons, produits, auteur_id)
    values (p_boutique_id, v_motif, -p_remise, true, v_n, (v_r ->> 'produits')::integer, auth.uid()) returning id into v_serie;
    insert into public.prix_serie_lignes (boutique_id, serie_id, variante_id, prix_avant, prix_apres, barre_avant, barre_apres, pro_avant, pro_apres)
    select p_boutique_id, v_serie, s.variante_id, s.prix, s.prix, s.barre, s.barre, s.pro, s.n_pro from pg_temp.serie_pro s;
    insert into public.prix_pro (boutique_id, variante_id, prix_millimes, updated_by)
    select p_boutique_id, s.variante_id, s.n_pro, auth.uid() from pg_temp.serie_pro s
    on conflict (boutique_id, variante_id) do update set prix_millimes = excluded.prix_millimes, updated_by = excluded.updated_by;
    perform private.console_trace(auth.uid(), p_boutique_id, 'prix.pro_en_serie', v_motif, null, v_r);
  end if;
  return v_r || jsonb_build_object('applique', v_serie is not null, 'serie_id', v_serie,
    'lignes', (select coalesce(jsonb_agg(jsonb_build_object('produit_id', x.produit_id, 'produit', x.produit, 'declinaison', x.declinaison, 'sku', x.sku, 'prix', x.prix, 'avant', x.pro, 'apres', x.n_pro)
                                         order by x.produit, x.rang), '[]'::jsonb)
                 from (select * from pg_temp.serie_pro order by produit, rang limit 40) x));
end;
$$;

-- Annuler une série rend aussi leur absence aux prix pro qu'elle a posés.
create or replace function public.gestion_annuler_prix_serie(p_boutique_id uuid, p_serie_id uuid)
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
  ), retires as (
    -- Un prix pro posé là où il n'y en avait pas : il repart.
    delete from public.prix_pro pp using public.prix_serie_lignes l
     where l.boutique_id = p_boutique_id and l.serie_id = v_s.id and l.pro_avant is null
       and pp.boutique_id = p_boutique_id and pp.variante_id = l.variante_id and pp.prix_millimes = l.pro_apres
    returning pp.id
  )
  select (select count(*) from rendus) + (select count(*) from retires) into v_pro;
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
                                       where l.boutique_id = p_boutique_id and l.serie_id = v_s.id and l.prix_apres = l.prix_avant)
             -- (une série de prix pro seulement : ceux retouchés depuis)
             + case when exists (select 1 from public.prix_serie_lignes l where l.boutique_id = p_boutique_id and l.serie_id = v_s.id and l.prix_apres <> l.prix_avant)
                    then 0 else v_total - v_pro end);
end;
$$;

revoke execute on function public.gestion_grille(uuid, text, text, text, text, integer, integer), public.gestion_enregistrer_grille(uuid, jsonb),
  public.gestion_prix_pro_en_serie(uuid, text, text, text, numeric, text, boolean, boolean) from public, anon;
grant execute on function public.gestion_grille(uuid, text, text, text, text, integer, integer), public.gestion_enregistrer_grille(uuid, jsonb),
  public.gestion_prix_pro_en_serie(uuid, text, text, text, numeric, text, boolean, boolean) to authenticated;
