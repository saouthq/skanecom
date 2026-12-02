-- =====================================================================
-- 176 · Le stock dit juste : réservé, inventaire de l'étagère, ventes nettes,
--       quantité proposée et sa raison, ce qui dort, stock hors vente
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

-- La valise A (VAL-55-NOIR) : son stock à vendre (s0), et deux commandes reçues d'une pièce chacune.
create temp table depart on commit drop as select stock as s0 from public.variantes where id = tests.id('variante_a');
grant select on depart to authenticated;
select is((select reserve from private.stock_reserve(tests.id('A')) where variante_id = tests.id('variante_a')), 2,
  'deux pièces promises à des commandes pas encore parties : réservées');

select tests.connecte('proprio_a');
select is((select (l ->> 'reserve')::int from jsonb_array_elements(public.gestion_inventaire_liste(tests.id('A'))) l where l ->> 'variante_id' = tests.id('variante_a')::text), 2,
  'la liste de l''inventaire porte le réservé de chaque déclinaison');

-- On compte l'étagère : le stock à vendre + 2 promises. Avant, taper ce nombre ajoutait 2 pièces fantômes.
select is(public.gestion_inventaire(tests.id('A'), jsonb_build_object(tests.id('variante_a')::text, (select s0 + 2 from depart))),
  '{"ecarts": 0, "pieces": 0, "confirmes": 1, "manquent": []}'::jsonb, 'compter l''étagère (à vendre + 2 promises) confirme le stock');
select is((select stock from public.variantes where id = tests.id('variante_a')), (select s0 from depart), 'aucune pièce fantôme : le stock à vendre ne bouge pas');

-- Une pièce de moins sur l'étagère : le stock à vendre baisse d'une.
select is(public.gestion_inventaire(tests.id('A'), jsonb_build_object(tests.id('variante_a')::text, (select s0 + 1 from depart))) - 'manquent',
  '{"ecarts": 1, "pieces": -1, "confirmes": 0}'::jsonb, 'une pièce de moins sur l''étagère : corrigée');
select is((select stock from public.variantes where id = tests.id('variante_a')), (select s0 - 1 from depart), 'le stock à vendre baisse d''une pièce');

-- Moins sur l'étagère que de pièces promises : plus rien à vendre, et la base le dit.
select is(public.gestion_inventaire(tests.id('A'), jsonb_build_object(tests.id('variante_a')::text, 1)) -> 'manquent' -> 0 ->> 'manque', '1',
  'une seule pièce pour deux promises : il en manque une, signalée');
select is((select stock from public.variantes where id = tests.id('variante_a')), 0, 'le stock à vendre tombe à zéro, jamais en dessous');

-- « Mouvement de stock → Inventaire » sur la fiche compte l'étagère aussi.
select is(public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'inventaire', 8), 6,
  'sur la fiche, compter 8 sur l''étagère laisse 6 à vendre (2 promises)');
reset role;
select ok((select m.commentaire from public.stock_mouvements m where m.variante_id = tests.id('variante_a') order by m.created_at desc, m.id desc limit 1)
          like '%8 sur l''étagère, dont 2 promises%', 'le journal dit ce qui a été compté et ce qui était promis');

-- Les ventes nettes : deux commandes vivantes, deux vendues ; l'une annulée, une seule.
select tests.connecte('proprio_a');
create temp table t1 on commit drop as select public.gestion_stock_tableau(tests.id('A')) as t;
reset role;
update public.commandes set statut = 'annulee' where id = tests.id('commande_ab_a');
select tests.connecte('proprio_a');
create temp table t2 on commit drop as select public.gestion_stock_tableau(tests.id('A')) as t;
select is((select (t -> 'chiffres' ->> 'reserve')::int from t1), 2, 'le tableau compte les pièces réservées');
select is((select (t -> 'chiffres' ->> 'reserve')::int from t2), 1, 'une commande annulée ne réserve plus rien');
select ok((select (t -> 'chiffres' ->> 'trop_tot')::boolean from t1), 'un catalogue de moins de 60 jours : « ce qui dort » dit « trop tôt », pas zéro');

-- Une déclinaison hors vente qui reçoit des pièces : elle se voit.
select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a_inactive'), 'reception', 3);
select is((select h ->> 'raison' from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'hors_vente') h where h ->> 'variante_id' = tests.id('variante_a_inactive')::text),
  'declinaison', 'du stock sur une déclinaison hors vente : listé à part');
select ok(exists (select 1 from jsonb_array_elements(public.gestion_inventaire_liste(tests.id('A'))) l where l ->> 'variante_id' = tests.id('variante_a_inactive')::text and (l ->> 'hors_vente')::boolean),
  'et elle se compte à l''inventaire');

-- La quantité proposée dit sa raison ; ce qui est déjà commandé est déduit.
reset role;
update public.variantes set seuil_alerte_stock = 9 where id = tests.id('variante_a');
select tests.connecte('proprio_a');
select is((select l ->> 'raison' || ' ' || (l ->> 'suggere') from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'a_commander') l where l ->> 'variante_id' = tests.id('variante_a')::text),
  'seuil 3', 'sous son seuil (9) avec 7 en stock (6, plus la pièce rendue par l''annulation) : proposé 3 pour repasser au-dessus, la raison dite');
reset role;
insert into public.arrivages (id, boutique_id, nom, date_prevue) values (tests.nouvel_id('arrivage176'), tests.id('A'), 'Conteneur de mars', current_date + 10);
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (tests.id('A'), tests.id('arrivage176'), tests.id('variante_a'), 10);
select tests.connecte('proprio_a');
select ok(not exists (select 1 from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'a_commander') l where l ->> 'variante_id' = tests.id('variante_a')::text)
          and (public.gestion_stock_tableau(tests.id('A')) -> 'chiffres' ->> 'en_commande')::int = 1,
  'un arrivage annoncé la couvre : elle quitte « À commander » et se compte « déjà commandée »');

select * from finish();
rollback;
