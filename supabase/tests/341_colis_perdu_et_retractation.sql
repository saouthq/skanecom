-- =====================================================================
-- 341 · Un colis perdu se dit perdu, le client peut encore écrire, et la
--       rétractation n'a qu'une date (alpha, clients N066, N067, nadia N095 ;
--       …_colis_perdu_dit, …_retractation_une_date)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

create temporary table n as select numero from public.commandes where id = tests.id('commande_a'); grant select on n to public;
create function pg_temp.vue() returns jsonb language sql security definer as $$ select private.commande_pour_acheteur(tests.id('A'), tests.id('commande_a')) $$;
create function pg_temp.peut() returns jsonb language sql security definer as $$ select pg_temp.vue() -> 'peut_dire' $$;
create function pg_temp.dit(p_mot text) returns text language sql as $$
  select coalesce(r ->> 'raison', r ->> 'ok') from public.demander_a_la_boutique(tests.id('A'), (select numero from n), jsonb_build_object('genre', 'message', 'message', p_mot)) r $$;

-- ---------------------------------------------------------------------
-- 1. Refusée, puis perdue
-- ---------------------------------------------------------------------
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'refusee', refus_origine = 'livreur' where id = tests.id('commande_a');
select is(pg_temp.vue() ->> 'colis_perdu', 'false', 'refusée : le colis revient, il n''est pas perdu');
select tests.connecte('client_a');
select is(pg_temp.dit('Le livreur n''est jamais passé.'), 'true', 'refusée, il peut encore écrire à la boutique');
reset role;
update public.commandes set colis_perdu_le = now() where id = tests.id('commande_a');
select is(pg_temp.vue() ->> 'colis_perdu', 'true', 'le livreur l''a perdu : la page du client le sait');
select tests.connecte('client_a');
select is((select c ->> 'colis_perdu' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = (select numero from n)), 'true', '« Mes commandes » aussi');
select is(pg_temp.dit('Pouvez-vous m''en envoyer une autre ?'), 'true', '« Répondez-moi ici » : il peut répondre');
reset role;
set local role anon;
select is(public.suivre_commande(tests.id('A'), (select numero from n), '20 000 001') ->> 'colis_perdu', 'true', 'le suivi sans compte aussi');
reset role;
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'message' and traitee_le is null), 1, 'la boutique a une seule demande à lire, les deux mots dedans');
select ok(pg_temp.peut() ? 'message' and not pg_temp.peut() ?| '{relance,retard,non_recue,echange}', 'un message, et rien d''autre : il n''y a plus rien à relancer');
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) #>> '{message,numero}', (select numero from n), 'elle paraît dans « Aujourd''hui », même refusée');
reset role;

-- Trente jours après la fin, comme après une livraison.
update public.commandes set cloturee_at = now() - interval '29 days' where id = tests.id('commande_a');
select ok(pg_temp.peut() ? 'message', 'vingt-neuf jours après, encore');
update public.commandes set cloturee_at = now() - interval '31 days' where id = tests.id('commande_a');
select ok(not pg_temp.peut() ? 'message', 'trente et un jours après, non');
select tests.connecte('client_a');
select is(pg_temp.dit('Et maintenant ?'), 'etape', 'la base le refuse aussi');
reset role;

-- ---------------------------------------------------------------------
-- 2. Annulée : pareil
-- ---------------------------------------------------------------------
update public.commande_demandes set traitee_le = now() where commande_id = tests.id('commande_a');
insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
  select tests.nouvel_id('annulee'), c.boutique_id, c.client_id, 'recue', c.contact_nom, c.contact_telephone, c.livraison_ligne1, c.livraison_ville, c.livraison_gouvernorat, 35000, 8000, 43000 from public.commandes c where c.id = tests.id('commande_a');
