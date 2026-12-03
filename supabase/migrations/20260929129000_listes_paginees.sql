-- =====================================================================
-- SkanEcom · les dernières listes du backoffice paginées en base
-- =====================================================================
-- La relecture avant l'ouverture l'avait noté : le catalogue, les
-- commandes, les clients, les avis, les demandes, le SAV et l'état du
-- stock se parcourent page par page, mais six listes rendaient encore
-- TOUT d'un coup, ou se coupaient sans le dire :
--
--   · les devis            — « Acceptés » et « Clos » grandissent sans fin ;
--   · les comptes pro      — « Validés » aussi ;
--   · les paniers abandonnés — trente jours d'une boutique qui tourne ;
--   · les tickets d'assistance, côté boutique (coupés à 200 en silence)
--     et côté console (coupés à 300, toutes boutiques confondues) ;
--   · les fiches à corriger pour Google (coupées à 200 en silence).
--
-- Chacune prend maintenant p_limite (50 par défaut, 200 au plus) et
-- p_decalage, et rend « total » : l'écran dit « 51–100 sur 312 » et
-- propose ses pages (components/console/Pagination). Les compteurs des
-- onglets restent ceux de toute la liste. Les calculs coûteux d'une ligne
-- (le total d'un devis, les articles d'un panier) ne se font plus que
-- pour la page demandée.
--
-- Les anciennes signatures sont retirées : un appel sans les deux
-- nouveaux arguments tombe sur les valeurs par défaut.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Les devis
-- ---------------------------------------------------------------------
drop function public.gestion_liste_devis(uuid, text);

create function public.gestion_liste_devis(
  p_boutique_id uuid, p_filtre text default 'a_chiffrer', p_limite integer default 50, p_decalage integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_filtre is null or p_filtre not in ('a_chiffrer', 'envoyes', 'acceptes', 'clos') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;
  return (
    with base as (
      select d.*, private.statut_devis(d.statut, d.valide_jusqu_au) as lu
        from public.devis d where d.boutique_id = p_boutique_id
    ), choisis as (
      select b.* from base b
       where case p_filtre when 'a_chiffrer' then b.lu = 'demande'
                           when 'envoyes'    then b.lu = 'envoye'
                           when 'acceptes'   then b.lu = 'accepte'
                           else b.lu in ('refuse', 'annule', 'expire') end
    ), page as (
      select c.*, row_number() over (
               order by case when p_filtre = 'a_chiffrer' then c.created_at end,
                        coalesce(c.clos_le, c.envoye_le, c.created_at) desc, c.rang) as n
        from choisis c
       order by n limit v_limite offset v_decalage
    )
    select jsonb_build_object(
      'filtre', p_filtre,
      'actif', private.devis_actif(p_boutique_id),
      'compteurs', (select jsonb_build_object(
          'a_chiffrer', count(*) filter (where b.lu = 'demande'),
          'envoyes',    count(*) filter (where b.lu = 'envoye'),
          'acceptes',   count(*) filter (where b.lu = 'accepte'),
          'clos',       count(*) filter (where b.lu in ('refuse', 'annule', 'expire')))
        from base b),
      'total', (select count(*) from choisis),
      'devis', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'numero', b.numero, 'statut', b.lu, 'cree_le', b.created_at, 'envoye_le', b.envoye_le,
                 'valide_jusqu_au', b.valide_jusqu_au, 'clos_le', b.clos_le, 'message', b.message,
                 'client', jsonb_build_object('id', cl.id, 'nom', cl.nom, 'telephone', cl.telephone),
                 'articles', (select count(*) from public.devis_lignes l where l.boutique_id = b.boutique_id and l.devis_id = b.id),
                 'pieces', (select coalesce(sum(l.quantite), 0) from public.devis_lignes l where l.boutique_id = b.boutique_id and l.devis_id = b.id),
                 'catalogue_millimes', (select coalesce(sum(l.prix_catalogue_millimes * l.quantite), 0)
                                          from public.devis_lignes l where l.boutique_id = b.boutique_id and l.devis_id = b.id),
                 'total_millimes', private.total_devis(b.boutique_id, b.id),
                 'commande', (select c.numero from public.commandes c where c.boutique_id = b.boutique_id and c.id = b.commande_id))
               order by b.n)
          from page b
          join public.clients cl on cl.boutique_id = b.boutique_id and cl.id = b.client_id), '[]'::jsonb))
  );
