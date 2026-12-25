-- =====================================================================
-- 466 · Les deux signaux qui manquaient à « À surveiller » (alpha,
--       console N111, N112 ; …_a_surveiller_complet)
-- =====================================================================
begin;
\ir outils.psql

select plan(15);

create function pg_temp.vue(p_cle text) returns jsonb language sql security definer as $$
  select x -> p_cle from jsonb_array_elements(public.console_pilotage()) x where x ->> 'id' = tests.id('A')::text $$;
create function pg_temp.dans(p_jours integer) returns void language sql security definer as $$
  update plateforme.boutiques set premiere_facture_le = private.jour_tunis() + p_jours where id = tests.id('A') $$;

-- 1. La première facture convenue ---------------------------------------
select is(pg_temp.vue('premiere_due'), 'null'::jsonb, 'aucune date convenue : rien');
select pg_temp.dans(4);
select is(pg_temp.vue('premiere_due'), 'null'::jsonb, 'dans quatre jours : trop tôt');
select pg_temp.dans(3);
select is(pg_temp.vue('premiere_due') #>> '{}', (private.jour_tunis() + 3)::text, 'trois jours avant : dit, le temps de créer l''abonnement');
select pg_temp.dans(0);
select is(pg_temp.vue('premiere_due') #>> '{}', private.jour_tunis()::text, 'le jour même : dit, sans attendre le lendemain');
select is(pg_temp.vue('premiere_passee'), 'null'::jsonb, 'elle n''est pas encore passée');
select pg_temp.dans(-1);
select is(pg_temp.vue('premiere_passee') #>> '{}', (private.jour_tunis() - 1)::text, 'le lendemain : passée, comme avant');
select is(public.console_facturation(tests.id('A')) ->> 'premiere_due', (private.jour_tunis() - 1)::text, 'la page Facturation la lit aussi');
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale, contrat) values (tests.id('A'), gen_random_uuid(), 'Essai A', gen_random_uuid());
select is(pg_temp.vue('premiere_due'), 'null'::jsonb, 'l''abonnement est créé : plus rien à dire');
update plateforme.facturation_liens set contrat = null where boutique_id = tests.id('A');
update plateforme.boutiques set statut = 'fermee' where id = tests.id('A');
select is(pg_temp.vue('premiere_due'), 'null'::jsonb, 'une boutique fermée ne se facture plus');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');

-- 2. Les prix tombés d'un coup ------------------------------------------
select is(pg_temp.vue('chute'), 'null'::jsonb, 'aucun prix tombé');
update public.variantes set prix_barre_millimes = null where id = tests.id('variante_a');
insert into public.prix_historique (boutique_id, variante_id, prix_avant, prix_apres, motif)
  select boutique_id, id, prix_millimes * 12, prix_millimes, 'Import prix-mars.csv' from public.variantes where id = tests.id('variante_a');
select is((pg_temp.vue('chute') ->> 'n')::int, 1, 'un prix tombé de moitié ou plus, resté là : compté');
select is(pg_temp.vue('chute') -> 'n', private.chute_de_prix(tests.id('A')) -> 'n', 'le même compte que le diagnostic');
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select is(pg_temp.vue('chute'), 'null'::jsonb, 'pas pour une démonstration');
update plateforme.boutiques set demonstration = false, statut = 'fermee' where id = tests.id('A');
select is(pg_temp.vue('chute'), 'null'::jsonb, 'ni pour une boutique fermée');

select ok(not has_function_privilege('authenticated', 'private.premiere_facture_due(uuid, integer)', 'execute'), 'la règle reste à la base');
select * from finish();
rollback;
