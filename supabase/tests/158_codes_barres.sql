-- =====================================================================
-- 158 · Les codes-barres : poser, retrouver, unicité, rôles
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_code_barres(tests.id('A'), tests.id('variante_a'), '3253561234567') $$,
  'le propriétaire pose un code-barres');
select is(public.gestion_trouver_code(tests.id('A'), '3253561234567') ->> 'variante_id', tests.id('variante_a')::text,
  'le code retrouve sa déclinaison');
select is(public.gestion_trouver_code(tests.id('A'), lower((select sku from public.variantes where id = tests.id('variante_a')))) ->> 'variante_id',
  tests.id('variante_a')::text, 'une référence lue (minuscules) retrouve aussi sa déclinaison');
select is(public.gestion_trouver_code(tests.id('A'), '0000000000000'), null::jsonb, 'un code inconnu : rien');
-- La douchette d'un inventaire disait « pas dans ce rayon » pour un code inconnu comme pour un article d'à côté (N091).
select is(public.gestion_trouver_code(tests.id('A'), '3253561234567') ->> 'rayon',
  (select coalesce(c.nom_fr, c.nom_ar) from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
     join public.categories c on c.boutique_id = p.boutique_id and c.id = p.categorie_id where v.id = tests.id('variante_a')),
  'le code dit dans quel rayon l''article est rangé');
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
