-- =====================================================================
-- 266 · Comptabilité et Magasin (…_droits_des_roles) : un rôle n'entre que là
--       où il est nommé. Le relevé porte sur TOUTES les fonctions gestion_* de
--       la base : une fonction ajoutée demain sans y penser reste fermée, et si
--       elle ne l'est pas, ce fichier le dit.
-- =====================================================================
begin;
\ir outils.psql

select plan(50);

select tests.cree_utilisateur('compta_a'), tests.cree_utilisateur('vendeur_a');
insert into public.lieux_stock (id, boutique_id, nom, sert_les_commandes, recoit_les_arrivages) values (tests.nouvel_id('lieu'), tests.id('A'), 'Magasin', true, true);

-- Donner ces rôles : le propriétaire, et la console.
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_ajouter_membre(tests.id('A'), tests.id('compta_a'), 'comptable') $$, 'le propriétaire invite une comptable');
select lives_ok($$ select public.gestion_ajouter_membre(tests.id('A'), tests.id('vendeur_a'), 'lecture') $$, '(et un membre en lecture)');
select lives_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('vendeur_a'), 'vendeur', true) $$, 'dont il fait un vendeur');
select throws_ok($$ select public.gestion_modifier_membre(tests.id('A'), tests.id('vendeur_a'), 'caissier', true) $$, '23514', null, 'un rôle inconnu reste refusé');
reset role;

create temp table vu (qui text primary key, liste text[]);
grant all on vu to authenticated;
select tests.connecte('compta_a');  insert into vu select 'comptable', tests.ouvertes();
select tests.connecte('vendeur_a'); insert into vu select 'vendeur', tests.ouvertes();
reset role;

-- Celles-ci ne refusent pas : elles répondent « non » (vérifié plus bas), ou assemblent des lectures qui refusent, elles.
create temp table disent_non as select unnest('{coquille,double_auth,modules_a_finir,commande_modifiable,geste_defaisable,retour_annulable,suspension}'::text[]) as f;
-- (ses propres appareils à prévenir, …_notifications : chacun les siens)
create temp table commun as select unnest('{acces_etat,achats_etat,annonces,aujourdhui,essayer_appareil,fermer_annonce,lieux,mes_appareils,noms_equipe,oublier_appareil,ouvrir_ticket,prevenir_appareil,regard,repondre_ticket,resoudre_ticket,ticket,tickets,tickets_etat,veille,vu}'::text[]) as f;
create temp table commandes_lues as select unnest('{avant_de_partir,cadeaux_a_payer,commande,commande_prix,demandes_commande,echange,echanges,echeance_commande,facturation,facture,facture_commande,facture_envoyee,facture_remise,faire_facture,liste_commandes,messages_commande,numeros_verifies,paye_par,prevenir,prise_en_charge,prochain_appel,reglement_commande,reprises,retours_commande,signes,skanfact_commande,skanfact_etat,sortie_caisse,suites,transporteur_branche}'::text[]) as f;

-- (un document joint à son propre ticket : 297)
insert into commun values ('ticket_fichier');

