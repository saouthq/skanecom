-- =====================================================================
-- 169 · Les démonstrations qui vendent : « Vous voulez la même ? »
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

reset role;
update plateforme.boutiques set demonstration = true where id = tests.id('A');
update plateforme.boutiques set demonstration = false where id = tests.id('B');

select tests.anonyme();
select throws_ok($$ select public.demonstration_demander(tests.id('A'), 'Chaussures Ben Salah', 'Nizar', '20 123 456', 'x') $$,
  '42501', null, 'un visiteur n''appelle pas la fonction : le serveur seul écrit');

reset role; set local role service_role;
select throws_ok($$ select public.demonstration_demander(tests.id('B'), 'Chaussures Ben Salah', 'Nizar', '20 123 456', 'x') $$,
  '23514', null, 'une boutique cliente : refusé (ce n''est pas une démonstration)');
select throws_ok($$ select public.demonstration_demander(tests.id('A'), ' ', 'Nizar', '20 123 456', 'x') $$,
  '23514', null, 'sans nom de commerce : refusé');
select throws_ok($$ select public.demonstration_demander(tests.id('A'), 'Chaussures Ben Salah', 'Nizar', '12', 'x') $$,
  '23514', null, 'un numéro illisible : refusé');
select isnt(public.demonstration_demander(tests.id('A'), 'Chaussures  Ben Salah', 'Nizar', '20 123 456', 'x') ->> 'prospect', null,
  'la demande devient un prospect');
reset role;
select results_eq($$ select nom, contact_nom, telephone, source, etape from plateforme.prospects where telephone = '+21620123456' $$,
  $$ values ('Chaussures Ben Salah'::text, 'Nizar'::text, '+21620123456'::text, 'site'::text, 'a_contacter'::text) $$,
  'noté proprement : le commerce, la personne, le numéro, venu du site, à contacter');
select is((select prochaine_le from plateforme.prospects where telephone = '+21620123456'), (now() at time zone 'Africa/Tunis')::date,
  'à rappeler aujourd''hui : il remonte en tête de la liste');

set local role service_role;
select public.demonstration_demander(tests.id('A'), 'Chaussures Ben Salah', 'Nizar', '20123456', 'x');
reset role;
select is((select count(*)::int from plateforme.prospects where telephone = '+21620123456'), 1,
  'le même numéro qui redemande dans la journée : toujours un seul prospect');

set local role service_role;
select public.demonstration_demander(tests.id('A'), 'Essai ' || g, null, '2012345' || g, 'x') from generate_series(1, 3) g;
select throws_ok($$ select public.demonstration_demander(tests.id('A'), 'Encore un', null, '20123459', 'x') $$,
  '23514', null, 'cinq demandes du même visiteur dans l''heure : la sixième attend');

select * from finish();
rollback;
