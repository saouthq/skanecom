-- =====================================================================
-- 473 · L'argent croisé : payée d'avance × « Livrée le », rendue puis
--       repayée, facture d'une commande annulée, le jour d'une annulation en
--       route et d'un retrait abandonné, « Livrée » défaite, rendre après un
--       échange, la carte rendue par un autre magasin.
-- =====================================================================
begin;
\ir outils.psql

select plan(56);

create function tests.jour(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours $$;
create function tests.dit(p_jours integer) returns text language sql stable security definer as $$ select private.jour_dit(tests.jour(p_jours)) $$;
create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$ select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create temp table n (nom text primary key, numero text);
grant all on n to authenticated, service_role;
create function tests.cmd(p_nom text) returns public.commandes language sql stable security definer as $$ select c.* from public.commandes c join n on n.numero = c.numero where c.boutique_id = tests.id('A') and n.nom = p_nom $$;
create function tests.mot(p_nom text, p_statut text) returns text language sql stable security definer as $$
  select e.commentaire from public.commande_evenements e where e.commande_id = (tests.cmd(p_nom)).id and e.statut_apres::text = p_statut order by e.created_at desc, e.id desc limit 1 $$;
create function tests.jours(p_nom text) returns text language sql stable security definer as $$
  select concat_ws(' ', tests.jour(0) - private.jour_tunis(c.confirmee_at), tests.jour(0) - private.jour_tunis(c.expediee_at), tests.jour(0) - private.jour_tunis(coalesce(c.livree_at, c.cloturee_at))) from tests.cmd(p_nom) c $$;
create function tests.lu(p_nom text) returns jsonb language sql stable security definer as $$ select private.dit_a_l_acheteur(tests.cmd(p_nom)) $$;
create function tests.a_dire(p_nom text) returns text language sql stable security definer as $$ select string_agg(a.sujet, ' ' order by a.sujet) from private.a_dire_sur_la_fiche(tests.cmd(p_nom)) a $$;
create function tests.rappels() returns integer language sql security definer as $$
  select public.commandes_echeances_rappeler(500, ((now() at time zone 'Africa/Tunis')::date + time '10:00') at time zone 'Africa/Tunis') $$;
create function tests.reglement(p_nom text) returns uuid language sql stable security definer as $$
  select r.id from public.reglements r join n on n.numero = any (r.numeros) where r.boutique_id = tests.id('A') and n.nom = p_nom and r.annule_le is null order by r.created_at desc limit 1 $$;
-- Le jeu d'essai tient dans une transaction, où tout a la même heure : on éloigne ce qui s'est passé avant.
create function tests.vieillir(p_nom text, p_heures integer) returns void language plpgsql security definer as $$
begin
  update public.reglements r set created_at = r.created_at - make_interval(hours => p_heures), annule_le = r.annule_le - make_interval(hours => p_heures) from n where n.nom = p_nom and n.numero = any (r.numeros) and r.boutique_id = tests.id('A');
end $$;
-- Passée et confirmée il y a p_confirmee jours, à 15 h ; partie il y a p_partie jours.
create function tests.dater(p_nom text, p_confirmee integer, p_partie integer default null) returns void language plpgsql security definer as $$
declare v_id uuid := (tests.cmd(p_nom)).id; v_c timestamptz := (tests.jour(p_confirmee) + time '15:00') at time zone 'Africa/Tunis'; v_p timestamptz := (tests.jour(p_partie) + time '15:00') at time zone 'Africa/Tunis';
begin
  update public.commandes set created_at = v_c - interval '2 days', confirmee_at = v_c, expediee_at = coalesce(v_p, expediee_at) where id = v_id;
  update public.commande_evenements set created_at = v_c where commande_id = v_id and (statut_avant is null or statut_apres = 'confirmee');
  update public.commande_evenements set created_at = v_p where commande_id = v_id and statut_apres = 'expediee' and p_partie is not null;
  update public.stock_mouvements set created_at = v_c where commande_id = v_id;
end $$;

do $$ begin perform tests.cree_utilisateur('compta_a'); end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-1', '{"couleur": "Grise"}', 34000, 500, true), (tests.nouvel_id('broche'), tests.id('A'), tests.id('produit_a'), 'BRO-1', '{"couleur": "Dorée"}', 15000, 500, true);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"'),
  (tests.id('A'), 'retrait.adresse', '"1 rue du Port"'), (tests.id('A'), 'retrait.ville', '"Sfax"'), (tests.id('A'), 'paiement.echeance', 'true'), (tests.id('A'), 'paiement.rappel_echeance_jours', '5'), (tests.id('A'), 'commande.courriels_client', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Une commande au téléphone : 34, et 6 de livraison ; ou à retirer.
create function pg_temp.commande(p_nom text, p_mode text default 'domicile', p_reglement jsonb default '{}') returns void language sql as $$
  insert into n select p_nom, public.gestion_saisir_commande(tests.id('A'), 'cle-473-' || p_nom || '-0001', 'telephone', '{"nom": "Ridha", "telephone": "20999888", "email": "ridha@essai.tn"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else jsonb_build_object('mode', p_mode) end,
    p_reglement, true, null, case when p_mode = 'domicile' then 40000 else 34000 end) ->> 'numero' $$;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function pg_temp.paye(p_nom text, p_moyen text, p_jours integer default 0, p_montant bigint default 40000) returns void language sql as $$
  select public.gestion_deja_paye(tests.id('A'), pg_temp.n(p_nom), p_moyen, p_montant, tests.jour(p_jours), null, null, null) $$;
create function pg_temp.part(p_nom text) returns void language sql as $$ select public.gestion_expedier(tests.id('A'), pg_temp.n(p_nom), 'confirmee', case when (tests.cmd(p_nom)).mode_livraison = 'domicile' then 'Aramex' end, null) $$;
create function pg_temp.livre(p_nom text, p_jours integer default null) returns void language sql as $$ select public.gestion_livrer(tests.id('A'), pg_temp.n(p_nom), 'expediee', tests.jour(p_jours)) $$;
create function pg_temp.annule_partie(p_nom text, p_jours integer, p_cause text default 'client', p_colis text default 'revenu') returns void language sql as $$
  select public.gestion_annuler_partie(tests.id('A'), pg_temp.n(p_nom), 'expediee', p_cause, p_colis, null, tests.jour(p_jours)) $$;
create function pg_temp.caisse() returns text language sql as $$
  select concat_ws(' ', coalesce(sum((c ->> 'dans_la_caisse')::bigint), 0) - coalesce(nullif(current_setting('tests.caisse_avant', true), ''), '0')::bigint, coalesce(sum((c ->> 'carte')::bigint), 0))
    from jsonb_array_elements(public.gestion_caisse_periode(tests.id('A'), tests.jour(0), tests.jour(0), null) -> 'caisses') c $$;

create function tests.aujourdhui(p_nom text) returns jsonb language sql stable security definer as $$ select private.reglement_du_jour(tests.cmd(p_nom)) $$;
create function tests.portes() returns jsonb language sql stable security definer as $$ select private.portes_sans_encaisser(tests.id('A'), private.cle_transporteur('Aramex'), null) $$;
create function tests.dehors(p_jours integer) returns integer language sql stable security definer as $$
  select en_livraison from private.stock_au(tests.id('A'), (tests.jour(p_jours - 1)::timestamp at time zone 'Africa/Tunis'), null) where variante_id = tests.id('foulard') $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select tests.connecte('proprio_a');

-- ---------------------------------------------------------------------
-- 1. Payée d'avance : elle n'a pas de date de règlement
-- ---------------------------------------------------------------------
select pg_temp.commande('avance');
reset role;
select tests.dater('avance', 12);
select tests.connecte('proprio_a');
select pg_temp.paye('avance', 'virement', 11);
select pg_temp.part('avance');
select pg_temp.livre('avance', 3);
select is((tests.cmd('avance')).echeance_le, null, 'livrée, tout est payé : aucune échéance');
select public.gestion_corriger_livraison(tests.id('A'), pg_temp.n('avance'), tests.jour(6));
select unalike(tests.mot('avance', 'livree'), '%échéance%', 'son jour corrigé : l''historique ne parle pas d''échéance');
select is(tests.lu('avance') -> 'echeance_changee', 'null'::jsonb, 'et son client ne lit pas « la date du règlement a changé »');
-- Son paiement reçu : le livreur l'a portée sans rien encaisser, et le tableur le dit.
create function pg_temp.dite() returns text language sql as $$
  select (select x ->> 'motif' from jsonb_array_elements(tests.portes()) x where x ->> 'numero' = pg_temp.n('avance')) || ' '
      || (select x ->> 'paiement' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x where x ->> 'numero' = pg_temp.n('avance')) $$;
select is(pg_temp.dite(), 'avance avance', 'payée d''avance : dit au versement du livreur, et dans le tableur');
-- Le paiement n'avait jamais été reçu : il reste 40 à encaisser, sans date promise à personne.
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement('avance'));
select is((tests.cmd('avance')).regle_millimes, 0::bigint, 'le paiement défait : elle doit ses 40');
select is(pg_temp.dite(), 'echeance echeance', '… et plus rien ne la dit « déjà payée »');
select public.gestion_corriger_livraison(tests.id('A'), pg_temp.n('avance'), tests.jour(1));
select is(tests.lu('avance') -> 'echeance_changee', 'null'::jsonb, 'le jour corrigé encore : toujours pas de date qui change');
select is(tests.a_dire('avance'), null, 'et la boutique n''a pas à le lui dire');
reset role;
-- (livrée et corrigée hier : c'est le lendemain de l'échéance que part le rappel)
update public.commande_evenements set created_at = created_at - interval '1 day' where commande_id = (tests.cmd('avance')).id;
select is(tests.rappels(), 0, 'aucun rappel d''échéance ne part : personne ne lui a donné de date');
select tests.connecte('proprio_a');
select ok(exists (select 1 from jsonb_array_elements(jsonb_path_query_array(public.gestion_reglements_dus(tests.id('A')), '$.clients[*].commandes[*]')) c where c ->> 'numero' = pg_temp.n('avance') and (c ->> 'reste_millimes')::bigint = 40000), 'Encaissements la réclame');
-- Un professionnel qui a une date garde la sienne, et elle suit toujours le jour de sa livraison.
reset role;
insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('fiche_pro'), tests.id('A'), 'Bâtiplus', '+21620777001');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal, reglement_moyen, reglement_delai) values (tests.id('A'), tests.id('fiche_pro'), 'valide', 'Bâtiplus SARL', '1234567A/M/000', 'cheque', 30);
select tests.connecte('proprio_a');
insert into n select 'pro', public.gestion_saisir_commande(tests.id('A'), 'cle-473-pro-00001', 'telephone', '{"nom": "Bâtiplus", "telephone": "20777001"}', jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
  '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{"reglement": {"moyen": "cheque", "delai": 30}}', true, null, 40000) ->> 'numero';