select is((select array_agg(x order by x) from unnest((select liste from vu where qui = 'comptable')) x where x not in (select f from disent_non)),
  (select array_agg(f order by f) from (select f from commun union select f from commandes_lues union select unnest(array[
    -- l'argent : le tableau de bord, les encaissements, les règlements
    'annuler_versement', 'bilan_mois', 'chiffres_periode', 'completer_versement', 'solder_versement', 'ecart_en_frais', 'encaissements', 'enregistrer_versement', 'export_commandes_periode', 'objectif', 'paiement_rembourse', 'tableau_de_bord',
    -- ce que doivent les comptes professionnels, et leurs chèques (…_paiement_a_echeance)
    'reglements_dus', 'noter_reglement', 'annuler_reglement', 'porter_en_banque',
    -- un client qui a payé avant la remise, et ce qu'on lui rend (…_il_a_deja_paye)
    'deja_paye', 'rendre_avance',
    -- le jour d'une livraison noté de travers : il décide du mois de la vente (…_livree_le)
    'corriger_livraison',
    -- la TVA du mois, et son détail
    'tva_periode', 'export_tva',
    -- la caisse des magasins, par jour et par mois (…_caisse_du_mois)
    'caisse_periode', 'export_caisse',
    -- les factures : son registre, les avoirs, SkanFact
    'factures', 'export_factures', 'faire_avoir', 'regler_facturation', 'skanfact', 'skanfact_avancer', 'skanfact_coupures', 'skanfact_facturer', 'skanfact_reessayer', 'skanfact_reste_note', 'tva_etat',
    -- le stock chiffré au soir d'un jour passé
    'stock_au', 'export_stock_au',
    -- la feuille d'inventaire : compté, écart, valeur (…_comptages)
    'feuille_inventaire', 'export_inventaire'])) l(f)),
  'la comptabilité ouvre ceci, et rien d''autre de tout le backoffice');
select is((select array_agg(x order by x) from unnest((select liste from vu where qui = 'vendeur')) x where x not in (select f from disent_non)),
  (select array_agg(f order by f) from (select f from commun union select f from commandes_lues union select unnest(array[
    -- lire les articles et le stock
    'arrivages', 'bordereaux', 'cadre', 'codes_barres', 'dernier_comptage', 'etat_stock', 'fiche_technique', 'inventaire_liste', 'inventaire_liste_lieu', 'journal_stock',
    'liste_produits', 'origine_variantes', 'paliers', 'produit', 'soldes_du_produit', 'stock_a_corriger', 'stock_lieux_produit', 'stock_tableau', 'trouver_code',
    -- vendre au comptoir, et compter sa caisse le soir (…_tiroir_du_magasin)
    'ma_caisse', 'deja_paye', 'rendre_avance', 'chiffrer_saisie', 'saisie', 'saisie_client', 'reconnaitre_client', 'saisir_commande', 'regler_facturation', 'skanfact_avancer', 'skanfact_facturer', 'skanfact_reessayer',
    -- préparer, remettre, reprendre
    'annuler_retour', 'annuler_echange', 'annuler_reprise', 'envoyer_reprendre', 'changer_lieu_commande', 'colis_a_creer', 'colis_revenu', 'defaire_geste', 'echanger', 'expedier', 'expedier_lot', 'livrer', 'livrer_lot', 'note',
    'noter_colis', 'noter_prevenu', 'piece_echange', 'repondre_demande', 'ecrire_au_client', 'demande_vue', 'prendre_commande', 'refuser', 'retour_client',
    -- envoyer à l'autre magasin, recevoir
    'envois', 'envois_etat', 'envoyer_pieces', 'recevoir_pieces', 'pieces_arrivees', 'defaire_envoi', 'consigne', 'note_livreur', 'cadeau',
    -- bouger le stock
    'annuler_arrivage', 'enregistrer_arrivage', 'enregistrer_code_barres', 'inventaire', 'inventaire_lieu', 'mouvement_stock', 'mouvement_stock_lieu',
    'reception', 'reception_catalogue', 'reception_lieu', 'recevoir_arrivage', 'recevoir_arrivage_lieu', 'transferer_lot', 'transferer_stock'])) l(f)),
  'le magasin ouvre ceci, et rien d''autre de tout le backoffice');

