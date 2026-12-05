-- =====================================================================
-- SkanEcom · le stock public : « assez », c'est assez pour commander
-- (relecture du 05/12, avant le premier commerçant)
-- =====================================================================
-- Depuis …_stock_public, la vitrine recevait 50 pour une déclinaison au-dessus
-- de son seuil d'alerte (le vrai stock reste caché). Mais la vitrine prenait ce
-- 50 pour le stock : la quantité de la fiche s'arrêtait à 50, et une
-- déclinaison vendue par 100 au moins (quantite_min) devenait invendable — ou
-- proposée en précommande alors qu'elle est en stock.
-- La vitrine reçoit désormais 999 (le plafond d'une ligne de panier) pour
-- « assez » : rien de plus n'est dit du vrai stock, et la commande, elle,
-- compte toujours sur le vrai stock (passer_commande dit ce qui reste).
-- Le stock bas reste exact (« Plus que 2 »).
-- =====================================================================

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
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', v.id, 'sku', v.sku, 'options', v.options, 'prix_millimes', v.prix_millimes, 'prix_barre_millimes', v.prix_barre_millimes, 'stock', (case when v.stock_public >= 50 and not v.stock_faible then 999 else v.stock_public end), 'faible', v.stock_faible, 'poids_grammes', v.poids_grammes, 'image_chemin', v.image_chemin, 'quantite_min', v.quantite_min, 'code_barres', v.code_barres, 'precommande',
                CASE
                    WHEN (case when v.stock_public >= 50 and not v.stock_faible then 999 else v.stock_public end) < COALESCE(v.quantite_min, 1) THEN precommande_vitrine(v.boutique_id, v.id)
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
                                    'stock', (case when v.stock_public >= 50 and not v.stock_faible then 999 else v.stock_public end), 'quantite_min', v.quantite_min, 'image', v.image_chemin,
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
                    'stock', (case when va.stock_public >= 50 and not va.stock_faible then 999 else va.stock_public end),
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
