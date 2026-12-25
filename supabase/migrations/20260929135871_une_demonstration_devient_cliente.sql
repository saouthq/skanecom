-- =====================================================================
-- Une démonstration devient cliente, se remplit et se vide (console N109, N113)
--
--   1. « C'est une boutique cliente » (N109, grave). Dar Zitouna, une
--      démonstration ouverte au public, est devenue cliente d'un clic :
--      ouverte, sans propriétaire, sans mentions légales, sans conditions
--      acceptées. Une vraie vente sans vendeur identifié. Elle repasse
--      maintenant « en préparation » : sa vitrine se ferme, et c'est
--      « Ouvrir la boutique », avec son contrôle, qui la rend au public.
--      Dans le même geste, le prospect à qui on la montrait passe
--      « gagné », ses coordonnées vont sur la fiche du client, elle peut
--      prendre une adresse à elle (sans « demo- »), et ses commandes, ses
--      clients et ses avis inventés s'effacent : ils ne sont à personne.
--   2. « Vider » (N113). Remplie avec le catalogue d'une autre par erreur,
--      une démonstration ne revenait pas en arrière : il fallait en
--      refaire une et fermer la première. Jamais une boutique cliente.
--   3. Les démonstrations à copier (N113) : la première de la liste était
--      posée d'office (DEWALT, 209 articles d'outillage, à une épicerie
--      fine). La base dit maintenant le métier de chacune, et si c'est
--      celui de la boutique à remplir. Il se lit aux rayons où sont ses
--      articles : une démonstration mal remplie ne passe plus pour une
--      épicerie parce qu'elle en a gardé les rayons vides.
-- =====================================================================

-- 2. Ce qui s'efface : l'activité (ce que des acheteurs auraient laissé), et le catalogue.
create function private.vidage_tables()
returns table (tableau text, genre text)
language sql immutable set search_path = '' as $$
  select t, 'activite' from unnest(array[
    'private.devis_liens', 'private.essais_suivi', 'private.passages_commande', 'private.visiteurs_gestes',
    'public.adresses', 'public.alertes_retour', 'public.avis', 'public.avis_photos', 'public.clients',
    'public.commande_demandes', 'public.commande_envois', 'public.commande_evenements', 'public.commande_lignes',
    'public.commande_prevenances', 'public.commande_remboursements', 'public.commande_reprises', 'public.commande_retours',
    'public.commandes', 'public.comptes_pro', 'public.compteurs_commandes', 'public.compteurs_factures', 'public.confirmations',
    'public.courriels_commandes', 'public.courriels_equipe', 'public.couts_lignes', 'public.demandes_contact', 'public.devis',
    'public.devis_lignes', 'public.factures', 'public.favoris', 'public.fidelite_bons', 'public.lettre_abonnes',
    'public.lettre_campagnes', 'public.lettre_envois', 'public.messages_commandes', 'public.objectifs_mois', 'public.paniers_suivis',
    'public.reglement_commandes', 'public.reglements', 'public.sav_demandes', 'public.sav_evenements', 'public.skanfact_envois',
    'public.stock_mouvement_lieux', 'public.stock_mouvements', 'public.versement_commandes', 'public.versements',
    'public.vitesse_pages', 'public.vitrine_pages', 'public.vitrine_produits', 'public.vitrine_visites']) t
  union all
  select t, 'catalogue' from unnest(array[
    'plateforme.import_traces', 'plateforme.imports', 'plateforme.lots_photos', 'private.redaction_propositions',
    'public.arrivage_lignes', 'public.arrivage_prix', 'public.arrivages', 'public.attribut_sans_objet', 'public.attributs',
    'public.catalogue_lot_lignes', 'public.catalogue_lots', 'public.categories', 'public.codes_promo', 'public.couts_variantes',
    'public.fournisseurs', 'public.lot_produits', 'public.lots', 'public.prix_historique', 'public.prix_pro', 'public.prix_quantite',
    'public.prix_serie_lignes', 'public.prix_series', 'public.produit_images', 'public.produit_options', 'public.produits',
    'public.rayon_attributs', 'public.rayons_anciennes_adresses', 'public.soldes', 'public.soldes_lignes', 'public.stock_lieux',
    'public.variantes']) t
$$;
revoke execute on function private.vidage_tables() from public, anon, authenticated, service_role;

