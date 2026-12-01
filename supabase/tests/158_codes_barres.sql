-- =====================================================================
-- 158 · Les codes-barres : poser, retrouver, unicité, rôles
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_code_barres(tests.id('A'), tests.id('variante_a'), '3253561234567') $$,
  'le propriétaire pose un code-barres');
select is(public.gestion_trouver_code(tests.id('A'), '3253561234567') ->> 'variante_id', tests.id('variante_a')::text,
  'le code retrouve sa déclinaison');
select is(public.gestion_trouver_code(tests.id('A'), lower((select sku from public.variantes where id = tests.id('variante_a')))) ->> 'variante_id',
  tests.id('variante_a')::text, 'une référence lue (minuscules) retrouve aussi sa déclinaison');
select is(public.gestion_trouver_code(tests.id('A'), '0000000000000'), null::jsonb, 'un code inconnu : rien');
select throws_ok($$ select public.gestion_enregistrer_code_barres(tests.id('A'),
  (select id from public.variantes where boutique_id = tests.id('A') and id <> tests.id('variante_a') limit 1), '3253561234567') $$,
  '23505', null, 'deux déclinaisons, un même code : non');
select throws_ok($$ select public.gestion_enregistrer_code_barres(tests.id('A'), tests.id('variante_a'), 'a b') $$,
  '23514', null, 'un code illisible : non');
reset role;

-- Le code d'une boutique ne se trouve pas depuis une autre.
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_trouver_code(tests.id('A'), '3253561234567') $$, '42501', null,
  'une autre boutique ne lit pas les codes');
reset role;

select * from finish();
rollback;
