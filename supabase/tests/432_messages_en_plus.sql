-- =====================================================================
-- 432 · Retard, colis revenu, réponse : ce que le client n'apprenait pas
--       (alpha, clients N063, N071 ; …_messages_en_plus)
-- =====================================================================
begin;
\ir outils.psql

select plan(53);

select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 50, 'reception', 'Pour le jeu d''essai');
reset role;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.commande(p_nom text, p_statut text, p_courriel text default 'moncef@essai.tn') returns void language plpgsql security definer as $$
begin
  insert into public.clients (id, boutique_id, nom, telephone, email) values (tests.nouvel_id('c_' || p_nom), tests.id('A'), 'Moncef Ayari', '+2162' || lpad((abs(hashtext(p_nom)) % 10000000)::text, 7, '0'), p_courriel);
  insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
    values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('c_' || p_nom), 'recue', 'Moncef Ayari', '+21620318745', '27 rue Ibn El Jazzar', 'Tunis', 'tunis', 35000, 8000, 43000);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
    values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', 35000, 1, 35000);
  if p_statut <> 'recue' then update public.commandes set statut = 'confirmee' where id = tests.id(p_nom); end if;
  if p_statut in ('expediee', 'livree') then update public.commandes set statut = 'expediee' where id = tests.id(p_nom); end if;
  if p_statut = 'livree' then update public.commandes set statut = 'livree' where id = tests.id(p_nom); end if;
end $$;
create function pg_temp.num(p text) returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.courriels(p text, p_evenement text) returns integer language sql security definer as $$ select count(*)::int from public.courriels_commandes where commande_id = tests.id(p) and evenement = p_evenement $$;
create function pg_temp.messages(p text, p_evenement text) returns integer language sql security definer as $$ select count(*)::int from public.messages_commandes where commande_id = tests.id(p) and evenement = p_evenement $$;
create function pg_temp.passe(p_quand text) returns integer language sql security definer as $$ select public.commandes_retards_prevenir(500, p_quand::timestamptz) $$;
create function pg_temp.sujet(p text, p_sujet text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_prevenir(tests.id('A'), pg_temp.num(p)) -> 'sujets') x where x ->> 'sujet' = p_sujet $$;

