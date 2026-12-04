-- =====================================================================
-- SkanEcom · le stock public (revue de Luna, doc. 6 ; décidé par Skander
-- le 03/12)
-- =====================================================================
-- Le catalogue public donnait, sans connexion, le stock exact et le seuil
-- d'alerte de chaque déclinaison : un concurrent suivait les ventes d'une
-- boutique au jour le jour. Le public lit désormais :
--   · le stock EXACT quand il est bas (au seuil d'alerte ou en dessous) —
--     ce que la vitrine montre déjà (« Plus que 2 », « Dernière paire ») ;
--   · 50 au-dessus : « assez », sans dire combien ;
--   · « bientôt épuisé » (oui ou non) à la place du seuil.
-- Deux colonnes calculées (variantes.stock_public, variantes.stock_faible)
-- portent ce qui se montre ; le visiteur et le client ne lisent plus les
-- colonnes stock et seuil_alerte_stock (l'équipe passe par ses fonctions).
-- La commande, elle, compte toujours sur le vrai stock (passer_commande) :
-- au-delà de ce qui reste, elle le dit.
-- =====================================================================

alter table public.variantes
  add column stock_public integer generated always as
    (case when stock <= seuil_alerte_stock then greatest(stock, 0) else 50 end) stored,
  add column stock_faible boolean generated always as
    (stock > 0 and stock <= seuil_alerte_stock) stored;
comment on column public.variantes.stock_public is
  'Le stock que le public voit : exact au seuil d''alerte ou en dessous, 50 au-dessus.';
comment on column public.variantes.stock_faible is
  'Bientôt épuisée (au seuil d''alerte ou en dessous, et pas épuisée) : ce que le public sait du seuil.';

create or replace view public.vitrine_produits with (security_invoker = true) as
SELECT boutique_id,
    id,
    slug,
    nom_fr,
    nom_ar,
    description_fr,
    description_ar,
    marque,
    mis_en_avant,
    "position",
    created_at,
    meta_titre_fr,
    meta_description_fr,
    ( SELECT jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'slug', c.slug, 'nom_fr', c.nom_fr, 'nom_ar', c.nom_ar) AS jsonb_build_object
           FROM categories c
          WHERE c.boutique_id = p.boutique_id AND c.id = p.categorie_id AND c.actif) AS categorie,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('cle', o.cle, 'label_fr', o.label_fr, 'label_ar', o.label_ar) ORDER BY o."position", o.cle) AS jsonb_agg
           FROM produit_options o
          WHERE o.boutique_id = p.boutique_id AND o.produit_id = p.id), '[]'::jsonb) AS options,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', v.id, 'sku', v.sku, 'options', v.options, 'prix_millimes', v.prix_millimes, 'prix_barre_millimes', v.prix_barre_millimes, 'stock', v.stock_public, 'faible', v.stock_faible, 'poids_grammes', v.poids_grammes, 'image_chemin', v.image_chemin, 'quantite_min', v.quantite_min, 'code_barres', v.code_barres, 'precommande',
                CASE
                    WHEN v.stock_public < COALESCE(v.quantite_min, 1) THEN precommande_vitrine(v.boutique_id, v.id)
                    ELSE NULL::jsonb
                END) ORDER BY v."position", v.sku) AS jsonb_agg
           FROM variantes v
          WHERE v.boutique_id = p.boutique_id AND v.produit_id = p.id AND v.actif), '[]'::jsonb) AS variantes,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('chemin', i.chemin, 'variante_id', i.variante_id, 'alt_fr', i.alt_fr, 'alt_ar', i.alt_ar) ORDER BY i."position", i.chemin) AS jsonb_agg
           FROM produit_images i
          WHERE i.boutique_id = p.boutique_id AND i.produit_id = p.id), '[]'::jsonb) AS images,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('cle', a.cle, 'label_fr', a.label_fr, 'label_ar', a.label_ar, 'unite', a.unite, 'type', a.type, 'en_carte', a.en_carte, 'valeur', p.caracteristiques ->> a.cle) ORDER BY a."position", a.label_fr) AS jsonb_agg
           FROM attributs a
          WHERE a.boutique_id = p.boutique_id AND p.caracteristiques ? a.cle), '[]'::jsonb) AS caracteristiques,
    note_produit(boutique_id, id) AS note,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('quantite', q.quantite, 'prix_millimes', q.prix_millimes) ORDER BY q.quantite) AS jsonb_agg
           FROM prix_quantite q
          WHERE q.boutique_id = p.boutique_id AND q.produit_id = p.id), '[]'::jsonb) AS paliers
   FROM produits p
  WHERE publie;