reset role;
select tests.dater('pro', 12);
select tests.connecte('proprio_a');
select pg_temp.part('pro');
select pg_temp.livre('pro', 3);
select public.gestion_corriger_livraison(tests.id('A'), pg_temp.n('pro'), tests.jour(6));
select is((tests.cmd('pro')).echeance_le, tests.jour(6) + 30, 'le professionnel à 30 jours : son échéance suit sa livraison');
select is(tests.a_dire('pro'), 'echeance', '… et la boutique le prévient, comme avant');

-- ---------------------------------------------------------------------
-- 2. Payer, rendre, payer de nouveau : le client ne lit que ce qui lui est revenu depuis
-- ---------------------------------------------------------------------
select pg_temp.commande('deux');
select pg_temp.paye('deux', 'especes');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement('deux'), 'rendu', 'especes');
reset role;
select tests.vieillir('deux', 3);
select tests.connecte('proprio_a');
select pg_temp.paye('deux', 'virement');
select public.gestion_annuler(tests.id('A'), pg_temp.n('deux'), 'confirmee', 'Il a changé d''avis');
select is(tests.lu('deux') ->> 'avance_rendue_millimes', '0', 'annulée, son second paiement encore chez la boutique : on ne lui dit pas « rendu »');
select is(tests.aujourdhui('deux') - 'reglement', '{"payee": true, "statut": "annulee", "a_regler": false, "a_rendre_millimes": 40000}'::jsonb, 'sa facture sait qu''elle est annulée, et ce qui lui revient');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement('deux'), 'rendu', 'virement');
select is(tests.lu('deux') ->> 'avance_rendue_millimes', '40000', 'le virement rendu : 40, pas 80');
select is(tests.aujourdhui('deux') ->> 'a_rendre_millimes', '0', 'et sa facture ne dit plus qu''on lui doit de l''argent');
-- Payée en deux fois (un article ajouté après), rendue en deux fois : les deux comptent.
select pg_temp.commande('parts');
select pg_temp.paye('parts', 'especes');
select public.gestion_modifier_commande(tests.id('A'), pg_temp.n('parts'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1), jsonb_build_object('variante_id', tests.id('broche'), 'quantite', 1)), false, 55000);
select pg_temp.paye('parts', 'virement', 0, 15000);
reset role;
select tests.vieillir('parts', 5);
select tests.connecte('proprio_a');
select public.gestion_annuler(tests.id('A'), pg_temp.n('parts'), 'confirmee', 'Il a changé d''avis');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement('parts'), 'rendu', 'virement');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement('parts'), 'rendu', 'especes');
select is(tests.lu('parts') ->> 'avance_rendue_millimes', '55000', 'les deux parts de son paiement, rendues l''une après l''autre');

