-- =====================================================================
-- 181 · Les chiffres d'une période choisie, et l'export de ses commandes
-- =====================================================================
begin;
\ir outils.psql

-- (les jours sont ceux de Tunis : entre 23 h et minuit UTC, « aujourd'hui » y est déjà demain)
select plan(9);

select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 10, (now() at time zone 'Africa/Tunis')::date) $$, null, null,
  'les chiffres d''une période : pas la préparation');
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date, (now() at time zone 'Africa/Tunis')::date - 3) $$,
  'La période finit avant de commencer%', 'des dates inversées sont refusées, la raison dite');
select throws_like($$ select public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 500, (now() at time zone 'Africa/Tunis')::date) $$,
  'Une période d''un an au plus%', 'plus d''un an : refusé');
select is((public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 30, (now() at time zone 'Africa/Tunis')::date) ->> 'recues')::int,
  (select count(*)::int from public.commandes c where c.boutique_id = tests.id('A') and c.statut <> 'a_arbitrer'
      and c.created_at >= (((now() at time zone 'Africa/Tunis')::date - 30)::timestamp at time zone 'Africa/Tunis')),
  'sur trente jours : toutes les commandes passées de la boutique');
select is((public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 400, (now() at time zone 'Africa/Tunis')::date - 390) ->> 'recues')::int, 0,
  'une période sans commande : zéro, pas une erreur');
select is((public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date, (now() at time zone 'Africa/Tunis')::date) ->> 'jours')::int, 1, 'un seul jour : la période compte un jour');
select ok((public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 30, (now() at time zone 'Africa/Tunis')::date) ->> 'encaisse_millimes')::bigint
          = (select coalesce(sum(c.total_millimes), 0) from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'livree'
              and c.created_at >= (((now() at time zone 'Africa/Tunis')::date - 30)::timestamp at time zone 'Africa/Tunis')),
  'l''encaissé est celui des commandes livrées de la période');
-- L'export de la période : les mêmes commandes, pas celles d'avant.
select is(jsonb_array_length(public.gestion_export_commandes_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 30, (now() at time zone 'Africa/Tunis')::date)),
  jsonb_array_length(public.gestion_export(tests.id('A'), 'commandes')), 'l''export de la période porte les commandes de la période');
select is(jsonb_array_length(public.gestion_export_commandes_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 400, (now() at time zone 'Africa/Tunis')::date - 390)), 0,
  'hors période : aucune ligne');

select * from finish();
