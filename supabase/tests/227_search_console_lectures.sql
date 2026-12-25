-- =====================================================================
-- 227 · Ce que Google voit, lu : l'écran de la boutique (« Votre
--       boutique dans Google »), la console (Référencement, toutes les
--       boutiques), les fiches complètes partagées avec « Vos fiches, vues
--       par Google » (…_search_console)
-- =====================================================================
begin;
\ir outils.psql

select plan(37);

-- Les relevés de A : 60 jours, du 7 octobre au 5 décembre 2026 ; la recherche sur son nom les 28 derniers.
insert into public.search_console_etats (boutique_id, etat, propriete, permission, essai_le, releve_le, du, au, historique_depuis)
values (tests.id('A'), 'reliee', 'sc-domain:essai-a.test', 'siteRestrictedUser', now(), now(), '2026-11-08', '2026-12-05', '2026-10-07');
insert into public.search_console_jours (boutique_id, jour, clics, apparitions, ctr, position, nom_clics, nom_apparitions, nom_position)
select tests.id('A'), d::date, 2, 20, 0.1, case when d::date >= '2026-11-08' then 5 else 10 end,
       case when d::date >= '2026-11-08' then 1 end, case when d::date >= '2026-11-08' then 4 end, case when d::date >= '2026-11-08' then 1.5 end
  from generate_series('2026-10-07'::date, '2026-12-05'::date, interval '1 day') d;
insert into public.search_console_requetes (boutique_id, genre, rang, cle, clics, apparitions, ctr, position) values
  (tests.id('A'), 'recherche', 1, 'essai a', 20, 90, 0.22, 1.4),
  (tests.id('A'), 'recherche', 2, 'valise cabine', 3, 200, 0.015, 11.2),
  (tests.id('A'), 'page', 1, 'https://essai-a.test/', 18, 150, 0.12, 4.1);
insert into public.search_console_inspections (boutique_id, adresse, genre, nom, verdict, couverture)
values (tests.id('A'), 'https://essai-a.test/', 'accueil', null, 'PASS', 'Envoyée et indexée');
insert into public.search_console_plans (boutique_id, adresse, lu_le, soumises) values (tests.id('A'), 'https://essai-a.test/sitemap.xml', now(), 2);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'seo.google_verification', '"abcDEF123_-abcDEF123_-abcDEF123_-abcDEF12345"'),
  (tests.id('A'), 'seo.flux_google', 'true');

-- ---------------------------------------------------------------------
-- Les chiffres d'une période : sommes, position pondérée par les apparitions
-- ---------------------------------------------------------------------
select is(private.search_console_periode(tests.id('A'), '2026-11-08', '2026-12-05') - 'du' - 'au',
  '{"jours": 28, "clics": 56, "apparitions": 560, "position": 5.0, "nom_clics": 28, "nom_apparitions": 112, "nom_position": 1.5}'::jsonb,
  'les 28 jours : des sommes, et la position que Google donnerait pour la période');
update public.search_console_jours set apparitions = 60, position = 2 where boutique_id = tests.id('A') and jour = '2026-12-05';
select is(private.search_console_periode(tests.id('A'), '2026-12-04', '2026-12-05') ->> 'position', '2.8',
  'un jour de 60 apparitions en position 2 pèse trois fois plus qu''un jour de 20 en position 5');
update public.search_console_jours set apparitions = 20, position = 5 where boutique_id = tests.id('A') and jour = '2026-12-05';
select is(private.search_console_periode(tests.id('A'), '2026-10-01', '2026-10-06') ->> 'jours', '0', 'avant le suivi : aucun jour, rien d''inventé');
select is(private.search_console_periode(tests.id('A'), '2026-10-01', '2026-10-06') -> 'position', 'null'::jsonb, 'ni position');