-- Celles qui répondent « non » le disent bien.
select tests.connecte('compta_a');
select is(public.gestion_double_auth(tests.id('A')), null, 'comptabilité : rien de la double authentification de la boutique');
select is(public.gestion_modules_a_finir(tests.id('A')), '[]'::jsonb, 'ni des modules à finir');
select is(public.gestion_commande_modifiable(tests.id('A'), 'A-1') ->> 'ok', 'false', 'ni commande à modifier');
select is(public.gestion_geste_defaisable(tests.id('A'), 'A-1') ->> 'possible', 'false', 'ni geste à défaire');
select is(public.gestion_acces_etat(tests.id('A')) ->> 'fichier_clients', 'false', 'son menu n''a pas le fichier clients');
select is(public.gestion_coquille(tests.id('A')) -> 'gestion_demandes_etat', 'null'::jsonb, 'ni les demandes de contact');
select tests.connecte('vendeur_a');
select is(public.gestion_modules_a_finir(tests.id('A')), '[]'::jsonb, 'magasin : pas de modules à finir');
select is(public.gestion_commande_modifiable(tests.id('A'), 'A-1') ->> 'ok', 'false', 'ni commande à modifier');
select is(public.gestion_acces_etat(tests.id('A')) ->> 'fichier_clients', 'false', 'ni fichier clients au menu');

-- Les rôles d'origine : « un membre », c'est eux, comme avant.
reset role;
select is(private.roles_de_base(), '{proprietaire,admin,confirmateur,preparateur,lecture}'::text[], 'les cinq rôles d''origine');
select tests.connecte('lecture_a');
select lives_ok($$ select public.gestion_reglages(tests.id('A')) $$, 'la lecture seule lit toujours les réglages');
select tests.connecte('prepa_a');
select lives_ok($$ select public.gestion_liste_clients(tests.id('A')) $$, 'la préparation, le fichier clients (réglage éteint)');
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_paniers(tests.id('A')) $$, 'la confirmation, les paniers');
select throws_ok($$ select public.gestion_encaissements(tests.id('A')) $$, '42501', null, 'et toujours pas les encaissements');

-- ---------------------------------------------------------------------
-- Les lectures directes : les mêmes volets, table par table
-- ---------------------------------------------------------------------
reset role;
select is((select array_agg(p.tablename::text order by p.tablename) from pg_policies p where p.schemaname = 'public' and p.cmd = 'SELECT' and p.qual ~ 'mes_boutiques(_entieres)?\(''\{[^}]*comptable' and p.tablename not in ('lieux_stock', 'themes', 'reglages')),
  '{commande_evenements,commande_lignes,commande_remboursements,commande_retours,commandes,confirmations,skanfact_envois}'::text[], 'les commandes et leurs suites');
select is((select array_agg(p.tablename::text order by p.tablename) from pg_policies p where p.schemaname = 'public' and p.cmd = 'SELECT' and p.qual ~ 'mes_boutiques(_entieres)?\(''\{[^}]*vendeur' and p.qual not like '%comptable%'),
  '{arrivage_lignes,arrivages,attribut_sans_objet,attributs,categories,commande_envois,prix_historique,prix_quantite,produit_images,produit_options,produits,rayon_attributs,stock_lieux,stock_mouvement_lieux,stock_mouvements,variantes}'::text[],
  'le catalogue et le stock, au magasin');
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'legal.raison_sociale', '"Essai A SARL"'), (tests.id('A'), 'livraison.transporteur', '"Aramex"'), (tests.id('A'), 'compte.obligatoire', 'false')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('compta_a');
select is((select count(*) from public.clients), 0::bigint, 'comptabilité : aucun client');
select is((select count(*) from public.variantes v join public.produits p on p.id = v.produit_id where not p.publie), 0::bigint, 'aucun article hors vitrine');
select is((select array_agg(r.cle order by r.cle) from public.reglages r), '{legal.raison_sociale,livraison.transporteur}'::text[], 'des réglages, ceux du reçu et du colis seulement');
select is((select count(*) from public.lieux_stock), 1::bigint, 'le nom des lieux');
select is((select count(*) from public.reglages_boutique(tests.id('A'))), 0::bigint, 'le catalogue des réglages, non');
select tests.connecte('vendeur_a');
select is((select count(*) from public.clients), 0::bigint, 'magasin : aucun client');
select ok((select count(*) from public.variantes) > 0, 'les articles');
select is((select array_agg(r.cle order by r.cle) from public.reglages r), '{legal.raison_sociale,livraison.transporteur}'::text[], 'les mêmes réglages');
create temp table touche on commit drop as with x as (update public.variantes set position = position where boutique_id = tests.id('A') returning 1) select count(*) as n from x;
select is((select n from touche), 0::bigint, 'il n''écrit dans aucune fiche');

