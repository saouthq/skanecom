-- =====================================================================
-- LES DÉTAILS DE LA CONSOLE (alpha, console N015, N058, N068 ; nadia N021)
-- =====================================================================
-- N015 : quelqu'un s'est donné un nom (Mon compte), et la console écrivait encore
--   son adresse sous une annonce, une note, une photo importée, une version des
--   conditions. Partout, le nom ; l'adresse, faute de nom (private.nom_affiche).
-- N068 : « vu le » était la dernière connexion : une session dure des semaines, et
--   quelqu'un qui travaille ce matin paraissait absent. Le backoffice note déjà la
--   dernière visite (plateforme.membres_vus) : la console la lit.
-- N058 : un prospect dont le numéro ou l'adresse est déjà celui d'une cliente se
--   dit, avant qu'on lui crée une seconde boutique.
-- N021 : le brouillon des conditions parlait d'un « prix convenu » que personne
--   n'avait convenu, et d'un menu « Export » qui s'appelle « Vos données ». Une
--   version publiée, elle, ne change jamais : à l'exploitant d'en écrire une autre.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Un nom, plutôt qu'une adresse.
-- ---------------------------------------------------------------------

create or replace function public.console_annonces(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.id, 'titre', a.titre, 'texte', a.texte, 'niveau', a.niveau, 'lien', a.lien,
             'debut', a.debut, 'fin', a.fin,
             'etat', case when a.fin is not null and a.fin <= now() then 'finie' when a.debut > now() then 'prevue' else 'en_cours' end,
             'cible', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'nom', b.nom) order by b.nom)
                                  from plateforme.boutiques b where b.id = any (a.cible)), 'null'::jsonb),
             'fermee_par', (select count(*) from plateforme.annonces_fermees f where f.annonce_id = a.id),
             'auteur', private.nom_affiche(a.auteur))
           order by (a.fin is not null and a.fin <= now()), a.debut desc)
      from plateforme.annonces a), '[]'::jsonb);
end;
$$;

create or replace function public.console_chronologie(p_acteur uuid, p_jours integer, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_jours integer := greatest(1, least(coalesce(p_jours, 7), 30));
  v_depuis timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_jours, 7), 30)));
  v_migration text;
  v_fil jsonb;
  v_total integer;
