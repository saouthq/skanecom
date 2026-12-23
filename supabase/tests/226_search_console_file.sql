-- =====================================================================
-- 226 · Google Search Console : les réglages, la file de la tâche de
--       fond, le relevé noté, qui le lit (…_search_console)
-- =====================================================================
begin;
\ir outils.psql

select plan(57);

-- Les boutiques du jeu de démo (chargé en CI) relevées « aujourd'hui » : seules A et B sont dues ici.
insert into public.search_console_etats (boutique_id, etat, essai_le)
select g.boutique_id, 'introuvable', now() from private.search_console_eligibles() g
 where g.boutique_id not in (tests.id('A'), tests.id('B'));

-- Un relevé tel que lib/search-console.ts l'envoie.
create function pg_temp.releve(p_jours jsonb default null) returns jsonb language sql as $$
  select jsonb_build_object(
    'etat', 'reliee', 'propriete', 'sc-domain:essai-a.test', 'permission', 'siteRestrictedUser', 'detail', null,
    'du', '2026-11-08', 'au', '2026-12-05', 'historique_depuis', '2025-08-14',
    'jours', coalesce(p_jours, jsonb_build_array(
      jsonb_build_object('jour', '2026-12-04', 'clics', 3, 'apparitions', 40, 'ctr', 0.075, 'position', 8.5, 'nom_clics', 2, 'nom_apparitions', 5, 'nom_position', 1.2),
      jsonb_build_object('jour', '2026-12-05', 'clics', 5, 'apparitions', 60, 'ctr', 0.0833, 'position', 7.0, 'nom_clics', 3, 'nom_apparitions', 7, 'nom_position', 1.0))),
    'recherches', jsonb_build_array(jsonb_build_object('cle', 'essai a', 'clics', 5, 'apparitions', 12, 'ctr', 0.41, 'position', 1.1),
                                    jsonb_build_object('cle', 'valise cabine', 'clics', 1, 'apparitions', 30, 'ctr', 0.03, 'position', 9.4)),
    'pages', jsonb_build_array(jsonb_build_object('cle', 'https://essai-a.test/', 'clics', 6, 'apparitions', 42, 'ctr', 0.14, 'position', 3.2)),
    'plans', jsonb_build_array(jsonb_build_object('adresse', 'https://essai-a.test/sitemap.xml', 'soumis_le', '2026-11-20T10:00:00Z',
                                                  'lu_le', '2026-12-06T08:00:00Z', 'en_attente', false, 'index_de_plans', false,
                                                  'erreurs', '0', 'avertissements', 0, 'soumises', 42)),
    'inspections', jsonb_build_array(
      jsonb_build_object('adresse', 'https://essai-a.test/', 'genre', 'accueil', 'nom', null, 'verdict', 'PASS', 'couverture', 'Envoyée et indexée',
                         'indexation', 'INDEXING_ALLOWED', 'robots', 'ALLOWED', 'exploration', 'SUCCESSFUL', 'explore_le', '2026-12-01T09:00:00Z',
                         'canonique_google', 'https://essai-a.test/'),
      jsonb_build_object('adresse', 'https://essai-a.test/produit/valise-cabine', 'genre', 'fiche', 'nom', 'Valise cabine', 'verdict', 'NEUTRAL',
                         'couverture', 'Explorée, actuellement non indexée', 'explore_le', null)))
$$;
create function pg_temp.dues() returns setof uuid language sql as $$
  select d.boutique_id from private.search_console_dues() d where d.boutique_id in (tests.id('A'), tests.id('B'), tests.id('C')) order by 1
$$;

-- ---------------------------------------------------------------------
-- Les deux réglages : la propriété (vide), le rapport mensuel (éteint)
-- ---------------------------------------------------------------------
select is((select defaut from plateforme.reglages_catalogue where cle = 'seo.search_console_propriete'), '""'::jsonb,
  'seo.search_console_propriete : vide par défaut (la propriété se cherche seule)');
select is((select defaut from plateforme.reglages_catalogue where cle = 'seo.rapport_mensuel'), 'false'::jsonb,
  'seo.rapport_mensuel : éteint par défaut (un doute → un réglage, éteint)');
select ok((select bool_and(not public and modifiable_boutique) from plateforme.reglages_catalogue
            where cle in ('seo.search_console_propriete', 'seo.rapport_mensuel')),
  'deux réglages de la boutique, que la vitrine ne lit pas');
