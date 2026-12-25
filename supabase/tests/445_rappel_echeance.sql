-- =====================================================================
-- 445 · Rappeler l'échéance au client professionnel (alpha, clients
--       N080) : un e-mail tant de jours avant, un le lendemain. Éteint
--       d'office ; jamais deux fois pour la même date ; jamais pour une
--       commande réglée, déduite, annulée ou pas livrée, même quand
--       l'e-mail attendait déjà de partir.
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

create function tests.jour(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours $$;
create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.reglage(p_cle text, p_valeur jsonb) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
-- La tâche de l'heure, aujourd'hui à 10 h (ou dans p_dans jours) ; et les rappels écrits, « commande:événement ».
create function tests.passage(p_heure text default '10:00', p_dans integer default 0) returns integer language sql security definer as $$
  select public.commandes_echeances_rappeler(500, ((now() at time zone 'Africa/Tunis')::date + p_dans + p_heure::time) at time zone 'Africa/Tunis') $$;
create function tests.rappels() returns text language sql stable security definer as $$
  select coalesce(string_agg(i.nom || ':' || replace(e.evenement, 'echeance_', ''), ' ' order by i.nom, e.evenement), '') from public.courriels_commandes e join tests.ids i on i.id = e.commande_id where e.evenement like 'echeance%' $$;

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000');
select tests.reglage('paiement.echeance', 'true'), tests.reglage('commande.courriels_client', 'true');

-- Livrée pour une échéance dans p_dans jours (négatif : déjà passée), à 30 jours de sa livraison.
create function pg_temp.livree(p_nom text, p_dans integer, p_statut text default 'livree', p_delai integer default 30, p_courriel text default 'abid@essai.tn') returns void language plpgsql as $$
declare v_le timestamptz := (tests.jour(p_delai - p_dans) + time '12:00') at time zone 'Africa/Tunis';
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, contact_email, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                                mode_paiement, reglement_moyen, reglement_delai, mode_livraison, transporteur, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, confirmee_at, expediee_at, livree_at, cloturee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), case when p_courriel is not null then tests.id('fiche_client_a') end, 'Client A', '+21620000001', p_courriel, '1 rue de Rome', 'Tunis', 'tunis', p_statut::public.statut_commande,
          case when p_delai = 0 then 'cod' else 'echeance' end::public.mode_paiement, case when p_delai > 0 then 'cheque' end, case when p_delai > 0 then p_delai end, 'domicile',
          'Slah', 100000, 0, 100000, v_le - interval '2 days', v_le - interval '2 days', v_le - interval '1 day', case when p_statut = 'livree' then v_le end, case when p_statut = 'livree' then v_le end);
end $$;
select pg_temp.livree('dans3', 3), pg_temp.livree('dans9', 9), pg_temp.livree('jourj', 0), pg_temp.livree('hier', -1), pg_temp.livree('vieille', -10), pg_temp.livree('route', 2, 'expediee'),
       pg_temp.livree('payee', 2), pg_temp.livree('deduite', 2), pg_temp.livree('comptant', -1, 'livree', 0), pg_temp.livree('neuve', 28);