begin
  perform private.console_exige_admin(p_acteur);
  -- La dernière migration jouée sur cette base (Supabase la note ; la base locale aussi, outils/base-locale.sh).
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'select max(version) from supabase_migrations.schema_migrations' into v_migration;
  end if;

  with fil as (
    -- Les mises en ligne (elles touchent toutes les boutiques).
    select m.vue_le as quand, jsonb_build_object(
             'genre', 'version', 'quand', m.vue_le, 'version', m.version, 'titre', m.titre,
             'construite_le', m.construite_le, 'migration', m.migration,
             'retour', exists (select 1 from plateforme.mises_en_ligne p where p.version = m.version and p.id < m.id)) as e
      from plateforme.mises_en_ligne m
     where m.vue_le >= v_depuis
    union all
    -- Les changements de configuration (le journal) : de la boutique, et ceux de toute la plateforme.
    select j.at, jsonb_build_object(
             'genre', 'changement', 'quand', j.at, 'action', j.action, 'cible', j.cible,
             'qui', private.nom_affiche(j.acteur),
             'boutique', case when b.id is null then null else jsonb_build_object('slug', b.slug, 'nom', b.nom, 'demonstration', b.demonstration) end)
      from plateforme.journal_audit j
      left join plateforme.boutiques b on b.id = j.boutique_id
     where j.at >= v_depuis and private.chronologie_retient(j.action)
       and (p_boutique_id is null or j.boutique_id = p_boutique_id or j.boutique_id is null)
    union all
    -- Les pannes, à leur ouverture…
    select i.ouvert_le, jsonb_build_object(
             'genre', 'panne', 'quand', i.ouvert_le, 'type', i.genre, 'cible', i.cible, 'detail', i.detail,
             'clos_le', i.clos_le,
             'boutique', case when b.id is null then null else jsonb_build_object('slug', b.slug, 'nom', b.nom, 'demonstration', b.demonstration) end)
      from plateforme.incidents i
      left join plateforme.boutiques b on b.id = i.boutique_id
     where i.ouvert_le >= v_depuis and (p_boutique_id is null or i.boutique_id = p_boutique_id or i.boutique_id is null)
    union all
    -- … et à leur retour.
    select i.clos_le, jsonb_build_object(
             'genre', 'retabli', 'quand', i.clos_le, 'type', i.genre, 'cible', i.cible, 'ouvert_le', i.ouvert_le,
             'boutique', case when b.id is null then null else jsonb_build_object('slug', b.slug, 'nom', b.nom, 'demonstration', b.demonstration) end)
      from plateforme.incidents i
      left join plateforme.boutiques b on b.id = i.boutique_id
     where i.clos_le >= v_depuis and (p_boutique_id is null or i.boutique_id = p_boutique_id or i.boutique_id is null)
    union all
    -- Les erreurs de l'application, quand elles apparaissent.
    select x.premiere_le, jsonb_build_object(
             'genre', 'erreur', 'quand', x.premiere_le, 'id', x.id, 'surface', x.surface, 'type', x.genre,
             'message', x.message, 'route', coalesce(x.route, x.chemin), 'nombre', x.nombre, 'reglee', x.reglee_le is not null,
             'boutique', case when b.id is null then null else jsonb_build_object('slug', b.slug, 'nom', b.nom, 'demonstration', b.demonstration) end)
      from plateforme.erreurs x
      left join plateforme.boutiques b on b.id = x.boutique_id
     where x.premiere_le >= v_depuis and (p_boutique_id is null or x.boutique_id = p_boutique_id or x.boutique_id is null)
  )
  select (select count(*) from fil),
         coalesce((select jsonb_agg(f.e order by f.quand desc) from (select * from fil order by quand desc limit 300) f), '[]'::jsonb)
    into v_total, v_fil;

  return jsonb_build_object(
    'jours', v_jours,
    'fil', v_fil,
    'total', v_total,
    'migration_base', v_migration,
    -- Les dernières mises en ligne, quelle que soit la période.
    'versions', coalesce((
      select jsonb_agg(jsonb_build_object('version', m.version, 'titre', m.titre, 'construite_le', m.construite_le,
                                          'migration', m.migration, 'vue_le', m.vue_le, 'derniere_vue', m.derniere_vue) order by m.id desc)
        from (select * from plateforme.mises_en_ligne order by id desc limit 8) m), '[]'::jsonb));
end;
$$;

create or replace function public.console_conditions(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_version integer := private.conditions_en_vigueur();
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object(
    'en_vigueur', v_version,
    'texte_en_vigueur', (select c.texte from plateforme.conditions_service c where c.version = v_version),
    'versions', coalesce((select jsonb_agg(jsonb_build_object(
        'version', c.version, 'titre', c.titre, 'changements', c.changements, 'publie_le', c.publie_le,
        'publie_par', private.nom_affiche(c.publie_par),
        'acceptations', (select count(*) from plateforme.conditions_acceptations a where a.version = c.version))
        order by c.version desc)
      from plateforme.conditions_service c where c.publie_le is not null), '[]'::jsonb),
    'brouillon', (select jsonb_build_object('version', c.version, 'titre', c.titre, 'texte', c.texte, 'changements', c.changements,
                                            'modifie_le', c.modifie_le, 'modifie_par', private.nom_affiche(c.modifie_par),
                                            -- Les champs à compléter, écrits entre crochets.
                                            'a_completer', coalesce((select jsonb_agg(distinct m[1]) from regexp_matches(c.texte, '\[([^\]\n]{1,80})\]', 'g') m), '[]'::jsonb))
                    from plateforme.conditions_service c where c.publie_le is null),
    -- Les boutiques qui comptent (pas les démonstrations, ni les fermées) : leur accord.
    'boutiques', coalesce((select jsonb_agg(jsonb_build_object(
        'slug', b.slug, 'nom', b.nom, 'statut', b.statut,
        'accord', (select jsonb_build_object('version', a.version, 'qui', a.qui, 'au_nom_de', a.au_nom_de, 'le', a.accepte_le)
                     from plateforme.conditions_acceptations a where a.boutique_id = b.id order by a.version desc limit 1))
        order by (v_version is not null and not exists (select 1 from plateforme.conditions_acceptations a
                                                          where a.boutique_id = b.id and a.version = v_version)) desc, b.nom)
      from plateforme.boutiques b where not b.demonstration and b.statut <> 'fermee'), '[]'::jsonb));
end;
$$;

create or replace function public.console_lots_photos(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.ligne order by x.cree_le desc), '[]'::jsonb)
    from (select l.cree_le, jsonb_build_object(
                   'id', l.id, 'cree_le', l.cree_le,
                   'qui', private.nom_affiche(l.acteur),
                   'photos', (select count(*) from public.produit_images i where i.boutique_id = l.boutique_id and i.lot_import = l.id),
                   'produits', (select count(distinct i.produit_id) from public.produit_images i
                                 where i.boutique_id = l.boutique_id and i.lot_import = l.id),
                   'retire_le', l.retire_le,
                   'retire_par', private.nom_affiche(l.retire_par)) as ligne
            from plateforme.lots_photos l
           where l.boutique_id = p_boutique_id
           order by l.cree_le desc
           limit 10) x;