-- ---------------------------------------------------------------------
-- 3. « Annuler la commande » d'un colis parti : son jour
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.gestion_annuler_partie(uuid, text, text, text, text, text, date)', 'execute')
      and has_function_privilege('authenticated', 'public.gestion_annuler_partie(uuid, text, text, text, text, text, date)', 'execute'), 'il faut être connecté');
select pg_temp.commande(x) from unnest(array['jour', 'route', 'perdu', 'tot', 'ensemble', 'livree', 'refusee']) x;
select pg_temp.part(x) from unnest(array['jour', 'route', 'perdu', 'tot', 'ensemble', 'livree', 'refusee']) x;
reset role;
select tests.dater(x, 12, 10) from unnest(array['jour', 'route', 'perdu', 'refusee']) x;
select tests.dater('tot', 3, 2), tests.dater('ensemble', 3, 3), tests.dater('livree', 3, 2);
select tests.connecte('proprio_a');
select throws_ok($$ select pg_temp.annule_partie('route', -1) $$, '23514', 'Une annulation ne se note pas d''avance : le ' || tests.dit(-1) || ' n''est pas encore passé', 'demain : refusé');
select throws_ok($$ select pg_temp.annule_partie('route', 15) $$, '23514', 'La commande ' || pg_temp.n('route') || ' est du ' || tests.dit(14) || ' : elle n''a pas pu être annulée avant', 'avant la commande : refusé');
select is((tests.cmd('route')).statut::text, 'expediee', 'et rien n''a bougé');
-- L'ancienne application n'envoie pas de jour : rien ne change pour elle.
select public.gestion_annuler_partie(p_boutique_id => tests.id('A'), p_numero => pg_temp.n('jour'), p_statut_attendu => 'expediee', p_cause => 'client', p_colis => 'revenu', p_motif => null);
select is((tests.cmd('jour')).cloturee_at, now(), 'sans jour : maintenant');
select is(tests.mot('jour', 'annulee'), 'Annulée à la demande du client, avant la livraison', '… et l''historique ne dit que le motif');
select pg_temp.annule_partie('route', 5);
select is(tests.jours('route'), '12 10 5', 'annulée le bon jour ; sa confirmation et son départ ne bougent pas');
select is(tests.mot('route', 'annulee'), 'Annulée le ' || tests.dit(5) || ', notée le ' || tests.dit(0) || '. Annulée à la demande du client, avant la livraison', 'l''historique dit les deux jours, et le motif');
select is((tests.cmd('route')).motif_annulation, 'Annulée à la demande du client, avant la livraison', 'le client, lui, ne lit que le motif');
select pg_temp.annule_partie('perdu', 5, 'perdue', 'perdu');
select is(private_jour.j, tests.jour(5), 'perdu ce jour-là, pas aujourd''hui') from (select ((tests.cmd('perdu')).colis_perdu_le at time zone 'Africa/Tunis')::date as j) private_jour;
reset role;
select is(tests.dehors(6) - tests.dehors(4), 1, 'l''inventaire : sa pièce était dehors la veille, plus le lendemain');
select tests.connecte('proprio_a');

