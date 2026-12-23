-- =====================================================================
-- SkanEcom · Migration : LES AVIS DE L'ACCUEIL PARLENT DE PLUSIEURS ARTICLES
-- =====================================================================
-- L'accueil montrait les derniers avis reçus : quand un article se vend
-- bien, trois fois le même sac côte à côte (alpha, clients, Maison Selma).
-- D'abord le dernier avis de chaque article, puis l'avant-dernier : autant
-- d'avis, plus d'articles. Toujours les mêmes avis (publiés, quatre étoiles
-- et plus, avec un texte), le total et la moyenne ne changent pas.
-- =====================================================================

create or replace function public.avis_accueil(p_boutique_id uuid, p_limite integer default 6)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.avis_actif(p_boutique_id)
                   and exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    jsonb_build_object(
      'total',   (select count(*) from public.avis a join public.produits p on p.boutique_id = a.boutique_id and p.id = a.produit_id
                   where a.boutique_id = p_boutique_id and a.statut = 'publie' and p.publie),
      'moyenne', (select round(avg(a.note), 1) from public.avis a join public.produits p on p.boutique_id = a.boutique_id and p.id = a.produit_id
                   where a.boutique_id = p_boutique_id and a.statut = 'publie' and p.publie),
      'avis', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', x.id, 'note', x.note, 'texte', x.texte, 'auteur', x.auteur, 'variante_libelle', x.variante_libelle,
                 'cree_le', x.created_at,
                 'produit', jsonb_build_object('slug', x.slug, 'nom_fr', x.nom_fr, 'nom_ar', x.nom_ar,
                                               'image', (select i.chemin from public.produit_images i
                                                          where i.boutique_id = x.boutique_id and i.produit_id = x.produit_id
                                                          order by i.position, i.chemin limit 1)))
               order by x.rang, x.created_at desc, x.id)
          from (select r.*
                  from (select a.*, p.slug, p.nom_fr, p.nom_ar,
                               row_number() over (partition by a.produit_id order by a.created_at desc, a.id) as rang
                          from public.avis a
                          join public.produits p on p.boutique_id = a.boutique_id and p.id = a.produit_id
                         where a.boutique_id = p_boutique_id and a.statut = 'publie' and p.publie
                           and a.note >= 4 and a.texte is not null) r
                 order by r.rang, r.created_at desc, r.id
                 limit least(greatest(coalesce(p_limite, 6), 1), 12)) x), '[]'::jsonb))
  end
$$;
