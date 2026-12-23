-- =====================================================================
-- 329 · La livraison prévue, redite après l'achat (migration
--       …_livraison_prevue ; bêta, Hajer H011)
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.delai_ailleurs', '"2-4"'), (tests.id('A'), 'livraison.jours_fermes', '"2027-03-10/2027-03-11 Aïd"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
delete from public.zones_gouvernorats where boutique_id = tests.id('A');
create function tests.prevue() returns jsonb language sql as $$ select private.commande_pour_acheteur(tests.id('A'), tests.id('commande_a')) -> 'prevue' $$;

select is(tests.prevue(), 'null'::jsonb, 'pas encore confirmée : rien de promis');
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
select is(tests.prevue() - 'depuis', '{"min": 2, "max": 4, "feries": true, "fermes": "2027-03-10/2027-03-11 Aïd"}'::jsonb, 'confirmée : le délai de « partout ailleurs », et les jours sans livraison');
select is((tests.prevue() ->> 'depuis')::timestamptz, (select confirmee_at from public.commandes where id = tests.id('commande_a')), 'compté depuis la confirmation');

with z as (insert into public.zones_livraison (boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max) values (tests.id('A'), 'Grand Tunis', 7000, 1, 2) returning id)
insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id) select tests.id('A'), 'tunis', id from z;
select is(tests.prevue() ->> 'max', '2', 'sa zone a un délai : le sien');
update public.commandes set statut = 'expediee', transporteur = 'Aramex' where id = tests.id('commande_a');
select is(tests.prevue() ->> 'max', '2', 'en route : toujours dite');
update public.commandes set contact_email = 'cliente@exemple.tn' where id = tests.id('commande_a');
delete from public.courriels_commandes where boutique_id = tests.id('A');
select private.courriel_commande(tests.id('A'), tests.id('commande_a'), 'expediee', null);
select is(public.courriels_commandes_file(tests.id('A'), 10) #>> '{0,commande,prevue,max}', '2', 'l''e-mail « en route » la dit aussi');
update public.commandes set statut = 'livree' where id = tests.id('commande_a');
select is(tests.prevue(), 'null'::jsonb, 'livrée : plus rien à attendre');
delete from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.delai_ailleurs';
delete from public.zones_gouvernorats where boutique_id = tests.id('A');
select is((select private.livraison_prevue(c) from (select (jsonb_populate_record(c, '{"statut": "confirmee"}')).* from public.commandes c where id = tests.id('commande_a')) c), null, 'sans délai connu, on n''invente rien');

drop function tests.prevue();
select * from finish();
rollback;
