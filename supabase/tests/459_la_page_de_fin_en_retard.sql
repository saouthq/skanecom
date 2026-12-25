-- =====================================================================
-- 459 · La page de fin de commande sait le délai annoncé, comme le compte
--       (alpha, clients N082 ; …_page_de_fin_en_retard)
-- =====================================================================
begin;
\ir outils.psql

select plan(6);

create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.lue() returns jsonb language sql security definer as $$
  select public.commande_suivie(tests.id('A'), pg_temp.num(), repeat('ab', 32)) $$;

update plateforme.boutiques set statut = 'active' where id = tests.id('A');
insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, actif) values (tests.nouvel_id('zone459'), tests.id('A'), 'Zone 459', 8000, 2, 4, true);
update public.zones_gouvernorats set zone_id = tests.id('zone459') where boutique_id = tests.id('A') and gouvernorat_code = 'tunis';
insert into public.zones_gouvernorats (boutique_id, zone_id, gouvernorat_code)
  select tests.id('A'), tests.id('zone459'), 'tunis' where not exists (select 1 from public.zones_gouvernorats where boutique_id = tests.id('A') and gouvernorat_code = 'tunis');
update public.commandes set jeton_suivi_hash = sha256(convert_to(repeat('ab', 32), 'UTF8')), livraison_gouvernorat = 'tunis' where id = tests.id('commande_a');

select ok(pg_temp.lue() ? 'prevue', 'la clé est là');
select is(pg_temp.lue() -> 'prevue', 'null'::jsonb, 'reçue, pas confirmée : aucun délai ne court encore');
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set confirmee_at = now() - interval '20 days' where id = tests.id('commande_a');
select is(pg_temp.lue() #>> '{prevue,max}', '4', 'partie : le délai de sa zone');
select is((pg_temp.lue() #>> '{prevue,depuis}')::timestamptz, now() - interval '20 days', 'compté depuis la confirmation');
select tests.connecte('client_a');
select is((select c -> 'prevue' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num()),
  pg_temp.lue() -> 'prevue', 'mot pour mot ce que dit son compte');
reset role;
update public.commandes set statut = 'livree' where id = tests.id('commande_a');
select is(pg_temp.lue() -> 'prevue', 'null'::jsonb, 'livrée : plus rien n''est en retard');

select * from finish();
rollback;
