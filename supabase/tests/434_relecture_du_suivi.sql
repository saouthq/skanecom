-- =====================================================================
-- 434 · Relecture du suivi : ce qui se disait à tort, ou ne se disait pas
--       (…_relecture_du_suivi)
-- =====================================================================
begin;
\ir outils.psql

select plan(31);

select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 50, 'reception', 'Pour le jeu d''essai');
reset role;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.commande(p_nom text, p_statut text, p_courriel text default null) returns void language plpgsql security definer as $$
begin
  insert into public.clients (id, boutique_id, nom, telephone, email) values (tests.nouvel_id('c_' || p_nom), tests.id('A'), 'Zohra Mejri', '+2162' || lpad((abs(hashtext(p_nom)) % 10000000)::text, 7, '0'), p_courriel);
  insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
    values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('c_' || p_nom), 'recue', 'Zohra Mejri', '+21620318745', '27 rue Ibn El Jazzar', 'Tunis', 'tunis', 35000, 8000, 43000);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
    values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', 35000, 1, 35000);
  if p_statut <> 'recue' then update public.commandes set statut = 'confirmee' where id = tests.id(p_nom); end if;
  if p_statut = 'expediee' then update public.commandes set statut = 'expediee' where id = tests.id(p_nom); end if;
end $$;
create function pg_temp.num(p text) returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.partis(p text, p_evenement text) returns text language sql security definer as $$
  select (select count(*) from public.courriels_commandes where commande_id = tests.id(p) and evenement = p_evenement) || '/' || (select count(*) from public.messages_commandes where commande_id = tests.id(p) and evenement = p_evenement) $$;
create function pg_temp.sujet(p text, p_sujet text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_prevenir(tests.id('A'), pg_temp.num(p)) -> 'sujets') x where x ->> 'sujet' = p_sujet $$;
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
delete from public.zones_gouvernorats where boutique_id = tests.id('A');
select pg_temp.regle('commande.prevenir_echec', 'true');
select pg_temp.regle('commande.courriels_client', 'true');
select pg_temp.regle('commande.messages_client', '"sms"');

-- ---------------------------------------------------------------------
-- 1. Refusé par le client, puis perdu au retour : ce n'est plus son colis
-- ---------------------------------------------------------------------
select pg_temp.commande('lui', 'expediee', 'zohra@essai.tn');
update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('lui');
update public.commandes set colis_perdu_le = now() where id = tests.id('lui');
select is(pg_temp.partis('lui', 'refusee'), '0/0', 'ni e-mail, ni SMS : il ne l''a pas voulu');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('lui', 'refusee'), null, 'et la fiche ne propose pas de lui en renvoyer un autre');
reset role;
select pg_temp.commande('eux', 'expediee', 'zohra2@essai.tn');
update public.commandes set statut = 'refusee', refus_origine = 'injoignable' where id = tests.id('eux');
update public.courriels_commandes set etat = 'fait', fait_le = now() where commande_id = tests.id('eux'); update public.messages_commandes set etat = 'fait', fait_le = now() where commande_id = tests.id('eux');
update public.commandes set colis_perdu_le = now() where id = tests.id('eux');
select is((select string_agg(distinct etat, ',') from public.messages_commandes where commande_id = tests.id('eux') and evenement = 'refusee'), 'a_envoyer', 'le livreur ne l''avait pas trouvé, puis l''a perdu : il l''apprend');
select tests.connecte('proprio_a');
select isnt(pg_temp.sujet('eux', 'refusee'), null, 'la fiche le propose, à lui');
reset role;