create function private.vider_demonstration(p_boutique_id uuid, p_catalogue boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_reste oid[];
  v_table record;
  v_avant jsonb;
begin
  -- Le garde-fou, ici aussi : jamais une boutique qui vend vraiment.
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration for update;
  if not found then
    raise exception 'Seule une démonstration se vide' using errcode = 'check_violation', hint = 'demonstration';
  end if;
  v_avant := jsonb_build_object(
    'commandes', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id),
    'clients', (select count(*) from public.clients c where c.boutique_id = p_boutique_id),
    'avis', (select count(*) from public.avis a where a.boutique_id = p_boutique_id),
    'produits', case when p_catalogue then (select count(*) from public.produits p where p.boutique_id = p_boutique_id) end);
  select array_agg(x.oid) into v_reste
    from private.effacement_tables() x join private.vidage_tables() v on v.tableau = x.tableau
   where v.genre = 'activite' or p_catalogue;
  -- D'abord ce dont rien d'autre ne dépend (la même remontée que public.console_effacer_boutique).
  while cardinality(v_reste) > 0 loop
    select x.oid into v_table
      from private.effacement_tables() x
     where x.oid = any (v_reste)
     order by exists (select 1 from pg_catalog.pg_constraint c
                       where c.contype = 'f' and c.confrelid = x.oid and c.conrelid = any (v_reste) and c.conrelid <> x.oid), x.tableau
     limit 1;
    execute format('delete from %s where boutique_id = $1', v_table.oid::regclass) using p_boutique_id;
    v_reste := array_remove(v_reste, v_table.oid);
  end loop;
  if p_catalogue then
    -- Son accueil parlait des articles partis (« au nom de cette boutique ») : il revient à celui de son gabarit.
    update public.themes t set sections = null, version = t.version + 1, updated_at = now()
     where t.boutique_id = p_boutique_id and t.sections is not null;
    delete from public.themes_brouillons t where t.boutique_id = p_boutique_id;
  end if;
  return jsonb_strip_nulls(v_avant);
end;
$$;
revoke execute on function private.vider_demonstration(uuid, boolean) from public, anon, authenticated, service_role;

-- p_quoi : « activite » (commandes, clients, visites, avis), ou « tout » (le catalogue et les rayons avec).
create function public.console_vider_demonstration(p_acteur uuid, p_boutique_id uuid, p_quoi text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_bilan jsonb;
begin
  perform private.console_exige_super_admin(p_acteur);
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id) then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if p_quoi is null or p_quoi not in ('activite', 'tout') then
    raise exception 'Vider quoi : son activité, ou tout ?' using errcode = 'check_violation', hint = 'demonstration';
  end if;
  v_bilan := private.vider_demonstration(p_boutique_id, p_quoi = 'tout');
  perform private.console_trace(p_acteur, p_boutique_id, 'demonstration.vider', p_quoi, null, v_bilan);
  return v_bilan;