end;
$$;

revoke execute on function public.gestion_liste_devis(uuid, text, integer, integer) from public, anon;
grant  execute on function public.gestion_liste_devis(uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- Les comptes professionnels
-- ---------------------------------------------------------------------
drop function public.gestion_comptes_pro(uuid, text);

create function public.gestion_comptes_pro(
  p_boutique_id uuid, p_filtre text default 'demandes', p_limite integer default 50, p_decalage integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_filtre is null or p_filtre not in ('demandes', 'valides', 'refuses') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;
  return (
    with choisis as (
      select cp.* from public.comptes_pro cp
       where cp.boutique_id = p_boutique_id
         and case p_filtre when 'demandes' then cp.statut = 'demande'
                           when 'valides'  then cp.statut = 'valide'
                           else cp.statut in ('refuse', 'retire') end
    ), page as (
      select c.*, row_number() over (
               order by case when p_filtre = 'demandes' then c.demande_le end,
                        coalesce(c.decide_le, c.demande_le) desc, c.id) as n
        from choisis c
       order by n limit v_limite offset v_decalage
    )
    select jsonb_build_object(
      'filtre', p_filtre,
      'actif', private.comptes_pro_actif(p_boutique_id),
      'compteurs', (select jsonb_build_object(
          'demandes', count(*) filter (where cp.statut = 'demande'),
          'valides',  count(*) filter (where cp.statut = 'valide'),
          'refuses',  count(*) filter (where cp.statut in ('refuse', 'retire')))
        from public.comptes_pro cp where cp.boutique_id = p_boutique_id),
      'total', (select count(*) from choisis),
      'comptes', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'client_id', cl.id, 'nom', cl.nom, 'telephone', cl.telephone,
                 'statut', cp.statut, 'raison_sociale', cp.raison_sociale, 'matricule_fiscal', cp.matricule_fiscal,
                 'metier', cp.metier, 'message', cp.message, 'motif', cp.motif,
                 'demande_le', cp.demande_le, 'decide_le', cp.decide_le,
                 'commandes', cl.nb_commandes, 'refus', cl.nb_refus, 'niveau_risque', cl.niveau_risque)
               order by cp.n)
          from page cp
          join public.clients cl on cl.boutique_id = cp.boutique_id and cl.id = cp.client_id), '[]'::jsonb))
  );
end;
$$;

