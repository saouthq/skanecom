-- =====================================================================
-- CE QUE VOIT LA PRÉPARATION — jusqu'ici, le rôle Préparation ouvrait la
-- liste des clients (noms, numéros, ce qu'ils ont acheté) et les devis
-- (les prix négociés). Certaines boutiques le veulent (une petite équipe où
-- chacun fait tout), d'autres non (un magasinier n'a pas à emporter le
-- fichier clients). C'est un réglage, éteint : rien ne change tant que la
-- boutique ne le demande pas.
--
-- Allumé (equipe.preparation_restreinte) : la préparation garde tout ce
-- qu'il lui faut pour préparer — les commandes, avec le nom, le numéro et
-- l'adresse de chaque client sur sa commande, le catalogue, le stock, le
-- SAV — mais n'ouvre plus Clients (liste, fiche, comptes pro, fidélité) ni
-- Devis. La base refuse, pas seulement le menu.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('equipe.preparation_restreinte', 'booleen', null, 'false', 'commande', null, false,
     'La préparation sans le fichier clients',
     'Oui = le rôle Préparation ne voit ni la liste des clients ni les devis ; il garde les commandes (avec les coordonnées du client de chaque commande), le catalogue et le stock. Non = il voit tout cela, comme le reste de l''équipe.', 46);

