-- =====================================================================
-- 223 · La double authentification exigée des propriétaires et
--       administrateurs de toutes les boutiques (…_double_auth_boutiques)
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

create function tests.connecte_aal(p_nom text, p_aal text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', tests.id(p_nom), 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2' then json_build_array(json_build_object('method', 'password'), json_build_object('method', 'totp')) else json_build_array(json_build_object('method', 'password')) end)::text, true);
end;
$$;
grant execute on function tests.connecte_aal(text, text) to authenticated, service_role;
select tests.cree_utilisateur('support_223');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support_223'), 'support');
delete from plateforme.reglages_plateforme where cle in ('double_auth.obligatoire', 'double_auth.boutiques');

-- ---------------------------------------------------------------------
-- Éteint (le défaut du code) : rien ne change
-- ---------------------------------------------------------------------
select tests.service();
select is(public.console_double_auth_boutiques(), false, 'par défaut, la plateforme ne l''exige pas des boutiques');
reset role; select tests.connecte_aal('proprio_a', 'aal1');
select is(public.double_auth_exigee_pour_moi(), false, 'éteint : le propriétaire de A n''en est pas tenu');
select lives_ok(format($$ select public.gestion_liste_commandes(%L) $$, tests.id('A')),
  'éteint : sans application, le mot de passe suffit au backoffice');
select is(public.gestion_double_auth(tests.id('A')) ->> 'impose', 'false', 'la carte de la boutique : rien d''imposé');

-- ---------------------------------------------------------------------
-- Les droits
-- ---------------------------------------------------------------------
reset role; select tests.service();
select throws_ok(format($$ select public.console_exiger_double_auth_boutiques(%L, true) $$, tests.id('support_223')),
  '42501', null, 'le support ne change pas ce réglage');
select lives_ok(format($$ select public.console_exiger_double_auth_boutiques(%L, true) $$, tests.id('admin_plateforme')),
  'un super-administrateur l''exige de toutes les boutiques');
select is(public.console_double_auth_boutiques(), true, 'désormais exigée');
reset role;
select is((select apres ->> 'obligatoire' from plateforme.journal_audit
             where action = 'administrateur.double_auth_boutiques' and acteur = tests.id('admin_plateforme') order by at desc limit 1),
  'true', 'le journal le garde');
select ok(not has_function_privilege('authenticated', 'public.console_exiger_double_auth_boutiques(uuid, boolean)', 'execute')
          and not has_function_privilege('anon', 'public.console_securite_par_defaut()', 'execute')
          and not has_function_privilege('authenticated', 'public.console_securite_par_defaut()', 'execute'),
  'ni un membre ni un visiteur ne touchent à ces réglages');

-- ---------------------------------------------------------------------
-- Allumé : la porte et la base
-- ---------------------------------------------------------------------
select tests.connecte_aal('proprio_a', 'aal1');
select is(public.double_auth_exigee_pour_moi(), true, 'le propriétaire de A en est tenu');
select throws_ok(format($$ select public.gestion_liste_commandes(%L) $$, tests.id('A')), '42501', null,
  'sans application, la base ferme le backoffice au seul mot de passe (une session de code puis un mot de passe fixé ne suffisent plus)');
select is(public.gestion_double_auth(tests.id('A')) ->> 'impose', null,
  'la carte de la boutique ne se lit pas non plus sans double authentification');
reset role; select tests.connecte_aal('multi', 'aal1');
select is(public.double_auth_exigee_pour_moi(), true, 'l''administrateur de A aussi');
reset role; select tests.connecte_aal('prepa_a', 'aal1');
select is(public.double_auth_exigee_pour_moi(), false, 'la préparation, non : la règle vise ceux qui ont la main');
select lives_ok(format($$ select public.gestion_liste_commandes(%L) $$, tests.id('A')), 'et elle travaille comme avant');

-- En double authentification : tout s'ouvre, et la carte dit que c'est imposé.
reset role;
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), tests.id('proprio_a'), 'totp', 'verified', now(), now());
select tests.connecte_aal('proprio_a', 'aal2');
select is(public.gestion_double_auth(tests.id('A')) ->> 'impose', 'true', 'en aal2 : la carte dit que SkanEcom l''impose');

-- Une boutique de démonstration : son compte se montre à tout commerçant, jamais tenu.
reset role;
update plateforme.boutiques set demonstration = true where id = tests.id('B');
select tests.connecte_aal('proprio_b', 'aal1');
select is(public.double_auth_exigee_pour_moi(), false, 'le propriétaire d''une boutique de démonstration n''en est pas tenu');

-- ---------------------------------------------------------------------
-- Le déploiement de production : exigées, sauf choix contraire
-- ---------------------------------------------------------------------
reset role;
delete from plateforme.reglages_plateforme where cle in ('double_auth.obligatoire', 'double_auth.boutiques');
select tests.service();
select is(public.console_securite_par_defaut(), '{"equipe": true, "boutiques": true}'::jsonb,
  'rien de réglé : le déploiement les exige, de l''équipe SkanEcom et des boutiques');
select public.console_exiger_double_auth_boutiques(tests.id('admin_plateforme'), false);
select is(public.console_securite_par_defaut(), '{"equipe": true, "boutiques": false}'::jsonb,
  'éteinte ensuite par un super-administrateur : le déploiement suivant respecte son choix');
select is(public.console_double_auth_boutiques(), false, 'et la console la lit éteinte');

select * from finish();
rollback;
