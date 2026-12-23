-- ============================================================================
-- LE CATALOGUE COMPLET, EN TABLEUR
--
-- Vécu le 23/12 : le patron télécharge son catalogue (Réglages → Données) pour
-- le corriger dans Excel. Ni code-barres, ni prix d'achat, ni prix pro, ni TVA,
-- ni stock par lieu, ni description : de quoi ni repartir avec ses fiches, ni
-- refaire un import corrigé.
--
-- Désormais : une ligne par référence, toutes ses colonnes, et l'import les
-- relit (…_import_commercant.sql). Un fichier exporté puis redonné tel quel ne
-- change rien ; une cellule corrigée ne change qu'elle.
--   · le stock est ce qui reste à vendre (« Stock à vendre »), lieu par lieu
--     quand la boutique en a plusieurs : l'import sait alors ne pas y retirer
--     une seconde fois les pièces promises ;
--   · le prix d'achat et le prix pro ne sortent que pour le propriétaire et
--     l'administrateur, comme tout export ;
--   · les photos sortent en chemins : l'application en fait des adresses.
-- ============================================================================
create function public.gestion_export_catalogue(p_boutique_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set statement_timeout = '60s'
as $$
declare
  v_lieux boolean;
  v_r     jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  v_lieux := coalesce((private.reglage(p_boutique_id, 'stock.lieux') #>> '{}')::boolean, false);

  with recursive chemins as (
    select c.id, coalesce(c.nom_fr, c.nom_ar) as chemin, 1 as niveau from public.categories c where c.boutique_id = p_boutique_id and c.parent_id is null
    union all
    select c.id, k.chemin || ' > ' || coalesce(c.nom_fr, c.nom_ar), k.niveau + 1
      from public.categories c join chemins k on c.parent_id = k.id where c.boutique_id = p_boutique_id and k.niveau < 5
  ),
  photos as (
    select i.produit_id, jsonb_agg(i.chemin order by i.position, i.created_at) as chemins
      from public.produit_images i where i.boutique_id = p_boutique_id group by i.produit_id
  ),
  lieux as (
    select s.variante_id, jsonb_object_agg(s.lieu_id, s.quantite) as stock
      from public.stock_lieux s where v_lieux and s.boutique_id = p_boutique_id group by s.variante_id
  )
  select jsonb_build_object(
    'lieux', case when v_lieux then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.nom) order by x.position), '[]'::jsonb)
                                       from public.lieux_stock x where x.boutique_id = p_boutique_id) else '[]'::jsonb end,
    -- Une déclinaison porte le nom que le plus d'articles lui donnent.
    'axes', (select coalesce(jsonb_agg(jsonb_build_object('cle', o.cle, 'label', o.label) order by o.n desc, o.cle), '[]'::jsonb)
               from (select o.cle, mode() within group (order by coalesce(o.label_fr, o.label_ar)) as label, count(*) as n
                       from public.produit_options o where o.boutique_id = p_boutique_id group by o.cle) o),
    'attributs', (select coalesce(jsonb_agg(jsonb_build_object('cle', a.cle, 'label', a.label_fr, 'unite', a.unite) order by a.position, a.label_fr), '[]'::jsonb)
                    from public.attributs a where a.boutique_id = p_boutique_id
                     and exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.caracteristiques ? a.cle)),
    'pros', exists (select 1 from public.prix_pro pp where pp.boutique_id = p_boutique_id),
    'achats', private.achats_actif(p_boutique_id) or exists (select 1 from public.couts_variantes c where c.boutique_id = p_boutique_id),
    'lignes', (select coalesce(jsonb_agg(jsonb_build_object(
                 'reference', v.sku, 'produit', coalesce(p.nom_fr, p.nom_ar), 'rayon', k.chemin, 'marque', p.marque,
                 'en_vitrine', p.publie, 'en_vente', v.actif,
                 'prix', v.prix_millimes, 'prix_barre', v.prix_barre_millimes, 'prix_pro', pp.prix_millimes, 'prix_achat', c.prix_achat_millimes, 'tva', p.tva,
                 'stock', v.stock, 'lieux', coalesce(l.stock, '{}'::jsonb), 'alerte_sous', v.seuil_alerte_stock,
                 'code_barres', v.code_barres, 'poids_grammes', v.poids_grammes, 'options', v.options, 'caracteristiques', p.caracteristiques,
                 'description', coalesce(p.description_fr, p.description_ar), 'photos', coalesce(f.chemins, '[]'::jsonb), 'adresse', p.slug)
               order by coalesce(p.nom_fr, p.nom_ar), p.id, v.position, v.sku), '[]'::jsonb)
                 from public.variantes v
                 join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
                 left join chemins k on k.id = p.categorie_id
                 left join photos f on f.produit_id = p.id
                 left join lieux l on l.variante_id = v.id
                 left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
                 left join public.couts_variantes c on c.boutique_id = v.boutique_id and c.variante_id = v.id
                where v.boutique_id = p_boutique_id))
    into v_r;

  perform private.console_trace(auth.uid(), p_boutique_id, 'export.catalogue', null, null, jsonb_build_object('lignes', jsonb_array_length(v_r -> 'lignes')));
  return v_r;
end;
$$;
revoke execute on function public.gestion_export_catalogue(uuid) from public, anon;
grant execute on function public.gestion_export_catalogue(uuid) to authenticated;
comment on function public.gestion_export_catalogue(uuid) is
  'Tout le catalogue, une ligne par référence, relisible par l''import. Propriétaire et administrateur : les prix d''achat y sont.';
