-- =====================================================================
-- 310 · Un droit rendu rallume son module ; un droit prêté a un dernier jour
--       (alpha, console N074 et N075)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function pg_temp.auj() returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date $$;
delete from plateforme.droits_boutique;
update plateforme.boutiques set formule = 'essentiel', prix_mensuel_millimes = null where id = tests.id('A');
insert into plateforme.modules_actifs (boutique_id, module, actif) values (tests.id('A'), 'avis', true), (tests.id('A'), 'promotions', true)
on conflict (boutique_id, module) do update set actif = true, attend_droit = false;
delete from plateforme.modules_actifs where boutique_id = tests.id('A') and module = 'sav';
create function pg_temp.essentiel() returns text[] language sql stable as $$
  select array_agg(fd.droit) from plateforme.formule_droits fd where fd.formule = 'essentiel' $$;
create function pg_temp.pose(p_droits text[], p_jusqu jsonb default '{}') returns jsonb language sql as $$
  select public.console_personnaliser_formule(tests.id('admin_plateforme'), tests.id('A'), p_droits, null, false, null, p_jusqu) $$;
create function pg_temp.actif(p_module text) returns boolean language sql stable as $$
  select actif from plateforme.modules_actifs where boutique_id = tests.id('A') and module = p_module $$;

-- ---------------------------------------------------------------------
-- Rendre rallume
-- ---------------------------------------------------------------------

select is(pg_temp.pose(array_remove(pg_temp.essentiel(), 'module.avis')) -> 'modules_coupes' ? 'avis', true, 'le droit retiré, le module se coupe');
select ok(not pg_temp.actif('avis'), 'il est coupé');
select is(pg_temp.pose(pg_temp.essentiel()) -> 'modules_rallumes', '["avis"]'::jsonb, 'le droit rendu, il se rallume et la réponse le dit');
select ok(pg_temp.actif('avis'), 'il est allumé');
select ok(exists (select 1 from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'module.activer' and cible = 'avis'), 'tracé');

-- Coupé à la main : rendre le droit ne le rallume pas.
select public.console_changer_module(tests.id('admin_plateforme'), tests.id('A'), 'avis', false);
select pg_temp.pose(array_remove(pg_temp.essentiel(), 'module.avis'));
select is(pg_temp.pose(pg_temp.essentiel()) -> 'modules_rallumes', '[]'::jsonb, 'un module coupé à la main reste coupé');
select ok(not pg_temp.actif('avis'), 'il ne revient pas tout seul');
select public.console_changer_module(tests.id('admin_plateforme'), tests.id('A'), 'avis', true);

-- Changer de formule et revenir : les modules suivent.
insert into plateforme.formules (code, nom, position) values ('nue', 'Nue', 990);
select is(public.console_changer_formule(tests.id('admin_plateforme'), tests.id('A'), 'nue') -> 'modules_coupes' ? 'avis', true, 'une formule sans les avis les coupe');
select is(public.console_changer_formule(tests.id('admin_plateforme'), tests.id('A'), 'essentiel') -> 'modules_rallumes' ? 'avis', true, 'la formule d''avant les rallume');

-- « Éteint » ne cite que ce que le geste vient d'éteindre.
insert into public.reglages (boutique_id, cle, valeur)
select tests.id('A'), c.cle, 'true'::jsonb from plateforme.reglages_catalogue c
 where c.defaut = 'false'::jsonb and exists (select 1 from plateforme.droits d where d.code = c.cle) and not (c.cle = any (pg_temp.essentiel()))
 order by c.cle limit 1 on conflict (boutique_id, cle) do update set valeur = 'true'::jsonb;
select ok(exists (select 1 from public.reglages r where r.boutique_id = tests.id('A') and r.valeur = 'true'::jsonb and not private.droit(tests.id('A'), r.cle)),
  'une fonction allumée était déjà fermée par la formule');
select is(pg_temp.pose(array_remove(pg_temp.essentiel(), 'module.avis')) -> 'fonctions_eteintes', '[]'::jsonb, 'elle n''est pas dite « éteinte » quand on retire autre chose');

-- ---------------------------------------------------------------------
-- Prêter
-- ---------------------------------------------------------------------

