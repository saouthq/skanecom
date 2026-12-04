-- =====================================================================
-- 201 · Les déclinaisons, le parcours le plus simple (migrations
--       …_premiere_declinaison, …_declinaisons_simples) : ajouter une ou
--       plusieurs déclinaisons (et un axe de plus), corriger, renommer,
--       changer l'ordre.
-- =====================================================================
begin;
\ir outils.psql

select plan(22);

-- Un produit à déclinaison unique : sans axe, une variante sans options, du stock.
reset role;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('produit_seul'), tests.id('A'), 'adaptateur-seul', 'Adaptateur', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('variante_seule'), tests.id('A'), tests.id('produit_seul'), 'ADAPT-1', '{}', 28000, 19);
create function pg_temp.ajoute(p_axe text, p_actuelle text, p_lignes jsonb) returns integer language sql as $$
  select public.gestion_ajouter_declinaisons(tests.id('A'), tests.id('produit_seul'), p_axe, p_actuelle, p_lignes, 28000) $$;
create function pg_temp.options() returns text language sql as $$
  select string_agg(sku || '=' || options::text, ' ; ' order by position, sku) from public.variantes where produit_id = tests.id('produit_seul') $$;
grant execute on function pg_temp.options() to authenticated;

-- ---------------------------------------------------------------------
-- Ajouter
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok($$ select pg_temp.ajoute('Couleur', 'Noir', '[{"options": {"__nouvel": "Rouge"}, "sku": "ADAPT-ROU"}]') $$, '42501', null, 'un préparateur ne change pas le catalogue');
reset role; select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.ajoute('Couleur', 'Noir', '[]') $$, 'Choisissez au moins une nouvelle valeur%', 'rien de choisi : refusé');
select throws_like($$ select pg_temp.ajoute('Couleur', '', '[{"options": {"__nouvel": "Rouge"}, "sku": "ADAPT-ROU"}]') $$, 'Dites ce qu''est « Couleur »%', 'sans dire ce qu''est celle qui existe : refusé');
select throws_like($$ select pg_temp.ajoute('Couleur', 'Noir', '[{"options": {"__nouvel": "Rouge"}, "sku": "ADAPT-1"}]') $$, 'La référence ADAPT-1 existe déjà%', 'une référence prise : refusé…');
select is((select count(*)::int from public.produit_options where produit_id = tests.id('produit_seul')), 0, '… et rien n''a changé (tout ou rien)');
select throws_like($$ select pg_temp.ajoute('Couleur', 'Noir', '[{"options": {"__nouvel": "Noir"}, "sku": "ADAPT-NOI"}]') $$, 'Cette déclinaison existe déjà%', 'la même valeur que celle qui existe : refusé');

select is(pg_temp.ajoute('Couleur', 'Noir', '[{"options": {"__nouvel": "Jaune"}, "sku": "ADAPT-JAU"}, {"options": {"__nouvel": "Rouge"}, "sku": "ADAPT-ROU"}]'),
  2, 'deux nouvelles couleurs d''un geste');
select is(pg_temp.options(), 'ADAPT-1={"couleur": "Noir"} ; ADAPT-JAU={"couleur": "Jaune"} ; ADAPT-ROU={"couleur": "Rouge"}',
  'celle qui existait s''appelle « Noir », les nouvelles suivent');
reset role;
select is(tests.stock(tests.id('variante_seule')), 19, 'elle garde son stock');
select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.ajoute('couleur', 'X', '[{"options": {"couleur": "Bleu"}, "sku": "ADAPT-BLE"}]') $$, 'Ce produit a déjà « couleur »%', 'pas deux fois le même axe');

-- Un axe de plus : les trois existantes sont « 1 m », la nouvelle longueur se croise avec une couleur.
select is(pg_temp.ajoute('Longueur', '1 m', '[{"options": {"couleur": "Noir", "__nouvel": "2 m"}, "sku": "ADAPT-NOI-2M"}]'), 1, 'un axe de plus : « Longueur »');
select is((select count(*)::int from public.variantes where produit_id = tests.id('produit_seul') and options ->> 'longueur' = '1 m'), 3,
  'les déclinaisons existantes sont « 1 m »');
select is((select options from public.variantes where sku = 'ADAPT-NOI-2M'), '{"couleur": "Noir", "longueur": "2 m"}'::jsonb, 'la nouvelle porte ses deux valeurs');

-- ---------------------------------------------------------------------
-- Corriger une déclinaison
-- ---------------------------------------------------------------------
select lives_ok(format($$ select public.gestion_corriger_declinaison(%L, (select id from public.variantes where sku = 'ADAPT-JAU'),
  '{"couleur": "Jaune DeWalt", "longueur": "1 m"}', 'adapt-jaune') $$, tests.id('A')), 'une valeur et une référence corrigées');
select is((select sku || ' ' || (options ->> 'couleur') from public.variantes where sku = 'ADAPT-JAUNE'), 'ADAPT-JAUNE Jaune DeWalt', 'la référence en majuscules, la valeur nouvelle');
select throws_like(format($$ select public.gestion_corriger_declinaison(%L, (select id from public.variantes where sku = 'ADAPT-JAUNE'),
  '{"couleur": "Rouge", "longueur": "1 m"}', 'ADAPT-JAUNE') $$, tests.id('A')), 'Une autre déclinaison porte déjà ces valeurs%', 'pas deux déclinaisons identiques');
select throws_like(format($$ select public.gestion_corriger_declinaison(%L, (select id from public.variantes where sku = 'ADAPT-JAUNE'),
  '{"couleur": "Jaune"}', 'ADAPT-JAUNE') $$, tests.id('A')), 'Chaque axe du produit doit recevoir une valeur%', 'chaque axe a sa valeur');

-- ---------------------------------------------------------------------
-- Renommer un axe et ses valeurs, partout
-- ---------------------------------------------------------------------
select lives_ok(format($$ select public.gestion_renommer_axe(%L, %L, 'couleur', 'Coloris', '{"Noir": "Noir mat"}') $$, tests.id('A'), tests.id('produit_seul')),
  '« Couleur » devient « Coloris », « Noir » devient « Noir mat »');
select is((select label_fr from public.produit_options where produit_id = tests.id('produit_seul') and cle = 'couleur'), 'Coloris', 'le nom de l''axe');
select is((select count(*)::int from public.variantes where produit_id = tests.id('produit_seul') and options ->> 'couleur' = 'Noir mat'), 2,
  'et la valeur, sur les deux déclinaisons noires');
select throws_like(format($$ select public.gestion_renommer_axe(%L, %L, 'couleur', 'Coloris', '{"Rouge": "Noir mat"}') $$, tests.id('A'), tests.id('produit_seul')),
  'Deux déclinaisons auraient les mêmes valeurs%', 'un nom qui ferait deux déclinaisons identiques : refusé');

-- ---------------------------------------------------------------------
-- L'ordre
-- ---------------------------------------------------------------------
select public.gestion_deplacer_declinaison(tests.id('A'), (select id from public.variantes where sku = 'ADAPT-ROU'), 'haut');
select is((select string_agg(sku, ' ' order by position, sku) from public.variantes where produit_id = tests.id('produit_seul')),
  'ADAPT-1 ADAPT-ROU ADAPT-JAUNE ADAPT-NOI-2M', 'Rouge monte d''une place');

select * from finish();
rollback;