end;
$$;
revoke execute on function public.console_vider_demonstration(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.console_vider_demonstration(uuid, uuid, text) to service_role;

-- 1. La démonstration devient cliente. p_choix : {"prospect": id ou null, "hote": "…", "vider": true}. Sans la clé
--    « prospect » (un ancien écran), le seul prospect en cours à qui on la montrait est gagné ; s'ils sont
--    plusieurs, on ne devine pas lequel a acheté.
create function public.console_devient_cliente(p_acteur uuid, p_boutique_id uuid, p_choix jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b          plateforme.boutiques;
  p          plateforme.prospects;
  v_choix    jsonb := coalesce(p_choix, '{}'::jsonb);
  v_prospect uuid;
  v_hote     text := lower(nullif(btrim(coalesce(p_choix ->> 'hote', '')), ''));
  v_videe    jsonb;
begin
  perform private.console_exige_super_admin(p_acteur);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id for update;
  if b.id is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if not b.demonstration then
    return jsonb_build_object('deja', true);
  end if;
  if b.statut = 'fermee' then
    raise exception 'Cette démonstration est fermée : rouvrez-la d''abord' using errcode = 'check_violation', hint = 'demonstration';
  end if;

  if v_choix ? 'prospect' then
    v_prospect := nullif(v_choix ->> 'prospect', '')::uuid;
  else
    select case when count(*) = 1 then (array_agg(x.id))[1] end into v_prospect
      from plateforme.prospects x where x.demo_id = b.id and x.boutique_id is null and x.etape not in ('gagne', 'perdu');
  end if;
  if v_prospect is not null then
    select * into p from plateforme.prospects x where x.id = v_prospect for update;
    if p.id is null then
      raise exception 'Prospect introuvable' using errcode = 'no_data_found';
    end if;
    if p.boutique_id is not null and p.boutique_id <> b.id then
      raise exception '% a déjà sa boutique', p.nom using errcode = 'check_violation', hint = 'demonstration';
    end if;
  end if;

  if coalesce((v_choix ->> 'vider')::boolean, false) then
    v_videe := private.vider_demonstration(b.id, false);
  end if;

  -- Elle ferme d'abord : personne n'achète chez une cliente que rien n'identifie encore. Sa première
  -- ouverture sera la vraie (ses propriétaires l'apprendront).
  update plateforme.boutiques x
     set demonstration = false, statut = 'en_preparation', ouverte_le = null,
         suspension_motif = null, suspension_message = null, suspendue_le = null
   where x.id = b.id;
  delete from plateforme.maintenances m where m.boutique_id = b.id;
  perform private.console_trace(p_acteur, b.id, 'boutique.demonstration', 'cliente',
    jsonb_build_object('demonstration', true), jsonb_build_object('demonstration', false));
  if b.statut <> 'en_preparation' then
    perform private.console_trace(p_acteur, b.id, 'boutique.statut', 'en_preparation',
      jsonb_build_object('statut', b.statut), jsonb_build_object('statut', 'en_preparation'));
  end if;
  if v_videe is not null then
    perform private.console_trace(p_acteur, b.id, 'demonstration.vider', 'activite', null, v_videe);
  end if;

  if v_prospect is not null then
    update plateforme.prospects x
       set boutique_id = b.id, demo_id = null, etape = 'gagne', motif_perte = null, modifie_le = now(), modifie_par = p_acteur
     where x.id = v_prospect;
    perform private.console_trace(p_acteur, b.id, 'prospect.gagne', p.nom, null, jsonb_build_object('id', p.id));
    -- Qui appeler : le prospect le disait déjà. (Une fiche déjà remplie n'est pas touchée.)
    if (p.contact_nom is not null or p.telephone is not null or p.email is not null)
       and not exists (select 1 from plateforme.contacts_boutiques c where c.boutique_id = b.id) then
      perform public.console_enregistrer_contact(p_acteur, b.id, jsonb_strip_nulls(jsonb_build_object(
        'nom', p.contact_nom, 'telephone', p.telephone, 'email', p.email)));
    end if;
  end if;

  -- Son adresse à elle : la nouvelle devient la principale, l'ancienne y mène.
  if v_hote is not null then
    if exists (select 1 from plateforme.domaines d where d.hote = v_hote and d.boutique_id <> b.id) then
      raise exception 'L''adresse % mène déjà à une autre boutique', v_hote using errcode = 'unique_violation', hint = 'hote';
    end if;
    update plateforme.domaines d set principal = false where d.boutique_id = b.id and d.principal and d.hote <> v_hote;
    insert into plateforme.domaines (hote, boutique_id, type, principal) values (v_hote, b.id, 'sous_domaine', true)
    on conflict (hote) do update set principal = true;
    perform private.console_trace(p_acteur, b.id, 'domaine.principal', v_hote, null, null);
  end if;

  return jsonb_strip_nulls(jsonb_build_object('avant', b.statut, 'prospect', p.nom, 'hote', v_hote, 'videe', v_videe,
    'commandes', nullif((select count(*) from public.commandes c where c.boutique_id = b.id), 0)));
end;
$$;
revoke execute on function public.console_devient_cliente(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.console_devient_cliente(uuid, uuid, jsonb) to service_role;

-- L'ancien chemin passe par le même : aucune façon de rendre une démonstration cliente et ouverte.
create or replace function public.console_marquer_demonstration(p_acteur uuid, p_boutique_id uuid, p_demonstration boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_avant boolean;
begin
  perform private.console_exige_super_admin(p_acteur);
  if p_demonstration is null then
    raise exception 'Démonstration ou cliente ?' using errcode = 'check_violation';
  end if;
  select b.demonstration into v_avant from plateforme.boutiques b where b.id = p_boutique_id for update;
  if not found then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if v_avant = p_demonstration then
    return;
  end if;
  if not p_demonstration then
    perform public.console_devient_cliente(p_acteur, p_boutique_id);
    return;
  end if;
  update plateforme.boutiques set demonstration = true where id = p_boutique_id;
  perform private.console_trace(p_acteur, p_boutique_id, 'boutique.demonstration', 'démonstration',
    jsonb_build_object('demonstration', v_avant), jsonb_build_object('demonstration', true));
end;
$$;

-- Ce que la fiche montre avant le geste : à qui on la montrait, et l'activité inventée qu'elle porte.
create function public.console_avant_cliente(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object(
    'prospects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nom', p.nom, 'ville', p.ville) order by p.modifie_le desc)
                             from plateforme.prospects p
                            where p.demo_id = p_boutique_id and p.boutique_id is null and p.etape not in ('gagne', 'perdu')), '[]'::jsonb),
    'commandes', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id),
    'clients', (select count(*) from public.clients c where c.boutique_id = p_boutique_id),
    'avis', (select count(*) from public.avis a where a.boutique_id = p_boutique_id),
    'metier', (select jsonb_build_object('code', m.code, 'nom', m.nom) from plateforme.metiers m where m.code = private.metier_voulu(p_boutique_id)));
end;
$$;
revoke execute on function public.console_avant_cliente(uuid, uuid) from public, anon, authenticated;
grant execute on function public.console_avant_cliente(uuid, uuid) to service_role;

-- 3. Le métier d'un catalogue : celui dont les rayons portent le plus de ses articles. Un seul rayon en commun
--    (« Accessoires ») ne suffit pas, à moins d'y trouver la moitié des articles.
create function private.metier_du_catalogue(p_boutique_id uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    with rayons as (
      select m.code, m.position, x ->> 'slug' as slug
        from plateforme.metiers m, jsonb_array_elements(m.definition -> 'rayons') x
      union
      select m.code, m.position, e ->> 'slug'
        from plateforme.metiers m, jsonb_array_elements(m.definition -> 'rayons') x, jsonb_array_elements(coalesce(x -> 'enfants', '[]'::jsonb)) e
    ), articles as (
      -- (le rayon de l'article, et celui du dessus)
      select p.id, c.slug, d.slug as dessus
        from public.produits p join public.categories c on c.id = p.categorie_id left join public.categories d on d.id = c.parent_id
       where p.boutique_id = p_boutique_id
    )
    select r.code
      from (select r.code, r.position, count(distinct a.id) as n, count(distinct r.slug) as rayons
              from rayons r join articles a on r.slug in (a.slug, a.dessus) group by 1, 2) r
     where r.rayons >= 2 or r.n * 2 >= (select count(*) from articles)
     order by r.n desc, r.position, r.code
     limit 1);
end;
$$;
revoke execute on function private.metier_du_catalogue(uuid) from public, anon, authenticated, service_role;

-- Le métier qu'on a voulu pour elle : le préréglage posé, sinon celui du prospect à qui on la montre.
create function private.metier_voulu(p_boutique_id uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(
    (select j.cible from plateforme.journal_audit j join plateforme.metiers m on m.code = j.cible
      where j.boutique_id = p_boutique_id and j.action = 'boutique.metier' order by j.at desc, j.id desc limit 1),
    (select p.metier from plateforme.prospects p
      where p.demo_id = p_boutique_id and p.metier is not null and p.etape not in ('gagne', 'perdu') order by p.modifie_le desc limit 1),
    private.metier_du_catalogue(p_boutique_id));
end;
$$;
revoke execute on function private.metier_voulu(uuid) from public, anon, authenticated, service_role;

drop function public.console_sources_demonstration(uuid);
create function public.console_sources_demonstration(p_cible uuid)
returns table (id uuid, slug text, nom text, nb_produits integer, rayons_communs integer, metier text, meme_metier boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_voulu text := private.metier_voulu(p_cible);
begin
  return query
  select x.id, x.slug, x.nom, x.nb, x.communs, m.nom, coalesce(x.code = v_voulu, false)
    from (select b.id, b.slug, b.nom,
                 (select count(*)::integer from public.produits p where p.boutique_id = b.id) as nb,
                 -- (un rayon vide n'a rien à donner)
                 (select count(*)::integer from public.categories c
                   where c.boutique_id = b.id and exists (select 1 from public.produits p where p.boutique_id = b.id and p.categorie_id = c.id)
                     and exists (select 1 from public.categories d where d.boutique_id = p_cible and d.slug = c.slug)) as communs,
                 private.metier_du_catalogue(b.id) as code
            from plateforme.boutiques b
           where b.demonstration and b.id <> p_cible and b.statut <> 'fermee'
             and exists (select 1 from public.produits p where p.boutique_id = b.id)) x
    left join plateforme.metiers m on m.code = x.code
   order by 7 desc, 5 desc, x.nom;
end;
$$;
revoke execute on function public.console_sources_demonstration(uuid) from public, anon, authenticated;
grant execute on function public.console_sources_demonstration(uuid) to service_role;