-- À une date convenue, dans deux jours ; livrée avant-hier.
update public.commandes set reglement_delai = null, echeance_le = tests.jour(-2) where id = tests.id('neuve');
update public.commandes set regle_millimes = total_millimes where id = tests.id('payee');
update public.commandes set deduit_millimes = 60000, regle_millimes = 40000 where id = tests.id('deduite');
delete from public.courriels_commandes where boutique_id = tests.id('A');
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Éteint d'office, puis allumé
-- ---------------------------------------------------------------------
select is((private.reglage(tests.id('A'), 'paiement.rappel_echeance_jours') #>> '{}'), '0', 'une boutique qui n''a rien choisi : aucun rappel');
select is(tests.passage(), 0, 'éteint : la tâche ne prépare rien');
select is(tests.rappels(), '', '… et rien n''attend de partir');
select throws_ok($$ select tests.reglage('paiement.rappel_echeance_jours', '45') $$, '23514', null, 'de 0 à 30 jours avant');
select tests.reglage('paiement.rappel_echeance_jours', '5');
select is(tests.passage('07:30'), 0, 'trop tôt le matin : on n''écrit pas');
select is(tests.passage('19:30'), 0, '… ni le soir');
select is(tests.passage(), 2, 'à 10 h : deux clients prévenus');
select is(tests.rappels(), 'dans3:bientot hier:passee', 'celle dans trois jours, et celle d''hier. Ni la vieille de dix jours, ni la réglée, ni la déduite, ni celle en route, ni celle payée au livreur, ni celle qu''on vient de livrer');
select is(tests.passage('11:00'), 0, 'une heure après : jamais deux fois');
select is(tests.passage('10:00', 1) + tests.passage('10:00', 2), 1, 'les jours suivants : seulement celle dont la date vient de passer');
select is(tests.rappels(), 'dans3:bientot hier:passee jourj:passee', '… une fois');

-- ---------------------------------------------------------------------
-- 2. La file : revérifiée au moment de partir
-- ---------------------------------------------------------------------
create temp table f as select x from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x;
select is((select string_agg(x ->> 'evenement', ' ' order by x ->> 'evenement') from f), 'echeance_bientot echeance_passee', 'les deux du jour partent');
select is(tests.rappels(), 'dans3:bientot hier:passee', '… celle dont la date n''est pas encore passée aujourd''hui est retirée : elle serait fausse');
select is((select x #>> '{commande,reglement,echeance_le}' from f where x ->> 'evenement' = 'echeance_bientot'), tests.jour(-3)::text, 'l''e-mail porte la date');
select is((select x #>> '{commande,reglement,reste_millimes}' from f where x ->> 'evenement' = 'echeance_passee'), '100000', '… et ce qui reste à régler');
update public.courriels_commandes set etat = 'a_envoyer', prochain_essai = now(), fait_le = null where boutique_id = tests.id('A');
update public.commandes set regle_millimes = total_millimes where id = tests.id('hier');
select is((select count(*)::integer from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x where x ->> 'evenement' = 'echeance_passee'), 0, 'réglée pendant que l''e-mail attendait : il ne part pas');
select is(tests.passage(), 0, '… et ne revient pas');

-- ---------------------------------------------------------------------
-- 3. L'échéance change : la nouvelle date se rappelle, une fois
-- ---------------------------------------------------------------------
update public.courriels_commandes set etat = 'fait', fait_le = now() where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select public.gestion_corriger_livraison(tests.id('A'), tests.num('dans3'), tests.jour(26));
reset role;
select is(tests.passage(), 1, 'la date avance d''un jour : elle se rappelle');
select is((select detail -> -1 ->> 'echeance' from public.courriels_commandes where commande_id = tests.id('dans3') and evenement = 'echeance_bientot'), tests.jour(-4)::text, '… avec la nouvelle');
select is(tests.passage('12:00'), 0, '… une seule fois');

-- ---------------------------------------------------------------------
-- 4. Sans adresse, sans e-mails, boutique fermée
-- ---------------------------------------------------------------------
select pg_temp.livree('sansmail', 3, 'livree', 30, null);
delete from public.courriels_commandes where commande_id = tests.id('sansmail');
select is(tests.passage(), 0, 'sans adresse e-mail : rien ne se prépare');
select pg_temp.livree('autre', 3);
delete from public.courriels_commandes where commande_id = tests.id('autre');
select tests.reglage('commande.courriels_client', 'false');
select is(tests.passage(), 0, 'la boutique n''envoie pas d''e-mail à ses clients : rien');
select tests.reglage('commande.courriels_client', 'true');
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select is(tests.passage(), 0, 'boutique suspendue : rien');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select is(tests.passage(), 1, 'tout est allumé : elle part');

-- ---------------------------------------------------------------------
-- 5. À la tâche de l'heure seulement
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.commandes_echeances_rappeler(integer, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'public.commandes_echeances_rappeler(integer, timestamptz)', 'execute'), 'ni un visiteur ni l''équipe ne la lancent');
select ok(has_function_privilege('service_role', 'public.commandes_echeances_rappeler(integer, timestamptz)', 'execute'), 'la tâche, oui');
select is((select public from plateforme.reglages_catalogue where cle = 'paiement.rappel_echeance_jours'), false, 'la vitrine ne lit pas ce réglage');

select * from finish();
rollback;
