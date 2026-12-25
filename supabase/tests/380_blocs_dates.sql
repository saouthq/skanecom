-- =====================================================================
-- 380 · Les blocs datés : un bloc, une bannière, l'annonce finissent un
--       jour ; l'ouverture dit sa suite ; les vitrines du jour se
--       renouvellent à minuit (alpha, Nadia N104).
-- =====================================================================
begin;
\ir outils.psql

select plan(25);

create function pg_temp.pose(p text) returns text language sql as $f$
  select format($$ update public.themes set sections = %L::jsonb where boutique_id = %L $$, p, tests.id('A'));
$f$;

select lives_ok(pg_temp.pose('[
  {"type": "hero", "textes": {"titre_fr": "−20 % sur les robes"}, "jusquau": "2027-01-31",
   "apres": {"textes": {"titre_fr": "La collection d''hiver"}, "lien": "/nouveautes", "image": {"chemin": "essai-a/accueil/hiver.webp"}}},
  {"type": "texte", "textes": {"titre_fr": "Livraison offerte"}, "jusquau": "2027-02-14"},
  {"type": "bannieres", "diapos": [{"textes": {"titre_fr": "Soldes"}, "jusquau": "2027-01-31"}, {"textes": {"titre_fr": "Printemps"}}]}]'),
  'une ouverture, un texte et une bannière datés, et la suite de l''ouverture');
select is(public.boutique_publique('essai-a') #>> '{theme,sections,0,apres,textes,titre_fr}', 'La collection d''hiver', 'la vitrine lit la date et la suite');

select throws_ok(pg_temp.pose('[{"type": "texte", "jusquau": "31/01/2027"}]'), '23514', null, 'un jour mal écrit : refusé');
select throws_ok(pg_temp.pose('[{"type": "texte", "jusquau": "2027-02-30"}]'), '23514', null, 'un 30 février : refusé');
select throws_ok(pg_temp.pose('[{"type": "texte", "jusquau": 20270131}]'), '23514', null, 'un nombre : refusé');
select throws_ok(pg_temp.pose('[{"type": "bannieres", "diapos": [{"textes": {"titre_fr": "x"}, "jusquau": "demain"}]}]'), '23514', null, 'une bannière au jour illisible : refusée');
select throws_ok(pg_temp.pose('[{"type": "entrees", "diapos": [{"textes": {"titre_fr": "x"}, "jusquau": "2027-01-31"}, {}]}]'), '23514', null, 'une entrée ne se date pas');
select throws_ok(pg_temp.pose('[{"type": "texte", "jusquau": "2027-01-31", "apres": {"textes": {"titre_fr": "x"}}}]'), '23514', null, 'une suite ailleurs que sur l''ouverture : refusée');
select throws_ok(pg_temp.pose('[{"type": "hero", "apres": {"textes": {"titre_fr": "x"}}}]'), '23514', null, 'une suite sans dernier jour : refusée');
select throws_ok(pg_temp.pose('[{"type": "hero", "jusquau": "2027-01-31", "apres": {"lien": "https://ailleurs.example"}}]'), '23514', null, 'une suite qui mène ailleurs : refusée');
select throws_ok(pg_temp.pose('[{"type": "hero", "jusquau": "2027-01-31", "apres": {"image": {"chemin": "essai-b/accueil/x.webp"}}}]'), '23514', null, 'la photo d''une autre boutique dans la suite : refusée');
select throws_ok(pg_temp.pose('[{"type": "hero", "jusquau": "2027-01-31", "apres": {"jusquau": "2027-02-28"}}]'), '23514', null, 'une suite ne finit pas à son tour');

select is((select array_agg(c order by c) from private.photos_sections(
    '[{"type": "hero", "image": {"chemin": "essai-a/accueil/a.webp"}, "apres": {"image": {"chemin": "essai-a/accueil/b.webp"}}}]'::jsonb) c),
  array['essai-a/accueil/a.webp', 'essai-a/accueil/b.webp'], 'la photo de la suite est une photo employée');
select ok('essai-a/accueil/hiver.webp' = any(private.fichiers_theme(t)), 'elle compte aussi parmi les fichiers du thème')
  from public.themes t where t.boutique_id = tests.id('A');

-- L'annonce.
select is((select r.defaut #>> '{}' from plateforme.reglages_catalogue r where r.cle = 'vitrine.annonce_jusquau'), '', 'le dernier jour de l''annonce : vide d''office');
select lives_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'vitrine.annonce_jusquau', '"2027-01-31"') $$, tests.id('B')), 'une annonce datée');
select throws_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'vitrine.annonce_jusquau', '"dimanche"') $$, tests.id('A')), '23514', 'Dernier jour de l''annonce illisible', 'un jour illisible : refusé, et dit');
select ok('vitrine.annonce_jusquau' = any(private.reglages_editeur()), 'l''éditeur de la vitrine la règle');

-- Les vitrines à renouveler, le lendemain à minuit (Tunis).
update plateforme.boutiques set statut = 'active' where id in (tests.id('A'), tests.id('B'));
select is(public.vitrines_du_jour('2027-01-31 23:20+00') @> '["essai-a", "essai-b"]', true, 'minuit vingt le 1er février : l''ouverture de A et l''annonce de B viennent de finir');
select is(public.vitrines_du_jour('2027-01-31 22:20+00') ?| array['essai-a', 'essai-b'], false, 'une heure avant minuit : rien encore');
select is(public.vitrines_du_jour('2027-02-01 08:00+00'), '[]'::jsonb, 'à neuf heures : c''est déjà fait');
select is(public.vitrines_du_jour('2027-02-15 00:30+00') ?| array['essai-a'], true, 'le 15 février : le texte de A a fini la veille');
select is(public.vitrines_du_jour('2027-02-15 00:30+00') ? 'essai-b', false, 'l''annonce de B est finie depuis longtemps');
select tests.anonyme();
select throws_ok($$ select public.vitrines_du_jour() $$, '42501', null, 'un visiteur ne la lit pas');
select throws_ok($$ select private.jour_ecrit('2027-01-31') $$, '42501', null, 'ni les fonctions privées');

select * from finish();
rollback;
