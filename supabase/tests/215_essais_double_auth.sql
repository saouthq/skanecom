-- =====================================================================
-- 215 · Audit de sécurité du 07/12 : le code de la double authentification
--       a son compteur, comme les codes de secours (…_essais_double_auth)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

-- Les essais notés pour un compte (lus comme le propriétaire des tables, quel que soit le rôle courant).
create function pg_temp.essais(p_nom text) returns integer language sql security definer as $$
  select count(*)::int from plateforme.essais_double_auth where user_id = tests.id(p_nom)
$$;

-- ---------------------------------------------------------------------
-- Les droits : la table est fermée, les fonctions sont au membre connecté
-- ---------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'plateforme.essais_double_auth'::regclass),
  'les essais : une table sous RLS');
select ok(not has_table_privilege('authenticated', 'plateforme.essais_double_auth', 'select, insert, update, delete'),
  'qu''aucun membre ne lit ni n''efface');
select ok(not has_function_privilege('anon', 'public.compte_essai_double_auth()', 'execute')
          and not has_function_privilege('anon', 'public.compte_double_auth_reussie()', 'execute'),
  'un visiteur n''appelle ni l''une ni l''autre');
select ok(has_function_privilege('authenticated', 'public.compte_essai_double_auth()', 'execute')
          and has_function_privilege('authenticated', 'public.compte_double_auth_reussie()', 'execute'),
  'une personne connectée par mot de passe, si (la route, avec sa session)');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
             from pg_proc p where p.oid in ('public.compte_essai_double_auth()'::regprocedure, 'public.compte_double_auth_reussie()'::regprocedure)),
  'security definer, search_path vide');

reset role; select tests.anonyme();
select throws_ok('select public.compte_essai_double_auth()', '42501', null, 'sans session : refusé');

-- ---------------------------------------------------------------------
-- Cinq essais par quart d'heure, puis la porte se ferme
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
select lives_ok('select public.compte_essai_double_auth()', 'un premier essai passe');
select is(pg_temp.essais('proprio_a'), 1, 'et il est noté avant même la vérification du code');
select public.compte_essai_double_auth() from generate_series(1, 4);
select is(pg_temp.essais('proprio_a'), 5, 'cinq essais notés');
select throws_ok('select public.compte_essai_double_auth()', '23514', 'Trop d''essais : réessayez dans 15 minutes.',
  'le sixième est refusé, et le message dit quand réessayer');
select is(pg_temp.essais('proprio_a'), 5, 'un essai refusé n''est pas noté (il ne repousse pas l''échéance)');

reset role; select tests.connecte('proprio_b');
select lives_ok('select public.compte_essai_double_auth()', 'un autre compte n''est pas touché : le compteur est par compte');

-- Le temps passe : l'échéance suit le cinquième essai le plus récent.
reset role;
update plateforme.essais_double_auth set le = le - interval '4 minutes' where user_id = tests.id('proprio_a');
select tests.connecte('proprio_a');
select throws_ok('select public.compte_essai_double_auth()', '23514', 'Trop d''essais : réessayez dans 11 minutes.',
  'quatre minutes plus tard : onze minutes encore');
reset role;
update plateforme.essais_double_auth set le = now() - interval '14 minutes 30 seconds' where user_id = tests.id('proprio_a');
select tests.connecte('proprio_a');
select throws_ok('select public.compte_essai_double_auth()', '23514', 'Trop d''essais : réessayez dans 1 minute.',
  'trente secondes encore : « 1 minute », au singulier');
reset role;
update plateforme.essais_double_auth set le = now() - interval '15 minutes' where user_id = tests.id('proprio_a');
select tests.connecte('proprio_a');
select lives_ok('select public.compte_essai_double_auth()', 'un quart d''heure plus tard, la porte se rouvre');
select is(pg_temp.essais('proprio_a'), 1, 'les essais d''avant le quart d''heure sont effacés : seul le nouveau compte');

-- ---------------------------------------------------------------------
-- Une vérification réussie remet le compteur à zéro — en aal2 seulement
-- ---------------------------------------------------------------------
select public.compte_essai_double_auth() from generate_series(1, 2);
select throws_ok('select public.compte_double_auth_reussie()', '42501', null,
  'sans double authentification validée, on n''efface pas ses essais en appelant la fonction');
select is(pg_temp.essais('proprio_a'), 3, 'les trois essais restent');

-- La session d'un autre compte, élevée en aal2, n'y change rien.
reset role;
insert into auth.sessions (id, user_id, aal, created_at, updated_at)
values (tests.nouvel_id('session_b'), tests.id('proprio_b'), 'aal2', now(), now()),
       (tests.nouvel_id('session_a'), tests.id('proprio_a'), 'aal1', now(), now());
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', json_build_object('sub', tests.id('proprio_a'), 'role', 'authenticated', 'aal', 'aal1',
  'session_id', tests.id('session_b'))::text, true);
select throws_ok('select public.compte_double_auth_reussie()', '42501', null, 'ni la session aal2 d''un autre compte');

-- La route garde parfois l'ancien jeton (aal1) : la session, élevée par GoTrue, fait foi.
reset role;
update auth.sessions set aal = 'aal2' where id = tests.id('session_a');
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', json_build_object('sub', tests.id('proprio_a'), 'role', 'authenticated', 'aal', 'aal1',
  'session_id', tests.id('session_a'))::text, true);
select lives_ok('select public.compte_double_auth_reussie()', 'sa session élevée en aal2 par GoTrue : réussie');
select is(pg_temp.essais('proprio_a'), 0, 'le compteur repart à zéro');
select is(pg_temp.essais('proprio_b'), 1, 'celui d''un autre compte reste');

-- Le jeton neuf (aal2) suffit aussi.
reset role; select tests.connecte('proprio_a');
select public.compte_essai_double_auth();
select set_config('request.jwt.claims', json_build_object('sub', tests.id('proprio_a'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select lives_ok('select public.compte_double_auth_reussie()', 'un jeton en aal2 : réussie');
select is(pg_temp.essais('proprio_a'), 0, 'et le compteur repart à zéro');

select * from finish();
rollback;
