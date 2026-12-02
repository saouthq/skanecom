-- =====================================================================
-- 179 · Plusieurs lieux de stock : la répartition suit chaque mouvement
-- =====================================================================
begin;
\ir outils.psql

select plan(31);

create function pg_temp.stock() returns integer language sql as $$ select stock from public.variantes where id = tests.id('variante_a') $$;
create function pg_temp.dans(p_nom text) returns integer language sql as $$
  select coalesce((select s.quantite from public.stock_lieux s join public.lieux_stock x on x.id = s.lieu_id
                    where x.boutique_id = tests.id('A') and x.nom = p_nom and s.variante_id = tests.id('variante_a')), 0)
$$;
create function pg_temp.lieu(p_nom text) returns uuid language sql as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom
$$;
create temp table depart on commit drop as select pg_temp.stock() as s0;
grant select on depart to authenticated;

-- Sans lieu, rien ne change : un mouvement ne répartit rien.
select tests.connecte('prepa_a');
select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'reception', 2);
reset role;
select is((select count(*)::int from public.stock_lieux where boutique_id = tests.id('A')), 0, 'sans lieu : un seul stock, aucune répartition');

-- Le premier lieu reçoit tout le stock présent ; il sert les commandes et reçoit les arrivages.
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin') $$, null, null, 'créer un lieu revient au propriétaire');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin') $$, 'le propriétaire crée son premier lieu');
select is(pg_temp.dans('Magasin'), (select s0 + 2 from depart), 'le premier lieu contient tout le stock présent');
reset role;
select ok((select sert_les_commandes and recoit_les_arrivages from public.lieux_stock where id = pg_temp.lieu('Magasin')), 'il sert les commandes et reçoit les arrivages');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt') $$, 'un deuxième lieu');
select throws_like($$ select public.gestion_enregistrer_lieu(tests.id('A'), null, ' dépôt ') $$, '%déjà ce nom%', 'deux lieux ne portent pas le même nom');
select is(pg_temp.dans('Dépôt'), 0, 'le nouveau lieu est vide');

-- Une réception sans lieu dit va au lieu qui reçoit les arrivages ; on peut le changer.
select tests.connecte('prepa_a');
select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'reception', 10);
select is(pg_temp.dans('Magasin'), (select s0 + 12 from depart), 'une réception entre au lieu qui reçoit les arrivages');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), pg_temp.lieu('Dépôt'), 'Dépôt', null, true);
select tests.connecte('prepa_a');
select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'reception', 5);
select is(pg_temp.dans('Dépôt'), 5, 'le dépôt reçoit désormais les arrivages');
reset role;
select is((select count(*)::int from public.lieux_stock where boutique_id = tests.id('A') and recoit_les_arrivages), 1, 'un seul lieu reçoit les arrivages');

-- Un transfert : le stock à vendre ne bouge pas.
select tests.connecte('prepa_a');
create temp table t1 on commit drop as select pg_temp.stock() as avant;
select is(public.gestion_transferer_stock(tests.id('A'), tests.id('variante_a'), pg_temp.lieu('Magasin'), pg_temp.lieu('Dépôt'), 3, 'Réassort') ->> 'la_bas', '8',
  'trois pièces passent du magasin au dépôt');
select is(pg_temp.stock(), (select avant from t1), 'le stock à vendre ne bouge pas');
select is(pg_temp.dans('Magasin'), (select s0 + 9 from depart), 'le magasin en a trois de moins');
select throws_like(format($$ select public.gestion_transferer_stock(tests.id('A'), tests.id('variante_a'), %L, %L, 99) $$, pg_temp.lieu('Dépôt'), pg_temp.lieu('Magasin')),
  '%n''a que 8 pièces à vendre%', 'on ne transfère pas plus que le lieu ne contient');

-- Un mouvement saisi dans un lieu.
select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('variante_a'), pg_temp.lieu('Dépôt'), 'casse', 2);
select is(pg_temp.dans('Dépôt'), 6, 'une casse au dépôt sort du dépôt');
select throws_like(format($$ select public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('variante_a'), %L, 'perte', 7) $$, pg_temp.lieu('Dépôt')),
  '%Ce lieu n''a que 6 pièces de cet article%', 'un lieu ne sort pas plus de pièces qu''il n''en contient, même si le total suffit');
select is(public.gestion_mouvement_stock_lieu(tests.id('A'), tests.id('variante_a'), pg_temp.lieu('Dépôt'), 'inventaire', 7), (select avant - 2 + 1 from t1),
  'un inventaire du dépôt : 7 comptées pour 6 attendues, une pièce de plus');
reset role;

