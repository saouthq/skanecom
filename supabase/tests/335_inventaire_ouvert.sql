-- =====================================================================
-- 335 · Un inventaire laissé ouvert n'efface pas les ventes faites pendant
--       qu'on compte (alpha, Mourad N081 ; …_inventaire_ouvert)
-- =====================================================================
begin;
\ir outils.psql

select plan(14);

insert into public.produits (id, boutique_id, slug, nom_fr) values
  ('00000000-0000-4000-8000-0000003350a1', tests.id('A'), 'casque-335', 'Casque chantier');
insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  values (tests.id('A'), '00000000-0000-4000-8000-0000003350a1', 'taille', 'Taille', 0);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, position) values
  ('00000000-0000-4000-8000-0000003350b1', tests.id('A'), '00000000-0000-4000-8000-0000003350a1', 'C335-M', '{"taille":"M"}', 25000, 0),
  ('00000000-0000-4000-8000-0000003350b2', tests.id('A'), '00000000-0000-4000-8000-0000003350a1', 'C335-L', '{"taille":"L"}', 25000, 1);

select tests.connecte('proprio_a');
select public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003350b1":"15","00000000-0000-4000-8000-0000003350b2":"6"}');

-- Quinze comptés, justes ; un part avant qu'on confirme.
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000003350b1', 'perte', 1, 'cassé pendant le comptage');
create temp table r on commit drop as select public.gestion_inventaire(tests.id('A'),
  '{"00000000-0000-4000-8000-0000003350b1":"15","00000000-0000-4000-8000-0000003350b2":"5"}', null,
  '{"00000000-0000-4000-8000-0000003350b1":15,"00000000-0000-4000-8000-0000003350b2":6}') as d;
select is(tests.stock('00000000-0000-4000-8000-0000003350b1'), 14, 'le stock garde la sortie : quatorze, pas quinze');
select is((select d -> 'a_recompter' from r), '["Casque chantier M"]'::jsonb, 'la ligne est rendue « à recompter », par son nom');
select is((select (d ->> 'ecarts') || '/' || (d ->> 'confirmes') || '/' || (d ->> 'pieces') from r), '1/0/-1', 'les autres écarts s''enregistrent');
select is(tests.stock('00000000-0000-4000-8000-0000003350b2'), 5, 'cinq L, comme compté');

-- Compté juste après la sortie : quatorze, c'est bien ce qu'il y a.
select is((public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003350b1":"14"}', null, '{"00000000-0000-4000-8000-0000003350b1":15}') ->> 'confirmes'), '1',
  'compté après la vente : confirmé, rien à refaire');
-- Le stock n'a pas bougé : un vrai écart se corrige.
select is((public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003350b1":"13"}', null, '{"00000000-0000-4000-8000-0000003350b1":14}') ->> 'ecarts'), '1',
  'un vrai écart se corrige toujours');
select is(tests.stock('00000000-0000-4000-8000-0000003350b1'), 13, 'treize');
-- Un écran d'avant, qui ne dit pas ce qu'il attendait : comme avant.
select is((public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000003350b1":"12"}') -> 'a_recompter'), '[]'::jsonb, 'sans ce qu''on attendait : comme avant');

-- Par lieu
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
create temp table depot on commit drop as select id from public.lieux_stock where boutique_id = tests.id('A') and nom = 'Dépôt';
select public.gestion_inventaire_lieu(tests.id('A'), (select id from depot), '{"00000000-0000-4000-8000-0000003350b2":"4"}');
select public.gestion_mouvement_stock_lieu(tests.id('A'), '00000000-0000-4000-8000-0000003350b2', (select id from depot), 'perte', 1, 'cassé');
create temp table r2 on commit drop as select public.gestion_inventaire_lieu(tests.id('A'), (select id from depot),
  '{"00000000-0000-4000-8000-0000003350b2":"4"}', null, '{"00000000-0000-4000-8000-0000003350b2":4}') as d;
select is((select d -> 'a_recompter' from r2), '["Casque chantier L"]'::jsonb, 'au dépôt aussi : à recompter');
select is((select (d ->> 'ecarts') || '/' || (d ->> 'pieces') from r2), '0/0', 'rien de corrigé');
select is((select quantite from public.stock_lieux where lieu_id = (select id from depot) and variante_id = '00000000-0000-4000-8000-0000003350b2'), 3, 'trois au dépôt');

-- Les droits
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_inventaire(tests.id('A'), '{}', null, '{}') $$, null, null, 'une autre boutique : refusée');
select tests.anonyme();
select throws_ok($$ select public.gestion_inventaire(tests.id('A'), '{}', null, '{}') $$, '42501', null, 'un visiteur : refusé');
reset role;
select is((select count(*)::int from pg_proc where proname in ('gestion_inventaire', 'gestion_inventaire_lieu')), 2, 'une seule version de chaque fonction');

select * from finish();
rollback;