-- ---------------------------------------------------------------------
-- Une journée : le comptoir, puis la comptabilité
-- ---------------------------------------------------------------------
reset role;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 150000, 12);
create temp table n (numero text);
grant all on n to authenticated;
select tests.connecte('vendeur_a');
select lives_ok($$ select public.gestion_saisie_client(tests.id('A'), '20 123 456') $$, 'au comptoir, il retrouve un client par son numéro');
insert into n select public.gestion_saisir_commande(tests.id('A'), 'cle-266-comptoir-001', 'magasin', '{"nom": "Hichem", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 2)), '{"mode": "comptoir"}', '{}', true, null, 300000) ->> 'numero';
select is((select c.statut::text from public.commandes c join n on n.numero = c.numero), 'livree', 'il enregistre une vente au comptoir');
select lives_ok($$ select public.gestion_mouvement_stock(tests.id('A'), tests.id('rouge'), 'casse', 1, 'Tombée du rayon') $$, 'il sort du stock une pièce cassée');
select throws_ok($$ select public.gestion_enregistrer_client(tests.id('A'), null, 'Nouveau Client', '20 999 888', null) $$, '42501', null, 'il ne tient pas le fichier clients');
select throws_ok($$ select public.gestion_export(tests.id('A'), 'commandes') $$, '42501', null, 'il n''exporte pas les commandes');
select tests.connecte('compta_a');
select is(public.gestion_commande(tests.id('A'), (select numero from n)) ->> 'total_millimes', '300000', 'la comptabilité lit la vente');
select lives_ok($$ select public.gestion_regler_facturation(tests.id('A'), (select numero from n), '{"raison_sociale": "Hichem Travaux SARL", "matricule_fiscal": "1234567A/M/000"}') $$, 'et met sa facture au nom d''une société');
select lives_ok($$ select public.gestion_export(tests.id('A'), 'commandes') $$, 'la comptabilité exporte les commandes');
select lives_ok($$ select public.gestion_export(tests.id('A'), 'articles') $$, 'leurs articles');
select lives_ok($$ select public.gestion_export(tests.id('A'), 'versements') $$, 'les versements');
select throws_ok($$ select public.gestion_export(tests.id('A'), 'clients') $$, '42501', null, 'pas les clients');
select throws_ok($$ select public.gestion_export(tests.id('A'), 'catalogue') $$, '42501', null, 'ni le catalogue');
select throws_ok($$ select public.gestion_export(tests.id('A'), 'lettre') $$, '42501', null, 'ni les inscrits de la lettre');
select throws_ok($$ select public.gestion_mouvement_stock(tests.id('A'), tests.id('rouge'), 'casse', 1, 'Essai') $$, '42501', null, 'elle ne touche pas au stock');
select ok(public.gestion_aujourdhui(tests.id('A')) #>> '{journee,recues_millimes}' is not null, 'Aujourd''hui lui dit les montants');
select is(public.gestion_aujourdhui(tests.id('A')) #> '{stock,pieces}', '[]'::jsonb, 'et aucune rupture : elle n''ouvre pas le stock');
select is(public.gestion_aujourdhui(tests.id('A')) #> '{modules,avis}', 'null'::jsonb, 'ni les avis');
select tests.connecte('proprio_a');
select ok(not exists (select 1 from jsonb_array_elements(public.gestion_prise_en_charge(tests.id('A'), 'A-1') -> 'equipe') e where e ->> 'role' = 'comptable'), 'on ne confie pas une commande à la comptabilité');
select ok(exists (select 1 from jsonb_array_elements(public.gestion_prise_en_charge(tests.id('A'), 'A-1') -> 'equipe') e where e ->> 'role' = 'vendeur'), 'mais au magasin, oui');

select * from finish();
rollback;