CREATE OR REPLACE FUNCTION public.liste_produits(p_boutique_id uuid, p_filtres jsonb DEFAULT '{}'::jsonb, p_tri text DEFAULT 'nouveautes'::text, p_page integer DEFAULT 1, p_par_page integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_options  jsonb   := coalesce(p_filtres -> 'options', '{}'::jsonb);
  v_en_stock boolean := coalesce((p_filtres ->> 'en_stock')::boolean, false);
  v_min      bigint  := (p_filtres ->> 'prix_min')::bigint;
  v_max      bigint  := (p_filtres ->> 'prix_max')::bigint;
  v_rayon    text    := nullif(btrim(p_filtres ->> 'rayon'), '');
  v_q        text    := nullif(left(btrim(coalesce(p_filtres ->> 'q', '')), 80), '');
  v_tri      text    := case when p_tri in ('nouveautes', 'selection', 'prix-asc', 'prix-desc', 'nom', 'pertinence')
                             then p_tri else 'nouveautes' end;
  v_par_page integer := least(greatest(coalesce(p_par_page, 24), 1), 100);
  v_page     integer := greatest(coalesce(p_page, 1), 1);
  v_motif    text;
  v_qa       text;
  v_motif_a  text;
  v_resultat jsonb;
  -- La marque, filtre de la vitrine dès que la boutique en vend deux (et n'a pas sa propre caractéristique « marque »).
  v_marques  boolean;
begin
  select count(distinct p.marque) >= 2
         and not exists (select 1 from public.attributs a where a.boutique_id = p_boutique_id and a.cle = 'marque')
    into v_marques
    from public.produits p where p.boutique_id = p_boutique_id and p.publie and nullif(btrim(p.marque), '') is not null;
  if jsonb_typeof(v_options) <> 'object' then
    raise exception 'filtres.options : un objet {"axe": ["valeur", …]} est attendu'
      using errcode = 'invalid_parameter_value';
  end if;
  -- Une valeur seule vaut une liste d'une valeur.
  select coalesce(jsonb_object_agg(e.key, case jsonb_typeof(e.value) when 'array' then e.value
                                                                      else jsonb_build_array(e.value) end), '{}'::jsonb)
    into v_options
    from jsonb_each(v_options) e;
  -- Les jokers de LIKE saisis par le visiteur sont pris au pied de la lettre.
  v_motif := case when v_q is null then null
                  else '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  -- Sans accents, des deux côtés : « serum » trouve le sérum, « tete
  -- fraisee » la vis à tête fraisée (au téléphone, on tape sans accents).
  v_qa := public.sans_accents(v_q);
  v_motif_a := case when v_qa is null then null
                    else '%' || replace(replace(replace(v_qa, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;

  with recursive
  rayon as (
    select c.id from public.categories c
     where c.boutique_id = p_boutique_id and c.slug = v_rayon and c.actif
    union
    select c.id from public.categories c join rayon r on c.parent_id = r.id
     where c.boutique_id = p_boutique_id and c.actif
  ),
  filtrables as (
    select a.cle, a.label_fr, a.label_ar, a.unite, a.type, a.position
      from public.attributs a
     where a.boutique_id = p_boutique_id and a.filtrable
  ),
  produits_q as (
    select p.id, p.categorie_id, p.created_at, p.position, p.mis_en_avant,
           lower(coalesce(p.nom_fr, p.nom_ar)) as nom,
           coalesce((select jsonb_object_agg(f.cle, p.caracteristiques -> f.cle)
                       from filtrables f where p.caracteristiques ? f.cle), '{}'::jsonb)
           || case when v_marques and nullif(btrim(p.marque), '') is not null
                   then jsonb_build_object('marque', btrim(p.marque)) else '{}'::jsonb end as herite,
           case when v_q is null then 0::real
                -- Chaque mot cherché présent tel quel dans le nom compte d'abord : « meuleuse 230 »
                -- range les meuleuses de 230 avant celles de 125 (la ressemblance ne les séparait pas).
                else (select count(*) filter (where public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, ''))
                                                ~* ('(^|[^[:alnum:]])' || regexp_replace(m.mot, '([^[:alnum:]])', '\\\1', 'g') || '($|[^[:alnum:]])'))::real
                        / greatest(count(*), 1)
                        from regexp_split_to_table(v_qa, '\s+') m(mot) where m.mot <> '') * 1.5
                     + greatest(
                       extensions.similarity(public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '')), v_qa),
                       extensions.word_similarity(v_qa, public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, ''))) * 0.9,
                       case when exists (select 1 from public.variantes v
                                          where v.boutique_id = p.boutique_id and v.produit_id = p.id
                                            and v.actif and v.sku ilike v_motif) then 1 else 0 end)
           end as pertinence
      from public.produits p
     where p.boutique_id = p_boutique_id and p.publie
       and (v_q is null
            or public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '') || ' ' || coalesce(p.marque, '')) ilike v_motif_a
            or public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, '')) operator(extensions.%) v_qa
            -- Une faute de frappe dans un mot (« percuseuse ») : le mot le plus proche du nom.
            or v_qa operator(extensions.<%) public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.nom_ar, ''))
            or to_tsvector('french', public.sans_accents(coalesce(p.nom_fr, '') || ' ' || coalesce(p.marque, '') || ' ' || coalesce(p.description_fr, '')))
               @@ websearch_to_tsquery('french', v_qa)
            or exists (select 1 from jsonb_each_text(p.caracteristiques) c where public.sans_accents(c.value) ilike v_motif_a)
            -- La valeur d'une déclinaison : « terracotta » trouve la robe terracotta (et « terracota » aussi).
            or exists (select 1 from public.variantes v cross join lateral jsonb_each_text(v.options) o
                        where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
                          and (public.sans_accents(o.value) ilike v_motif_a
                               or v_qa operator(extensions.<%) public.sans_accents(o.value)))
            or exists (select 1 from public.variantes v
                        where v.boutique_id = p.boutique_id and v.produit_id = p.id
                          and v.actif and v.sku ilike v_motif))
  ),
  dans_rayon as (
    select * from produits_q where v_rayon is null or categorie_id in (select id from rayon)
  ),
  -- Un axe de variante qui porte le nom d'une caractéristique filtrable
  -- (la contenance d'un parfum en 50 et 100 ml, celle d'une crème en
  -- caractéristique) : sa valeur est lue comme la caractéristique — « 50 ml »
  -- devient « 50 » —, pour une seule liste de valeurs, et un seul filtre.
  variantes_q as (
    select v.produit_id,
           pq.herite || coalesce((
             select jsonb_object_agg(o.key, case when f.type = 'nombre' and n.v ~ '^-?[0-9]{1,9}(\.[0-9]{1,4})?$'
                                                 then n.v else o.value end)
               from jsonb_each_text(v.options) o
               left join filtrables f on f.cle = o.key
              cross join lateral (
                select replace(replace(btrim(regexp_replace(regexp_replace(btrim(o.value), '\s+', ' ', 'g'),
                         '\s*' || regexp_replace(coalesce(f.unite, ''), '([^[:alnum:]])', '\\\1', 'g') || '$', '', 'i')),
                         ' ', ''), ',', '.') as v) n), '{}'::jsonb) as options,
           v.prix_millimes, v.position,
           (not v_en_stock or v.stock_public > 0)
           and (v_min is null or v.prix_millimes >= v_min)
           and (v_max is null or v.prix_millimes <= v_max) as ok_base
      from public.variantes v
      join produits_q pq on pq.id = v.produit_id
     where v.boutique_id = p_boutique_id and v.actif
  ),
  -- Produits retenus par les critères de variante, rayon non compris (il
  -- sert à la facette des rayons).
  retenus_tous as (
    select distinct vq.produit_id
      from variantes_q vq
     where vq.ok_base
       and not exists (select 1 from jsonb_each(v_options) f
                        where not coalesce(f.value ? (vq.options ->> f.key), false))
  ),
  retenus as (
    select d.* from dans_rayon d where d.id in (select produit_id from retenus_tous)
  ),
  ordonnes as (
    select r.id,
           row_number() over (order by
             case when v_tri = 'selection'  then r.mis_en_avant end desc nulls last,
             case when v_tri = 'prix-asc'   then pp.prix end asc  nulls last,
             case when v_tri = 'prix-desc'  then pp.prix end desc nulls last,
             case when v_tri = 'nom'        then r.nom end asc,
             case when v_tri = 'pertinence' then r.pertinence end desc,
             case when v_tri in ('nouveautes', 'selection', 'pertinence') then r.created_at end desc,
             r.position, r.id) as n
      from retenus r
      left join (select produit_id, min(prix_millimes) as prix from variantes_q group by produit_id) pp
        on pp.produit_id = r.id
  ),
  page as (
    select id, n from ordonnes
     where n > (v_page - 1) * v_par_page and n <= v_page * v_par_page
  ),
  valeurs as (
    select o.key as cle, o.value as valeur, min(vq.position) as rang
      from variantes_q vq
      join dans_rayon d on d.id = vq.produit_id
     cross join lateral jsonb_each_text(vq.options) o
     group by o.key, o.value
  ),
  comptes as (
    select o.key as cle, o.value as valeur, count(distinct vq.produit_id) as compte
      from variantes_q vq
      join dans_rayon d on d.id = vq.produit_id
     cross join lateral jsonb_each_text(vq.options) o
     where vq.ok_base
       and not exists (select 1 from jsonb_each(v_options) f
                        where f.key <> o.key and not coalesce(f.value ? (vq.options ->> f.key), false))
     group by o.key, o.value
  ),
  facette_rayons as (
    select c.slug, c.nom_fr, c.nom_ar, min(c.position) as position, count(*) as compte
      from produits_q p
      join retenus_tous rt on rt.produit_id = p.id
      join public.categories c on c.boutique_id = p_boutique_id and c.id = p.categorie_id and c.actif
     group by c.slug, c.nom_fr, c.nom_ar
  ),
  -- Les axes présents dans le rayon : les caractéristiques filtrables (dans
  -- l'ordre de la boutique), puis ceux des variantes (dans l'ordre des
  -- fiches). Un nom porté par les deux n'apparaît qu'une fois, en
  -- caractéristique.
  axes as (
    select distinct on (x.cle) x.*
      from (select o.cle, min(o.label_fr) as label_fr, min(o.label_ar) as label_ar,
                   null::text as unite, null::text as type, 1 as groupe, min(o.position)::integer as position
              from public.produit_options o
             where o.boutique_id = p_boutique_id and o.produit_id in (select id from dans_rayon)
             group by o.cle
            union all
            select f.cle, f.label_fr, f.label_ar, f.unite, f.type, 0, f.position
              from filtrables f
             where exists (select 1 from dans_rayon d where d.herite ? f.cle)
            union all
            -- La marque, en tête des filtres, quand le rayon en a au moins deux.
            select 'marque', 'Marque', 'العلامة التجارية', null, 'texte', 0, -1
             where v_marques and (select count(distinct d.herite ->> 'marque') from dans_rayon d) >= 2) x
     order by x.cle, x.groupe
  )
  select jsonb_build_object(
    'total', (select count(*) from retenus),
    'page', v_page,
    'par_page', v_par_page,
    'produits', coalesce((
      select jsonb_agg(to_jsonb(vp) - 'boutique_id' order by pg.n)
        from page pg
        join public.vitrine_produits vp on vp.boutique_id = p_boutique_id and vp.id = pg.id), '[]'::jsonb),
    'facettes', jsonb_build_object(
      'axes', coalesce((
        select jsonb_agg(jsonb_build_object('cle', a.cle, 'label_fr', a.label_fr, 'label_ar', a.label_ar,
                                            'unite', a.unite, 'type', a.type)
                         order by a.groupe, a.position, a.cle)
          from axes a), '[]'::jsonb),
      'options', coalesce((
        select jsonb_object_agg(x.cle, x.valeurs)
          from (select v.cle,
                       jsonb_agg(jsonb_build_object('valeur', v.valeur, 'compte', coalesce(c.compte, 0))
                                 order by case when a.type = 'nombre' and v.valeur ~ '^-?[0-9]{1,9}(\.[0-9]{1,4})?$'
                                               then v.valeur::numeric end nulls last,
                                          v.rang, v.valeur) as valeurs
                  from valeurs v
                  left join comptes c using (cle, valeur)
                  left join axes a on a.cle = v.cle
                 group by v.cle) x), '{}'::jsonb),
      'rayons', coalesce((
        select jsonb_agg(jsonb_build_object('slug', slug, 'nom_fr', nom_fr, 'nom_ar', nom_ar, 'compte', compte)
                         order by position, slug)
          from facette_rayons), '[]'::jsonb),
      'prix', (select case when count(*) = 0 then null
                           else jsonb_build_object('min', min(vq.prix_millimes), 'max', max(vq.prix_millimes)) end
                 from variantes_q vq where vq.produit_id in (select id from dans_rayon))
    )
  ) into v_resultat;

  return v_resultat;
