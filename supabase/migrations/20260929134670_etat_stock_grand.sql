-- =====================================================================
-- L'ÉTAT DU STOCK D'UN GRAND CATALOGUE — mesuré le 23/12 sur 3 000
-- articles : 1,6 s, parce que les déclinaisons étaient relues en entier six
-- fois par article. Elles s'additionnent maintenant en un seul passage ; ce
-- que l'écran montre ne change pas.
-- =====================================================================
create or replace function public.gestion_etat_stock(p_boutique_id uuid, p_recherche text DEFAULT NULL::text, p_rayon uuid DEFAULT NULL::uuid, p_filtre text DEFAULT 'tout'::text, p_limite integer DEFAULT 40, p_decalage integer DEFAULT 0)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_recherche, '')), '');
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('catalogue'));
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
    -- Les déclinaisons d'un produit, additionnées en un seul passage (3 000 articles : 1,6 s avant).
    sommes as (
      select v.produit_id, sum(v.stock)::int as stock, sum(v.reserve)::int as reserve, sum(v.attendu)::int as attendu,
             sum(v.stock::bigint * v.prix_millimes)::bigint as valeur,
             bool_or(v.actif and v.stock = 0) as rupture,
             bool_or(v.actif and v.stock > 0 and v.stock <= v.seuil) as bas,
             bool_or(v.reserve > 0) as promis,
             bool_or(v.stock > 0) as du_stock,
             bool_or(v.stock > 0 and not v.actif) as du_stock_coupe
        from v group by v.produit_id
    ),
    -- Un produit passe le filtre si l'une de ses déclinaisons le passe.
    retenus as (
      select p.*, s.stock, s.reserve, s.attendu, s.valeur
        from p join sommes s on s.produit_id = p.id
       where case coalesce(p_filtre, 'tout')
               when 'rupture'    then s.rupture
               when 'bas'        then s.bas
               when 'promis'     then s.promis
               when 'hors_vente' then s.du_stock_coupe or (s.du_stock and not p.publie)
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
                                 'stock', v.stock, 'reserve', v.reserve, 'attendu', v.attendu, 'seuil', v.seuil, 'actif', v.actif,
                                 -- { lieu: quantité } quand la boutique range son stock en plusieurs lieux.
                                 'lieux', coalesce((select jsonb_object_agg(s.lieu_id, s.quantite) from public.stock_lieux s
                                                     where s.boutique_id = p_boutique_id and s.variante_id = v.id and s.quantite > 0), '{}'::jsonb))
                               order by v.position, v.sku)
                                 from v where v.produit_id = f.id))
               order by f.nom collate pg_catalog."fr-x-icu", f.id)
          from (select * from retenus order by nom collate pg_catalog."fr-x-icu", id
                 limit greatest(1, least(coalesce(p_limite, 40), 200)) offset greatest(0, coalesce(p_decalage, 0))) f), '[]'::jsonb)
    )
  );
end;
$$;