-- ---------------------------------------------------------------------
-- 4. Avant son départ noté : lui aussi l'a été en retard. Il recule, et l'historique le dit (console N128)
-- ---------------------------------------------------------------------
select is(public.gestion_commande(tests.id('A'), pg_temp.n('tot')) -> 'jour_livraison', jsonb_build_object('min', tests.jour(5), 'max', tests.jour(0), 'partie', tests.jour(2), 'expediee', tests.jour(2), 'confirmee', tests.jour(3)),
  'l''écran sait quel jour chaque étape est notée');
select pg_temp.annule_partie('tot', 4);
select is(tests.jours('tot'), '4 4 4', 'annulée avant : le départ et la confirmation reculent avec elle');
select is(tests.mot('tot', 'annulee'), 'Annulée le ' || tests.dit(4) || ', notée le ' || tests.dit(0) || '. Son départ passe du ' || tests.dit(2) || ' au ' || tests.dit(4) || ', sa confirmation du ' || tests.dit(3) || ' au ' || tests.dit(4)
  || '. Annulée à la demande du client, avant la livraison', '… et l''historique dit d''où à où');
select public.gestion_defaire_geste(tests.id('A'), pg_temp.n('tot'), 'annulee');
select is(tests.jours('tot'), '3 2', 'le geste défait : chacun retrouve son jour');
select pg_temp.livre('ensemble', 4);
select is(tests.mot('ensemble', 'livree'), 'Livrée le ' || tests.dit(4) || ', notée le ' || tests.dit(0) || '. Son départ et sa confirmation passent du ' || tests.dit(3) || ' au ' || tests.dit(4), 'livrée avant son départ : dit, en une phrase');
select pg_temp.livre('livree', 1);
select is(tests.mot('livree', 'livree'), 'Livrée le ' || tests.dit(1) || ', notée le ' || tests.dit(0), 'livrée après : rien ne bouge, rien à dire');
select public.gestion_corriger_livraison(tests.id('A'), pg_temp.n('livree'), tests.jour(3));
select is(tests.mot('livree', 'livree'), 'Livrée le ' || tests.dit(3) || ', et non le ' || tests.dit(1) || ' : jour corrigé. Son départ passe du ' || tests.dit(2) || ' au ' || tests.dit(3), 'le jour corrigé aussi le dit');
select public.gestion_corriger_livraison(tests.id('A'), pg_temp.n('livree'), tests.jour(1));
select is(tests.jours('livree') || ' ' || tests.mot('livree', 'livree'), '3 2 1 Livrée le ' || tests.dit(1) || ', et non le ' || tests.dit(3) || ' : jour corrigé. Son départ passe du ' || tests.dit(3) || ' au ' || tests.dit(2), 'corrigé dans l''autre sens : il revient à son clic, et c''est dit');