$$;

create or replace function public.console_maintenance(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p jsonb := private.maintenance_plateforme();
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object(
    'plateforme', case when v_p is null then null else jsonb_build_object('message', v_p ->> 'message', 'depuis', v_p ->> 'depuis',
                    'par', private.nom_affiche((v_p ->> 'par')::uuid)) end,
    'boutiques', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'message', x.message, 'depuis', x.depuis,
                                                               'par', private.nom_affiche(x.par)) order by x.depuis)
                             from plateforme.maintenances x join plateforme.boutiques b on b.id = x.boutique_id), '[]'::jsonb));
end;
$$;

create or replace function public.console_notes(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id, 'texte', n.texte, 'epinglee', n.epinglee, 'le', n.created_at,
             'rappel', n.rappel, 'rappel_fait_le', n.rappel_fait_le,
             'auteur', private.nom_affiche(n.auteur), 'vous', n.auteur = p_acteur)
           order by n.epinglee desc, n.created_at desc, n.id desc)
      from plateforme.notes_boutique n where n.boutique_id = p_boutique_id), '[]'::jsonb);
end;
$$;

create or replace function public.console_rappels(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', n.id, 'texte', n.texte, 'rappel', n.rappel,
             'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom),
             'auteur', private.nom_affiche(n.auteur))
           order by n.rappel, n.id)
      from plateforme.notes_boutique n join plateforme.boutiques b on b.id = n.boutique_id
     where n.rappel is not null and n.rappel_fait_le is null
       and n.rappel <= (now() at time zone 'Africa/Tunis')::date), '[]'::jsonb);
end;
$$;

