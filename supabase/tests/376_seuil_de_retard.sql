-- =====================================================================
-- 376 · Le retard d'un client, dit et réglé (console, N095)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

delete from plateforme.reglages_plateforme where cle = 'facturation.seuil_retard_jours';
select tests.cree_utilisateur('support_376');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support_376'), 'support');
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale) values (tests.id('A'), gen_random_uuid(), 'Essai A')
on conflict (boutique_id) do update set client = excluded.client;
create function pg_temp.ligne() returns jsonb language sql as $$
  select l -> 'facturation' from jsonb_array_elements(public.console_pilotage()) l where (l ->> 'id')::uuid = tests.id('A')
$$;

select tests.service();
select is((public.console_revenus(tests.id('admin_plateforme')) ->> 'seuil_retard')::int, 15, 'quinze jours d''office');
select is((pg_temp.ligne() ->> 'seuil_retard')::int, 15, 'l''accueil compte pareil');
select throws_ok($$ select public.console_regler_seuil_retard(tests.id('support_376'), 5) $$, '42501', null, 'le support ne le règle pas');
select throws_ok($$ select public.console_regler_seuil_retard(tests.id('admin_plateforme'), 91) $$, '23514', null, 'au-delà de 90 jours, non');
select throws_ok($$ select public.console_regler_seuil_retard(tests.id('admin_plateforme'), null) $$, '23514', null, 'ni vide');
select is(public.console_regler_seuil_retard(tests.id('admin_plateforme'), 5), 5, 'cinq jours');
select is((public.console_revenus(tests.id('admin_plateforme')) ->> 'seuil_retard')::int, 5, 'Revenus le dit');
select is((pg_temp.ligne() ->> 'seuil_retard')::int, 5, 'l''accueil suit');
reset role;
select is((select apres ->> 'jours' from plateforme.journal_audit where action = 'plateforme.seuil_retard' order by id desc limit 1), '5', 'au journal');
select tests.connecte('proprio_a');
select throws_ok($$ select public.console_regler_seuil_retard(tests.id('admin_plateforme'), 5) $$, '42501', null, 'un commerçant n''y a pas accès');
reset role;
select ok(not has_function_privilege('service_role', 'private.retard_seuil()', 'execute'), 'l''outil reste à la base');

select is((select l.lanname::text from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang where p.oid = 'private.retard_seuil()'::regprocedure), 'plpgsql',
  'lu une fois par boutique : une fonction en plpgsql');

select * from finish();
rollback;