-- ---------------------------------------------------------------------
-- 5. « Non retirée » : son jour aussi, avec ses mots
-- ---------------------------------------------------------------------
select pg_temp.commande(x, 'retrait') from unnest(array['abandon', 'caisse']) x;
select pg_temp.part(x) from unnest(array['abandon', 'caisse']) x;
reset role;
select tests.dater('abandon', 12, 10), tests.dater('caisse', 12, 10);
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_refuser(tests.id('A'), pg_temp.n('abandon'), 'expediee', 'client', null, tests.jour(-1)) $$, '23514', 'Un retrait abandonné ne se note pas d''avance : le ' || tests.dit(-1) || ' n''est pas encore passé', 'demain : refusé, sans parler de refus');
select throws_ok($$ select public.gestion_refuser(tests.id('A'), pg_temp.n('abandon'), 'expediee', 'client', null, tests.jour(15)) $$, '23514', 'La commande ' || pg_temp.n('abandon') || ' est du ' || tests.dit(14) || ' : elle n''a pas pu être abandonnée avant', 'avant la commande non plus');
select public.gestion_refuser(tests.id('A'), pg_temp.n('abandon'), 'expediee', 'client', 'Jamais venu', tests.jour(11));
select is(tests.jours('abandon'), '12 11 11', 'abandonnée avant qu''elle soit notée prête');
select is(tests.mot('abandon', 'refusee'), 'Abandonnée le ' || tests.dit(11) || ', notée le ' || tests.dit(0) || '. Sa préparation passe du ' || tests.dit(10) || ' au ' || tests.dit(11) || '. Jamais venu', 'au magasin, elle n''est partie nulle part : c''est sa préparation');