select lives_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.search_console_propriete', '"sc-domain:essai-b.test"') $$, tests.id('B')),
  'une propriété de domaine se règle');
select lives_ok(format($$ update public.reglages set valeur = '"https://www.essai-b.test/"' where boutique_id = %L and cle = 'seo.search_console_propriete' $$, tests.id('B')),
  'une propriété d''adresse (avec sa barre finale) se règle');
select throws_ok(format($$ update public.reglages set valeur = '"essai-b.test"' where boutique_id = %L and cle = 'seo.search_console_propriete' $$, tests.id('B')),
  '23514', null, 'un nom de domaine nu : refusé (l''écran le met en forme avant)');
select throws_ok(format($$ update public.reglages set valeur = '"https://www.essai-b.test"' where boutique_id = %L and cle = 'seo.search_console_propriete' $$, tests.id('B')),
  '23514', null, 'une adresse sans barre finale : refusée, comme Search Console l''écrit');
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_enregistrer_reglages(%L, '{"seo.rapport_mensuel": true, "seo.search_console_propriete": ""}') $$, tests.id('A')),
  'le propriétaire les règle depuis ses Réglages');
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_enregistrer_reglages(%L, '{"seo.rapport_mensuel": false}') $$, tests.id('A')),
  '42501', null, 'la préparation ne les règle pas');
reset role;

-- ---------------------------------------------------------------------
-- Qui se relève : les boutiques ouvertes, pas les démonstrations
-- ---------------------------------------------------------------------
select set_eq($$ select boutique_id from private.search_console_eligibles() where boutique_id in (tests.id('A'), tests.id('B'), tests.id('C')) $$,
  format($$ values (%L::uuid), (%L::uuid) $$, tests.id('A'), tests.id('B')),
  'A et B (ouvertes, avec un domaine) se relèvent ; C (suspendue), non');
update plateforme.boutiques set demonstration = true where id = tests.id('B');
select ok(not exists (select 1 from private.search_console_eligibles() where boutique_id = tests.id('B')), 'une démonstration ne se relève jamais');
update plateforme.boutiques set demonstration = false where id = tests.id('B');
update plateforme.domaines set hote = 'essai-b.exemple.workers.dev' where hote = 'essai-b.test';
select ok(not exists (select 1 from private.search_console_eligibles() where boutique_id = tests.id('B')), 'ni une boutique servie sur l''adresse de l''aperçu (workers.dev)');
update plateforme.domaines set hote = 'essai-b.test' where hote = 'essai-b.exemple.workers.dev';
select is((select hote from private.search_console_eligibles() where boutique_id = tests.id('A')), 'essai-a.test', 'avec son adresse principale');

-- ---------------------------------------------------------------------
-- La file : dues, prises, puis relevées une fois par jour
-- ---------------------------------------------------------------------
select is(array(select pg_temp.dues()), array(select unnest(array[tests.id('A'), tests.id('B')]) order by 1), 'jamais relevées : A et B sont dues');
select is(private.search_console_dus(), 2, 'la console compte deux relevés dus');
select is(private.search_console_restants(), 2, 'deux en file');
select is((select x ->> 'tache' from jsonb_array_elements(public.console_taches(tests.id('admin_plateforme')) -> 'taches') x where x ->> 'tache' = 'search_console'),
  'search_console', 'la tâche est lue par la console');
select is((select (x ->> 'dus')::int from jsonb_array_elements(public.console_taches(tests.id('admin_plateforme')) -> 'taches') x where x ->> 'tache' = 'search_console'),
  2, 'avec ses relevés dus (private.search_console_dus, remplacée)');

select tests.service();
create temp table pris as select x from jsonb_array_elements(public.search_console_prendre(1)) x;
reset role;
select is((select count(*)::int from pris), 1, 'le tour prend une boutique à la fois');
select is((select x ->> 'hote' from pris), (select hote from plateforme.domaines where boutique_id = (select (x ->> 'id')::uuid from pris) and principal),
  'avec son adresse principale');
select is(private.search_console_dus(), 1, 'prise : elle n''est plus « due maintenant »');
select is(private.search_console_restants(), 2, 'mais reste en file tant qu''elle n''est pas relevée');
select tests.service();
select is(jsonb_array_length(public.search_console_prendre(5)), 1, 'un second tour ne reprend pas celle qu''un autre relève');
select is(jsonb_array_length(public.search_console_prendre(5)), 0, 'plus rien à prendre');
reset role;
update public.search_console_etats set pris_le = now() - interval '20 minutes' where boutique_id = tests.id('A');
select tests.service();
select is((select (x ->> 'id')::uuid from jsonb_array_elements(public.search_console_prendre(5)) x), tests.id('A'),
  'prise il y a vingt minutes sans être notée (un tour tombé) : de nouveau à prendre');