end;
$function$;

CREATE OR REPLACE FUNCTION public.vitrine_lots(p_boutique_id uuid, p_slugs text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with lots as (
    select l.id, l.nom, l.accroche, l.prix_millimes, l.position, l.created_at
      from public.lots l
      join public.lot_produits lp on lp.boutique_id = l.boutique_id and lp.lot_id = l.id
      join public.produits p on p.boutique_id = lp.boutique_id and p.id = lp.produit_id
     where l.boutique_id = p_boutique_id and l.actif
       and private.promotions_actif(p_boutique_id)
       and exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active')
     group by l.id
    having count(*) between 2 and 4
       and bool_and(p.publie and exists (select 1 from public.variantes v
                                          where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif))
       and bool_or(p.slug = any(coalesce(p_slugs[1:50], '{}')))
  ), pieces as (
    select lp.lot_id, lp.position, p.slug,
           jsonb_build_object(
             'id', p.id,
             'slug', p.slug,
             'nom', coalesce(p.nom_fr, p.nom_ar),
             'image', (select i.chemin from public.produit_images i
                        where i.boutique_id = p.boutique_id and i.produit_id = p.id
                        order by (i.variante_id is null) desc, i.position, i.created_at limit 1),
             'prix_min_millimes', (select min(v.prix_millimes) from public.variantes v
                                    where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif),
             'variantes', (select jsonb_agg(jsonb_build_object(
                                    'id', v.id, 'sku', v.sku, 'prix_millimes', v.prix_millimes,
                                    'stock', v.stock_public, 'quantite_min', v.quantite_min, 'image', v.image_chemin,
                                    'libelle', (select string_agg(v.options ->> o.cle, ' · ' order by o.position, o.cle)
                                                  from public.produit_options o
                                                 where o.boutique_id = v.boutique_id and o.produit_id = v.produit_id
                                                   and v.options ? o.cle))
                                  order by v.position, v.sku)
                             from public.variantes v
                            where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif)) as piece
      from public.lot_produits lp
      join public.produits p on p.boutique_id = lp.boutique_id and p.id = lp.produit_id
     where lp.boutique_id = p_boutique_id and lp.lot_id in (select id from lots)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'nom', l.nom, 'accroche', l.accroche, 'prix_millimes', l.prix_millimes,
           'valeur_millimes', (select sum((x.piece ->> 'prix_min_millimes')::bigint) from pieces x where x.lot_id = l.id),
           'produits', (select jsonb_agg(x.piece order by x.position, x.slug) from pieces x where x.lot_id = l.id))
         order by l.position, l.created_at, l.id), '[]'::jsonb)
    from lots l
