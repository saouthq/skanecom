-- =====================================================================
-- 401 · Fermer une boutique à une date, et ses colis sans nouvelle (console N116, N117)
-- =====================================================================
begin;
\ir outils.psql

select plan(34);

select tests.cree_utilisateur('admin401');
insert into plateforme.administrateurs (user_id, role) values (tests.id('admin401'), 'super_admin');
select tests.cree_utilisateur('aide401');
insert into plateforme.administrateurs (user_id, role) values (tests.id('aide401'), 'support');
select tests.cree_utilisateur('amine401');
insert into plateforme.boutiques (id, slug, nom, statut) values (tests.nouvel_id('lib'), 'librairie-401', 'Librairie', 'active');
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('lib'), tests.id('amine401'), 'proprietaire');

-- Trois colis chez le transporteur : un parti hier, deux depuis 21 jours, dont un déjà payé en ligne ; et un retrait qui attend au magasin.
insert into public.commandes (boutique_id, numero, cle_idempotence, statut, mode_livraison, statut_paiement, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                              sous_total_millimes, frais_livraison_millimes, total_millimes, regle_millimes, expediee_at) values
  (tests.id('lib'), 'LIB-1', gen_random_uuid(), 'expediee', 'domicile', 'en_attente', 'A', '+21620000001', 'Rue 1', 'Sfax', 'Sfax', 30000, 7000, 37000, 0, now() - interval '1 day'),
  (tests.id('lib'), 'LIB-2', gen_random_uuid(), 'expediee', 'domicile', 'en_attente', 'B', '+21620000002', 'Rue 2', 'Sfax', 'Sfax', 50000, 7000, 57000, 10000, now() - interval '21 days'),
  (tests.id('lib'), 'LIB-3', gen_random_uuid(), 'expediee', 'domicile', 'paye', 'C', '+21620000003', 'Rue 3', 'Sfax', 'Sfax', 20000, 7000, 27000, 0, now() - interval '21 days'),
  (tests.id('lib'), 'LIB-4', gen_random_uuid(), 'expediee', 'retrait', 'en_attente', 'D', '+21620000004', null, null, null, 9000, 0, 9000, 0, now() - interval '30 days');

