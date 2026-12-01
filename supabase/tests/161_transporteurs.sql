-- =====================================================================
-- 161 · Le transporteur connecté : brancher, noter le colis, rôles
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

-- La simulation : pour une boutique de démonstration seulement.
select throws_ok($$ select public.transporteur_brancher(tests.id('A'), tests.id('proprio_a'), 'simulation', null, null, 'essai') $$,
  '23514', null, 'une vraie boutique ne branche pas la simulation (faux suivi envoyé au client)');
update plateforme.boutiques set demonstration = true where id = tests.id('A');

select throws_ok($$ select public.transporteur_brancher(tests.id('A'), tests.id('confirm_a'), 'simulation', null, null, 'essai') $$,
  '42501', null, 'un confirmateur ne branche pas');
select lives_ok($$ select public.transporteur_brancher(tests.id('A'), tests.id('proprio_a'), 'simulation', null, null, 'essai') $$,
  'la simulation se branche sans clé');
select throws_ok($$ select public.transporteur_brancher(tests.id('A'), tests.id('proprio_a'), 'intigo', null, null, 'essai') $$,
  '23514', null, 'un vrai transporteur exige une clé');

select c.numero as cmd_numero from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'recue' and not c.sur_place limit 1 \gset
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero = :'cmd_numero';
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_colis_a_creer(tests.id('A'), %L) $$, :'cmd_numero'),
  '42501', null, 'la confirmation ne crée pas de colis chez le transporteur');
select is(public.gestion_simulation_permise(tests.id('A')), true, 'la boutique de démonstration peut brancher la simulation');
reset role;
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_simulation_permise(tests.id('A')) $$, '42501', null, 'une autre boutique ne lit rien');
reset role;
select tests.connecte('prepa_a');
select lives_ok(format($$ select public.gestion_colis_a_creer(tests.id('A'), %L) $$, :'cmd_numero'), 'la préparation peut créer le colis d''une commande à préparer');
select is(public.gestion_transporteur_branche(tests.id('A')), 'simulation', 'la préparation sait qu''un transporteur est branché');
select public.gestion_noter_colis(tests.id('A'), :'cmd_numero', 'Simulation', 'SIM-00000001', 'SIM-00000001', null);
reset role;
select is((select numero_suivi from public.commandes where numero = :'cmd_numero' and boutique_id = tests.id('A')), 'SIM-00000001',
  'le suivi est noté sur la commande');

select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_colis_a_creer(tests.id('A'), %L) $$, :'cmd_numero'),
  '23514', 'Cette commande a déjà son colis', 'pas de second colis pour la même commande');
reset role;

select * from finish();
rollback;