-- Vrai si l'appelant n'est dans cette boutique que préparateur, et que la boutique a fermé son fichier clients à ce rôle.
create function private.fichier_clients_ferme(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.reglage(p_boutique_id, 'equipe.preparation_restreinte') #>> '{}')::boolean, false)
     and private.est_membre(p_boutique_id, array['preparateur'])
     and not private.est_membre(p_boutique_id, array['proprietaire', 'admin', 'confirmateur', 'lecture']);
$$;

create function private.exige_fichier_clients(p_boutique_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.fichier_clients_ferme(p_boutique_id) then
    raise exception 'Dans cette boutique, les clients et les devis ne sont pas ouverts au rôle Préparation'
      using errcode = 'insufficient_privilege', hint = 'role';
  end if;
end;
$$;

revoke execute on function private.fichier_clients_ferme(uuid) from public, anon, authenticated;
revoke execute on function private.exige_fichier_clients(uuid) from public, anon, authenticated;

-- Pour le menu du backoffice : ce que l'appelant peut ouvrir.
create function public.gestion_acces_etat(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object('fichier_clients', not private.fichier_clients_ferme(p_boutique_id));
end;
$$;
revoke execute on function public.gestion_acces_etat(uuid) from public, anon;
grant  execute on function public.gestion_acces_etat(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- Les lectures de Clients et de Devis : les mêmes qu'avant, avec le contrôle
-- en plus, juste après celui de l'appartenance à l'équipe.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.gestion_liste_clients(p_boutique_id uuid, p_filtre text DEFAULT 'tous'::text, p_recherche text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q      text := nullif(btrim(coalesce(p_recherche, '')), '');
  v_chiffres text := nullif(regexp_replace(coalesce(p_recherche, ''), '\D', '', 'g'), '');
  v_res    jsonb;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_filtre is null or p_filtre not in ('tous', 'fideles', 'refus', 'surveilles', 'bloques') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;

  with base as (
    select cl.*,
           (select count(*) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id and c.statut = 'livree') as livrees,
           (select coalesce(sum(c.total_millimes), 0) from public.commandes c
             where c.boutique_id = cl.boutique_id and c.client_id = cl.id and c.statut = 'livree') as encaisse,
           (select max(c.created_at) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id) as derniere
      from public.clients cl
     where cl.boutique_id = p_boutique_id
       and (v_q is null
            or public.sans_accents(cl.nom) ilike '%' || public.sans_accents(v_q) || '%'
            or cl.email ilike '%' || v_q || '%'
            or (v_chiffres is not null and length(v_chiffres) >= 3
                and regexp_replace(cl.telephone, '\D', '', 'g') like '%' || v_chiffres || '%'))
  ),
  filtre as (
    select * from base b
     where case p_filtre
             when 'fideles'    then b.livrees >= 2
             when 'refus'      then b.nb_refus > 0
             when 'surveilles' then b.niveau_risque = 'surveille'
             when 'bloques'    then b.niveau_risque = 'bloque'
             else true end
  )
  select jsonb_build_object(
    'filtre', p_filtre,
    'total', (select count(*) from filtre),
    'compteurs', (select jsonb_build_object(
        'tous', count(*),
        'fideles', count(*) filter (where b.livrees >= 2),
        'refus', count(*) filter (where b.nb_refus > 0),
        'surveilles', count(*) filter (where b.niveau_risque = 'surveille'),
        'bloques', count(*) filter (where b.niveau_risque = 'bloque'))
      from base b),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'nom', f.nom, 'telephone', f.telephone, 'email', f.email, 'compte', f.user_id is not null,
               'nb_commandes', f.nb_commandes, 'nb_refus', f.nb_refus, 'livrees', f.livrees, 'encaisse', f.encaisse,
               'niveau_risque', f.niveau_risque, 'derniere_commande', f.derniere, 'depuis', f.created_at)
             order by f.derniere desc nulls last, f.created_at desc)
        from (select * from filtre order by derniere desc nulls last, created_at desc
              limit greatest(1, least(coalesce(p_limite, 50), 200)) offset greatest(0, coalesce(p_decalage, 0))) f), '[]'::jsonb)
  ) into v_res;
  return v_res;
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_client(p_boutique_id uuid, p_cle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cl public.clients;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_cle ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v_cl from public.clients c where c.boutique_id = p_boutique_id and c.id = p_cle::uuid;
  elsif regexp_replace(coalesce(p_cle, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$' then
    select * into v_cl from public.clients c
     where c.boutique_id = p_boutique_id
       and right(regexp_replace(c.telephone, '\D', '', 'g'), 8) = right(regexp_replace(p_cle, '\D', '', 'g'), 8)
     order by c.user_id is not null desc, c.nb_commandes desc, c.created_at
     limit 1;
  end if;
  if v_cl.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_cl.id, 'nom', v_cl.nom, 'telephone', v_cl.telephone, 'email', v_cl.email, 'compte', v_cl.user_id is not null,
    'nb_commandes', v_cl.nb_commandes, 'nb_refus', v_cl.nb_refus, 'niveau_risque', v_cl.niveau_risque,
    'note_interne', v_cl.note_interne, 'depuis', v_cl.created_at, 'version', v_cl.updated_at,
    'chiffres', (select jsonb_build_object(
        'livrees', count(*) filter (where c.statut = 'livree'),
        'refusees', count(*) filter (where c.statut = 'refusee'),
        'annulees', count(*) filter (where c.statut = 'annulee'),
        'en_cours', count(*) filter (where c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')),
        'encaisse', coalesce(sum(c.total_millimes) filter (where c.statut = 'livree'), 0))
      from public.commandes c where c.boutique_id = p_boutique_id and c.client_id = v_cl.id),
    'commandes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'numero', c.numero, 'statut', c.statut, 'cree_le', c.created_at, 'total_millimes', c.total_millimes,
               'refus_origine', c.refus_origine, 'ville', c.livraison_ville,
               'articles', (select coalesce(sum(l.quantite), 0) from public.commande_lignes l
                             where l.boutique_id = c.boutique_id and l.commande_id = c.id))
             order by c.created_at desc)
        from (select * from public.commandes c
               where c.boutique_id = p_boutique_id and c.client_id = v_cl.id
               order by c.created_at desc limit 50) c), '[]'::jsonb),
    'adresses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom', a.nom_destinataire, 'telephone', a.telephone, 'ligne1', a.ligne1, 'ligne2', a.ligne2,
               'ville', a.ville, 'gouvernorat', coalesce(g.nom_fr, a.gouvernorat_code), 'code_postal', a.code_postal,
               'par_defaut', a.par_defaut)
             order by a.par_defaut desc, a.updated_at desc)
        from public.adresses a
        left join public.gouvernorats g on g.code = a.gouvernorat_code
       where a.boutique_id = p_boutique_id and a.client_id = v_cl.id), '[]'::jsonb),
    -- Les adresses de livraison des commandes (un client en invité n'a pas de carnet).
    'livraisons', coalesce((
      select jsonb_agg(x order by x ->> 'derniere' desc) from (
        select jsonb_build_object('ligne1', c.livraison_ligne1, 'ville', c.livraison_ville,
                                  'gouvernorat', coalesce(g.nom_fr, c.livraison_gouvernorat),
                                  'fois', count(*), 'derniere', max(c.created_at)) as x
          from public.commandes c
          left join public.gouvernorats g on g.code = c.livraison_gouvernorat
         where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and c.livraison_ligne1 is not null
         group by c.livraison_ligne1, c.livraison_ville, coalesce(g.nom_fr, c.livraison_gouvernorat)
         order by max(c.created_at) desc limit 5) l), '[]'::jsonb),
    'journal', coalesce((
      select jsonb_agg(jsonb_build_object('le', ja.at, 'avant', ja.avant, 'apres', ja.apres,
                                          'auteur', (select u.email from auth.users u where u.id = ja.acteur))
             order by ja.at desc)
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id and ja.action = 'clients.confiance' and ja.cible = v_cl.id::text), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_comptes_pro(p_boutique_id uuid, p_filtre text DEFAULT 'demandes'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_filtre is null or p_filtre not in ('demandes', 'valides', 'refuses') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;
  return jsonb_build_object(
    'filtre', p_filtre,
    'actif', private.comptes_pro_actif(p_boutique_id),
    'compteurs', (select jsonb_build_object(
        'demandes', count(*) filter (where cp.statut = 'demande'),
        'valides',  count(*) filter (where cp.statut = 'valide'),
        'refuses',  count(*) filter (where cp.statut in ('refuse', 'retire')))
      from public.comptes_pro cp where cp.boutique_id = p_boutique_id),
    'comptes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'client_id', cl.id, 'nom', cl.nom, 'telephone', cl.telephone,
               'statut', cp.statut, 'raison_sociale', cp.raison_sociale, 'matricule_fiscal', cp.matricule_fiscal,
               'metier', cp.metier, 'message', cp.message, 'motif', cp.motif,
               'demande_le', cp.demande_le, 'decide_le', cp.decide_le,
               'commandes', cl.nb_commandes, 'refus', cl.nb_refus, 'niveau_risque', cl.niveau_risque)
             order by case when p_filtre = 'demandes' then cp.demande_le end,
                      coalesce(cp.decide_le, cp.demande_le) desc, cp.id)
        from public.comptes_pro cp
        join public.clients cl on cl.boutique_id = cp.boutique_id and cl.id = cp.client_id
       where cp.boutique_id = p_boutique_id
         and case p_filtre when 'demandes' then cp.statut = 'demande'
                           when 'valides'  then cp.statut = 'valide'
                           else cp.statut in ('refuse', 'retire') end), '[]'::jsonb));
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_compte_pro(p_boutique_id uuid, p_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  return jsonb_build_object(
    'actif', private.comptes_pro_actif(p_boutique_id),
    'compte', (select jsonb_build_object(
                 'statut', cp.statut, 'raison_sociale', cp.raison_sociale, 'matricule_fiscal', cp.matricule_fiscal,
                 'metier', cp.metier, 'message', cp.message, 'motif', cp.motif,
                 'demande_le', cp.demande_le, 'decide_le', cp.decide_le,
                 'decide_par', (select u.email from auth.users u where u.id = cp.decide_par))
                 from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = p_client_id),
    'journal', coalesce((
      select jsonb_agg(jsonb_build_object('le', ja.at, 'avant', ja.avant, 'apres', ja.apres,
                                          'auteur', (select u.email from auth.users u where u.id = ja.acteur))
             order by ja.at desc)
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id and ja.action = 'clients.compte_pro' and ja.cible = p_client_id::text), '[]'::jsonb));
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_fidelite_client(p_boutique_id uuid, p_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  return private.fidelite_de(p_boutique_id, p_client_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_liste_devis(p_boutique_id uuid, p_filtre text DEFAULT 'a_chiffrer'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
               order by case when p_filtre = 'a_chiffrer' then b.created_at end,
                        coalesce(b.clos_le, b.envoye_le, b.created_at) desc, b.rang)
          from base b
          join public.clients cl on cl.boutique_id = b.boutique_id and cl.id = b.client_id
         where case p_filtre when 'a_chiffrer' then b.lu = 'demande'
                             when 'envoyes'    then b.lu = 'envoye'
                             when 'acceptes'   then b.lu = 'accepte'
                             else b.lu in ('refuse', 'annule', 'expire') end), '[]'::jsonb))
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_devis(p_boutique_id uuid, p_numero text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_d public.devis;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.numero = p_numero;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'numero', v_d.numero, 'statut', private.statut_devis(v_d.statut, v_d.valide_jusqu_au), 'version', v_d.updated_at,
    'cree_le', v_d.created_at, 'envoye_le', v_d.envoye_le, 'valide_jusqu_au', v_d.valide_jusqu_au, 'clos_le', v_d.clos_le,
    'envoye_par', (select u.email from auth.users u where u.id = v_d.envoye_par),
    'message', v_d.message, 'note', v_d.note_boutique, 'motif', v_d.motif,
    'frais_livraison_millimes', v_d.frais_livraison_millimes,
    'total_millimes', private.total_devis(p_boutique_id, v_d.id),
    'commande', (select c.numero from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id),
    'client', (select jsonb_build_object(
                 'id', cl.id, 'nom', cl.nom, 'telephone', cl.telephone, 'commandes', cl.nb_commandes, 'refus', cl.nb_refus,
                 'niveau_risque', cl.niveau_risque,
                 'pro', (select cp.raison_sociale from public.comptes_pro cp
                          where cp.boutique_id = cl.boutique_id and cp.client_id = cl.id and cp.statut = 'valide'))
                 from public.clients cl where cl.boutique_id = p_boutique_id and cl.id = v_d.client_id),
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'produit_nom', l.produit_nom, 'variante_libelle', l.variante_libelle, 'sku', l.sku,
               'quantite', l.quantite, 'prix_catalogue_millimes', l.prix_catalogue_millimes,
               'prix_actuel_millimes', v.prix_millimes, 'prix_pro_millimes', pp.prix_millimes,
               'prix_devis_millimes', l.prix_devis_millimes, 'stock', v.stock, 'en_vente', v.actif and p.publie,
               'produit_id', v.produit_id)
             order by l.position)
        from public.devis_lignes l
        join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
        join public.produits  p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
       where l.boutique_id = p_boutique_id and l.devis_id = v_d.id), '[]'::jsonb),
    'journal', coalesce((
      select jsonb_agg(jsonb_build_object('le', ja.at, 'action', ja.action, 'apres', ja.apres,
                                          'auteur', (select u.email from auth.users u where u.id = ja.acteur))
             order by ja.at desc)
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id and ja.action like 'devis.%' and ja.cible = v_d.numero), '[]'::jsonb));
end;
$function$;
