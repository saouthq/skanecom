-- =====================================================================
-- 177 · L'état du stock : à vendre, promis, attendu ; recherche et filtres
-- =====================================================================
begin;
\ir outils.psql

select plan(10);

-- La valise A : deux commandes reçues d'une pièce (promises), un code-barres, un arrivage annoncé de 6.
update public.variantes set code_barres = '6191234500016' where id = tests.id('variante_a');
insert into public.arrivages (id, boutique_id, nom, date_prevue) values (tests.nouvel_id('arrivage177'), tests.id('A'), 'Conteneur', current_date + 5);
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (tests.id('A'), tests.id('arrivage177'), tests.id('variante_a'), 6);

select tests.connecte('lecture_a');
create temp table e on commit drop as select public.gestion_etat_stock(tests.id('A')) as t;
select ok((select (t ->> 'total')::int from e) >= 2, 'tous les articles de la boutique, brouillons compris');
select is((select (t ->> 'reserve')::int from e), 2, 'le total des pièces promises');
select is((select (t ->> 'attendu')::int from e), 6, 'le total des pièces attendues d''un arrivage');
select is((select v - 'variante_id' - 'libelle' - 'stock' - 'seuil' - 'lieux'
             from e, jsonb_array_elements(t -> 'produits') p, jsonb_array_elements(p -> 'variantes') v
            where v ->> 'variante_id' = tests.id('variante_a')::text),
  '{"sku": "VAL-55-NOIR", "code_barres": "6191234500016", "reserve": 2, "attendu": 6, "actif": true, "tenu": true}'::jsonb,
  'une déclinaison : sa référence, son code, ce qui est promis et attendu');

-- La recherche : le nom sans accents, la référence, le code-barres entier.
select is((public.gestion_etat_stock(tests.id('A'), 'valise') ->> 'total')::int, 1, 'par le nom');
select is((public.gestion_etat_stock(tests.id('A'), 'val-55') -> 'produits' -> 0 ->> 'produit_id'), tests.id('produit_a')::text, 'par la référence');
select is((public.gestion_etat_stock(tests.id('A'), '6191234500016') -> 'produits' -> 0 ->> 'produit_id'), tests.id('produit_a')::text, 'par le code-barres');

-- Les filtres.
select is((public.gestion_etat_stock(tests.id('A'), null, null, 'promis') ->> 'total')::int, 1, '« Pièces promises » : le seul article engagé dans des commandes');
select throws_ok($$ select public.gestion_etat_stock(tests.id('A'), null, null, 'nimporte') $$, '23514', null, 'un filtre inconnu est refusé');

-- Pas l'équipe d'une autre boutique.
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_etat_stock(tests.id('A')) $$, null, null, 'refusé hors de l''équipe');

select * from finish();
rollback;