-- ---------------------------------------------------------------------
-- 2. « Sur le site » : l'article y est encore
-- ---------------------------------------------------------------------
select pg_temp.commande('prix', 'recue');
create function pg_temp.prix() returns bigint language sql as $$
  select (jsonb_path_query_first(public.gestion_commande(tests.id('A'), pg_temp.num('prix')), '$.lignes[0].au_prix_du_jour_millimes') #>> '{}')::bigint $$;
select tests.connecte('proprio_a');
select is(pg_temp.prix(), null, 'même prix : rien à dire');
reset role; update public.variantes set prix_millimes = 30000 where id = tests.id('variante_a');
select tests.connecte('proprio_a');
select is(pg_temp.prix(), 30000::bigint, 'baissé depuis : la fiche le dit avant l''appel');
reset role; update public.produits p set publie = false from public.variantes v where v.id = tests.id('variante_a') and p.id = v.produit_id;
select tests.connecte('proprio_a');
select is(pg_temp.prix(), null, 'retiré de la vitrine : il n''y a plus de prix « sur le site »');
reset role; update public.produits p set publie = true from public.variantes v where v.id = tests.id('variante_a') and p.id = v.produit_id;
update public.variantes set prix_millimes = 35000 where id = tests.id('variante_a');

-- ---------------------------------------------------------------------
-- 3. Un retard compté est un retard annoncé
-- ---------------------------------------------------------------------
select pg_temp.regle('livraison.delai_ailleurs', '"2-4"');
select pg_temp.regle('commande.prevenir_retard', 'true');
select pg_temp.regle('commande.messages_client', '"aucun"');
select pg_temp.commande('muet', 'expediee');
select pg_temp.commande('ecrit', 'expediee', 'amira@essai.tn');
update public.commandes set confirmee_at = '2027-01-18 10:00+01', expediee_at = '2027-01-19 10:00+01' where id = tests.id('muet');
update public.commandes set confirmee_at = '2027-01-18 10:00+01', expediee_at = '2027-01-19 11:00+01' where id = tests.id('ecrit');
select is(public.commandes_retards_prevenir(1, '2027-01-23 10:00+01'), 1, 'une place : elle va à qui on peut écrire');
select is(pg_temp.partis('muet', 'retard') || ' ' || pg_temp.partis('ecrit', 'retard'), '0/0 1/0', 'sans e-mail ni SMS, rien ; avec un e-mail, un');
select is((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted), 1, 'un passage à la fois : un second, au même moment, passe son tour');
select is(public.commandes_retards_prevenir(1, '2027-01-23 11:00+01'), 0, 'l''heure d''après : personne de plus, et ça ne se compte pas');
select pg_temp.regle('commande.messages_client', '"sms"');
select is(public.commandes_retards_prevenir(500, '2027-01-24 10:00+01'), 1, 'la boutique allume ses SMS : le premier l''apprend le lendemain');
select is(pg_temp.partis('muet', 'retard') || ' ' || pg_temp.partis('ecrit', 'retard'), '0/1 1/0', 'et le second n''est pas prévenu deux fois');
update public.messages_commandes set cree_le = now() - interval '1 hour' where evenement = 'retard';
select is(public.commandes_retards_prevenir(500, '2027-01-24 11:00+01'), 1, 'pas parti au tour d''avant : la tâche rouvre la file');
select is(public.commandes_retards_prevenir(500, '2027-01-24 20:00+01'), 0, 'mais pas le soir');
update public.messages_commandes set etat = 'fait', fait_le = now() where evenement = 'retard';
select is(public.commandes_retards_prevenir(500, '2027-01-24 12:00+01'), 0, 'parti : plus rien');

-- ---------------------------------------------------------------------
-- 4. La seconde réponse
-- ---------------------------------------------------------------------
select pg_temp.regle('commande.messages_reponse', 'true');
select pg_temp.commande('mot', 'recue');
insert into public.commande_demandes (id, boutique_id, commande_id, genre, message) values (tests.nouvel_id('d1'), tests.id('A'), tests.id('mot'), 'message', 'Vous livrez le samedi ?');
select tests.connecte('proprio_a');
select public.gestion_repondre_demande(tests.id('A'), tests.id('d1'), 'Oui, le matin', null);
select is(pg_temp.sujet('mot', 'reponse') #>> '{message,etat}' || ' ' || (pg_temp.sujet('mot', 'reponse') ->> 'reste'), 'a_envoyer false', 'la réponse part par SMS : rien à refaire');
reset role;
update public.messages_commandes set etat = 'fait', cree_le = now() - interval '2 days', fait_le = now() - interval '2 days' where commande_id = tests.id('mot') and evenement = 'reponse';
update public.commande_demandes set traitee_le = now() - interval '2 days', cree_le = now() - interval '3 days' where id = tests.id('d1');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('mot', 'reponse') ->> 'reste', 'false', 'deux jours après : elle est toujours dite');
reset role;
select pg_temp.regle('commande.messages_reponse', 'false');
insert into public.commande_demandes (id, boutique_id, commande_id, genre, message) values (tests.nouvel_id('d2'), tests.id('A'), tests.id('mot'), 'message', 'Et le dimanche ?');
select tests.connecte('proprio_a');
select public.gestion_repondre_demande(tests.id('A'), tests.id('d2'), 'Non, jamais', null);
select is(pg_temp.sujet('mot', 'reponse') -> 'message', 'null'::jsonb, 'la seconde réponse n''est pas partie : le SMS de la première ne compte pas pour elle');
select is(pg_temp.sujet('mot', 'reponse') ->> 'reste', 'true', 'et la fiche propose de la lui dire');
reset role;

-- ---------------------------------------------------------------------
-- 5. Annulée après son départ : pourquoi, quand on le sait
-- ---------------------------------------------------------------------
create function pg_temp.dite(p_motif text, p_perdu boolean default false) returns jsonb language plpgsql security definer as $$
declare
  c public.commandes;
begin
  select * into c from public.commandes where id = tests.id('ecrit');
  c.statut := 'annulee'; c.motif_annulation := p_motif; c.colis_perdu_le := case when p_perdu then now() end;
  return private.annulation_dite(c) - 'par' - 'partie' - 'revenu';
end $$;
select is(pg_temp.dite('Le colis n''est jamais arrivé'), '{"cause": "jamais_arrivee", "motif": "Le colis n''est jamais arrivé", "au_suivi": false}'::jsonb, 'jamais arrivé');
select is(pg_temp.dite('Annulée à la demande du client, avant la livraison') ->> 'cause', 'plus_voulue', 'à sa demande : ce n''est pas la boutique qui annule');
select is(pg_temp.dite('Annulée à la demande du client, avant la livraison', true) ->> 'cause', 'plus_voulue', 'à sa demande, et perdu depuis : à sa demande');
select is(pg_temp.dite('Le colis n''est jamais arrivé', true) ->> 'cause', 'jamais_arrivee', 'jamais arrivé, et noté perdu : la raison que la boutique a choisie');
select is(pg_temp.dite('Aramex ne le retrouve pas', true) ->> 'cause', 'perdue', 'perdu, dit avec ses mots : le livreur l''a perdu');
select is(pg_temp.dite('Adresse fausse'), '{"cause": null, "motif": "Adresse fausse", "au_suivi": false}'::jsonb, 'un motif écrit à la main reste un motif');

-- ---------------------------------------------------------------------
-- 6. Il a écrit le premier : on ne lui apprend pas son retard
-- ---------------------------------------------------------------------
select pg_temp.commande('amira', 'expediee');
update public.commandes set confirmee_at = now() - interval '21 days', expediee_at = now() - interval '20 days' where id = tests.id('amira');
select tests.connecte('proprio_a');
select isnt(pg_temp.sujet('amira', 'retard'), null, 'en retard, et il n''a rien dit : la fiche propose de le prévenir');
reset role;
insert into public.commande_demandes (id, boutique_id, commande_id, genre) values (tests.nouvel_id('d3'), tests.id('A'), tests.id('amira'), 'plus_voulue');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('amira', 'retard'), null, 'il n''en veut plus : c''est à sa demande qu''on répond');
select public.gestion_repondre_demande(tests.id('A'), tests.id('d3'), 'C''est noté, je rappelle le colis', null);
select isnt(pg_temp.sujet('amira', 'reponse'), null, 'et c''est la réponse qu''il reste à lui dire');
reset role;

-- ---------------------------------------------------------------------
-- 7. La liste des demandes garde ce qu'un autre chantier y a mis
-- ---------------------------------------------------------------------
select throws_ok(format($$insert into public.commande_demandes (boutique_id, commande_id, genre) values (%L, %L, 'inconnu')$$, tests.id('A'), tests.id('ecrit')), '23514', null, 'un genre inconnu est refusé');
select lives_ok(format($$insert into public.commande_demandes (boutique_id, commande_id, genre) values (%L, %L, 'plus_voulue')$$, tests.id('A'), tests.id('ecrit')), '« Je n''en veux plus » est admis');

select * from finish();
rollback;