select is(private.boutique_en_cours(tests.id('lib')) ->> 'en_route_millimes', '93000', 'ce qui reste à encaisser en route : 37,000 + 47,000 + 0 + 9,000');
select is(private.colis_en_route(tests.id('lib')) ->> 'colis_en_retard', '2', 'deux colis sans nouvelle ; le retrait au magasin n''en est pas un');
select is(private.colis_en_route(tests.id('lib')) ->> 'colis_en_retard_millimes', '47000', 'et ce qu''ils doivent encore rapporter');
select is((select (x ->> 'commandes')::jsonb ->> 'colis_en_retard' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'slug' = 'librairie-401'), '2', 'l''accueil de la console le sait');
select tests.connecte('amine401');
select is((public.gestion_aujourdhui(tests.id('lib')) #>> '{commandes,en_retard}'), '2', 'le même compte que chez le commerçant');
select is(public.gestion_suspension(tests.id('lib')), null, 'rien de prévu : rien au bandeau');
reset role;

-- Prévoir : les portes, les refus.
select throws_ok(format($$ select public.console_prevoir_fermeture(%L, %L, private.jour_tunis() + 20) $$, tests.id('aide401'), tests.id('lib')), '42501', null, 'le support ne le fait pas');
select throws_ok(format($$ select public.console_prevoir_fermeture(%L, %L, private.jour_tunis() - 1) $$, tests.id('admin401'), tests.id('lib')), '23514', 'Choisissez un jour qui n''est pas passé', 'un jour passé est refusé');
select throws_ok(format($$ select public.console_prevoir_fermeture(%L, %L, private.jour_tunis() + 400) $$, tests.id('admin401'), tests.id('lib')), '23514', null, 'plus d''un an aussi');
select is(has_function_privilege('authenticated', 'public.fermetures_du_jour(integer)', 'execute'), false, 'aucun commerçant ne ferme les boutiques du jour');
select is(has_table_privilege('authenticated', 'plateforme.fermetures_prevues', 'select'), false, 'ni ne lit la table');

create temporary table prevue401 as select public.console_prevoir_fermeture(tests.id('admin401'), tests.id('lib'), private.jour_tunis() + 20, 'Merci pour ces deux ans.') as r;
select is((select r ->> 'le' from prevue401), (private.jour_tunis() + 20)::text, 'la date est notée');
select is((select r #>> '{en_cours,en_route}' from prevue401), '4', 'avec ce qui reste en route');
select ok(jsonb_array_length((select r -> 'courriels' from prevue401)) = 1, 'et qui prévenir');
select is((select statut::text from plateforme.boutiques where id = tests.id('lib')), 'active', 'elle reste ouverte');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('lib') and action = 'boutique.fermeture_prevue'), 1, 'le journal le garde');
select is(public.console_depart(tests.id('admin401'), tests.id('lib')) #>> '{prevue,message}', 'Merci pour ces deux ans.', 'la page de départ la montre');

create temporary table jour401 as select (private.jour_tunis() + 20)::text as le;
grant select on jour401 to authenticated;
select tests.connecte('amine401');
select is(public.gestion_suspension(tests.id('lib')) ->> 'ferme_le', (select le from jour401), 'le commerçant voit la date');
select is(public.gestion_coquille(tests.id('lib')) #>> '{gestion_suspension,prevue}', 'true', 'dans le bandeau de chaque page, sa boutique ouverte');
reset role;

-- La changer, l'annuler.
select public.console_prevoir_fermeture(tests.id('admin401'), tests.id('lib'), private.jour_tunis() + 30);
select is((select f.le from plateforme.fermetures_prevues f where f.boutique_id = tests.id('lib')), private.jour_tunis() + 30, 'une autre date remplace la première');
select is(public.console_annuler_fermeture(tests.id('admin401'), tests.id('lib')), true, 'annulée d''un geste');
select is(public.console_annuler_fermeture(tests.id('admin401'), tests.id('lib')), false, 'rejoué : plus rien à annuler');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('lib') and action = 'boutique.fermeture_annulee'), 1, 'une seule ligne au journal');

-- Le jour dit : ouverte jusqu'au soir, fermée le lendemain.
select public.console_prevoir_fermeture(tests.id('admin401'), tests.id('lib'), private.jour_tunis(), 'Finissez vos commandes en route avant cette date.');
select is(public.fermetures_du_jour(), '[]'::jsonb, 'le dernier jour, elle est encore ouverte');
update plateforme.fermetures_prevues set le = private.jour_tunis() - 1 where boutique_id = tests.id('lib');
create temporary table ferme401 as select public.fermetures_du_jour() as r;
select is((select r #>> '{0,slug}' from ferme401), 'librairie-401', 'le lendemain, la tâche de l''heure la ferme');
select is((select r #>> '{0,courriels}' is not null and jsonb_array_length(r #> '{0,courriels}') = 1 from ferme401), true, 'et dit à qui écrire');
select is((select statut::text from plateforme.boutiques where id = tests.id('lib')), 'fermee', 'fermée');
select is((select d.message from plateforme.departs d where d.boutique_id = tests.id('lib')), null, 'fermée, le mot d''avant (« finissez avant cette date ») ne reste pas en tête de son backoffice');
select is((select r #> '{0,message}' from ferme401), 'null', 'ni dans l''e-mail de fermeture');
select is((select d.fermee_par from plateforme.departs d where d.boutique_id = tests.id('lib')), tests.id('admin401'), 'au nom de qui l''a prévu');
select is((select count(*)::int from plateforme.fermetures_prevues where boutique_id = tests.id('lib')), 0, 'plus rien de prévu');
select is(public.fermetures_du_jour(), '[]'::jsonb, 'rejouée, la tâche ne refait rien');
select throws_ok(format($$ select public.console_prevoir_fermeture(%L, %L, private.jour_tunis() + 5) $$, tests.id('admin401'), tests.id('lib')), '23514', 'Cette boutique est déjà fermée', 'fermée, on ne prévoit plus');

-- La demande du commerçant, écrite dans l'assistance.
insert into plateforme.tickets (boutique_id, sujet, categorie, ouvert_par) values (tests.id('lib'), 'Arrêter mon abonnement', 'abonnement', tests.id('amine401'));
select ok(public.console_depart(tests.id('admin401'), tests.id('lib')) #>> '{demande,numero}' is not null, 'la page de départ mène à sa demande');

select * from finish();
rollback;