-- ---------------------------------------------------------------------
-- 1. Éteints partout, à côté des messages au client
-- ---------------------------------------------------------------------
select is((select string_agg(cle || '=' || (defaut #>> '{}') || ' ' || groupe, ', ' order by position) from plateforme.reglages_catalogue where cle in ('commande.prevenir_retard', 'commande.prevenir_echec', 'commande.messages_reponse')),
  'commande.prevenir_retard=false commande, commande.prevenir_echec=false commande, commande.messages_reponse=false commande', 'trois réglages, éteints');
select ok((select bool_and(not public) from plateforme.reglages_catalogue where cle in ('commande.prevenir_retard', 'commande.prevenir_echec', 'commande.messages_reponse')), 'la vitrine n''en sait rien');

-- ---------------------------------------------------------------------
-- 2. Le lendemain de la date annoncée
-- ---------------------------------------------------------------------
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
delete from public.zones_gouvernorats where boutique_id = tests.id('A');
select pg_temp.regle('livraison.delai_ailleurs', '"2-4"');
select pg_temp.commande('tarde', 'expediee');
update public.commandes set confirmee_at = '2027-01-18 10:00+01', expediee_at = '2027-01-19 10:00+01' where id = tests.id('tarde');
select is(pg_temp.passe('2027-01-23 10:00+01'), 0, 'éteint : rien');
select pg_temp.regle('commande.prevenir_retard', 'true');
select pg_temp.regle('commande.courriels_client', 'true');
select is(pg_temp.passe('2027-01-22 10:00+01'), 0, 'le dernier jour annoncé : il peut encore arriver');
select is(pg_temp.passe('2027-01-23 08:00+01'), 0, 'à 8 h : trop tôt');
select is(pg_temp.passe('2027-01-23 18:00+01'), 0, 'à 18 h : trop tard');
select is(pg_temp.passe('2027-01-26 10:00+01'), 0, 'quatre jours après, le réglage allumé ce matin : pas les vieux colis');
select is(pg_temp.passe('2027-01-23 09:05+01'), 1, 'le lendemain, à 9 h 05 : un client prévenu');
select is((select detail -> 0 ->> 'arrivee' from public.courriels_commandes where commande_id = tests.id('tarde') and evenement = 'retard'), '2027-01-22', 'l''e-mail dit le jour annoncé');
select is(pg_temp.messages('tarde', 'retard'), 0, 'pas de SMS : la boutique n''en envoie pas');
select is(pg_temp.passe('2027-01-23 10:05+01'), 0, 'l''heure d''après : une seule fois');
update public.commandes set statut = 'livree' where id = tests.id('tarde');
select is(pg_temp.courriels('tarde', 'retard'), 0, 'livré avant l''envoi : l''e-mail ne part plus');

select pg_temp.regle('commande.messages_client', '"sms"');
select pg_temp.commande('sans_mail', 'expediee', null);
update public.commandes set confirmee_at = '2027-01-18 10:00+01', expediee_at = '2027-01-19 10:00+01' where id = tests.id('sans_mail');
select is(pg_temp.passe('2027-01-25 10:00+01'), 1, 'trois jours après (le serveur s''était arrêté) : encore');
select is(pg_temp.courriels('sans_mail', 'retard') || '/' || pg_temp.messages('sans_mail', 'retard'), '0/1', 'sans e-mail : le SMS seul');
select is((select x ->> 'evenement' || ' ' || (x #>> '{detail,arrivee}') from jsonb_array_elements(public.messages_commandes_file(tests.id('A'), 50)) x where x ->> 'evenement' = 'retard'), 'retard 2027-01-22', 'la file donne le jour au texte');

-- Il l'a déjà dit, ou l'équipe l'a déjà appelé.
select pg_temp.commande('signale', 'expediee');
update public.commandes set confirmee_at = '2027-01-18 10:00+01', expediee_at = '2027-01-19 10:00+01' where id = tests.id('signale');
insert into public.commande_demandes (boutique_id, commande_id, genre, voie) values (tests.id('A'), tests.id('signale'), 'retard', 'suivi');
select is(pg_temp.passe('2027-01-23 10:00+01'), 0, 'il a déjà écrit que son colis tarde : on ne le lui apprend pas');
update public.commande_demandes set commande_id = tests.id('tarde') where commande_id = tests.id('signale');
insert into public.commande_prevenances (boutique_id, commande_id, sujet, canal) values (tests.id('A'), tests.id('signale'), 'retard', 'appel');
select is(pg_temp.passe('2027-01-23 10:00+01'), 0, 'l''équipe l''a déjà appelé : non plus');
delete from public.commande_prevenances where commande_id = tests.id('signale');
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select is(pg_temp.passe('2027-01-23 10:00+01'), 0, 'une boutique suspendue n''écrit à personne');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select is(pg_temp.passe('2027-01-23 10:00+01'), 1, 'rouverte : oui');
set role anon;
select throws_ok($$ select public.commandes_retards_prevenir() $$, '42501', null, 'la tâche de l''heure seule');
reset role;
select tests.connecte('proprio_a');
select throws_ok($$ select public.commandes_retards_prevenir() $$, '42501', null, 'pas un commerçant');
reset role;

-- ---------------------------------------------------------------------
-- 3. Revenu sans avoir été livré, perdu
-- ---------------------------------------------------------------------
select pg_temp.commande('e1', 'expediee');
update public.commandes set statut = 'refusee', refus_origine = 'injoignable' where id = tests.id('e1');
select is(pg_temp.courriels('e1', 'refusee') + pg_temp.messages('e1', 'refusee'), 0, 'éteint : rien, comme hier');
select pg_temp.regle('commande.prevenir_echec', 'true');
select pg_temp.commande('e2', 'expediee');
update public.commandes set statut = 'refusee', refus_origine = 'injoignable' where id = tests.id('e2');
select is(pg_temp.courriels('e2', 'refusee') || '/' || pg_temp.messages('e2', 'refusee'), '1/1', 'le livreur ne l''a pas trouvé : il l''apprend, par ses deux voies');
select is((select x #>> '{commande,refus_origine}' from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x where x ->> 'evenement' = 'refusee'), 'injoignable', 'la file dit pourquoi');
update public.courriels_commandes set etat = 'a_envoyer' where commande_id = tests.id('e2');
update public.commandes set statut = 'expediee' where id = tests.id('e2');
select is(pg_temp.courriels('e2', 'refusee') || '/' || pg_temp.messages('e2', 'refusee'), '0/0', 'noté par erreur, défait : rien ne part');
select pg_temp.commande('e3', 'expediee');
update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('e3');
select is(pg_temp.courriels('e3', 'refusee'), 0, 'il l''a refusé lui-même : il le sait');
update public.commandes set colis_perdu_le = now() where id = tests.id('e3');
select is(pg_temp.courriels('e3', 'refusee'), 0, 'perdu ensuite, sur le chemin du retour : ce n''est plus son affaire');

-- ---------------------------------------------------------------------
-- 4. Un remboursement annoncé, puis annulé
-- ---------------------------------------------------------------------
create function pg_temp.rend(p text) returns void language plpgsql security definer as $$
begin
  perform public.gestion_retour_client(tests.id('A'), pg_temp.num(p), jsonb_build_array(jsonb_build_object('ligne_id', (select id from public.commande_lignes where commande_id = tests.id(p)), 'quantite', 1, 'remettre', true)), 'defaut', null, 35000, 'especes');
end $$;
select pg_temp.commande('r1', 'livree');
update public.commandes set statut_paiement = 'paye' where id = tests.id('r1');
select tests.connecte('proprio_a');
select pg_temp.rend('r1');
select is(pg_temp.courriels('r1', 'rendu'), 1, 'un retour enregistré : l''e-mail attend de partir');
select is((public.gestion_annuler_retour(tests.id('A'), pg_temp.num('r1')) ->> 'deja_dit')::boolean, false, 'annulé avant l''envoi : personne n''a rien su');
select is(pg_temp.courriels('r1', 'rendu') || '/' || pg_temp.courriels('r1', 'retour_annule'), '0/0', 'et rien ne part');
select pg_temp.rend('r1');
reset role;
update public.courriels_commandes set etat = 'fait', fait_le = now() where commande_id = tests.id('r1') and evenement = 'rendu';
select tests.connecte('proprio_a');
create temporary table a as select public.gestion_annuler_retour(tests.id('A'), pg_temp.num('r1')) as j;
reset role;
select is((select j ->> 'deja_dit' || '/' || (j ->> 'redit') from a), 'true/true', 'annulé après : l''équipe sait que l''e-mail était parti, et qu''un autre suit');
select is((select (detail -> 0 ->> 'montant_millimes') || ' ' || (detail -> 0 ->> 'mode') from public.courriels_commandes where commande_id = tests.id('r1') and evenement = 'retour_annule'), '35000 especes', 'il dit quel remboursement');
select pg_temp.regle('commande.prevenir_echec', 'false');
select tests.connecte('proprio_a');
select pg_temp.rend('r1');
reset role;
update public.courriels_commandes set etat = 'fait', fait_le = now() where commande_id = tests.id('r1') and evenement = 'rendu';
delete from public.courriels_commandes where commande_id = tests.id('r1') and evenement = 'retour_annule';
delete from a;
select tests.connecte('proprio_a');
insert into a select public.gestion_annuler_retour(tests.id('A'), pg_temp.num('r1'));
reset role;
select is((select j ->> 'deja_dit' || '/' || (j ->> 'redit') from a), 'true/false', 'réglage éteint : rien ne part, mais l''équipe sait qu''il faut le lui dire');
select is(pg_temp.courriels('r1', 'retour_annule'), 0, 'rien, en effet');

-- ---------------------------------------------------------------------
-- 5. La réponse de la boutique, sur son téléphone
-- ---------------------------------------------------------------------
create function pg_temp.demande(p text, p_genre text default 'retard') returns uuid language sql security definer as $$
  insert into public.commande_demandes (boutique_id, commande_id, genre, voie, message) values (tests.id('A'), tests.id(p), p_genre, 'suivi', 'Où est-il ?') returning id $$;
create temporary table q (nom text, id uuid); grant all on q to public;
select pg_temp.commande('p1', 'expediee', null);
select pg_temp.commande('p2', 'expediee');
insert into q values ('p1', pg_temp.demande('p1')), ('p2', pg_temp.demande('p2'));
select tests.connecte('proprio_a');
select public.gestion_repondre_demande(tests.id('A'), (select id from q where nom = 'p1'), 'Il passe demain matin.');
select is(pg_temp.messages('p1', 'reponse'), 0, 'réponse, éteint : rien sur son téléphone');
reset role;
select pg_temp.regle('commande.messages_reponse', 'true');
insert into q values ('p1b', pg_temp.demande('p1')), ('p1c', pg_temp.demande('p1', 'message'));
select tests.connecte('proprio_a');
select public.gestion_repondre_demande(tests.id('A'), (select id from q where nom = 'p1b'), 'Il passe demain matin.');
select is(pg_temp.messages('p1', 'reponse'), 1, 'allumé, sans e-mail : elle part sur son téléphone');
select public.gestion_repondre_demande(tests.id('A'), (select id from q where nom = 'p1c'), 'Le livreur vous appelle avant.');
select public.gestion_repondre_demande(tests.id('A'), (select id from q where nom = 'p2'), 'Il passe demain matin.');
reset role;
select is((select detail ->> 'reponse' from public.messages_commandes where commande_id = tests.id('p1') and evenement = 'reponse'), E'Il passe demain matin.\nLe livreur vous appelle avant.', 'deux réponses avant l''envoi : un seul message, les deux dedans');
select is(pg_temp.messages('p2', 'reponse') || '/' || pg_temp.courriels('p2', 'reponse'), '0/1', 'avec un e-mail : l''e-mail suffit');
update public.commandes set retractation_demandee_le = now() where id = tests.id('sans_mail');
select tests.connecte('proprio_a');
select public.gestion_repondre_retractation(tests.id('A'), pg_temp.num('sans_mail'), 'Rapportez-la quand vous voulez.');
reset role;
select is((select detail ->> 'reponse' from public.messages_commandes where commande_id = tests.id('sans_mail') and evenement = 'reponse'), 'Rapportez-la quand vous voulez.', 'une rétractation aussi');

-- ---------------------------------------------------------------------
-- 6. Rien d'allumé : le message tout prêt, au moment du geste
-- ---------------------------------------------------------------------
select pg_temp.regle('commande.messages_client', '"aucun"');
select pg_temp.regle('commande.courriels_client', 'false');
select pg_temp.commande('g_part', 'expediee');
select pg_temp.commande('g_appel', 'recue');
insert into public.confirmations (boutique_id, commande_id, canal, resultat) values (tests.id('A'), tests.id('g_appel'), 'appel', 'injoignable');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('g_part', 'partie') ->> 'reste', 'true', 'colis parti, rien n''est parti tout seul : la fiche propose de le dire');
select is(pg_temp.sujet('g_appel', 'appel') ->> 'reste', 'true', 'appel manqué : pareil');
select lives_ok(format('select public.gestion_noter_prevenu(%L, %L, %L, %L)', tests.id('A'), pg_temp.num('g_part'), 'partie', 'sms'), 'elle note « par SMS »');
select is(pg_temp.sujet('g_part', 'partie') ->> 'reste', 'false', 'c''est dit');
select is(pg_temp.sujet('g_part', 'partie') #>> '{note,canal}', 'sms', 'et comment');
select throws_ok(format('select public.gestion_noter_prevenu(%L, %L, %L, %L)', tests.id('A'), pg_temp.num('g_part'), 'appel', 'sms'), '23514', null, 'pas un appel manqué sur un colis parti');
reset role;
update public.commandes set confirmee_at = now() - interval '26 days', expediee_at = now() - interval '25 days' where id = tests.id('g_part');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('g_part', 'retard') ->> 'reste', 'true', 'en retard : c''est le retard qu''on lui dit');
select is(pg_temp.sujet('g_part', 'partie'), null, 'plus le départ');
select isnt(public.gestion_prevenir(tests.id('A'), pg_temp.num('g_part')) ->> 'arrivee', null, 'avec la date annoncée');
reset role;
update public.commandes set statut = 'refusee', refus_origine = 'livreur' where id = tests.id('g_part');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('g_part', 'refusee') ->> 'reste', 'true', 'revenu sans avoir été livré : on le lui dit');
reset role;
select ok(not exists (select 1 from public.commandes c, private.a_dire_au_client(c) d where c.id = tests.id('g_part')), 'les listes, elles, ne se remplissent pas de colis partis');
select pg_temp.commande('g_refus', 'expediee');
update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('g_refus');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('g_refus', 'refusee'), null, 'refusé par lui : rien à lui apprendre');

-- ---------------------------------------------------------------------
-- 7. Le compte des SMS, et leur prix
-- ---------------------------------------------------------------------
select ok(public.gestion_abonnement(tests.id('A')) #> '{envois,sms}' ?& '{envoyes,quota,prix_millimes}', 'envoyés, compris, et le prix au-delà');
reset role;
update plateforme.boutiques set formule = (select code from plateforme.formules order by position limit 1) where id = tests.id('A');
update plateforme.formules set prix_sms_sup_millimes = 90 where code = (select formule from plateforme.boutiques where id = tests.id('A'));
select tests.connecte('proprio_a');
select is(public.gestion_abonnement(tests.id('A')) #>> '{envois,sms,prix_millimes}', '90', 'celui de sa formule');
reset role;

select * from finish();
rollback;