create or replace function public.gestion_imports(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return coalesce((
    select jsonb_agg(x.i order by x.created_at desc) from (
      select i.created_at, jsonb_build_object('id', i.id, 'fichier', i.fichier, 'statut', i.statut, 'origine', i.origine, 'created_at', i.created_at,
               'applique_le', i.applique_le, 'annule_le', i.annule_le, 'acteur', private.nom_affiche(coalesce(i.applique_par, i.acteur)),
               'bonnes', coalesce(i.bilan, i.rapport) -> 'bonnes', 'refusees', coalesce(i.bilan, i.rapport) -> 'refusees',
               'annulable', i.statut = 'applique' and i.applique_le > now() - interval '30 days'
                            and exists (select 1 from plateforme.import_traces t where t.import_id = i.id)) as i
        from plateforme.imports i where i.boutique_id = p_boutique_id order by i.created_at desc limit 12) x), '[]'::jsonb);
end;
$$;

create or replace function public.console_consommation(p_acteur uuid, p_mois date default NULL::date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_courant date := private.mois_tunis(now());
  v_mois    date := least(date_trunc('month', coalesce(p_mois, v_courant))::date, v_courant);
  v_fin     date := (v_mois + interval '1 month - 1 day')::date;
  v_jour    timestamptz := date_trunc('day', now() at time zone 'Africa/Tunis') at time zone 'Africa/Tunis';
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object(
    'mois', v_mois,
    'courant', v_mois = v_courant,
    'jours_mois', extract(day from v_fin)::int,
    'jours_ecoules', case when v_mois = v_courant then extract(day from now() at time zone 'Africa/Tunis')::int else extract(day from v_fin)::int end,
    'mois_disponibles', (select jsonb_agg(x.m order by x.m desc)
                           from (select distinct c.mois as m from plateforme.consommations c union select v_courant) x),
    'forfaits', jsonb_build_object(
      'email', (select r.valeur from plateforme.reglages_plateforme r where r.cle = 'envois.forfait_email'),
      'sms', (select r.valeur from plateforme.reglages_plateforme r where r.cle = 'envois.forfait_sms')),
    'aujourdhui', jsonb_build_object(
      'email', (select count(*) from plateforme.envois e where e.canal = 'email' and e.ok and e.le >= v_jour),
      'sms', (select count(*) from plateforme.envois e where e.canal = 'sms' and e.ok and e.le >= v_jour)),
    'totaux', jsonb_build_object(
      'email', (select jsonb_build_object('envoyes', coalesce(sum(c.envoyes), 0), 'refuses', coalesce(sum(c.refuses), 0),
                                          'par_nature', coalesce((select jsonb_object_agg(n.nature, n.envoyes) from (
                                              select c2.nature, sum(c2.envoyes)::int as envoyes from plateforme.consommations c2
                                               where c2.mois = v_mois and c2.canal = 'email' group by c2.nature having sum(c2.envoyes) > 0) n), '{}'::jsonb))
                  from plateforme.consommations c where c.mois = v_mois and c.canal = 'email'),
      'sms', (select jsonb_build_object('envoyes', coalesce(sum(c.envoyes), 0), 'refuses', coalesce(sum(c.refuses), 0),
                                        'par_nature', coalesce((select jsonb_object_agg(n.nature, n.envoyes) from (
                                            select c2.nature, sum(c2.envoyes)::int as envoyes from plateforme.consommations c2
                                             where c2.mois = v_mois and c2.canal = 'sms' group by c2.nature having sum(c2.envoyes) > 0) n), '{}'::jsonb))
                from plateforme.consommations c where c.mois = v_mois and c.canal = 'sms')),
    'skanecom', jsonb_build_object('email', private.conso_canal(null, 'email', v_mois), 'sms', private.conso_canal(null, 'sms', v_mois)),
    'boutiques', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'demonstration', b.demonstration,
               'formule', b.formule, 'formule_nom', f.nom,
               'depassement', coalesce(q.depassement, 'compter'),
               'exception', jsonb_build_object('emails', q.emails_mois, 'sms', q.sms_mois),
               'email', private.conso_canal(b.id, 'email', v_mois),
               'sms', private.conso_canal(b.id, 'sms', v_mois),
               'credits', coalesce((
                 select jsonb_agg(jsonb_build_object('id', k.id, 'canal', k.canal, 'quantite', k.quantite, 'motif', k.motif,
                                                     'le', k.cree_le, 'par', private.nom_affiche(k.cree_par)) order by k.id)
                   from plateforme.credits_envoi k left join auth.users u on u.id = k.cree_par
                  where k.boutique_id = b.id and k.mois = v_mois), '[]'::jsonb))
             order by b.nom)
        from plateforme.boutiques b
        left join plateforme.formules f on f.code = b.formule
        left join plateforme.quotas_boutique q on q.boutique_id = b.id
       where b.statut <> 'fermee'
          or exists (select 1 from plateforme.consommations c where c.boutique_id = b.id and c.mois = v_mois)), '[]'::jsonb),
    'formules', coalesce((
      select jsonb_agg(jsonb_build_object('code', f.code, 'nom', f.nom, 'prix', f.prix_mensuel_millimes,
                                          'emails', f.quota_emails_mois, 'sms', f.quota_sms_mois,
                                          'prix_sms', f.prix_sms_sup_millimes, 'prix_emails', f.prix_emails_sup_millimes,
                                          'boutiques', (select count(*) from plateforme.boutiques b where b.formule = f.code and b.statut <> 'fermee'))
             order by f.position, f.code)
        from plateforme.formules f), '[]'::jsonb)
  );
end;
$$;

