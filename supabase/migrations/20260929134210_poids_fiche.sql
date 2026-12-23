-- ============================================================================
-- LE POIDS D'UN ARTICLE SE SAISIT SUR SA FICHE
--
-- variantes.poids_grammes existe depuis le premier jour et fait le supplément
-- au poids de la livraison, mais aucun écran ne permettait de l'écrire : il
-- n'entrait que par un import fait par SkanEcom. Vécu le 23/12 : le patron
-- allume « Supplément selon le poids », les réglages lui disent « 59
-- déclinaisons sans poids », le lien mène au catalogue, où rien ne se
-- renseigne. Un sac de 25 kg partait au prix d'une ampoule.
--
--   · gestion_enregistrer_poids : une ou plusieurs déclinaisons d'un coup (la
--     fiche, la création d'un produit) ; null le retire ;
--   · le catalogue se filtre sur « sans poids » (gestion_liste_produits), où
--     mène le lien des réglages de livraison.
-- ============================================================================

create function public.gestion_enregistrer_poids(p_boutique_id uuid, p_variantes uuid[], p_grammes integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_grammes is not null and (p_grammes < 0 or p_grammes > 1000000) then
    raise exception 'Le poids va de 0 à 1 000 kg' using errcode = 'check_violation', hint = 'poids';
  end if;
  update public.variantes v set poids_grammes = p_grammes
   where v.boutique_id = p_boutique_id and v.id = any (coalesce(p_variantes, '{}'));
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  return v_n;
end;
$$;
revoke execute on function public.gestion_enregistrer_poids(uuid, uuid[], integer) from public, anon;
grant execute on function public.gestion_enregistrer_poids(uuid, uuid[], integer) to authenticated;

-- Le catalogue, avec un filtre de plus (reprise).
create or replace function public.gestion_liste_produits(p_boutique_id uuid, p_filtre text default 'tous', p_recherche text default null, p_limite integer default 60, p_decalage integer default 0, p_rayon text default null, p_marque text default null, p_tri text default 'rayon')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q      text := nullif(btrim(coalesce(p_recherche, '')), '');
  v_filtre text := coalesce(p_filtre, 'tous');
  v_rayon  text := nullif(btrim(coalesce(p_rayon, '')), '');
  v_marque text := nullif(btrim(coalesce(p_marque, '')), '');
  v_tri    text := coalesce(nullif(p_tri, ''), 'rayon');
  v_sortie jsonb;
begin
  perform private.catalogue_exige(p_boutique_id);
  if v_filtre not in ('tous', 'publies', 'brouillons', 'stock_bas', 'rupture', 'sans_poids') then
    raise exception 'Filtre inconnu : %', v_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;
  if v_tri not in ('rayon', 'nom', 'prix-asc', 'prix-desc', 'stock', 'recent') then
    raise exception 'Tri inconnu : %', v_tri using errcode = 'check_violation', hint = 'tri';
  end if;

  with recursive
  -- Le rayon choisi et ses sous-rayons.
  rayon as (
    select c.id from public.categories c where c.boutique_id = p_boutique_id and c.slug = v_rayon
    union
    select c.id from public.categories c join rayon r on c.parent_id = r.id where c.boutique_id = p_boutique_id
  ),
  -- Chaque rayon, avec son parent : l'ordre du regroupement et son intitulé.
  cats as (
    select c.id, c.slug, coalesce(c.nom_fr, c.nom_ar) as nom, c.position,
           pa.slug as parent_slug, coalesce(pa.nom_fr, pa.nom_ar) as parent_nom,
           coalesce(pa.position, c.position) as rang1, case when pa.id is null then -1 else c.position end as rang2
      from public.categories c left join public.categories pa on pa.id = c.parent_id and pa.boutique_id = c.boutique_id
     where c.boutique_id = p_boutique_id
  ),
  p as (
    select pr.*,
           coalesce(pr.nom_fr, pr.nom_ar) as nom,
           (select count(*) from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.actif) as nb_variantes,
           (select coalesce(sum(v.stock), 0) from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.actif) as stock_total,
           (select count(*) from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.actif
              and v.stock > 0 and v.stock <= v.seuil_alerte_stock) as variantes_bas,
           (select count(*) from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.actif
              and v.stock <= 0) as variantes_epuisees,
           -- (en vente : c'est leur colis qui se pèse)
           exists (select 1 from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.actif
                    and v.poids_grammes is null) as sans_poids,
           (select min(v.prix_millimes) from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.actif) as prix_min,
           (select max(v.prix_millimes) from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.actif) as prix_max
    from public.produits pr
    where pr.boutique_id = p_boutique_id
      and (v_q is null
           or public.sans_accents(coalesce(pr.nom_fr, '') || ' ' || coalesce(pr.nom_ar, '') || ' ' || coalesce(pr.marque, '')) ilike '%' || public.sans_accents(v_q) || '%'
           or exists (select 1 from public.variantes v where v.boutique_id = pr.boutique_id and v.produit_id = pr.id and v.sku ilike '%' || v_q || '%'))
  ),
  -- L'état (onglets), sans le rayon ni la marque : la base des compteurs de rayons et de marques.
  e as (
    select * from p
    where case v_filtre
            when 'publies'    then publie
            when 'brouillons' then not publie
            when 'stock_bas'  then variantes_bas > 0
            when 'rupture'    then stock_total = 0
            when 'sans_poids' then sans_poids
            else true
          end
  ),
  f as (
    select e.*, k.slug as rayon_slug, k.nom as rayon_nom, k.parent_nom, k.rang1, k.rang2
      from e left join cats k on k.id = e.categorie_id
     where (v_rayon is null or e.categorie_id in (select id from rayon))
       and (v_marque is null or lower(coalesce(e.marque, '')) = lower(v_marque))
  ),
  o as (
    select f.*, row_number() over (order by
             case when v_tri = 'rayon' then f.rang1 end asc nulls last,
             case when v_tri = 'rayon' then f.rang2 end asc nulls last,
             case when v_tri = 'prix-asc' then f.prix_min end asc nulls last,
             case when v_tri = 'prix-desc' then f.prix_min end desc nulls last,
             case when v_tri = 'stock' then f.stock_total end asc,
             case when v_tri = 'recent' then f.updated_at end desc,
             case when v_tri in ('rayon', 'stock', 'prix-asc', 'prix-desc') then f.position end asc,
             lower(f.nom), f.id) as n
      from f
  )
  select jsonb_build_object(
    'filtre', v_filtre,
    'total', (select count(*) from f),
    'compteurs', jsonb_build_object(
      'tous',       (select count(*) from p),
      'publies',    (select count(*) from p where publie),
      'brouillons', (select count(*) from p where not publie),
      'stock_bas',  (select count(*) from p where variantes_bas > 0),
      'rupture',    (select count(*) from p where stock_total = 0),
      'sans_poids', (select count(*) from p where sans_poids)),
    'tri', v_tri,
    'rayon', v_rayon,
    'marque', v_marque,
    -- Les rayons (tous, dans l'ordre de la boutique) et ce que chacun compte, sous-rayons compris.
    'rayons', coalesce((
      select jsonb_agg(jsonb_build_object('slug', k.slug, 'nom', k.nom, 'parent', k.parent_slug,
               'compte', (with recursive sous as (select k.id union select c.id from public.categories c join sous s on c.parent_id = s.id
                                                   where c.boutique_id = p_boutique_id)
                          select count(*) from e where e.categorie_id in (select id from sous)))
             order by k.rang1, k.rang2)
        from cats k), '[]'::jsonb),
    'marques', coalesce((
      select jsonb_agg(jsonb_build_object('nom', m.marque, 'compte', m.n) order by m.n desc, m.marque)
        from (select marque, count(*) as n from e where marque is not null and btrim(marque) <> '' group by marque) m), '[]'::jsonb),
    'produits', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'slug', f.slug, 'nom', f.nom, 'marque', f.marque, 'publie', f.publie, 'mis_en_avant', f.mis_en_avant,
               'categorie', f.rayon_nom, 'rayon_slug', f.rayon_slug, 'rayon_parent', f.parent_nom,
               'image', (select i.chemin from public.produit_images i where i.boutique_id = f.boutique_id and i.produit_id = f.id
                          order by i.position, i.created_at limit 1),
               'nb_variantes', f.nb_variantes, 'stock_total', f.stock_total, 'variantes_bas', f.variantes_bas,
               'variantes_epuisees', f.variantes_epuisees,
               'prix_min', f.prix_min, 'prix_max', f.prix_max, 'modifie_le', f.updated_at)
             order by f.n)
      from (select * from o order by n limit greatest(1, least(coalesce(p_limite, 60), 200)) offset greatest(0, coalesce(p_decalage, 0))) f
    ), '[]'::jsonb)
  ) into v_sortie;
  return v_sortie;
end;
$$;
