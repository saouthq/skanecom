-- =====================================================================
-- 201 · Une deuxième déclinaison sur un produit qui n'en avait qu'une
--       (migration …_premiere_declinaison).
-- =====================================================================
begin;
\ir outils.psql

select plan(10);

-- Un produit à déclinaison unique : sans axe, une variante sans options, du stock.
reset role;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('produit_seul'), tests.id('A'), 'adaptateur-seul', 'Adaptateur', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('variante_seule'), tests.id('A'), tests.id('produit_seul'), 'ADAPT-1', '{}', 28000, 19);
create function pg_temp.ajoute(p_axe text, p_avant text, p_apres text, p_sku text) returns uuid language sql as $$
  select public.gestion_ajouter_premiere_declinaison(tests.id('A'), tests.id('produit_seul'), p_axe, p_avant, p_apres, p_sku, 28000) $$;

select tests.connecte('prepa_a');
select throws_ok($$ select pg_temp.ajoute('Couleur', 'Jaune', 'Noire', 'ADAPT-NOIR') $$, '42501', null, 'un préparateur ne change pas le catalogue');
reset role; select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.ajoute('', 'Jaune', 'Noire', 'ADAPT-NOIR') $$, 'Dites ce qui distingue%', 'sans nom d''axe : refusé');
select throws_like($$ select pg_temp.ajoute('Couleur', 'Jaune', 'jaune', 'ADAPT-NOIR') $$, 'Les deux déclinaisons ont la même valeur%', 'deux fois la même valeur : refusé');
select throws_like($$ select pg_temp.ajoute('Couleur', 'Jaune', 'Noire', 'ADAPT-1') $$, 'La référence ADAPT-1 existe déjà%', 'une référence prise : refusé…');
select is((select count(*)::int from public.produit_options where produit_id = tests.id('produit_seul')), 0, '… et rien n''a changé (tout ou rien)');

select isnt(pg_temp.ajoute('Longueur de câble', 'Court', 'Long', 'ADAPT-LONG'), null, 'la deuxième déclinaison est créée');
reset role;
select is((select cle || ' / ' || label_fr from public.produit_options where produit_id = tests.id('produit_seul')),
  'longueur_de_cable / Longueur de câble', 'le produit a son axe');
select is((select options from public.variantes where id = tests.id('variante_seule')), '{"longueur_de_cable": "Court"}'::jsonb,
  'celle qui existait porte son nom');
select is((select tests.stock(tests.id('variante_seule'))), 19, 'et garde son stock');
select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.ajoute('Couleur', 'Jaune', 'Noire', 'ADAPT-NOIR') $$, 'Ce produit a déjà ses déclinaisons%',
  'ensuite, c''est « Ajouter une déclinaison » qui sert');

select * from finish();
rollback;