-- ---------------------------------------------------------------------
-- 6. « Retirée » défaite : comment elle avait été payée s'oublie
-- ---------------------------------------------------------------------
-- Ce que la caisse a déjà vu : reculés de quelques heures, les règlements d'au-dessus tombent la veille quand il est minuit passé.
select set_config('tests.caisse_avant', split_part(pg_temp.caisse(), ' ', 1), true);
select pg_temp.livre('caisse');
select public.gestion_paye_par(tests.id('A'), pg_temp.n('caisse'), 'carte', 'T-12');
select is(pg_temp.caisse(), '0 34000', 'retirée, payée par carte');
select public.gestion_defaire_geste(tests.id('A'), pg_temp.n('caisse'), 'livree');
select is((tests.cmd('caisse')).paye_par || (tests.cmd('caisse')).paye_reference, null, 'c''était une erreur : elle n''est plus payée du tout');
select pg_temp.livre('caisse');
select is(pg_temp.caisse(), '34000 0', 'le bon client passe et paie en espèces : l''argent est dans la caisse');

-- ---------------------------------------------------------------------
-- 7. Un refus d'il y a dix jours, noté ce matin : le client ne le sait pas encore
-- ---------------------------------------------------------------------
select public.gestion_refuser(tests.id('A'), pg_temp.n('refusee'), 'expediee', 'injoignable', null, tests.jour(10));
select is(tests.a_dire('refusee'), 'refusee', 'la fiche propose de le prévenir');
reset role;
update public.commande_evenements set created_at = now() - interval '8 days' where commande_id = (tests.cmd('refusee')).id and statut_apres = 'refusee';
select is(tests.a_dire('refusee'), null, 'huit jours après l''avoir noté : plus rien à dire');

-- ---------------------------------------------------------------------
-- 8. Deux foulards, 74 payés : l'un échangé, l'autre rapporté. Il ne sort jamais plus de 74
-- ---------------------------------------------------------------------
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values (tests.nouvel_id('bleu'), tests.id('A'), tests.id('produit_a'), 'FOU-2', '{"couleur": "Bleue"}', 34000, 500, true);
create function tests.sorti(p_nom text) returns bigint language sql stable security definer as $$ select (tests.cmd(p_nom)).rembourse_millimes + (tests.cmd(p_nom || '-e')).rembourse_millimes $$;
create function tests.livre() returns bigint language sql stable security definer as $$ select sum(private.livre_du_mois(tests.id('A'), m::date)) from generate_series(date_trunc('month', tests.jour(40)), tests.jour(0), interval '1 month') m $$;
grant execute on function tests.sorti(text), tests.livre() to authenticated;
select tests.connecte('proprio_a');
create function pg_temp.deux(p_nom text) returns void language sql as $$
  insert into n select p_nom, public.gestion_saisir_commande(tests.id('A'), 'cle-473-' || p_nom || '-0001', 'telephone', '{"nom": "Ridha", "telephone": "20999888"}', jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 2)),
    '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}', true, null, 74000) ->> 'numero' $$;
create function pg_temp.une_piece(p_nom text) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.commande_id = (tests.cmd(p_nom)).id $$;
create function pg_temp.echange(p_nom text) returns void language sql as $$
  insert into n select p_nom || '-e', public.gestion_echanger(tests.id('A'), pg_temp.n(p_nom), 'cle-473-ech-' || p_nom, pg_temp.une_piece(p_nom), jsonb_build_array(jsonb_build_object('variante_id', tests.id('bleu'), 'quantite', 1)), 'taille', null,
    '{"mode": "place", "piece": "la"}', '{"mode": "aucun", "paye_par": "especes"}', false, 0, 0) ->> 'numero' $$;
