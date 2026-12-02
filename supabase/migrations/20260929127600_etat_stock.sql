-- =====================================================================
-- SkanEcom — L'ÉTAT DU STOCK (revue du module stock, 02/12/2026)
-- =====================================================================
--
-- La page Stock disait ce qu'il faut commander et ce qui dort, pas ce qu'on
-- A. Pour connaître le stock d'un article il fallait ouvrir sa fiche.
--
-- public.gestion_etat_stock rend le stock article par article, chaque
-- déclinaison avec :
--   · à vendre   : variantes.stock ;
--   · promis     : les pièces des commandes pas encore parties (stock_reserve) ;
--   · sur l'étagère = à vendre + promis ;
--   · attendu    : ce qu'un arrivage annoncé apporte.
-- On cherche par nom, marque, référence ou code-barres ; on filtre par rayon
-- et par état (ruptures, stock bas, pièces promises, hors vente).
-- Les totaux portent sur TOUT ce que le filtre retient, pas sur la page.

create function public.gestion_etat_stock(
  p_boutique_id uuid,
  p_recherche   text default null,
  p_rayon       uuid default null,
  p_filtre      text default 'tout',
  p_limite      integer default 40,
  p_decalage    integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_recherche, '')), '');
begin
  perform private.catalogue_exige(p_boutique_id);
  if coalesce(p_filtre, 'tout') not in ('tout', 'rupture', 'bas', 'promis', 'hors_vente') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;
  return (
    with recursive r as (
      select c.id from public.categories c where c.boutique_id = p_boutique_id and c.id = p_rayon
      union
      select c.id from public.categories c join r on c.parent_id = r.id where c.boutique_id = p_boutique_id
    ),
    res as (select * from private.stock_reserve(p_boutique_id)),
    attendu as (
      select al.variante_id, sum(al.quantite)::int as n
        from public.arrivage_lignes al
        join public.arrivages a on a.boutique_id = al.boutique_id and a.id = al.arrivage_id
       where al.boutique_id = p_boutique_id and a.statut = 'attendu'
       group by al.variante_id
    ),
    v as (
      select v.id, v.produit_id, v.sku, v.code_barres, v.stock, v.seuil_alerte_stock as seuil, v.prix_millimes, v.actif, v.position,
             private.libelle_variante(v.boutique_id, v.produit_id, v.options) as libelle,
             coalesce(res.reserve, 0) as reserve, coalesce(attendu.n, 0) as attendu
        from public.variantes v
        left join res on res.variante_id = v.id
        left join attendu on attendu.variante_id = v.id
       where v.boutique_id = p_boutique_id
    ),
    p as (
      select pr.id, coalesce(pr.nom_fr, pr.nom_ar) as nom, pr.marque, pr.publie, pr.categorie_id,
             (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = pr.boutique_id and c.id = pr.categorie_id) as rayon,
             (select i.chemin from public.produit_images i where i.boutique_id = pr.boutique_id and i.produit_id = pr.id order by i.position limit 1) as photo
        from public.produits pr
       where pr.boutique_id = p_boutique_id
         and (p_rayon is null or pr.categorie_id in (select id from r))
         and (v_q is null
              or public.sans_accents(coalesce(pr.nom_fr, '') || ' ' || coalesce(pr.nom_ar, '') || ' ' || coalesce(pr.marque, '')) ilike '%' || public.sans_accents(v_q) || '%'
              or exists (select 1 from public.variantes x where x.boutique_id = pr.boutique_id and x.produit_id = pr.id
                          and (x.sku ilike '%' || v_q || '%' or x.code_barres = v_q)))
    ),
    -- Un produit passe le filtre si l'une de ses déclinaisons le passe.
    retenus as (
      select p.*,
             (select coalesce(sum(v.stock), 0) from v where v.produit_id = p.id)::int   as stock,
             (select coalesce(sum(v.reserve), 0) from v where v.produit_id = p.id)::int as reserve,
             (select coalesce(sum(v.attendu), 0) from v where v.produit_id = p.id)::int as attendu,
             (select coalesce(sum(v.stock::bigint * v.prix_millimes), 0) from v where v.produit_id = p.id)::bigint as valeur
        from p
       where exists (select 1 from v where v.produit_id = p.id)
         and case coalesce(p_filtre, 'tout')
               when 'rupture'    then exists (select 1 from v where v.produit_id = p.id and v.actif and v.stock = 0)
               when 'bas'        then exists (select 1 from v where v.produit_id = p.id and v.actif and v.stock > 0 and v.stock <= v.seuil)
               when 'promis'     then exists (select 1 from v where v.produit_id = p.id and v.reserve > 0)
               when 'hors_vente' then exists (select 1 from v where v.produit_id = p.id and v.stock > 0 and not (v.actif and p.publie))
               else true end
    )
    select jsonb_build_object(
      'total',   (select count(*) from retenus)::int,
      'pieces',  (select coalesce(sum(stock), 0) from retenus)::int,
      'reserve', (select coalesce(sum(reserve), 0) from retenus)::int,
      'attendu', (select coalesce(sum(attendu), 0) from retenus)::int,
      'valeur_millimes', (select coalesce(sum(valeur), 0) from retenus)::bigint,
      'produits', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'produit_id', f.id, 'nom', f.nom, 'marque', f.marque, 'rayon', f.rayon, 'photo', f.photo, 'publie', f.publie,
                 'stock', f.stock, 'reserve', f.reserve, 'attendu', f.attendu, 'valeur_millimes', f.valeur,
                 'variantes', (select jsonb_agg(jsonb_build_object(
                                 'variante_id', v.id, 'libelle', v.libelle, 'sku', v.sku, 'code_barres', v.code_barres,
                                 'stock', v.stock, 'reserve', v.reserve, 'attendu', v.attendu, 'seuil', v.seuil, 'actif', v.actif)
                               order by v.position, v.sku)
                                 from v where v.produit_id = f.id))
               order by f.nom, f.id)
          from (select * from retenus order by nom, id
                 limit greatest(1, least(coalesce(p_limite, 40), 200)) offset greatest(0, coalesce(p_decalage, 0))) f), '[]'::jsonb)
    )
  );
end;
$$;
comment on function public.gestion_etat_stock(uuid, text, uuid, text, integer, integer) is
  'L''état du stock d''une boutique (l''équipe) : article par article, chaque déclinaison avec ce qui est à vendre, promis à des commandes pas encore parties, et attendu d''un arrivage. Recherche par nom, marque, référence ou code-barres ; filtre par rayon et par état.';
revoke execute on function public.gestion_etat_stock(uuid, text, uuid, text, integer, integer) from public, anon;
grant  execute on function public.gestion_etat_stock(uuid, text, uuid, text, integer, integer) to authenticated, service_role;
