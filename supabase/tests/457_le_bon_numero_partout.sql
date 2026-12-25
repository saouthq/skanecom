-- =====================================================================
-- 457 · Le bon numéro, là où il manquait encore (…_le_bon_numero_partout ;
--       alpha, Nadia N097) : la relance d'un panier, les fichiers « Clients »
--       et SAV. Client A se connecte au 20 000 001 ; sa commande est corrigée
--       au 56 973 743. Puis chaque endroit qui part d'un client, un par un
--       (…_le_bon_numero) : chacun tombe si on lui rend son ancien numéro.
-- =====================================================================
begin;
\ir outils.psql

select plan(20);
create function tests.numero() returns text language sql stable security definer as $$ select numero from public.commandes where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a') order by created_at desc limit 1 $$;
create function tests.panier() returns text language sql stable as $$ select public.gestion_paniers(tests.id('A')) #>> '{paniers,0,telephone}' $$;
create function tests.ligne(p_quoi text) returns jsonb language sql stable as $$ select x from jsonb_array_elements(public.gestion_export(tests.id('A'), p_quoi)) x where x ->> 'nom' = 'Client A' limit 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'sav') on conflict (boutique_id, module) do update set actif = true;
insert into public.paniers_suivis (boutique_id, user_id, telephone, lignes, sous_total_millimes, articles, updated_at)
select boutique_id, user_id, telephone, jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 189000, 1, now() - interval '3 hours' from public.clients where id = tests.id('fiche_client_a');
insert into public.sav_demandes (boutique_id, rang, numero, commande_id, client_id, ligne_id, produit_nom, description, quantite)
select c.boutique_id, 457, 'SAV-457', c.id, c.client_id, l.id, l.produit_nom, 'La couture lâche', 1
  from public.commandes c join public.commande_lignes l on l.commande_id = c.id
 where c.boutique_id = tests.id('A') and c.numero = tests.numero() limit 1;
update public.commandes set created_at = now() - interval '5 days' where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a');
update public.clients set nom = 'Client A', created_at = now() - interval '10 days' where id = tests.id('fiche_client_a');

select tests.connecte('proprio_a');
select is(tests.panier(), '+21620000001', 'un seul numéro : celui de sa connexion');
select is(tests.ligne('clients') ->> 'telephone_fiche', null, 'et rien de plus dans le fichier des clients');
select public.gestion_modifier_contact(tests.id('A'), tests.numero(), '{"nom": "Client A", "telephone": "56 973 743"}');
select is(tests.panier(), '+21656973743', 'corrigé sur sa commande : c''est là qu''on la relance');
select is(tests.ligne('clients') ->> 'telephone', '+21656973743', 'le fichier des clients aussi');
select is(tests.ligne('clients') ->> 'telephone_fiche', '+21620000001', 'sans perdre celui de sa connexion');
select is(tests.ligne('sav') ->> 'telephone', '+21656973743', 'et celui du SAV');
select is(public.gestion_sav(tests.id('A'), 'SAV-457') #>> '{client,id}', tests.id('fiche_client_a')::text, 'du SAV, sa fiche s''ouvre par elle, pas par un numéro qu''une autre peut porter');

-- Connectée avec un numéro que sa fiche ne connaît pas : il vient d'elle, on le garde.
reset role;
update public.paniers_suivis set telephone = '+21625000000' where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.panier(), '+21625000000', 'le numéro de sa connexion, plus neuf que sa fiche, reste');
reset role;
update public.paniers_suivis set telephone = null, email = 'a@essai.tn' where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.panier(), null, 'connectée par e-mail : pas de numéro inventé');

