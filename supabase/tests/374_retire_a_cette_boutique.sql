-- =====================================================================
-- 374 · Un droit retiré à une boutique n'est pas « avec la formule Pro »
--       quand elle est en Pro (console, N103)
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

insert into plateforme.formules (code, nom, prix_mensuel_millimes, position) values ('petite_374', 'Petite 374', 1000, -20), ('grande_374', 'Grande 374', 2000, -10);
insert into plateforme.formule_droits (formule, droit) values ('grande_374', 'module.sav');
update plateforme.boutiques set formule = 'petite_374' where id = tests.id('A');
delete from plateforme.droits_boutique where boutique_id = tests.id('A');
delete from plateforme.modules_actifs where boutique_id = tests.id('A') and module = 'sav';

select tests.connecte('proprio_a');
select is(public.gestion_formule(tests.id('A')) #>> '{fermes,module.sav,nom}', 'Grande 374', 'hors de sa formule : la première qui l''ouvre');
select is((select d ->> 'requise' from jsonb_array_elements(public.gestion_abonnement(tests.id('A')) -> 'droits') d where d ->> 'code' = 'module.sav'),
  'Grande 374', 'son abonnement dit pareil');

-- La même boutique passe à cette formule, et on lui retire le module.
reset role;
update plateforme.boutiques set formule = 'grande_374' where id = tests.id('A');
insert into plateforme.droits_boutique (boutique_id, droit, accorde) values (tests.id('A'), 'module.sav', false);
select tests.connecte('proprio_a');
select ok(public.gestion_formule(tests.id('A')) -> 'fermes' ? 'module.sav', 'retiré : fermé');
select is(public.gestion_formule(tests.id('A')) #>> '{fermes,module.sav,nom}', null, 'sans lui proposer la formule qu''elle a déjà');
select is((select d ->> 'requise' from jsonb_array_elements(public.gestion_abonnement(tests.id('A')) -> 'droits') d where d ->> 'code' = 'module.sav'),
  null, 'ni dans son abonnement');
reset role; select tests.service();
select throws_ok($$ select public.console_changer_module(tests.id('admin_plateforme'), tests.id('A'), 'sav', true) $$, '23514',
  'Le module « Service après-vente » n''est pas ouvert à cette boutique', 'le refus de la console non plus');
reset role;
update plateforme.boutiques set formule = 'petite_374' where id = tests.id('A');
select tests.service();
select throws_like($$ select public.console_changer_module(tests.id('admin_plateforme'), tests.id('A'), 'sav', true) $$,
  '%n''est pas dans la formule de la boutique : il vient avec la formule Grande 374', 'hors de sa formule, le refus dit laquelle');
reset role;
select ok(not has_function_privilege('service_role', 'private.formule_a_demander(uuid,text)', 'execute'), 'l''outil reste à la base');

select * from finish();
rollback;
