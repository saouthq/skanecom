-- =====================================================================
-- 166 · Le regard de l'équipe : voir sa vitrine derrière la page d'attente
-- =====================================================================
begin;
\ir outils.psql

select plan(6);

select tests.connecte('proprio_a');
select public.gestion_jeton_regard(tests.id('A')) as jeton \gset
select is(public.gestion_jeton_regard(tests.id('A')), :'jeton'::uuid, 'le jeton de regard d''une boutique reste le même d''un appel à l''autre');
select throws_ok($$ select public.gestion_jeton_regard(tests.id('B')) $$, '42501', null, 'un membre de A n''obtient pas le jeton de B');

reset role; select tests.anonyme();
select throws_ok($$ select public.gestion_jeton_regard(tests.id('A')) $$, '42501', null, 'un visiteur n''obtient aucun jeton');
select is(public.maintenance_apercu('essai-a', :'jeton'::uuid), true,
  'la page d''attente laisse passer le jeton de regard de la boutique');
select is(public.maintenance_apercu('essai-b', :'jeton'::uuid), false,
  'le jeton de A n''ouvre pas la vitrine de B');
select is(public.maintenance_apercu('essai-a', gen_random_uuid()), false,
  'un jeton au hasard ne passe pas');

select * from finish();
rollback;
