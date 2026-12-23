-- =====================================================================
-- 255 · Le stock se tape comme on le compte : les cases de la fiche, et
--       la copie d'un article avec le même stock (…_stock_en_un_chiffre)
-- =====================================================================
begin;
\ir outils.psql

select plan(18);

insert into public.produits (id, boutique_id, slug, nom_fr) values
  ('00000000-0000-4000-8000-0000002550a1', tests.id('A'), 'robe-255', 'Robe bohème');
insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  values (tests.id('A'), '00000000-0000-4000-8000-0000002550a1', 'taille', 'Taille', 0);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, position) values
  ('00000000-0000-4000-8000-0000002550b1', tests.id('A'), '00000000-0000-4000-8000-0000002550a1', 'R255-S', '{"taille":"S"}', 89000, 0),
  ('00000000-0000-4000-8000-0000002550b2', tests.id('A'), '00000000-0000-4000-8000-0000002550a1', 'R255-M', '{"taille":"M"}', 89000, 1),
  ('00000000-0000-4000-8000-0000002550b3', tests.id('A'), '00000000-0000-4000-8000-0000002550a1', 'R255-L', '{"taille":"L"}', 89000, 2);

create function tests.cases() returns text language sql as $$
  select string_agg(coalesce(x.e ->> 'lieu' || ':', '') || (x.e ->> 'etagere') || case when (x.e ->> 'promis') <> '0' then '(' || (x.e ->> 'promis') || ')' else '' end, ' ' order by x.rang)
    from jsonb_array_elements(public.gestion_stock_a_corriger(tests.id('A'), '00000000-0000-4000-8000-0000002550a1')) with ordinality x(e, rang)
$$;
grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------
-- Les cases
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select is(tests.cases(), '0 0 0', 'un article neuf : trois cases à zéro, dans l''ordre des tailles');
select is((public.gestion_inventaire(tests.id('A'), '{"00000000-0000-4000-8000-0000002550b1":"2","00000000-0000-4000-8000-0000002550b2":"4","00000000-0000-4000-8000-0000002550b3":"3"}') ->> 'ecarts'), '3',
  '2 S, 4 M, 3 L : trois écarts d''un geste');
select is(tests.cases(), '2 4 3', 'les cases disent ce qu''on a tapé');
reset role;
select is((select count(*)::int from public.stock_mouvements where boutique_id = tests.id('A') and variante_id in (select id from public.variantes where produit_id = '00000000-0000-4000-8000-0000002550a1') and motif = 'correction'), 3,
  'chaque taille a son mouvement au journal');

-- Une pièce promise à une commande est encore sur l'étagère (la ligne la retire du stock à vendre).
insert into public.commandes (id, boutique_id, numero, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes)
  values ('00000000-0000-4000-8000-0000002550c1', tests.id('A'), 'E255-1', 'recue', 'Salma', '+21622418305', 'Rue 1', 'Sousse', 'Sousse', 89000, 89000);
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, sku, quantite, prix_unitaire_millimes, total_ligne_millimes)
  values (tests.id('A'), '00000000-0000-4000-8000-0000002550c1', '00000000-0000-4000-8000-0000002550b2', 'Robe bohème', 'R255-M', 1, 89000, 89000);
select tests.connecte('prepa_a');
select is(tests.cases(), '2 4(1) 3', 'commandée, pas encore partie : toujours sur l''étagère, et dite « promise »');
select tests.connecte('proprio_b');
select throws_ok($$ select tests.cases() $$, null, null, 'l''équipe d''une autre boutique n''y lit rien');
select tests.connecte('proprio_a');
select is(public.gestion_stock_a_corriger(tests.id('A'), gen_random_uuid()), '[]'::jsonb, 'un article inconnu : rien');

-- ---------------------------------------------------------------------
-- La copie, avec le même stock
-- ---------------------------------------------------------------------
create temp table copie on commit drop as
  select (public.gestion_dupliquer_produit(tests.id('A'), '00000000-0000-4000-8000-0000002550a1') ->> 'id')::uuid as id;
select is(public.gestion_copier_stock(tests.id('A'), '00000000-0000-4000-8000-0000002550a1', (select id from copie)), 8, 'la copie reçoit ce qui est à vendre : 2, 3 et 3');
reset role;
select is((select string_agg(options ->> 'taille' || ' ' || stock, ', ' order by position) from public.variantes where produit_id = (select id from copie)), 'S 2, M 3, L 3', 'taille par taille');
select is((select count(*)::int from public.stock_mouvements m where m.boutique_id = tests.id('A') and m.motif = 'reception'
             and m.commentaire = 'Stock de départ, repris de « Robe bohème »'), 3, 'au journal, avec d''où il vient');
select tests.connecte('proprio_a');
select is(public.gestion_copier_stock(tests.id('A'), '00000000-0000-4000-8000-0000002550a1', (select id from copie)), 0, 'redemander ne double rien');
select is(public.gestion_copier_stock(tests.id('A'), '00000000-0000-4000-8000-0000002550a1', '00000000-0000-4000-8000-0000002550a1'), 0, 'ni un article sur lui-même');
select throws_ok(format($$ select public.gestion_copier_stock(tests.id('A'), %L, %L) $$, gen_random_uuid(), (select id from copie)), null, 'Produit introuvable', 'un article inconnu : refusé');
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_copier_stock(tests.id('A'), '00000000-0000-4000-8000-0000002550a1', %L) $$, (select id from copie)), null, null,
  'copier un article revient au propriétaire ou à l''administrateur');
select tests.anonyme();
select throws_ok($$ select public.gestion_stock_a_corriger(tests.id('A'), '00000000-0000-4000-8000-0000002550a1') $$, '42501', null, 'un visiteur ne lit pas le stock');

-- ---------------------------------------------------------------------
-- Plusieurs lieux : une case par lieu
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
select is(tests.cases() like 'Magasin:2 Magasin:%Dépôt:0 Dépôt:0 Dépôt:0', true, 'les cases du magasin, puis celles du dépôt');
select is((public.gestion_inventaire_lieu(tests.id('A'), (select id from public.lieux_stock where boutique_id = tests.id('A') and nom = 'Dépôt'),
  '{"00000000-0000-4000-8000-0000002550b3":"5"}') ->> 'pieces'), '5', 'cinq L au dépôt');
select is(tests.stock('00000000-0000-4000-8000-0000002550b3'), 8, 'le stock à vendre suit');

select * from finish();
rollback;