-- Une vente sort du lieu qui sert les commandes, puis des autres ; son retour revient d'où il est parti.
create temp table v1 on commit drop as select pg_temp.dans('Magasin') as magasin, pg_temp.dans('Dépôt') as depot;
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = stock - (select magasin + 2 from v1) where id = tests.id('variante_a');
select set_config('skanecom.ecriture_stock', '', true);
insert into public.stock_mouvements (id, boutique_id, variante_id, delta, stock_apres, motif, commande_id)
select tests.nouvel_id('vente179'), tests.id('A'), tests.id('variante_a'), -(magasin + 2), pg_temp.stock(), 'vente', tests.id('commande_a') from v1;
select is(pg_temp.dans('Magasin') || ' ' || pg_temp.dans('Dépôt'), '0 ' || (select depot - 2 from v1),
  'une grosse vente vide le magasin, puis prend le reste au dépôt');
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = stock + (select magasin + 2 from v1) where id = tests.id('variante_a');
select set_config('skanecom.ecriture_stock', '', true);
insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id)
select tests.id('A'), tests.id('variante_a'), magasin + 2, pg_temp.stock(), 'annulation', tests.id('commande_a') from v1;
select is(pg_temp.dans('Magasin') || ' ' || pg_temp.dans('Dépôt'), (select magasin || ' ' || depot from v1),
  'annulée : chaque pièce revient au lieu d''où elle était partie');
select is((select coalesce(sum(s.quantite), 0)::int from public.stock_lieux s where s.boutique_id = tests.id('A') and s.variante_id = tests.id('variante_a')), pg_temp.stock(),
  'la somme des lieux égale toujours le stock à vendre');

-- Retirer un lieu.
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_retirer_lieu(tests.id('A'), %L) $$, pg_temp.lieu('Dépôt')), '%contient encore des pièces%', 'un lieu plein ne se retire pas');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Réserve');
select lives_ok(format($$ select public.gestion_retirer_lieu(tests.id('A'), %L) $$, pg_temp.lieu('Réserve')), 'un lieu vide, sans rôle, se retire');

-- Le réglage, l'état du stock et le journal.
select is((public.gestion_lieux(tests.id('A')) ->> 'actif')::boolean, false, 'le réglage est coupé par défaut');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true');
select tests.connecte('proprio_a');
select is((select jsonb_object_agg(x.nom, (v -> 'lieux' ->> x.id::text)::int)
             from jsonb_array_elements(public.gestion_etat_stock(tests.id('A'), 'val-55') -> 'produits' -> 0 -> 'variantes') v,
                  public.lieux_stock x
            where v ->> 'variante_id' = tests.id('variante_a')::text and x.boutique_id = tests.id('A') and v -> 'lieux' ? x.id::text),
  jsonb_build_object('Magasin', pg_temp.dans('Magasin'), 'Dépôt', pg_temp.dans('Dépôt')), '« Tout le stock » dit ce que chaque lieu contient');
select ok((select bool_and(l ->> 'lieu' is not null) from jsonb_array_elements(public.gestion_journal_stock(tests.id('A'), 'transfert', 1, null, 0) -> 'lignes') l)
          and (public.gestion_journal_stock(tests.id('A'), 'transfert', 1, null, 0) ->> 'entrees')::int = 0,
  'le journal nomme le lieu de chaque ligne ; un transfert n''est ni une entrée ni une sortie');

-- Un arrivage du fournisseur, reçu dans un lieu choisi : les pièces y entrent, pas ailleurs.
create temp table avant on commit drop as select pg_temp.dans('Magasin') as magasin, pg_temp.dans('Dépôt') as depot;
grant select on avant to authenticated;
create temp table arr on commit drop as
  select (public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Camion du dépôt', current_date + 3,
            jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '5'))) ->> 'id')::uuid as id;
select lives_ok(format($$ select public.gestion_recevoir_arrivage_lieu(%L, %L, %L, %L) $$, tests.id('A'), pg_temp.lieu('Dépôt'), (select id from arr),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '5'))), 'un arrivage se reçoit dans le lieu choisi');
select is(array[pg_temp.dans('Dépôt') - (select depot from avant), pg_temp.dans('Magasin') - (select magasin from avant)], array[5, 0],
  'ses cinq pièces sont au dépôt, le magasin n''a pas bougé');

-- Un transfert en série : tout passe, ou rien ; le refus nomme l'article.
create temp table lot on commit drop as select pg_temp.dans('Magasin') as magasin, pg_temp.dans('Dépôt') as depot;
grant select on lot to authenticated;
select throws_like(format($$ select public.gestion_transferer_lot(%L, %L, %L, %L) $$, tests.id('A'), pg_temp.lieu('Dépôt'), pg_temp.lieu('Magasin'),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '9999'))),
  '%« Dépôt » n''a que % pièces à vendre de «%impossible d''en transférer 9999', 'un lot ne transfère pas plus que le lieu ne contient, et nomme l''article');
select is((public.gestion_transferer_lot(tests.id('A'), pg_temp.lieu('Dépôt'), pg_temp.lieu('Magasin'),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '2'))) ->> 'pieces')::int, 2, 'un lot de deux pièces passe du dépôt au magasin');
select is(array[pg_temp.dans('Dépôt') - (select depot from lot), pg_temp.dans('Magasin') - (select magasin from lot), pg_temp.stock()],
  array[-2, 2, (select magasin + depot from lot)], 'les pièces ont changé de lieu, le stock à vendre est le même');

select * from finish();
rollback;
