-- =====================================================================
-- 198 · L'avoir du retour client (migration …_avoir_retour_client,
--       revue de Luna, doc. 6, S2) : de l'argent rendu sur une commande
--       facturée part chez SkanFact en avoir ; un échange, non.
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

create function pg_temp.numero(p_nom text) returns text language sql as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
-- La commande A, livrée ; sa ligne vaut trois pièces (trois retours possibles).
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'livree', mode_paiement = 'cod', mode_livraison = 'domicile',
       sous_total_millimes = 189000, frais_livraison_millimes = 7000, total_millimes = 196000, transporteur = 'Aramex' where id = tests.id('commande_a');
create temp table c on commit drop as
  select (select l.id from public.commande_lignes l where l.commande_id = k.id order by l.created_at limit 1) as ligne
    from public.commandes k where k.id = tests.id('commande_a');
update public.commande_lignes set quantite = 3, total_ligne_millimes = prix_unitaire_millimes * 3 where id = (select ligne from c);
grant select on c to authenticated, service_role;
create function pg_temp.retour(p_rendu bigint, p_mode text) returns jsonb language sql as $$
  select public.gestion_retour_client(tests.id('A'), pg_temp.numero('commande_a'),
           jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from c), 'quantite', 1, 'remettre', true)), 'taille', null, p_rendu, p_mode) $$;
create function pg_temp.avoirs() returns integer language sql as $$
  select count(*)::int from public.skanfact_envois where commande_id = tests.id('commande_a') and genre = 'retour' $$;

-- ---------------------------------------------------------------------
-- Sans SkanFact : le retour se fait, rien ne part
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select pg_temp.retour(1000, 'especes') $$, 'sans SkanFact, le retour se fait');
reset role;
select is(pg_temp.avoirs(), 0, 'et aucun avoir ne part');

-- SkanFact connecté, la commande facturée.
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'skanfact');
select tests.service();
select public.skanfact_connecter(tests.id('A'), tests.id('proprio_a'), gen_random_uuid(), 'Bijoux Amel SARL',
  '{ventes.boutique.facturer,ventes.pieces.voir}', repeat('x', 40), now() + interval '365 days');
reset role;
update plateforme.skanfact_connexions set tva_produits = '19', tva_livraison = '7' where boutique_id = tests.id('A');
select private.skanfact_mettre(tests.id('A'), tests.id('commande_a'), 'facture', pg_temp.numero('commande_a'));

-- ---------------------------------------------------------------------
-- Un échange : la vente tient, pas d'avoir
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select pg_temp.retour(0, 'echange') $$, 'un échange');
reset role;
select is(pg_temp.avoirs(), 0, 'un échange n''envoie pas d''avoir');

-- ---------------------------------------------------------------------
-- De l'argent rendu : l'avoir part, rattaché à ce retour
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select pg_temp.retour(5000, 'especes') $$, 'rendu en espèces');
reset role;
select is(pg_temp.avoirs(), 1, 'l''avoir est dans la file SkanFact');
select is((select e.cle from public.skanfact_envois e where e.commande_id = tests.id('commande_a') and e.genre = 'retour'),
  (select 'retour-' || r.id from public.commande_remboursements r where r.commande_id = tests.id('commande_a') and r.mode = 'especes' and r.montant_millimes = 5000),
  'sa clé est le remboursement : renvoyé, il reste le même avoir');
select tests.service();
select is((select (x -> 'retour_client') - '{lignes,taux}'::text[] from jsonb_array_elements(public.skanfact_file(tests.id('A')) -> 'envois') x where x ->> 'genre' = 'retour'),
  '{"montant": 5000, "mode": "especes", "argent": 5000}'::jsonb, 'le serveur lit ce qui a été rendu');
select is((select x #> '{retour_client,lignes}' from jsonb_array_elements(public.skanfact_file(tests.id('A')) -> 'envois') x where x ->> 'genre' = 'retour'),
  jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from c), 'quantite', 1)), 'et les pièces de ce retour seulement');

select * from finish();
rollback;
