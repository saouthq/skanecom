-- =====================================================================
-- 161 · Le transporteur connecté : brancher, noter le colis, rôles
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

select throws_ok($$ select public.transporteur_brancher(tests.id('A'), tests.id('confirm_a'), 'simulation', null, null, 'essai') $$,
  '42501', null, 'un confirmateur ne branche pas');
select lives_ok($$ select public.transporteur_brancher(tests.id('A'), tests.id('proprio_a'), 'simulation', null, null, 'essai') $$,
  'la simulation se branche sans clé');
select throws_ok($$ select public.transporteur_brancher(tests.id('A'), tests.id('proprio_a'), 'intigo', null, null, 'essai') $$,
  '23514', null, 'un vrai transporteur exige une clé');

select c.numero as cmd_numero from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'recue' and not c.sur_place limit 1 \gset
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero = :'cmd_numero';
select tests.connecte('prepa_a');
select is(public.gestion_transporteur_branche(tests.id('A')), 'simulation', 'la préparation sait qu''un transporteur est branché');
select public.gestion_noter_colis(tests.id('A'), :'cmd_numero', 'Simulation', 'SIM-00000001', 'SIM-00000001', null);
reset role;
select is((select numero_suivi from public.commandes where numero = :'cmd_numero' and boutique_id = tests.id('A')), 'SIM-00000001',
  'le suivi est noté sur la commande');

select * from finish();
rollback;