revoke execute on function public.gestion_comptes_pro(uuid, text, integer, integer) from public, anon;
grant  execute on function public.gestion_comptes_pro(uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- Les paniers abandonnés
-- ---------------------------------------------------------------------
drop function public.gestion_paniers(uuid);

create function public.gestion_paniers(p_boutique_id uuid, p_limite integer default 50, p_decalage integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
begin
  perform private.catalogue_exige(p_boutique_id);
  return (
    with suivis as (
      select p.*,
             private.commande_apres_panier(p, p.updated_at) as commande_apres,
             case when p.relance_le is not null then private.commande_apres_panier(p, p.relance_le) end as commande_relance,
             (select c.nom from public.clients c
               where c.boutique_id = p.boutique_id
                 and ((p.user_id is not null and c.user_id = p.user_id) or (p.user_id is null and c.telephone = p.telephone))
               order by c.created_at limit 1) as nom
        from public.paniers_suivis p
       where p.boutique_id = p_boutique_id and p.updated_at > now() - interval '30 days'
    ), vus as (
      select s.*,
             case
               when s.relance_le is not null then 'relance'
               when s.commande_apres is not null then 'commande'
               when s.ignore_le is not null then 'ignore'
               when s.updated_at > now() - interval '1 hour' then 'en_cours'
               when s.updated_at < now() - interval '14 days' then 'ancien'
               else 'a_relancer'
             end as etat
        from suivis s
    ), page as (
      select v.*, row_number() over (order by (v.etat = 'a_relancer') desc, v.updated_at desc, v.id) as n
        from vus v
       where v.etat in ('a_relancer', 'relance')
       order by n limit v_limite offset v_decalage
    )
    select jsonb_build_object(
      'actif', coalesce((private.reglage(p_boutique_id, 'commande.relance_paniers'))::boolean, false),
      -- La commande en invité : plus aucun panier n'arrive (l'écran le dit).
      'invites', not coalesce((private.reglage(p_boutique_id, 'compte.obligatoire'))::boolean, true),
      'compteurs', (select jsonb_build_object(
        'a_relancer', count(*) filter (where v.etat = 'a_relancer'),
        'relances', count(*) filter (where v.etat = 'relance'),
        'commandes_apres_relance', count(*) filter (where v.etat = 'relance' and v.commande_relance is not null),
        'en_cours', count(*) filter (where v.etat = 'en_cours')) from vus v),
      'total', (select count(*) from vus v where v.etat in ('a_relancer', 'relance')),
      'paniers', coalesce((select jsonb_agg(jsonb_build_object(
          'id', v.id, 'etat', v.etat, 'nom', v.nom, 'telephone', v.telephone, 'email', v.email,
          'sous_total_millimes', v.sous_total_millimes, 'articles', v.articles,
          'depuis', v.updated_at, 'relance_le', v.relance_le,
          'relance_par', (select u.email from auth.users u where u.id = v.relance_par),
          'commande', coalesce(v.commande_relance, v.commande_apres),
          'lignes', (select coalesce(jsonb_agg(jsonb_build_object(
                             'variante_id', va.id, 'produit', coalesce(pr.nom_fr, pr.nom_ar), 'slug', pr.slug,
                             'libelle', private.libelle_variante(p_boutique_id, pr.id, va.options),
                             'quantite', (l ->> 'quantite')::integer, 'prix_millimes', va.prix_millimes,
                             'en_vente', va.actif and pr.publie and va.stock >= greatest(va.quantite_min, 1),
                             'image', coalesce(va.image_chemin,
                                        (select i.chemin from public.produit_images i
                                          where i.boutique_id = va.boutique_id and i.produit_id = pr.id
                                          order by (i.variante_id is not distinct from va.id) desc, i.position, i.created_at limit 1)))
                           order by e.n), '[]'::jsonb)
                       from jsonb_array_elements(v.lignes) with ordinality as e(l, n)
                       join public.variantes va on va.boutique_id = v.boutique_id and va.id = (l ->> 'variante_id')::uuid
                       join public.produits pr on pr.boutique_id = va.boutique_id and pr.id = va.produit_id))
        order by v.n) from page v), '[]'::jsonb))
  );
end;
$$;

revoke execute on function public.gestion_paniers(uuid, integer, integer) from public, anon;
grant  execute on function public.gestion_paniers(uuid, integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- Les tickets d'assistance, côté boutique
-- ---------------------------------------------------------------------
drop function public.gestion_tickets(uuid, text);

create function public.gestion_tickets(
  p_boutique_id uuid, p_vue text default 'en_cours', p_limite integer default 50, p_decalage integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_direction boolean;
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
begin
  perform private.catalogue_exige(p_boutique_id);
  if p_vue not in ('en_cours', 'resolus') then
    raise exception 'Vue inconnue : %', p_vue using errcode = 'check_violation', hint = 'vue';
  end if;
  v_direction := private.ticket_direction(p_boutique_id);
  return jsonb_build_object(
    'direction', v_direction,
    'peut_ecrire', exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif),
    'compteurs', (
      select jsonb_build_object('en_cours', count(*) filter (where t.etat <> 'resolu'), 'resolus', count(*) filter (where t.etat = 'resolu'))
        from plateforme.tickets t
       where t.boutique_id = p_boutique_id and (v_direction or t.categorie <> 'abonnement')),
    'total', (
      select count(*) from plateforme.tickets t
       where t.boutique_id = p_boutique_id and (v_direction or t.categorie <> 'abonnement')
         and (t.etat = 'resolu') = (p_vue = 'resolus')),
    'tickets', coalesce((
      select jsonb_agg(private.ticket_resume(s.t, false) order by s.n)
        from (select t, row_number() over (order by (t.etat = 'attente') desc, t.dernier_le desc, t.id) as n
                from plateforme.tickets t
               where t.boutique_id = p_boutique_id and (v_direction or t.categorie <> 'abonnement')
                 and (t.etat = 'resolu') = (p_vue = 'resolus')
               order by n limit v_limite offset v_decalage) s), '[]'::jsonb));
end;
$$;

revoke execute on function public.gestion_tickets(uuid, text, integer, integer) from public, anon;
grant  execute on function public.gestion_tickets(uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- Les tickets d'assistance, côté console (toutes les boutiques)
-- ---------------------------------------------------------------------
drop function public.console_tickets(uuid, text, text);

create function public.console_tickets(
  p_acteur uuid, p_vue text default 'a_traiter', p_boutique text default null, p_limite integer default 50, p_decalage integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_boutique uuid;
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
begin
  perform private.console_exige_admin(p_acteur);
  if p_vue not in ('a_traiter', 'attente', 'resolus') then
    raise exception 'Vue inconnue : %', p_vue using errcode = 'check_violation', hint = 'vue';
  end if;
  if nullif(p_boutique, '') is not null then
    select b.id into v_boutique from plateforme.boutiques b where b.slug = p_boutique;
    if v_boutique is null then
      raise exception 'Boutique introuvable' using errcode = 'no_data_found', hint = 'boutique';
    end if;
  end if;
  return jsonb_build_object(
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = v_boutique),
    'compteurs', (
      select jsonb_build_object(
               'a_traiter', count(*) filter (where t.etat in ('ouvert', 'en_cours')),
               'attente', count(*) filter (where t.etat = 'attente'),
               'resolus', count(*) filter (where t.etat = 'resolu'))
        from plateforme.tickets t where v_boutique is null or t.boutique_id = v_boutique),
    'total', (
      select count(*) from plateforme.tickets t
       where (v_boutique is null or t.boutique_id = v_boutique)
         and case p_vue when 'a_traiter' then t.etat in ('ouvert', 'en_cours')
                        when 'attente' then t.etat = 'attente' else t.etat = 'resolu' end),
    'tickets', coalesce((
      select jsonb_agg(private.ticket_resume(s.t, true)
                       || jsonb_build_object('boutique', jsonb_build_object('slug', b.slug, 'nom', b.nom),
                                             'pris_par', private.nom_affiche((s.t).pris_par))
               order by s.n)
        -- L'ordre de toute la liste, pas seulement de la page : les bloquants d'abord dans « À traiter »,
        -- puis le plus ancien sans réponse ; les résolus du plus récent au plus ancien.
        from (select t, row_number() over (
                       order by case when p_vue = 'a_traiter' then (not t.bloquant)::int else 0 end,
                                case when p_vue = 'resolus' then null else t.dernier_le end asc nulls last,
                                t.dernier_le desc, t.id) as n
                from plateforme.tickets t
               where (v_boutique is null or t.boutique_id = v_boutique)
                 and case p_vue when 'a_traiter' then t.etat in ('ouvert', 'en_cours')
                                when 'attente' then t.etat = 'attente' else t.etat = 'resolu' end
               order by n limit v_limite offset v_decalage) s
        join plateforme.boutiques b on b.id = (s.t).boutique_id), '[]'::jsonb));
end;
$$;

revoke execute on function public.console_tickets(uuid, text, text, integer, integer) from public, anon, authenticated;
grant  execute on function public.console_tickets(uuid, text, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------
-- Les fiches à corriger pour Google
-- ---------------------------------------------------------------------
drop function public.gestion_referencement(uuid);

-- p_manque : ne lister que les fiches à qui il manque cela (la pastille choisie à l'écran). Le tri par
-- manque se faisait dans la page, sur la liste reçue ; avec des pages, il se fait ici — et « Une seule
-- photo » ou « Sans code-barres » listent enfin toutes leurs fiches, pas seulement celles qui avaient
-- aussi un manque plus grave.
create function public.gestion_referencement(
  p_boutique_id uuid, p_manque text default null, p_limite integer default 50, p_decalage integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_sortie jsonb;
  -- La marque de la boutique, pour ses produits sans marque (réglage seo.marque_boutique).
  v_marque text := nullif(btrim(coalesce(private.reglage(p_boutique_id, 'seo.marque_boutique') #>> '{}', '')), '');
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
  -- Ce que la liste retient : le manque demandé, sinon tout ce qui compte vraiment (ni « une seule photo » ni « sans code-barres »).
  v_retenus text[] := case when p_manque is null then array['photo', 'prix', 'description', 'marque', 'doublon', 'titre'] else array[p_manque] end;
begin
  perform private.catalogue_exige(p_boutique_id);
  if p_manque is not null and p_manque not in ('photo', 'prix', 'description', 'marque', 'doublon', 'titre', 'photo_unique', 'code_barres') then
    raise exception 'Manque inconnu : %', p_manque using errcode = 'check_violation', hint = 'manque';
  end if;
  with fiches as (
    select p.id, p.slug, coalesce(p.nom_fr, p.nom_ar) as nom, coalesce(nullif(btrim(p.marque), ''), v_marque) as marque, p.meta_titre_fr, p.meta_description_fr,
           char_length(btrim(coalesce(p.description_fr, ''))) as longueur,
           (select count(*) from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id) as photos,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif) as declinaisons,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0) as vendables,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
                                                      and v.code_barres ~ '^[0-9]{8}([0-9]{4,6})?$') as codes,
           count(*) over (partition by lower(btrim(coalesce(p.nom_fr, p.nom_ar)))) as homonymes
      from public.produits p
     where p.boutique_id = p_boutique_id and p.publie
  ), juges as (
    select f.*, array_remove(array[
             case when f.photos = 0 then 'photo' end,
             case when f.vendables = 0 then 'prix' end,
             case when f.longueur < 80 then 'description' end,
             case when f.marque is null or btrim(f.marque) = '' then 'marque' end,
             case when f.homonymes > 1 then 'doublon' end,
             case when f.meta_titre_fr is null and char_length(f.nom) > 65 then 'titre' end,
             case when f.photos = 1 then 'photo_unique' end,
             case when f.codes = 0 then 'code_barres' end
           ], null) as problemes
      from fiches f
  )
  select jsonb_build_object(
           'total', count(*),
           'pretes', count(*) filter (where not (j.problemes && array['photo', 'prix', 'description', 'marque', 'doublon'])),
           'manques', jsonb_build_object(
             'photo', count(*) filter (where 'photo' = any(j.problemes)),
             'prix', count(*) filter (where 'prix' = any(j.problemes)),
             'description', count(*) filter (where 'description' = any(j.problemes)),
             'marque', count(*) filter (where 'marque' = any(j.problemes)),
             'doublon', count(*) filter (where 'doublon' = any(j.problemes)),
             'titre', count(*) filter (where 'titre' = any(j.problemes)),
             'photo_unique', count(*) filter (where 'photo_unique' = any(j.problemes)),
             'code_barres', count(*) filter (where 'code_barres' = any(j.problemes))),
           -- Combien de fiches la liste compte en tout (elle se parcourt par pages).
           'a_corriger', count(*) filter (where j.problemes && v_retenus),
           'fiches', coalesce((select jsonb_agg(x.f order by x.n) from (
                       select jsonb_build_object('id', k.id, 'slug', k.slug, 'nom', k.nom, 'problemes', to_jsonb(k.problemes)) as f,
                              row_number() over (order by (k.problemes && array['photo', 'prix']) desc,
                                                          cardinality(k.problemes) desc, k.nom, k.id) as n
                         from juges k
                        where k.problemes && v_retenus
                        order by n limit v_limite offset v_decalage) x), '[]'::jsonb))
    into v_sortie
    from juges j;
  return v_sortie;
end;
$$;

revoke execute on function public.gestion_referencement(uuid, text, integer, integer) from public, anon;
grant  execute on function public.gestion_referencement(uuid, text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
