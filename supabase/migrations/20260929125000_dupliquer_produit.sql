-- ============================================================================
-- DUPLIQUER UN PRODUIT — « la même perceuse en 18 V » : on part d'une fiche
-- existante au lieu de tout ressaisir (joué le 30/11 sur DeWalt : quatre
-- écrans pour un produit voisin d'un autre).
--
-- La copie naît en brouillon, nommée « … (copie) », avec le rayon, la marque,
-- la description, les caractéristiques, les axes, les déclinaisons (prix,
-- seuil, poids, minimum) et les prix par quantité de l'original.
-- Elle ne reprend NI le stock (il se reçoit), NI le prix barré (une promotion
-- se décide), NI les photos (un fichier partagé serait effacé avec l'une des
-- deux fiches), NI les avis.
-- Chaque référence reçoit un suffixe libre : PERC-18V → PERC-18V-2.
-- ============================================================================

create or replace function public.gestion_dupliquer_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p    public.produits;
  v_id   uuid;
  v_nom  text;
  v_slug text;
  v_n    integer := 1;
  v_var  public.variantes;
  v_sku  text;
  v_k    integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_p from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;

  v_nom := left(v_p.nom_fr, 192) || ' (copie)';
  v_slug := left(v_p.slug, 70) || '-copie';
  while exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := left(v_p.slug, 70) || '-copie-' || v_n;
  end loop;

  insert into public.produits (boutique_id, slug, nom_fr, nom_ar, description_fr, description_ar, marque,
                               categorie_id, prix_min_millimes, publie, mis_en_avant, caracteristiques)
  values (p_boutique_id, v_slug, v_nom, v_p.nom_ar, v_p.description_fr, v_p.description_ar, v_p.marque,
          v_p.categorie_id, v_p.prix_min_millimes, false, false, v_p.caracteristiques)
  returning id into v_id;

  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, label_ar, position)
  select p_boutique_id, v_id, o.cle, o.label_fr, o.label_ar, o.position
  from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id;

  for v_var in select * from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id order by v.position, v.created_at loop
    v_k := 2;
    v_sku := left(v_var.sku, 57) || '-' || v_k;
    while exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.sku = v_sku) loop
      v_k := v_k + 1;
      v_sku := left(v_var.sku, 57) || '-' || v_k;
    end loop;
    insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, seuil_alerte_stock,
                                  poids_grammes, actif, position, quantite_min)
    values (p_boutique_id, v_id, v_sku, v_var.options, v_var.prix_millimes, 0, v_var.seuil_alerte_stock,
            v_var.poids_grammes, v_var.actif, v_var.position, v_var.quantite_min);
  end loop;

  insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes)
  select p_boutique_id, v_id, q.quantite, q.prix_millimes
  from public.prix_quantite q where q.boutique_id = p_boutique_id and q.produit_id = p_produit_id;

  return jsonb_build_object('id', v_id, 'slug', v_slug, 'nom', v_nom);
end;
$$;

revoke all on function public.gestion_dupliquer_produit(uuid, uuid) from public, anon;
grant execute on function public.gestion_dupliquer_produit(uuid, uuid) to authenticated;