select throws_ok(format($$ select pg_temp.pose(pg_temp.essentiel() || array['module.sav'], jsonb_build_object('module.sav', %L)) $$, pg_temp.auj() - 1),
  '22023', null, 'un prêt ne finit pas hier');
create temp table p as select pg_temp.pose(pg_temp.essentiel() || array['module.sav'], jsonb_build_object('module.sav', pg_temp.auj() + 3, 'module.avis', pg_temp.auj() + 3)) as j;
select is((select j -> 'pretes' from p), jsonb_build_array(jsonb_build_object('libelle', 'Service après-vente', 'jusqu_au', pg_temp.auj() + 3)), 'le prêt est dit, avec son dernier jour');
select is((select count(*)::int from plateforme.droits_boutique where boutique_id = tests.id('A')), 1, 'une date sur un droit de la formule ne crée pas d''écart');
select is((pg_temp.pose(pg_temp.essentiel() || array['module.sav'], jsonb_build_object('module.sav', pg_temp.auj() + 3)) ->> 'change')::boolean, false, 'le même prêt : rien n''a changé');
select is(pg_temp.pose(pg_temp.essentiel() || array['module.sav'], jsonb_build_object('module.sav', pg_temp.auj())) ->> 'change', 'true', 'raccourcir un prêt est un changement');
select ok(private.droit(tests.id('A'), 'module.sav'), 'son dernier jour, il est encore ouvert');
select public.console_changer_module(tests.id('admin_plateforme'), tests.id('A'), 'sav', true);
select is((select x ->> 'jusqu_au' from jsonb_array_elements(public.console_droits_boutique(tests.id('admin_plateforme'), tests.id('A')) -> 'droits') x where x ->> 'code' = 'module.sav'),
  pg_temp.auj()::text, 'la console relit la date');
select is((select x -> 'prets' from jsonb_array_elements(public.console_sante(tests.id('admin_plateforme'))) x where x ->> 'id' = tests.id('A')::text),
  jsonb_build_array(jsonb_build_object('libelle', 'Service après-vente', 'jusqu_au', pg_temp.auj())), 'l''accueil le voit venir');
select tests.connecte('proprio_a');
select is((select x ->> 'jusqu_au' from jsonb_array_elements(public.gestion_abonnement(tests.id('A')) -> 'droits') x where x ->> 'code' = 'module.sav'),
  pg_temp.auj()::text, 'le commerçant aussi, dans son Abonnement');
select ok(public.gestion_options_qui_finissent(tests.id('A')) @> jsonb_build_array(jsonb_build_object('libelle', 'Service après-vente', 'jusqu_au', pg_temp.auj(), 'fermee', false)), 'et « Aujourd''hui » le prévient');
select throws_ok('select public.droits_prets_finir()', '42501', null, 'il ne referme rien lui-même');
reset role;

-- Le lendemain.
update plateforme.droits_boutique set jusqu_au = pg_temp.auj() - 1 where boutique_id = tests.id('A') and droit = 'module.sav';
select ok(not private.droit(tests.id('A'), 'module.sav'), 'le lendemain, le droit est fermé, avant même la tâche');
select tests.service();
select is(public.droits_prets_finir(), '{"faits": 1, "boutiques": ["essai-a"]}'::jsonb, 'la tâche de l''heure le referme');
select is(public.droits_prets_finir() ->> 'faits', '0', 'une seule fois');
reset role;
select ok(not pg_temp.actif('sav'), 'son module est coupé');
select tests.connecte('proprio_a');
select ok(public.gestion_options_qui_finissent(tests.id('A')) @> '[{"libelle": "Service après-vente", "fermee": true}]', 'le commerçant l''apprend sans fouiller le journal (nadia N084)');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_options_qui_finissent(tests.id('A')) $$, '42501', null, 'la préparation n''a rien à y faire');
reset role;
select ok(not exists (select 1 from plateforme.droits_boutique where boutique_id = tests.id('A')), 'plus aucun écart à la formule');
select is((select apres ->> 'fin_du_pret' from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'boutique.droits' order by id desc limit 1), 'true', 'le journal dit la fin du prêt');
select is(pg_temp.pose(pg_temp.essentiel() || array['module.sav']) -> 'modules_rallumes', '["sav"]'::jsonb, 'prêté de nouveau, le module revient avec lui');

select * from finish();
rollback;
