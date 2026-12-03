-- =====================================================================
-- 193 · L'identité légale contrôlée (migration …_controles_legaux) :
--       matricule fiscal, identifiant RNE et e-mail légal, comme au tunnel.
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.matricule_fiscal": "abc"}') $$,
  'Le matricule fiscal : sept chiffres et une lettre%', 'un matricule « abc » est refusé');
select throws_like($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.matricule_fiscal": "123456/A"}') $$,
  'Le matricule fiscal%', 'six chiffres : refusé');
select lives_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.matricule_fiscal": "1234567A/M/000"}') $$,
  'le matricule écrit comme sur la carte : accepté');
select lives_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.matricule_fiscal": "1234567 a m 000"}') $$,
  'les séparateurs s''écrivent comme on veut');
select throws_like($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.identifiant_rne": "12"}') $$,
  'L''identifiant RNE%', 'un RNE « 12 » est refusé');
select lives_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.identifiant_rne": "1234567A"}') $$,
  'un RNE de sept chiffres et une lettre : accepté');
select throws_like($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.email": "pas-une-adresse"}') $$,
  'L''adresse électronique légale%', 'une adresse sans @ est refusée');
select lives_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.email": "contact@boutique.tn", "legal.identifiant_rne": ""}') $$,
  'une vraie adresse, et un champ vidé : acceptés');
select is((select valeur #>> '{}' from public.reglages where boutique_id = tests.id('A') and cle = 'legal.matricule_fiscal'), '1234567 a m 000',
  'le matricule gardé tel qu''il a été écrit');

select * from finish();
rollback;
