-- =====================================================================
-- SkanEcom — LES RÉGLAGES DANS LEURS DEUX ÉTATS (07/12/2026)
-- =====================================================================
--
-- La matrice des réglages essaie désormais chaque réglage de comportement
-- allumé ET éteint (application/essais/couverture-reglages.mjs, colonne
-- « deux états » ; supabase/tests/220_reglages_deux_etats.sql). Un état ne
-- faisait pas ce qu'il dit :
--
-- vitrine.prix_masques, allumé sur une boutique en ligne. Le réglage ne vaut
-- QUE pour un site vitrine (l'écran : « Sur un site vitrine seulement » ; la
-- vitrine : lib/boutique.ts, prixMasques = site_vitrine ET prix_masques ;
-- le commentaire de …_referencement : « vide … sur un site vitrine aux prix
-- masqués »). Mais public.vitrine_flux le lisait seul : une boutique revenue
-- du site vitrine à la vente en ligne, l'interrupteur resté allumé (l'écran
-- le garde « pour votre retour »), montrait ses prix et vendait, annonçait
-- son flux Google (lib/seo.ts, fluxOuvert)… et le servait VIDE. Merchant
-- Center ne voyait plus aucun produit, sans que rien ne le dise.
--
-- Désormais le flux est vide sur un site vitrine aux prix masqués, et sur
-- lui seul — la même règle que la vitrine.
-- =====================================================================

create or replace function public.vitrine_flux(p_boutique_id uuid, p_limite integer default 1000, p_decalage integer default 0)
returns table (slug text, nom text, description text, marque text, rayon text, maj timestamptz, images jsonb, variantes jsonb, options jsonb, caracteristiques jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select p.slug, coalesce(p.nom_fr, p.nom_ar), p.description_fr, p.marque,
         private.chemin_rayon(p.boutique_id, p.categorie_id),
         greatest(p.updated_at, p.created_at),
         coalesce((select jsonb_agg(i.chemin order by i.position, i.chemin)
                     from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id), '[]'::jsonb),
         (select jsonb_agg(jsonb_build_object(
                   'id', v.id, 'sku', v.sku, 'code_barres', v.code_barres, 'options', v.options,
                   'prix_millimes', v.prix_millimes, 'prix_barre_millimes', v.prix_barre_millimes,
                   'en_stock', v.stock >= greatest(coalesce(v.quantite_min, 1), 1),
                   'poids_grammes', v.poids_grammes, 'image_chemin', v.image_chemin) order by v.position, v.sku)
            from public.variantes v
           where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0),
         coalesce((select jsonb_object_agg(o.cle, o.label_fr)
                     from public.produit_options o where o.boutique_id = p.boutique_id and o.produit_id = p.id), '{}'::jsonb),
         -- La fiche technique (« Matière » → « Lin ») : la matière, la couleur, le motif d'un produit sans déclinaison.
         coalesce((select jsonb_object_agg(a.label_fr, p.caracteristiques ->> a.cle)
                     from public.attributs a
                    where a.boutique_id = p.boutique_id and p.caracteristiques ? a.cle
                      and nullif(btrim(p.caracteristiques ->> a.cle), '') is not null), '{}'::jsonb)
    from public.produits p
   where p.boutique_id = p_boutique_id and p.publie
     and p.boutique_id in (select private.boutiques_visibles())
     and coalesce((private.reglage(p_boutique_id, 'seo.flux_google'))::text::boolean, false)
     -- Les prix masqués n'existent qu'en site vitrine (lib/boutique.ts, prixMasques).
     and not (coalesce((private.reglage(p_boutique_id, 'vitrine.site_vitrine'))::text::boolean, false)
              and coalesce((private.reglage(p_boutique_id, 'vitrine.prix_masques'))::text::boolean, false))
     and exists (select 1 from public.variantes v
                  where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0)
   order by p.position, p.slug
   limit least(greatest(coalesce(p_limite, 1000), 1), 1000)
  offset greatest(coalesce(p_decalage, 0), 0);
$$;

comment on function public.vitrine_flux(uuid, integer, integer) is
  'Le flux produits (Google Merchant Center) : vide tant que seo.flux_google est coupé, sur un site vitrine aux prix masqués (vitrine.site_vitrine ET vitrine.prix_masques — les prix masqués n''existent qu''en site vitrine), et pour une boutique que le public ne voit pas.';
