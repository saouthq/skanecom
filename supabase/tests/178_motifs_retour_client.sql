-- =====================================================================
-- 178 · Les mouvements du métier : motifs, retour d'un client, colis perdu,
--       commandes qui retiennent du stock
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

create temp table depart on commit drop as select tests.stock(tests.id('variante_a')) as s0;
grant select on depart to authenticated;
create function pg_temp.numero(p_nom text) returns text language sql as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function pg_temp.stock() returns integer language sql as $$ select tests.stock(tests.id('variante_a')) $$;

-- ---------------------------------------------------------------------
-- Les motifs
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select is(public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'perte', 1, 'Vol en vitrine'), (select s0 - 1 from depart), 'une perte sort une pièce');
select is((select motif::text || ' ' || delta || ' ' || commentaire from public.stock_mouvements where variante_id = tests.id('variante_a') order by created_at desc, id desc limit 1),
  'perte -1 Vol en vitrine', 'au journal sous son nom, pas en « casse »');
select is(public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'retour_client', 1), (select s0 from depart), 'le retour d''un client rentre une pièce');
select is((select motif::text || ' ' || commentaire from public.stock_mouvements where variante_id = tests.id('variante_a') order by created_at desc, id desc limit 1),
  'retour_client Retour d''un client', 'avec son libellé par défaut');
select lives_ok($$ select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'defectueux', 1);
                   select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'retour_fournisseur', 1);
                   select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'interne', 1) $$,
  'défectueux, retour au fournisseur, usage interne : trois sorties');
select is(pg_temp.stock(), (select s0 - 3 from depart), 'trois pièces de moins');
select throws_ok($$ select public.gestion_mouvement_stock(tests.id('A'), tests.id('variante_a'), 'cadeau', 1) $$, '23514', null, 'un mouvement inconnu est refusé');
reset role;

-- ---------------------------------------------------------------------
-- Le retour d'un client, sur une commande livrée
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_retour_client(tests.id('A'), %L, '[]'::jsonb, 'taille') $$, pg_temp.numero('commande_a')),
  null, null, 'pas de retour sur une commande qui n''est pas livrée');
reset role;
update public.commandes set statut = 'confirmee' where id in (tests.id('commande_a'), tests.id('commande_ab_a'));
update public.commandes set statut = 'expediee' where id in (tests.id('commande_a'), tests.id('commande_ab_a'));
update public.commandes set statut = 'livree' where id in (tests.id('commande_a'), tests.id('commande_ab_a'));
create temp table lignes on commit drop as
  select c.id as commande, l.id as ligne from public.commande_lignes l join public.commandes c on c.id = l.commande_id
   where c.id in (tests.id('commande_a'), tests.id('commande_ab_a'));
grant select on lignes to authenticated;
create temp table avant on commit drop as select pg_temp.stock() as s;
grant select on avant to authenticated;

select tests.connecte('confirm_a');
select is((public.gestion_retours_commande(tests.id('A'), pg_temp.numero('commande_a')) -> 'lignes' -> 0) - 'ligne_id' - 'libelle' - 'sku',
  '{"nom": "Valise cabine", "quantite": 1, "retournees": 0, "en_catalogue": true, "prix_unitaire_millimes": 189000, "valeur_millimes": 189000}'::jsonb, 'livrée : sa pièce peut revenir');
select is(public.gestion_retour_client(tests.id('A'), pg_temp.numero('commande_a'),
            jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from lignes where commande = tests.id('commande_a')), 'quantite', 1, 'remettre', true)), 'taille', 'Échange contre un 65'),
  '{"pieces": 1, "remises_en_stock": 1, "rembourse_millimes": 0, "deduit_millimes": 0, "mode": "aucun"}'::jsonb, 'la pièce revient, remise en vente');
select is(pg_temp.stock(), (select s + 1 from avant), 'le stock remonte d''une pièce');
reset role;
select is((select m.motif::text || ' ' || m.delta || ' ' || (m.commande_id = tests.id('commande_a'))::text from public.stock_mouvements m
            where m.variante_id = tests.id('variante_a') order by m.created_at desc, m.id desc limit 1),
  'retour_client 1 true', 'au journal : retour d''un client, lié à sa commande');
-- Les ventes des 60 jours en sont diminuées : deux livrées, une revenue.
update public.variantes set seuil_alerte_stock = 500 where id = tests.id('variante_a');
select tests.connecte('proprio_a');
select is((select (l ->> 'vendus')::int from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'a_commander') l where l ->> 'variante_id' = tests.id('variante_a')::text),
  1, 'deux livrées, une rapportée : une seule comptée vendue');
select tests.connecte('confirm_a');
select throws_like(format($$ select public.gestion_retour_client(tests.id('A'), %L, %L::jsonb, 'taille') $$, pg_temp.numero('commande_a'),
    jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from lignes where commande = tests.id('commande_a')), 'quantite', 1, 'remettre', true))),
  '%0 pièce(s) au plus%', 'une pièce ne revient pas deux fois');
-- Une pièce abîmée : notée, pas remise en vente.
select is(public.gestion_retour_client(tests.id('A'), pg_temp.numero('commande_ab_a'),
            jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from lignes where commande = tests.id('commande_ab_a')), 'quantite', 1, 'remettre', false)), 'defaut'),
  '{"pieces": 1, "remises_en_stock": 0, "rembourse_millimes": 0, "deduit_millimes": 0, "mode": "aucun"}'::jsonb, 'une pièce abîmée revient sans être remise en vente');
select is(pg_temp.stock(), (select s + 1 from avant), 'le stock ne bouge pas pour elle');
reset role;

-- ---------------------------------------------------------------------
-- Le colis refusé qui ne reviendra pas ; la commande qui retient du stock
-- ---------------------------------------------------------------------
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, refus_origine, created_at) values
  (tests.nouvel_id('refusee178'), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'refusee', 'client', now()),
  (tests.nouvel_id('vieille178'), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'recue', null, now() - interval '5 days');
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes) values
  (tests.id('A'), tests.id('vieille178'), tests.id('variante_a'), 'Valise cabine', 189000, 1, 189000);
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_colis_perdu(tests.id('A'), %L) $$, pg_temp.numero('refusee178')), null, null, '« Colis perdu » revient au propriétaire');
select tests.connecte('proprio_a');
select ok(exists (select 1 from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'retours') r where r ->> 'numero' = pg_temp.numero('refusee178')),
  'un colis refusé attendu figure au tableau');
select public.gestion_colis_perdu(tests.id('A'), pg_temp.numero('refusee178'));
select ok(not exists (select 1 from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'retours') r where r ->> 'numero' = pg_temp.numero('refusee178')),
  'déclaré perdu, il quitte la liste (son stock n''est pas remis)');
select is((select b ->> 'pieces' from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'bloquees') b where b ->> 'numero' = pg_temp.numero('vieille178')),
  '1', 'une commande reçue depuis cinq jours, jamais confirmée : elle retient une pièce, le tableau le dit');

select * from finish();
rollback;