-- ---------------------------------------------------------------------
-- L'écran de la boutique
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
create temp table g as select public.gestion_search_console(tests.id('A')) as d;
reset role;
select ok((select (d ->> 'eligible')::boolean from g), 'A se relève (ouverte, un domaine, pas une démonstration)');
select is((select d #>> '{etat,etat}' from g), 'reliee', 'l''équipe lit l''état de la liaison');
select is((select d #>> '{etat,propriete}' from g), 'sc-domain:essai-a.test', 'et la propriété lue');
select is((select jsonb_array_length(d -> 'jours') from g), 56, 'les 56 derniers jours : 28, et les 28 d''avant pour l''évolution');
select is((select d #>> '{jours,0,jour}' from g), '2026-10-11', 'jusqu''au dernier jour complet, pas au-delà');
select is((select d #>> '{recherches,0,cle}' from g), 'essai a', 'les recherches, dans l''ordre');
select is((select d #>> '{pages,0,cle}' from g), 'https://essai-a.test/', 'les pages');
select is((select d #>> '{inspections,0,verdict}' from g), 'PASS', 'l''indexation');
select is((select d #>> '{plans,0,soumises}' from g), '2', 'le plan du site');
select is((select d -> 'rapport_mensuel' from g), 'false'::jsonb, 'le rapport mensuel, éteint par défaut');
select is((select d -> 'dernier_rapport' from g), 'null'::jsonb, 'aucun rapport encore');

select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_search_console(%L) $$, tests.id('A')), '42501', null, 'une autre équipe ne lit pas les chiffres de A');
select is(public.gestion_search_console(tests.id('B')) -> 'etat', 'null'::jsonb, 'B, jamais relevée : aucun état (l''écran montre la marche à suivre)');
select is(jsonb_array_length(public.gestion_search_console(tests.id('B')) -> 'jours'), 0, 'et aucun chiffre');
reset role;
update plateforme.boutiques set demonstration = true where id = tests.id('B');
select tests.connecte('proprio_b');
select is(public.gestion_search_console(tests.id('B')) -> 'eligible', 'false'::jsonb, 'une démonstration : rien à relever, l''écran le dit');
reset role;
update plateforme.boutiques set demonstration = false where id = tests.id('B');
select tests.anonyme();
select throws_ok(format($$ select public.gestion_search_console(%L) $$, tests.id('A')), '42501', null, 'un visiteur : rien');
reset role;

-- ---------------------------------------------------------------------
-- La console : toutes les boutiques
-- ---------------------------------------------------------------------
create temp table c as
  select x from jsonb_array_elements(public.console_referencement(tests.id('admin_plateforme')) -> 'boutiques') x;
create temp view a as select x from c where (x ->> 'id')::uuid = tests.id('A');
select is((select count(*)::int from c where (x ->> 'id')::uuid in (tests.id('A'), tests.id('B'), tests.id('C'))), 3,
  'toutes les boutiques, même suspendues');
select is((select x ->> 'hote' from a), 'essai-a.test', 'le domaine principal');
select is((select x ->> 'type_domaine' from a), 'personnalise', 'et s''il est le sien');
select is((select array[(x ->> 'google')::boolean, (x ->> 'bing')::boolean, (x ->> 'flux')::boolean] from a), array[true, false, true],
  'Google validé, Bing non, le flux allumé : les réglages de la boutique');
select is((select x #>> '{search_console,etat}' from a), 'reliee', 'Search Console reliée');
select is((select x #>> '{search_console,periode,apparitions}' from a), '560', 'et son dernier relevé : les apparitions des 28 jours');
select is((select x #>> '{search_console,periode,clics}' from a), '56', 'les clics');
select is((select x -> 'search_console' from c where (x ->> 'id')::uuid = tests.id('B')), 'null'::jsonb, 'B, jamais essayée : rien');
select is((select x #>> '{vitesse,lcp,n}' from a), '0', 'la vitesse sur téléphone : rien de mesuré');
select ok((select (x ->> 'eligible')::boolean and not (x ->> 'demonstration')::boolean from a), 'référençable');
select ok((select not (x ->> 'eligible')::boolean from c where (x ->> 'id')::uuid = tests.id('C')), 'C, suspendue : non');

-- Les fiches complètes : la logique de « Vos fiches, vues par Google », partagée.
select tests.connecte('proprio_a');
create temp table r as select public.gestion_referencement(tests.id('A')) as d;
reset role;
select is((select (x -> 'fiches') - 'manques' from a), (select jsonb_build_object('total', d -> 'total', 'pretes', d -> 'pretes') from r),
  'les fiches complètes : les mêmes que celles de l''écran de la boutique');
select is(private.referencement_bilan(tests.id('A')) ->> 'total',
  (select count(*)::text from public.produits where boutique_id = tests.id('A') and publie), 'chaque fiche publiée, et elles seules');
select ok(private.referencement_complete(array['photo_unique', 'code_barres']) and not private.referencement_complete(array['marque']),
  'une fiche complète : ni bloquant ni important (une seule photo, sans code-barres : de simples conseils)');
select is((select array_agg(p order by p) from private.referencement_juges(tests.id('A')) j, unnest(j.problemes) p where j.slug = 'valise-cabine'),
  (select array_agg(p order by p) from r, jsonb_array_elements(d -> 'fiches') f, jsonb_array_elements_text(f -> 'problemes') p where f ->> 'slug' = 'valise-cabine'),
  'ce qui manque à une fiche : le même jugement des deux côtés');

-- Qui l'appelle
select tests.service();
select throws_ok(format($$ select public.console_referencement(%L) $$, tests.id('proprio_a')), '42501', null,
  'la base revérifie l''administrateur : un propriétaire de boutique n''y lit rien');
reset role;
select tests.connecte('proprio_a');
select throws_ok(format($$ select public.console_referencement(%L) $$, tests.id('admin_plateforme')), '42501', null,
  'réservée à la clé de service : un membre, même en se disant administrateur, non');
reset role;

select * from finish();
rollback;