-- ---------------------------------------------------------------------
-- Walid, client sans compte : sa fiche dit 29 000 001, sa commande 56 111 222
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.modules_actifs (boutique_id, module)
select tests.id('A'), m from unnest(array['devis', 'comptes_pro', 'avis']) m on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.messages_client', '"sms"'), (tests.id('A'), 'commande.courriel_equipe', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.clients (id, boutique_id, nom, telephone, email, created_at) values (tests.nouvel_id('walid'), tests.id('A'), 'Walid Hamdi', '+21629000001', 'walid@essai.tn', now() - interval '20 days');
create temp table w (cle text, v text);
grant all on w to authenticated, service_role;
select tests.connecte('proprio_a');
insert into w select 'commande', public.gestion_saisir_commande(tests.id('A'), 'cle-457-' || gen_random_uuid()::text, 'telephone', '{"nom": "Walid Hamdi", "telephone": "29 000 001"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}', true, null,
  (public.gestion_chiffrer_saisie(tests.id('A'), '29000001', jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}') ->> 'total_millimes')::bigint) ->> 'numero';
reset role;
-- La fiche, touchée il y a deux jours ; la commande, plus vieille, et corrigée aujourd'hui.
update public.commandes set created_at = now() - interval '5 days', contact_telephone_le = null where boutique_id = tests.id('A') and numero = (select v from w where cle = 'commande');
update public.clients set telephone_le = now() - interval '2 days', nb_commandes = 3 where id = tests.id('walid');
insert into public.commandes (boutique_id, client_id, contact_nom, contact_telephone, mode_livraison, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, created_at)
values (tests.id('A'), tests.id('walid'), 'Walid Hamdi', '+21629000001', 'domicile', '1 rue A', 'Tunis', 'tunis', 1000, 1000, now() - interval '9 days');
create function tests.par_avis() returns void language sql security definer as $$
  insert into public.avis (boutique_id, produit_id, commande_id, ligne_id, client_id, note, auteur)
  select c.boutique_id, tests.id('produit_a'), c.id, l.id, c.client_id, 5, 'Walid H.' from public.commandes c join public.commande_lignes l on l.commande_id = c.id
   where c.boutique_id = tests.id('A') and c.numero = (select v from w where cle = 'commande') limit 1 $$;
select tests.par_avis();
select tests.connecte('proprio_a');
select public.gestion_modifier_contact(tests.id('A'), (select v from w where cle = 'commande'), '{"nom": "Walid Hamdi", "telephone": "56 111 222"}');
reset role;
-- (le numéro corrigé ouvre une autre fiche s'il en a déjà plusieurs : on garde ici celle d'où l'on part)
update public.commandes set client_id = tests.id('walid') where boutique_id = tests.id('A') and numero = (select v from w where cle = 'commande');
select is((select private.telephone_a_appeler(c) from public.clients c where c.id = tests.id('walid')), '+21656111222', 'corrigé aujourd''hui sur une commande plus vieille que sa fiche : c''est la correction qui compte');
select tests.connecte('proprio_a');
select is(public.gestion_saisie_client(tests.id('A'), '29 000 001') ->> 'telephone_appel', '+21656111222', 'une commande prise au téléphone le dit');
select is(public.gestion_liste_avis(tests.id('A')) #>> '{avis,0,client,telephone}', '+21656111222', 'à côté de son avis');
insert into w select 'devis', public.gestion_enregistrer_devis(tests.id('A'), null, gen_random_uuid()::text, '{"telephone": "29 000 001", "nom": "Walid Hamdi"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1, 'prix_millimes', 55000)), '{"frais": 7000}', true) ->> 'numero';
select is(public.gestion_devis(tests.id('A'), (select v from w where cle = 'devis')) #>> '{client,telephone}', '+21656111222', 'son devis');
select is(public.gestion_liste_devis(tests.id('A'), 'envoyes') #>> '{devis,0,client,telephone}', '+21656111222', 'la liste des devis');
reset role;
select is(public.devis_courriel(tests.id('A'), (select v from w where cle = 'devis')) ->> 'telephone', '+21656111222', 'le message qui l''envoie');
select is((select public.devis_par_lien(tests.id('A'), l.jeton) #>> '{client,telephone}' from private.devis_liens l join public.devis d on d.id = l.devis_id where d.boutique_id = tests.id('A') and d.numero = (select v from w where cle = 'devis')),
  '+21656111222', 'la commande faite de ce devis part avec le bon');
-- L'équipe, prévenue par e-mail d'une demande : le numéro à rappeler.
delete from public.courriels_equipe where boutique_id = tests.id('A');
update public.devis set statut = 'demande' where boutique_id = tests.id('A') and numero = (select v from w where cle = 'devis');
insert into public.courriels_equipe (boutique_id, genre, cible) select boutique_id, 'devis', id from public.devis where boutique_id = tests.id('A') and numero = (select v from w where cle = 'devis');
insert into public.sav_demandes (id, boutique_id, rang, numero, commande_id, client_id, ligne_id, produit_nom, description, quantite)
select tests.nouvel_id('sav_walid'), c.boutique_id, 458, 'SAV-458', c.id, c.client_id, l.id, l.produit_nom, 'La couture lâche', 1
  from public.commandes c join public.commande_lignes l on l.commande_id = c.id where c.boutique_id = tests.id('A') and c.numero = (select v from w where cle = 'commande') limit 1;
delete from public.courriels_equipe where boutique_id = tests.id('A') and genre = 'sav';
insert into public.courriels_equipe (boutique_id, genre, cible) values (tests.id('A'), 'sav', tests.id('sav_walid'));
create temp table lus as select x ->> 'genre' as genre, x #>> '{demande,telephone}' as telephone from jsonb_array_elements(public.courriels_equipe_file(tests.id('A'), 10)) x;
select is((select string_agg(genre || ' ' || telephone, ', ' order by genre) from lus), 'devis +21656111222, sav +21656111222', 'l''e-mail à l''équipe : le devis et la demande de SAV');
-- Un compte professionnel : ouvert par la boutique, et la réponse par SMS.
select tests.connecte('proprio_a');
select is(public.gestion_ouvrir_compte_pro(tests.id('A'), '{"telephone": "29 000 001", "nom": "Walid Hamdi", "raison_sociale": "Hamdi SARL", "matricule_fiscal": "1234567A/M/000"}') ->> 'telephone', '+21656111222', 'son compte professionnel, ouvert pour lui');
reset role;
select is(public.compte_pro_reponse(tests.id('A'), tests.id('walid')) ->> 'telephone', '+21656111222', 'le SMS qui le lui annonce');
update public.comptes_pro set statut = 'demande', demande_le = now() where boutique_id = tests.id('A') and client_id = tests.id('walid');
delete from public.courriels_equipe where boutique_id = tests.id('A');
insert into public.courriels_equipe (boutique_id, genre, cible) select boutique_id, 'compte_pro', id from public.comptes_pro where boutique_id = tests.id('A') and client_id = tests.id('walid');
select is(public.courriels_equipe_file(tests.id('A'), 10) #>> '{0,demande,telephone}', '+21656111222', 'et sa demande de compte, à l''équipe');

select * from finish();
rollback;