create or replace function public.console_mise_en_place(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b             plateforme.boutiques;
  t             public.themes;
  v_manuelles   jsonb;
  v_produits    integer;
  v_publies     integer;
  v_sans_photo  integer;
  v_sans_texte  integer;
  v_premier     timestamptz;
  v_domaine     plateforme.domaines;
  v_transp      text;
  v_whatsapp    text;
  v_branche_le  timestamptz;
  v_legal_manque text[];
  v_legal_le    timestamptz;
  v_membres     integer;
  v_proprio_le  timestamptz;
  v_commandes   integer;
  v_livrees     integer;
  v_refusees    integer;
  v_ouverte_le  timestamptz;
  v_conditions  integer := private.conditions_en_vigueur();
  v_accord      plateforme.conditions_acceptations;
begin
  select * into b from plateforme.boutiques pb where pb.id = p_boutique_id;
  if not found then
    return null;
  end if;
  select * into t from public.themes th where th.boutique_id = p_boutique_id;

  select coalesce(jsonb_object_agg(m.etape, jsonb_build_object('le', m.faite_le, 'par', private.nom_affiche(m.faite_par))), '{}'::jsonb)
    into v_manuelles
    from plateforme.mise_en_place m
    left join auth.users u on u.id = m.faite_par
   where m.boutique_id = p_boutique_id;

  select count(*), count(*) filter (where p.publie),
         count(*) filter (where p.publie and not exists (
           select 1 from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id)),
         count(*) filter (where p.publie and nullif(btrim(coalesce(p.description_fr, '')), '') is null),
         min(p.created_at) filter (where p.publie)
    into v_produits, v_publies, v_sans_photo, v_sans_texte, v_premier
    from public.produits p where p.boutique_id = p_boutique_id;

  select * into v_domaine from plateforme.domaines d
   where d.boutique_id = p_boutique_id and d.type = 'personnalise'
   order by d.principal desc, d.created_at
   limit 1;

  v_transp   := nullif(btrim(private.reglage(p_boutique_id, 'livraison.transporteur') #>> '{}'), '');
  v_whatsapp := nullif(btrim(private.reglage(p_boutique_id, 'contact.whatsapp') #>> '{}'), '');
  select max(r.updated_at) into v_branche_le from public.reglages r
   where r.boutique_id = p_boutique_id and r.cle in ('livraison.transporteur', 'contact.whatsapp');

  select coalesce(array_agg(c order by c) filter (where nullif(btrim(private.reglage(p_boutique_id, c) #>> '{}'), '') is null), '{}')
    into v_legal_manque
    from unnest(array['legal.raison_sociale', 'legal.adresse', 'legal.identifiant_rne', 'legal.matricule_fiscal', 'legal.email']) c;
  select max(r.updated_at) into v_legal_le from public.reglages r
   where r.boutique_id = p_boutique_id and r.cle like 'legal.%';

  select count(*) filter (where m.actif), min(m.created_at) filter (where m.actif and m.role = 'proprietaire')
    into v_membres, v_proprio_le
    from plateforme.membres m where m.boutique_id = p_boutique_id;

  select count(*), count(*) filter (where c.statut = 'livree'), count(*) filter (where c.statut = 'refusee')
    into v_commandes, v_livrees, v_refusees
    from public.commandes c where c.boutique_id = p_boutique_id;

  select max(j.at) into v_ouverte_le from plateforme.journal_audit j
   where j.boutique_id = p_boutique_id and j.action = 'boutique.statut' and j.cible = 'active';

  select * into v_accord from plateforme.conditions_acceptations a
   where a.boutique_id = p_boutique_id order by a.version desc limit 1;

  return jsonb_build_object(
    'creee_le', b.created_at,
    'etapes', jsonb_build_array(
      jsonb_build_object('cle', 'recueil', 'manuelle', true, 'fait', v_manuelles ? 'recueil',
        'le', v_manuelles -> 'recueil' -> 'le', 'par', v_manuelles -> 'recueil' -> 'par'),
      jsonb_build_object('cle', 'marque', 'manuelle', false,
        'fait', coalesce(t.version > 1 or t.logo_chemin is not null, false),
        'le', case when t.version > 1 or t.logo_chemin is not null then t.updated_at end,
        'detail', jsonb_build_object('gabarit', t.code, 'logo', t.logo_chemin is not null)),
      jsonb_build_object('cle', 'catalogue', 'manuelle', false, 'fait', v_publies > 0, 'le', v_premier,
        'detail', jsonb_build_object('produits', v_produits, 'publies', v_publies, 'sans_photo', v_sans_photo, 'sans_description', v_sans_texte)),
      jsonb_build_object('cle', 'domaine', 'manuelle', false, 'fait', v_domaine.hote is not null, 'le', v_domaine.created_at,
        'detail', jsonb_build_object('hote', v_domaine.hote, 'certificat', v_domaine.statut_certificat)),
      jsonb_build_object('cle', 'branchements', 'manuelle', false, 'fait', v_transp is not null and v_whatsapp is not null,
        'le', case when v_transp is not null and v_whatsapp is not null then v_branche_le end,
        'detail', jsonb_build_object('transporteur', v_transp, 'whatsapp', v_whatsapp is not null,
          -- L'état réel du paiement en ligne (revue de Luna n° 2, G9) : le module
          -- allumé ne suffit pas à le dire « actif ».
          'konnect', case
            when not exists (select 1 from plateforme.modules_actifs ma
                              where ma.boutique_id = p_boutique_id and ma.module = 'paiement_en_ligne' and ma.actif) then null
            when not exists (select 1 from plateforme.konnect_comptes kc where kc.boutique_id = p_boutique_id) then 'a_brancher'
            when coalesce((select r.valeur = 'true'::jsonb from public.reglages r
                            where r.boutique_id = p_boutique_id and r.cle = 'paiement.konnect_actif'), false)
              then case when (select kc.mode from plateforme.konnect_comptes kc where kc.boutique_id = p_boutique_id) = 'essai'
                        then 'actif_essai' else 'actif' end
            else 'eteint' end)),
      jsonb_build_object('cle', 'legal', 'manuelle', false, 'fait', cardinality(v_legal_manque) = 0,
        'le', case when cardinality(v_legal_manque) = 0 then v_legal_le end,
        'detail', jsonb_build_object('manquants', to_jsonb(v_legal_manque))),
      -- Les conditions de service : la version en vigueur, acceptée par le propriétaire.
      jsonb_build_object('cle', 'conditions', 'manuelle', false,
        'fait', v_conditions is not null and v_accord.version = v_conditions,
        'le', case when v_conditions is not null and v_accord.version = v_conditions then v_accord.accepte_le end,
        'par', case when v_conditions is not null and v_accord.version = v_conditions then v_accord.qui end,
        'detail', jsonb_build_object('en_vigueur', v_conditions, 'acceptee', v_accord.version)),
      jsonb_build_object('cle', 'equipe', 'manuelle', false, 'fait', v_proprio_le is not null, 'le', v_proprio_le,
        'detail', jsonb_build_object('membres', v_membres)),
      jsonb_build_object('cle', 'commande_test', 'manuelle', true, 'fait', v_manuelles ? 'commande_test',
        'le', v_manuelles -> 'commande_test' -> 'le', 'par', v_manuelles -> 'commande_test' -> 'par',
        'detail', jsonb_build_object('commandes', v_commandes, 'livrees', v_livrees, 'refusees', v_refusees)),
      jsonb_build_object('cle', 'formation', 'manuelle', true, 'fait', v_manuelles ? 'formation',
        'le', v_manuelles -> 'formation' -> 'le', 'par', v_manuelles -> 'formation' -> 'par'),
      jsonb_build_object('cle', 'mise_en_ligne', 'manuelle', false, 'fait', b.statut = 'active',
        'le', case when b.statut = 'active' then v_ouverte_le end)
    ));
end;
$$;

create or replace function public.console_modules(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'code', m.code, 'libelle', m.libelle_fr, 'description', m.description_fr, 'disponible', m.disponible,
      'actif', coalesce(ma.actif, false), 'change_le', ma.active_le, 'change_par', private.nom_affiche(ma.active_par),
      'reglages', (select count(*) from plateforme.reglages_catalogue c where c.module = m.code))
    order by m.position, m.code), '[]'::jsonb)
  from plateforme.modules m
  left join plateforme.modules_actifs ma on ma.boutique_id = p_boutique_id and ma.module = m.code
  left join auth.users u on u.id = ma.active_par;
$$;

create or replace function public.console_vigilances_reportees(p_acteur uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  delete from plateforme.vigilances_reportees r where r.jusqua <= now();
  return coalesce((
    select jsonb_agg(jsonb_build_object('cle', r.cle, 'niveau', r.niveau, 'jusqua', r.jusqua, 'par', private.nom_affiche(r.acteur)) order by r.jusqua)
      from plateforme.vigilances_reportees r
      left join auth.users u on u.id = r.acteur
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 2. La dernière visite, pas la dernière connexion.
-- ---------------------------------------------------------------------

create or replace function public.console_equipe(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', m.user_id,
           'email', u.email,
           'telephone', u.phone,
           'role', m.role,
           'actif', m.actif,
           'lieu_id', m.lieu_id, 'depuis', m.created_at,
           'derniere_connexion', u.last_sign_in_at,
           'vu_le', greatest((select v.vu_le from plateforme.membres_vus v where v.boutique_id = m.boutique_id and v.user_id = m.user_id), u.last_sign_in_at),
           'en_attente', u.email_confirmed_at is null,
           'double_auth', exists (select 1 from auth.mfa_factors f
                                  where f.user_id = m.user_id and f.status::text = 'verified'),
           'lien_possible', private.lien_acces_permis(p_boutique_id, m.user_id))
         order by m.actif desc, m.role, u.email), '[]'::jsonb)
  from plateforme.membres m
  join auth.users u on u.id = m.user_id
  where m.boutique_id = p_boutique_id;
$$;

-- ---------------------------------------------------------------------
-- 3. Ce prospect est déjà client.
-- ---------------------------------------------------------------------
-- Les huit derniers chiffres : « 22 418 305 », « +216 22418305 » et « 0021622418305 » sont le même numéro.
create function private.numero_court(p text)
returns text language sql immutable set search_path = '' as $$
  select case when char_length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) >= 8 then right(regexp_replace(p, '\D', '', 'g'), 8) end
$$;
revoke execute on function private.numero_court(text) from public, anon, authenticated;

create function private.boutiques_de(p_telephone text, p_email text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with traces as (
    select c.boutique_id, private.numero_court(c.telephone) as tel, lower(btrim(c.email)) as email from plateforme.contacts_boutiques c
    union all select c.boutique_id, private.numero_court(c.whatsapp), null from plateforme.contacts_boutiques c
    union all select m.boutique_id, private.numero_court(u.phone), lower(u.email) from plateforme.membres m join auth.users u on u.id = m.user_id where m.actif and m.role in ('proprietaire', 'admin')
    union all select r.boutique_id, private.numero_court(r.valeur #>> '{}'), null from public.reglages r where r.cle in ('contact.telephone', 'contact.whatsapp')
    union all select r.boutique_id, null, lower(btrim(r.valeur #>> '{}')) from public.reglages r where r.cle = 'legal.email'
  )
  select coalesce(jsonb_agg(jsonb_build_object('slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'par', x.par) order by b.nom), '[]'::jsonb)
    from (select t.boutique_id, case when bool_or(t.tel = private.numero_court(p_telephone)) then 'telephone' else 'email' end as par
            from traces t where t.tel = private.numero_court(p_telephone) or t.email = nullif(lower(btrim(p_email)), '')
           group by t.boutique_id) x
    join plateforme.boutiques b on b.id = x.boutique_id
   where not b.demonstration
$$;
revoke execute on function private.boutiques_de(text, text) from public, anon, authenticated;


create or replace function public.console_prospects(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'nom', p.nom, 'contact_nom', p.contact_nom, 'telephone', p.telephone, 'email', p.email,
             'ville', p.ville, 'metier', p.metier, 'metier_nom', m.nom, 'source', p.source, 'etape', p.etape,
             'prochaine_action', p.prochaine_action, 'prochaine_le', p.prochaine_le, 'motif_perte', p.motif_perte,
             'note', p.note, 'boutique', case when b.id is null then null else jsonb_build_object('slug', b.slug, 'nom', b.nom) end,
             'cree_le', p.cree_le, 'modifie_le', p.modifie_le, 'par', private.nom_affiche(p.modifie_par),
             -- (celle qu'il a déjà, quand rien ne les relie encore)
             'clientes', case when p.boutique_id is null then private.boutiques_de(p.telephone, p.email) else '[]'::jsonb end)
           order by (p.etape in ('gagne', 'perdu')), p.prochaine_le nulls last, p.modifie_le desc)
      from plateforme.prospects p
      left join plateforme.metiers m on m.code = p.metier
      left join plateforme.boutiques b on b.id = p.boutique_id
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Le brouillon des conditions, s'il a encore ces phrases.
-- ---------------------------------------------------------------------
update plateforme.conditions_service c
   set texte = replace(replace(c.texte,
         'telle que le backoffice la montre (Réglages → Abonnement), au prix convenu.',
         'telle que le backoffice la montre (Réglages → Abonnement), au prix que montre la page où le commerçant les accepte : hors taxe, tout compris, et la date de la première facture.'),
         'en entier (Réglages → Export)', 'en entier, photos comprises (Réglages → Vos données)')
 where c.publie_le is null and (c.texte like '%au prix convenu.%' or c.texte like '%(Réglages → Export)%');
