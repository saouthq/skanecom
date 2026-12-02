-- =====================================================================
-- 181 · Les chiffres d'une période choisie, et l'export de ses commandes
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_chiffres_periode(tests.id('A'), current_date - 10, current_date) $$, null, null,
  'les chiffres d''une période : pas la préparation');
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_chiffres_periode(tests.id('A'), current_date, current_date - 3) $$,
  'La période finit avant de commencer%', 'des dates inversées sont refusées, la raison dite');
select throws_like($$ select public.gestion_chiffres_periode(tests.id('A'), current_date - 500, current_date) $$,
  'Une période d''un an au plus%', 'plus d''un an : refusé');
select is((public.gestion_chiffres_periode(tests.id('A'), current_date - 30, current_date) ->> 'recues')::int,
  (select count(*)::int from public.commandes c where c.boutique_id = tests.id('A') and c.statut <> 'a_arbitrer'
      and c.created_at >= ((current_date - 30)::timestamp at time zone 'Africa/Tunis')),
  'sur trente jours : toutes les commandes passées de la boutique');
select is((public.gestion_chiffres_periode(tests.id('A'), current_date - 400, current_date - 390) ->> 'recues')::int, 0,
  'une période sans commande : zéro, pas une erreur');
select is((public.gestion_chiffres_periode(tests.id('A'), current_date, current_date) ->> 'jours')::int, 1, 'un seul jour : la période compte un jour');
select ok((public.gestion_chiffres_periode(tests.id('A'), current_date - 30, current_date) ->> 'encaisse_millimes')::bigint
          = (select coalesce(sum(c.total_millimes), 0) from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'livree'
              and c.created_at >= ((current_date - 30)::timestamp at time zone 'Africa/Tunis')),
  'l''encaissé est celui des commandes livrées de la période');
-- L'export de la période : les mêmes commandes, pas celles d'avant.
select is(jsonb_array_length(public.gestion_export_commandes_periode(tests.id('A'), current_date - 30, current_date)),
  jsonb_array_length(public.gestion_export(tests.id('A'), 'commandes')), 'l''export de la période porte les commandes de la période');
select is(jsonb_array_length(public.gestion_export_commandes_periode(tests.id('A'), current_date - 400, current_date - 390)), 0,
  'hors période : aucune ligne');

select * from finish();