reset role;

-- Ce que le tour reçoit : la propriété réglée (ou rien), les fiches récentes.
update public.search_console_etats set pris_le = null where boutique_id in (tests.id('A'), tests.id('B'));
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'seo.search_console_propriete', '"sc-domain:essai-a.test"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
delete from public.reglages where boutique_id = tests.id('B') and cle = 'seo.search_console_propriete';
select tests.service();
create temp table pris_ab as select x from jsonb_array_elements(public.search_console_prendre(5)) x;
create temp table a_prendre as select x from pris_ab where (x ->> 'id')::uuid = tests.id('A');
reset role;
select is((select count(*)::int from pris_ab where (x ->> 'id')::uuid in (tests.id('A'), tests.id('B'))), 2, 'libérées : A et B reprises ensemble');
select is((select x ->> 'propriete_forcee' from a_prendre), 'sc-domain:essai-a.test',
  'seo.search_console_propriete rempli : le tour reçoit la propriété réglée, la seule qu''il lira');
select ok((select x ? 'propriete_forcee' and x -> 'propriete_forcee' = 'null'::jsonb from pris_ab where (x ->> 'id')::uuid = tests.id('B')),
  'seo.search_console_propriete vide : rien de réglé, le tour la cherche lui-même');
select is((select x #>> '{fiches,0,slug}' from a_prendre), 'valise-cabine', 'les fiches publiées les plus récentes, pour l''indexation');
select ok((select bool_and(f ->> 'slug' <> 'brouillon') from a_prendre, jsonb_array_elements(x -> 'fiches') f), 'jamais un brouillon');

-- ---------------------------------------------------------------------
-- Le relevé noté
-- ---------------------------------------------------------------------
select tests.service();
select lives_ok(format($$ select public.search_console_noter(%L, pg_temp.releve()) $$, tests.id('A')), 'le serveur note le relevé de A');
reset role;
select is((select etat || ' ' || propriete || ' ' || au from public.search_console_etats where boutique_id = tests.id('A')),
  'reliee sc-domain:essai-a.test 2026-12-05', 'A est reliée : sa propriété, son dernier jour complet');
select ok((select pris_le is null and essai_le > now() - interval '1 minute' and releve_le is not null from public.search_console_etats where boutique_id = tests.id('A')),
  'essayée, relevée, libérée');
select is((select count(*)::int from public.search_console_jours where boutique_id = tests.id('A')), 2, 'deux jours gardés');
select is((select array[clics, apparitions, nom_apparitions] from public.search_console_jours where boutique_id = tests.id('A') and jour = '2026-12-05'),
  array[5, 60, 7], 'les chiffres du jour, tels que Google les a donnés');
select is((select string_agg(cle, ', ' order by rang) from public.search_console_requetes where boutique_id = tests.id('A') and genre = 'recherche'),
  'essai a, valise cabine', 'les recherches, dans l''ordre de Google');
select is((select soumises from public.search_console_plans where boutique_id = tests.id('A')), 42, 'le plan du site, ses pages soumises');
select is((select verdict from public.search_console_inspections where boutique_id = tests.id('A') and genre = 'accueil'), 'PASS', 'l''accueil, dans l''index');
select ok(not exists (select 1 from pg_temp.dues() d where d = tests.id('A')), 'relevée aujourd''hui : plus due');

-- Le lendemain : les jours se complètent, une liste absente garde la précédente, une présente la remplace.
select tests.service();
select public.search_console_noter(tests.id('A'), (pg_temp.releve(jsonb_build_array(
  jsonb_build_object('jour', '2026-12-05', 'clics', 6, 'apparitions', 61, 'position', 7.1, 'nom_clics', 3, 'nom_apparitions', 7, 'nom_position', 1),
  jsonb_build_object('jour', '2026-12-06', 'clics', -4, 'apparitions', '12', 'position', 'n''importe', 'nom_clics', null)))
  - 'plans') || jsonb_build_object('recherches', '[]'::jsonb, 'historique_depuis', '2025-09-01'));
reset role;
select is((select count(*)::int from public.search_console_jours where boutique_id = tests.id('A')), 3, 'un jour de plus ; celui d''hier mis à jour, pas doublé');
select is((select clics from public.search_console_jours where boutique_id = tests.id('A') and jour = '2026-12-05'), 6, 'Google a fini de compter : le chiffre suit');
select is((select array[clics, apparitions]::text || coalesce(position::text, 'null') from public.search_console_jours where boutique_id = tests.id('A') and jour = '2026-12-06'),
  '{0,12}null', 'un nombre négatif compte zéro, une position illisible reste inconnue (rien d''inventé)');
select is((select count(*)::int from public.search_console_plans where boutique_id = tests.id('A')), 1, 'les plans non relus gardent le dernier relevé');
select is((select count(*)::int from public.search_console_requetes where boutique_id = tests.id('A') and genre = 'recherche'), 0, 'les recherches relues (vides) remplacent les précédentes');
select is((select historique_depuis from public.search_console_etats where boutique_id = tests.id('A')), '2025-08-14'::date,
  'le premier jour demandé reste le plus ancien');

-- Plus de propriété lisible, puis une erreur de Google.
select tests.service();
select public.search_console_noter(tests.id('A'), '{"etat": "introuvable", "propriete": null, "detail": "Aucune propriété Search Console de essai-a.test n''est ouverte au compte de SkanEcom."}');
reset role;
select is((select etat || ' / ' || coalesce(propriete, '—') || ' / ' || au from public.search_console_etats where boutique_id = tests.id('A')),
  'introuvable / — / 2026-12-05', 'introuvable : la propriété n''est plus dite, le dernier relevé reste');
select is((select count(*)::int from public.search_console_jours where boutique_id = tests.id('A')), 3, 'l''historique est gardé');
select tests.service();
select public.search_console_noter(tests.id('B'), '{"etat": "erreur", "propriete": "https://www.essai-b.test/", "detail": "accès refusé par Google (HTTP 403)"}');
reset role;
update public.search_console_etats set essai_le = now() - interval '4 hours' where boutique_id = tests.id('B');
select ok(exists (select 1 from pg_temp.dues() d where d = tests.id('B')), 'en erreur depuis trois heures : de nouveau due');
-- « Il y a une heure », mais dans la journée : passé minuit à Tunis, chaque boutique est de nouveau due.
update public.search_console_etats set essai_le = greatest(now() - interval '1 hour', date_trunc('day', now() at time zone 'Africa/Tunis') at time zone 'Africa/Tunis') where boutique_id = tests.id('B');
select ok(not exists (select 1 from pg_temp.dues() d where d = tests.id('B')), 'en erreur depuis une heure : pas encore');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('B'), 'seo.search_console_propriete', '"sc-domain:essai-b.test"');
select ok(exists (select 1 from pg_temp.dues() d where d = tests.id('B')), 'la propriété réglée change : relevée au tour suivant, sans attendre');
select tests.service();
select throws_ok(format($$ select public.search_console_noter(%L, '{"etat": "peut-etre"}') $$, tests.id('A')), '23514', null, 'un état inconnu : refusé');
select throws_ok($$ select public.search_console_noter(gen_random_uuid(), '{"etat": "reliee"}') $$, 'P0002', null, 'une boutique inconnue : refusée');
reset role;

-- ---------------------------------------------------------------------
-- Qui lit, qui écrit
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select is((select count(*)::int from public.search_console_jours where boutique_id = tests.id('A')), 3, 'toute l''équipe de A lit ses chiffres');
select tests.connecte('proprio_b');
select is((select count(*)::int from public.search_console_jours where boutique_id = tests.id('A'))
        + (select count(*)::int from public.search_console_etats where boutique_id = tests.id('A')), 0, 'une autre équipe n''en voit rien');
select throws_ok(format($$ insert into public.search_console_jours (boutique_id, jour, clics, apparitions) values (%L, '2026-12-07', 999, 999) $$, tests.id('B')),
  '42501', null, 'personne n''écrit un chiffre à la place de Google, pas même pour sa boutique');
select tests.anonyme();
select is((select count(*)::int from public.search_console_inspections), 0, 'un visiteur n''en voit rien');
reset role;
select ok(not has_function_privilege('authenticated', 'public.search_console_noter(uuid, jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.search_console_prendre(integer)', 'execute')
          and has_function_privilege('service_role', 'public.search_console_prendre(integer)', 'execute'),
  'la file et le relevé : au serveur seul');

select * from finish();
rollback;