update public.commandes set statut = 'annulee', motif_annulation = 'Rupture' where id = tests.id('annulee');
select ok(private.commande_pour_acheteur(tests.id('A'), tests.id('annulee')) -> 'peut_dire' ? 'message', 'annulée par la boutique : il peut demander pourquoi');
select is(private.commande_pour_acheteur(tests.id('A'), tests.id('annulee')) ->> 'colis_perdu', 'false', 'annulée n''est pas perdue');
update public.commandes set cloturee_at = now() - interval '31 days' where id = tests.id('annulee');
select ok(not private.commande_pour_acheteur(tests.id('A'), tests.id('annulee')) -> 'peut_dire' ? 'message', 'plus un mois après');

-- ---------------------------------------------------------------------
-- 3. La rétractation : la date qu'on lit est celle que la base accepte
-- ---------------------------------------------------------------------
insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
  select tests.nouvel_id('livree'), c.boutique_id, c.client_id, 'recue', c.contact_nom, c.contact_telephone, c.livraison_ligne1, c.livraison_ville, c.livraison_gouvernorat, 35000, 8000, 43000 from public.commandes c where c.id = tests.id('commande_a');
select is(private.commande_pour_acheteur(tests.id('A'), tests.id('livree')) ->> 'retractation_jusqu_a', null, 'pas encore livrée : pas de date');
update public.commandes set statut = 'confirmee' where id = tests.id('livree');
update public.commandes set statut = 'expediee' where id = tests.id('livree');
update public.commandes set statut = 'livree' where id = tests.id('livree');
create function pg_temp.jusqu_a() returns timestamptz language sql security definer as $$ select (private.commande_pour_acheteur(tests.id('A'), tests.id('livree')) ->> 'retractation_jusqu_a')::timestamptz $$;
-- KHE-2026-00006 : livrée le lundi 4 janvier à 9 h 20 ; le bouton partait le 18 à 9 h 20.
update public.commandes set livree_at = '2027-01-04 09:20:23+01' where id = tests.id('livree');
select is(pg_temp.jusqu_a() at time zone 'Africa/Tunis', '2027-01-18 23:59:59'::timestamp, 'livrée le 4 janvier à 9 h 20 : jusqu''au 18 janvier, à minuit');
select is(pg_temp.jusqu_a() + interval '1 second', private.fin_retractation(tests.id('A'), '2027-01-04 09:20:23+01'), 'c''est le calcul de la base, le seul');
select is((pg_temp.jusqu_a() at time zone 'Africa/Tunis')::time, '23:59:59'::time, 'jamais en pleine matinée');
-- Le dernier jour, à une heure plus tardive que la livraison : le bouton et la base sont d'accord.
create function pg_temp.livree_il_y_a(p_jours integer) returns void language sql security definer as $$
  update public.commandes set livree_at = (date_trunc('day', now() at time zone 'Africa/Tunis') - make_interval(days => p_jours)) at time zone 'Africa/Tunis' where id = tests.id('livree') $$;
create temporary table d as select max(j) as j from generate_series(8, 40) j where private.fin_retractation(tests.id('A'), (date_trunc('day', now() at time zone 'Africa/Tunis') - make_interval(days => j)) at time zone 'Africa/Tunis') > now();
select pg_temp.livree_il_y_a((select j from d)::integer);
select ok(pg_temp.jusqu_a() > now(), 'le dernier jour : la page montre encore le bouton');
select tests.connecte('client_a');
select is(public.demander_retractation(tests.id('A'), (select c ->> 'numero' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'retractation_jusqu_a' is not null)) ->> 'ok', 'true', 'et la base l''accepte');
reset role;
update public.commandes set retractation_demandee_le = null where id = tests.id('livree');
select pg_temp.livree_il_y_a((select j from d)::integer + 1);
select ok(pg_temp.jusqu_a() < now(), 'le lendemain : plus de bouton');
select tests.connecte('client_a');
select is(public.demander_retractation(tests.id('A'), (select c ->> 'numero' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'retractation_jusqu_a' is not null)) ->> 'raison', 'delai', 'et la base dit non');
reset role;
update public.commandes set sur_place = true, origine = 'manuelle', canal = 'magasin', frais_livraison_millimes = 0, total_millimes = sous_total_millimes, mode_livraison = 'retrait' where id = tests.id('livree');
select is(pg_temp.jusqu_a(), null, 'vendue au comptoir : pas une vente à distance');

select * from finish();
rollback;