$function$;

CREATE OR REPLACE FUNCTION public.panier_a_reprendre(p_boutique_id uuid, p_panier_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('lignes', coalesce((
           select jsonb_agg(jsonb_build_object(
                    'variante_id', va.id, 'produit_slug', pr.slug, 'sku', va.sku,
                    'produit', coalesce(pr.nom_fr, pr.nom_ar),
                    'libelle', private.libelle_variante(p.boutique_id, pr.id, va.options),
                    'quantite', (l ->> 'quantite')::integer,
                    'prix_millimes', va.prix_millimes,
                    'stock', va.stock_public,
                    'quantite_min', greatest(coalesce(va.quantite_min, 1), 1),
                    'disponible', va.actif and va.stock >= greatest(coalesce(va.quantite_min, 1), 1),
                    'image', coalesce(va.image_chemin,
                               (select i.chemin from public.produit_images i
                                 where i.boutique_id = va.boutique_id and i.produit_id = pr.id
                                 order by (i.variante_id is not distinct from va.id) desc, i.position, i.created_at limit 1)))
                  order by n)
             from jsonb_array_elements(p.lignes) with ordinality as e(l, n)
             join public.variantes va on va.boutique_id = p.boutique_id and va.id = (l ->> 'variante_id')::uuid
             join public.produits pr on pr.boutique_id = va.boutique_id and pr.id = va.produit_id and pr.publie), '[]'::jsonb))
    from public.paniers_suivis p
    join plateforme.boutiques b on b.id = p.boutique_id and b.statut = 'active'
   where p.boutique_id = p_boutique_id and p.id = p_panier_id
$function$;

-- Le visiteur et le client : toutes les colonnes, sauf le vrai stock et le seuil.
revoke select on public.variantes from anon, authenticated;
grant select (id, boutique_id, produit_id, sku, options, prix_millimes, prix_barre_millimes, poids_grammes,
              image_chemin, actif, position, created_at, updated_at, quantite_min, code_barres, stock_public, stock_faible)
  on public.variantes to anon, authenticated;