create function pg_temp.rapporte(p_nom text, p_montant bigint) returns void language sql as $$ select public.gestion_retour_client(tests.id('A'), pg_temp.n(p_nom), pg_temp.une_piece(p_nom), 'avis', null, p_montant, 'especes') $$;
create function pg_temp.plafond(p_nom text) returns text language sql as $$ select public.gestion_retours_commande(tests.id('A'), pg_temp.n(p_nom)) ->> 'plafond_millimes' $$;
select pg_temp.deux(x) from unnest(array['echange', 'trop', 'rendue']) x;
select pg_temp.part(x) from unnest(array['echange', 'trop', 'rendue']) x;
select pg_temp.livre(x) from unnest(array['echange', 'trop', 'rendue']) x;
select is(pg_temp.plafond('echange'), '74000', 'sans échange : tout ce qu''elle a payé, comme avant');
select pg_temp.echange('echange');
select is(pg_temp.plafond('echange') || ' ' || pg_temp.plafond('echange-e'), '40000 34000', 'un foulard échangé emporte ses 34 avec lui');
select throws_ok($$ select pg_temp.rapporte('echange', 74000) $$, '23514', 'On ne rend pas plus que la commande : 40,000 TND au plus', '74 pour l''autre foulard : refusé');
select pg_temp.rapporte('echange', 34000);
select pg_temp.rapporte('echange-e', 34000);
select is(tests.sorti('echange') || ' ' || pg_temp.plafond('echange-e'), '68000 0', 'les deux rapportés à leur prix : 68, la livraison reste');
-- Trop rendu d'abord, échangé ensuite : la pièce échangée ne peut pas rendre l'argent une seconde fois.
select pg_temp.rapporte('trop', 74000);
select pg_temp.echange('trop');
select is(pg_temp.plafond('trop-e'), '0', 'tout lui avait déjà été rendu : le foulard reçu en échange ne rend plus rien');
select throws_ok($$ select pg_temp.rapporte('trop-e', 34000) $$, '23514', null, '… et la base le refuse');
select is(tests.sorti('trop'), 74000::bigint, 'il n''est jamais sorti plus que ce qui était entré');
-- L'échange annulé, la pièce gardée par la boutique : sa valeur revient à la commande, et peut être rendue.
select pg_temp.echange('rendue');
select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('rendue-e'), 'rendre', 34000, 'especes');
select is((tests.cmd('rendue')).rembourse_millimes || ' ' || pg_temp.plafond('rendue'), '34000 40000', 'un échange annulé n''a rien emporté');
-- Et le bilan du mois et la TVA comptent la même chose, tout ce fichier compris.
select is((public.gestion_tva_periode(tests.id('A'), date_trunc('month', tests.jour(40))::date, tests.jour(0)) #>> '{total,ttc}')::bigint, tests.livre(), 'livré au bilan, et total de la TVA : au millime');

-- ---------------------------------------------------------------------
-- 9. Achetée à Sfax, échangée à Gabès, 30 rendus sur sa carte par le terminal de Gabès ; puis l'échange s'annule
-- ---------------------------------------------------------------------
reset role;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values (tests.nouvel_id('manteau'), tests.id('A'), tests.id('produit_a'), 'MAN-1', '{"couleur": "Rouge"}', 64000, 0, true);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax'), public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
reset role;
update public.lieux_stock set retrait = true, adresse = '1 rue du Port', ville = nom where boutique_id = tests.id('A');
select set_config('skanecom.lieu', tests.lieu('Sfax')::text, true), public.mouvement_stock(tests.id('A'), tests.id('manteau'), 5, 'reception', 'Essai');
select set_config('skanecom.lieu', tests.lieu('Gabès')::text, true), public.mouvement_stock(tests.id('A'), tests.id('bleu'), 5, 'reception', 'Essai');
select set_config('skanecom.lieu', '', true);
create function tests.cartes_rendues() returns text language sql stable security definer as $$
  select string_agg(l.nom || ' ' || j.carte_rendue, ', ' order by l.nom) from private.caisse_jours(tests.id('A'), tests.jour(0), tests.jour(0)) j join public.lieux_stock l on l.id = j.lieu_id where j.carte_rendue > 0 $$;
grant execute on function tests.cartes_rendues() to authenticated;
select tests.connecte('proprio_a');
insert into n select 'sfax', public.gestion_saisir_commande(tests.id('A'), 'cle-473-sfax-0001', 'magasin', '{"nom": "Ridha", "telephone": "20999888"}', jsonb_build_array(jsonb_build_object('variante_id', tests.id('manteau'), 'quantite', 1)),
  jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu('Sfax')), '{"paye_par": "carte"}', true, null, 64000) ->> 'numero';
insert into n select 'gabes', public.gestion_echanger(tests.id('A'), pg_temp.n('sfax'), 'cle-473-gabes-0001', pg_temp.une_piece('sfax'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('bleu'), 'quantite', 1)), 'taille', null,
  jsonb_build_object('mode', 'place', 'piece', 'la', 'lieu', tests.lieu('Gabès')), '{"mode": "carte", "paye_par": "carte"}', false, 0, 30000) ->> 'numero';
select is(tests.cartes_rendues(), 'Gabès 30000', 'la carte est créditée au terminal de Gabès');
select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('gabes'), 'rendre', 34000, 'especes');
select is(tests.cartes_rendues(), 'Gabès 30000', 'l''échange annulé : ce que son terminal a rendu ne passe pas à Sfax');

select * from finish();
rollback;
