-- =====================================================================
-- 373 · La console dit juste ce qu'elle compte (console, N102 et N103)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

-- 1. Une boutique fermée n'est plus dans l'alerte ------------------------
update public.commandes set statut = 'recue', created_at = now() - interval '9 days' where id = tests.id('commande_a');
alter table public.commande_evenements disable trigger user;
delete from public.commande_evenements where boutique_id = tests.id('A');
insert into plateforme.surveillance_passages (debut, declencheur) values (now(), 'heure');
create function pg_temp.alerte() returns bigint language sql as $$
  select count(*) from plateforme.surveillance_releves where genre = 'commandes' and boutique_id = tests.id('A')
$$;
select private.surveillance_commandes((select max(id) from plateforme.surveillance_passages));
select is(pg_temp.alerte(), 1::bigint, 'ouverte, neuf jours sans un geste : dans l''alerte');
delete from plateforme.surveillance_releves where genre = 'commandes';
update plateforme.boutiques set statut = 'fermee' where id = tests.id('A');
select private.surveillance_commandes((select max(id) from plateforme.surveillance_passages));
select is(pg_temp.alerte(), 0::bigint, 'fermée : elle n''y est plus');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');

-- 2. Le motif ------------------------------------------------------------
select tests.service();
select lives_ok($$ select public.console_suspendre(tests.id('admin_plateforme'), tests.id('A'), 'commandes', null) $$,
  'suspendue parce que ses clients attendent sans réponse');
select is(public.console_suspension(tests.id('admin_plateforme'), tests.id('A')) ->> 'motif', 'commandes', 'le motif se lit');
select throws_ok($$ select public.console_suspendre(tests.id('admin_plateforme'), tests.id('A'), 'humeur', null) $$, '23514', null, 'un motif inconnu, non');

-- 3. Les fois des dernières 24 heures ------------------------------------
reset role;
delete from plateforme.erreurs;
select tests.service();
select public.erreurs_noter('vitrine', 'serveur', 'essai-a', null, '/x', '/x', 'Catalogue illisible', null, null);
select public.erreurs_noter('vitrine', 'serveur', 'essai-a', null, '/x', '/x', 'Catalogue illisible', null, null);
reset role;
-- La même erreur, apparue il y a dix jours : quarante fois en tout, trois hier au soir, deux à l'instant.
update plateforme.erreurs set nombre = 40, premiere_le = now() - interval '10 days',
  par_heure = par_heure || jsonb_build_object(
    to_char((now() - interval '20 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24'), 3,
    to_char((now() - interval '3 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24'), 35);
select tests.service();
select is((select (x ->> 'fois')::int from jsonb_array_elements(public.console_erreurs_etat(tests.id('admin_plateforme'))) x
            where x ->> 'boutique_id' = tests.id('A')::text), 5, 'à l''accueil : cinq fois ces 24 heures, pas quarante');
select is((public.console_erreurs(tests.id('admin_plateforme'), tests.id('A')) ->> 'fois_24h')::int, 5, 'à l''État technique : cinq');
select is((public.console_diagnostic(tests.id('admin_plateforme'), tests.id('A')) ->> 'erreurs_24h')::int, 5, 'au diagnostic : cinq');
select is((public.console_erreurs(tests.id('admin_plateforme'), tests.id('A')) #>> '{erreurs,0,nombre}')::int, 40, 'le total depuis le début reste lisible sur sa ligne');
select public.erreurs_noter('vitrine', 'serveur', 'essai-a', null, '/x', '/x', 'Catalogue illisible', null, null);
reset role;
select is((select count(*) from plateforme.erreurs e, jsonb_each(e.par_heure)), 2::bigint, 'les heures d''avant-hier s''en vont à l''écriture suivante');
select is((select private.erreur_fois_24h(par_heure) from plateforme.erreurs), 6, 'et celle-ci s''ajoute');
select ok(not has_function_privilege('service_role', 'private.erreur_heures(jsonb)', 'execute'), 'les outils de la base restent à la base');

select * from finish();
rollback;
