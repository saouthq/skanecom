-- =====================================================================
-- 147 · Le catalogue du backoffice, par rayon et par marque
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

-- Un rayon « Outillage » et son sous-rayon « Perceuses » ; produit_a dans le sous-rayon, de marque Atelier.
reset role;
insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, position) values
  ('00000000-0000-4000-9147-000000000001', tests.id('A'), null, 'outillage', 'Outillage', 1),
  ('00000000-0000-4000-9147-000000000002', tests.id('A'), '00000000-0000-4000-9147-000000000001', 'perceuses', 'Perceuses', 1);
update public.produits set categorie_id = '00000000-0000-4000-9147-000000000002', marque = 'Atelier' where id = tests.id('produit_a');
update public.produits set categorie_id = null, marque = 'Autre' where boutique_id = tests.id('A') and id <> tests.id('produit_a');

select tests.connecte('lecture_a');
create temp table r as select public.gestion_liste_produits(tests.id('A'), 'tous', null, 60, 0, 'outillage', null, 'rayon') as j;
select is((select (j ->> 'total')::int from r), 1, 'le rayon parent montre les produits de ses sous-rayons');
select is((select (x ->> 'compte')::int from r, jsonb_array_elements(j -> 'rayons') x where x ->> 'slug' = 'outillage'), 1,
  'le compte d''un rayon comprend ses sous-rayons');
select is((select x ->> 'parent' from r, jsonb_array_elements(j -> 'rayons') x where x ->> 'slug' = 'perceuses'), 'outillage',
  'un sous-rayon dit son parent');
select is((select x ->> 'rayon_parent' from r, jsonb_array_elements(j -> 'produits') x), 'Outillage',
  'chaque ligne dit son rayon parent (l''en-tête du groupe)');

select is((public.gestion_liste_produits(tests.id('A'), 'tous', null, 60, 0, null, 'atelier', 'nom') ->> 'total')::int, 1,
  'la marque se choisit sans tenir compte de la casse');
select ok(jsonb_array_length(public.gestion_liste_produits(tests.id('A')) -> 'marques') >= 2, 'les marques et leur compte');
select throws_ok(format($$ select public.gestion_liste_produits(%L, 'tous', null, 60, 0, null, null, 'hasard') $$, tests.id('A')),
  '23514', null, 'un tri inconnu : refusé');
select is((public.gestion_liste_produits(tests.id('A'), 'tous', null) ->> 'tri'), 'rayon', 'par défaut : par rayon');

select * from finish();
rollback;
