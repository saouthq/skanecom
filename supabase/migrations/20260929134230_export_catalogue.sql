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
--
-- Et le journal du stock dit le lieu de chaque mouvement : on le devinait dans le
-- commentaire, et un inventaire n'en disait rien.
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

-- Le journal du stock : son lieu (le reste ne change pas).
create or replace function private.gestion_export_jeux(p_boutique_id uuid, p_quoi text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lignes jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');

  case p_quoi
    when 'commandes' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'numero', c.numero, 'date', c.created_at, 'statut', c.statut, 'origine', c.origine,
               'nom', c.contact_nom, 'telephone', c.contact_telephone, 'email', c.contact_email,
               'adresse', c.livraison_ligne1, 'complement', c.livraison_ligne2, 'ville', c.livraison_ville,
               'gouvernorat', coalesce(g.nom_fr, c.livraison_gouvernorat), 'code_postal', c.livraison_code_postal,
               'zone', c.livraison_zone_nom, 'mode_livraison', c.mode_livraison,
               'sous_total', c.sous_total_millimes, 'frais_livraison', c.frais_livraison_millimes,
               'remise', c.remise_millimes, 'code_promo', c.code_promo, 'total', c.total_millimes,
               'paiement', c.mode_paiement, 'statut_paiement', c.statut_paiement,
               'transporteur', c.transporteur, 'suivi', c.numero_suivi,
               'refus_origine', c.refus_origine, 'refus_commentaire', c.refus_commentaire,
               'motif_annulation', c.motif_annulation, 'note_client', c.note_client,
               'confirmee_le', c.confirmee_at, 'expediee_le', c.expediee_at, 'livree_le', c.livree_at,
               'conditions_acceptees_le', c.conditions_acceptees ->> 'le')
             order by c.created_at), '[]'::jsonb) into v_lignes
        from public.commandes c
        left join public.gouvernorats g on g.code = c.livraison_gouvernorat
       where c.boutique_id = p_boutique_id;

    when 'articles' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'numero', c.numero, 'date', c.created_at, 'statut', c.statut,
               'produit', l.produit_nom, 'declinaison', l.variante_libelle, 'reference', l.sku,
               'quantite', l.quantite, 'prix_unitaire', l.prix_unitaire_millimes, 'total', l.total_ligne_millimes)
             order by c.created_at, l.created_at), '[]'::jsonb) into v_lignes
        from public.commande_lignes l
        join public.commandes c on c.boutique_id = l.boutique_id and c.id = l.commande_id
       where l.boutique_id = p_boutique_id;

    when 'clients' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'nom', cl.nom, 'telephone', cl.telephone, 'email', cl.email, 'compte', cl.user_id is not null,
               'commandes', cl.nb_commandes, 'refus', cl.nb_refus, 'confiance', cl.niveau_risque,
               'depuis', cl.created_at, 'note', cl.note_interne)
             order by cl.created_at), '[]'::jsonb) into v_lignes
        from public.clients cl
       where cl.boutique_id = p_boutique_id;

    when 'catalogue' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'produit', p.nom_fr, 'adresse', p.slug, 'en_vitrine', p.publie, 'marque', p.marque,
               'rayon', c.nom_fr, 'reference', v.sku, 'declinaison', private.libelle_variante(p_boutique_id, p.id, v.options),
               'prix', v.prix_millimes, 'prix_barre', v.prix_barre_millimes, 'stock', v.stock,
               'alerte_sous', v.seuil_alerte_stock, 'en_vente', v.actif, 'poids_grammes', v.poids_grammes)
             order by p.nom_fr, v.position, v.sku), '[]'::jsonb) into v_lignes
        from public.variantes v
        join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        left join public.categories c on c.boutique_id = p.boutique_id and c.id = p.categorie_id
       where v.boutique_id = p_boutique_id;

    when 'stock' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'date', m.created_at, 'reference', v.sku, 'produit', p.nom_fr, 'motif', m.motif,
               'mouvement', m.delta, 'stock_apres', m.stock_apres, 'commande', c.numero,
               'auteur', u.email, 'commentaire', m.commentaire,
               -- « Sfax -5, Gabès +5 » : où sont entrées et sorties les pièces, quand la boutique a plusieurs lieux.
               'lieu', (select string_agg(x.nom || case when n.n > 1 then ' ' || to_char(ml.delta, 'FMSG999999990') else '' end, ', ' order by ml.delta, x.position)
                          from public.stock_mouvement_lieux ml join public.lieux_stock x on x.boutique_id = ml.boutique_id and x.id = ml.lieu_id
                         cross join lateral (select count(*) as n from public.stock_mouvement_lieux q where q.boutique_id = m.boutique_id and q.mouvement_id = m.id) n
                         where ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id))
             order by m.created_at), '[]'::jsonb) into v_lignes
        from public.stock_mouvements m
        join public.variantes v on v.boutique_id = m.boutique_id and v.id = m.variante_id
        join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        left join public.commandes c on c.boutique_id = m.boutique_id and c.id = m.commande_id
        left join auth.users u on u.id = m.auteur_id
       where m.boutique_id = p_boutique_id;

    when 'sav' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'numero', s.numero, 'date', s.created_at, 'statut', s.statut, 'issue', s.issue,
               'commande', c.numero, 'nom', coalesce(cl.nom, c.contact_nom), 'telephone', coalesce(cl.telephone, c.contact_telephone),
               'produit', s.produit_nom, 'declinaison', s.variante_libelle, 'reference', s.sku,
               'numero_serie', s.numero_serie, 'description', s.description, 'cloturee_le', s.cloturee_at)
             order by s.rang), '[]'::jsonb) into v_lignes
        from public.sav_demandes s
        join public.commandes c on c.boutique_id = s.boutique_id and c.id = s.commande_id
        left join public.clients cl on cl.boutique_id = s.boutique_id and cl.id = s.client_id
       where s.boutique_id = p_boutique_id;

    when 'versements' then
      select coalesce(jsonb_agg(jsonb_build_object(
               'recu_le', v.recu_le, 'transporteur', v.transporteur, 'recu', v.recu_millimes,
               'attendu', v.attendu_millimes, 'ecart', v.recu_millimes - v.attendu_millimes,
               'colis', cardinality(v.numeros), 'commandes', array_to_string(v.numeros, ' '),
               'reference', v.reference, 'note', v.note, 'auteur', u.email, 'saisi_le', v.created_at,
               'annule_le', v.annule_le)
             order by v.recu_le, v.created_at), '[]'::jsonb) into v_lignes
        from public.versements v
        left join auth.users u on u.id = v.auteur_id
       where v.boutique_id = p_boutique_id;

    else
      raise exception 'Export inconnu : %', p_quoi using errcode = 'check_violation', hint = 'quoi';
  end case;

  perform private.console_trace(auth.uid(), p_boutique_id, 'export.' || p_quoi, null, null,
                                jsonb_build_object('lignes', jsonb_array_length(v_lignes)));
  return v_lignes;
end;
$$;
