-- =====================================================================
-- 333 · Une facture simple dans toutes les formules (…_facture_simple) :
--       figée, numérotée sans trou, corrigée par un avoir ; le même millime
--       que la TVA du mois ; et jamais deux factures pour une commande.
--       Les montants attendus sont calculés à la main.
-- =====================================================================
begin;
\ir outils.psql

select plan(296);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated, service_role;

select tests.cree_utilisateur('compta_a'), tests.cree_utilisateur('vendeur_a');
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable'), (tests.id('A'), tests.id('vendeur_a'), 'vendeur');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'commande.correction_client', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values
  (tests.nouvel_id('p_disj'), tests.id('A'), 'disjoncteur', 'Disjoncteur', true, null), (tests.nouvel_id('p_cable'), tests.id('A'), 'cable', 'Câble', true, 7);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('disj'), tests.id('A'), tests.id('p_disj'), 'DISJ', '{}', 50000, 100), (tests.nouvel_id('disj2'), tests.id('A'), tests.id('p_disj'), 'DISJ-2', '{"couleur": "Gris"}', 70000, 100),
  (tests.nouvel_id('cable'), tests.id('A'), tests.id('p_cable'), 'CABLE', '{}', 107000, 100);

-- Deux disjoncteurs à 50 (19 %), un câble à 107 (7 %), 10 % de remise (20,700), 7 de livraison (19 %) : 193,300.
create function pg_temp.commande(p_nom text, p_jusque text default 'livree', p_facturation jsonb default null) returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, livraison_code_postal,
                                sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes, facturation)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Hajer Ben Salah', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', '1000', 207000, 7000, 20700, 193300, p_facturation);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id(p_nom || '_disj'), tests.id('A'), tests.id(p_nom), tests.id('disj'), 'Disjoncteur', 'DISJ', 50000, 2, 100000),
         (tests.nouvel_id(p_nom || '_cable'), tests.id('A'), tests.id(p_nom), tests.id('cable'), 'Câble', 'CABLE', 107000, 1, 107000);
  if p_jusque = 'recue' then return; end if;
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
  if p_jusque = 'confirmee' then return; end if;
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  if p_jusque = 'expediee' then return; end if;
  update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom);
end; $$;
create function pg_temp.n(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function pg_temp.f(p_numero text) returns public.factures language sql stable security definer as $$ select * from public.factures where boutique_id = tests.id('A') and numero = p_numero $$;
create function pg_temp.faire(p_nom text, p_au_nom text default null, p_adresse text default null) returns text language sql as $$
  select public.gestion_faire_facture(tests.id('A'), pg_temp.n(p_nom), p_au_nom, p_adresse) ->> 'numero' $$;
create function pg_temp.avoir(p_nom text, p_remboursement uuid default null, p_motif text default null) returns text language sql as $$
  select public.gestion_faire_avoir(tests.id('A'), pg_temp.n(p_nom), p_remboursement, p_motif) ->> 'numero' $$;
create function pg_temp.rendre(p_nom text, p_ligne text, p_q integer, p_montant bigint, p_mode text default 'especes') returns jsonb language sql as $$
  select public.gestion_retour_client(tests.id('A'), pg_temp.n(p_nom), jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_ligne), 'quantite', p_q, 'remettre', true)), 'defaut', null, p_montant, p_mode) $$;
create function pg_temp.carte(p_nom text) returns jsonb language sql stable as $$ select public.gestion_facture_commande(tests.id('A'), pg_temp.n(p_nom)) $$;
create function pg_temp.dernier_remboursement(p_nom text) returns uuid language sql stable security definer as $$
  select id from public.commande_remboursements where commande_id = tests.id(p_nom) order by created_at desc, id desc limit 1 $$;
-- « 19 : 81513/97000 ; 7 : 90000/96300 »
create function pg_temp.taux(p_numero text) returns text language sql stable security definer as $$
  select string_agg(coalesce(t.x ->> 'taux', 'sans') || ' : ' || (t.x ->> 'ht') || '/' || (t.x ->> 'ttc'), ' ; ' order by (t.x ->> 'taux')::int desc)
    from public.factures f cross join lateral jsonb_array_elements(f.contenu -> 'taux') t(x) where f.boutique_id = tests.id('A') and f.numero = p_numero $$;
create function pg_temp.annee() returns text language sql stable as $$ select extract(year from now() at time zone 'Africa/Tunis')::text $$;
select pg_temp.commande('hajer'), pg_temp.commande('slim'), pg_temp.commande('attend', 'recue'), pg_temp.commande('prete', 'confirmee'), pg_temp.commande('partie', 'expediee'),
       pg_temp.commande('bati', 'livree', '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": {"ligne1": "Zone industrielle", "ville": "Sousse", "code_postal": "4000"}}');

-- ---------------------------------------------------------------------
-- 1. Avant la première : ce que la boutique doit avoir écrit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.carte('hajer') ->> 'empechee', 'vendeur', 'sans raison sociale, adresse ni matricule : la carte le dit');
select is(pg_temp.carte('hajer') -> 'manque', '["legal.raison_sociale", "legal.adresse", "legal.matricule_fiscal"]'::jsonb, 'et dit lesquels');
select is(tests.indice($$ select pg_temp.faire('hajer') $$), 'vendeur', 'elle ne se fait pas');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select is(pg_temp.carte('hajer') ->> 'empechee', null, 'complète : rien ne l''empêche');
select is(pg_temp.carte('hajer') -> 'client', '{"societe": false, "nom": "Hajer Ben Salah", "matricule_fiscal": null, "adresse": "1 rue de Rome, 1000 Tunis", "telephone": "+21620000001"}'::jsonb, 'à son nom, à son adresse');
select is(tests.indice($$ select pg_temp.faire('attend') $$), 'statut', 'une commande pas encore confirmée ne se facture pas');
select is((select count(*)::int from public.factures), 0, 'la table ne se lit pas directement');

-- ---------------------------------------------------------------------
-- 2. Faite : ses montants, son numéro, ce qu'elle porte
-- ---------------------------------------------------------------------
select is(pg_temp.faire('hajer'), 'FA-' || pg_temp.annee() || '-0001', 'la première de l''année');
select is(pg_temp.faire('hajer'), 'FA-' || pg_temp.annee() || '-0001', 'deux clics : la même');
select is((public.gestion_faire_facture(tests.id('A'), pg_temp.n('hajer')) ->> 'deja')::boolean, true, 'et elle le dit');
reset role;
create temp table no as select 'FA-' || pg_temp.annee() || '-000' as fa, 'AV-' || pg_temp.annee() || '-000' as av; grant select on no to authenticated, service_role, anon;
-- 19 % : 100 − 10 + 7 = 97,000 → 97 000 / 1,19 = 81 512,6 → 81,513. 7 % : 107 − 10,700 = 96,300 → 90,000.
select is(pg_temp.taux((select fa || '1' from no)), '19 : 81513/97000 ; 7 : 90000/96300', 'le hors taxe par taux, remise et livraison comprises');
select is((select row(f.ht_millimes, f.total_millimes, f.timbre_millimes, f.contenu ->> 'mention')::text from pg_temp.f((select fa || '1' from no)) f), '(171513,193300,0,)', 'HT, TTC, sans timbre ni mention : les deux réglages éteints');
select is((select sum(x.ht)::bigint from private.tva_ventes(tests.id('A'), array[tests.id('hajer')]) x), 171513::bigint, 'le même hors taxe que la TVA du mois');
select is((select jsonb_agg(l.x - 'sku') from pg_temp.f((select fa || '1' from no)) f cross join lateral jsonb_array_elements(f.contenu -> 'lignes') l(x)),
  '[{"genre": "article", "nom": "Câble", "detail": null, "quantite": 1, "prix_millimes": 107000, "remise_millimes": 10700, "taux": 7, "ht": 90000, "ttc": 96300},
    {"genre": "article", "nom": "Disjoncteur", "detail": null, "quantite": 2, "prix_millimes": 50000, "remise_millimes": 10000, "taux": 19, "ht": 75631, "ttc": 90000},
    {"genre": "livraison", "nom": "Livraison", "detail": null, "quantite": 1, "prix_millimes": 7000, "remise_millimes": 0, "taux": 19, "ht": 5882, "ttc": 7000}]'::jsonb, 'chaque ligne : le prix affiché, la remise, le hors taxe');
select is((select f.contenu -> 'vendeur' from pg_temp.f((select fa || '1' from no)) f) - 'telephone' - 'logo' - 'email' - 'rne' - 'forme_juridique',
  '{"nom": "Essai A", "raison_sociale": "Essai SARL", "adresse": "12 avenue de Carthage, Tunis", "matricule_fiscal": "7654321B/A/M/000"}'::jsonb, 'qui vend');
select is((select f.contenu #>> '{paiement,paye}' from pg_temp.f((select fa || '1' from no)) f), 'true', 'payée');
select is((select e.commentaire from public.commande_evenements e where e.commande_id = tests.id('hajer') order by e.created_at desc, e.id desc limit 1) like 'Facture FA-%-0001 faite pour Hajer Ben Salah.', true, 'l''historique de la commande la raconte');
select is((select count(*)::int from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'facture.faite'), 1, 'le journal : une fois');

-- Une société, et une ventes au comptoir sans nom.
select tests.connecte('vendeur_a');
select is(pg_temp.faire('bati', 'Quelqu''un d''autre', 'Ailleurs'), (select fa || '2' from no), 'le vendeur en fait une : la suivante');
reset role;
select is((select f.contenu -> 'client' from pg_temp.f((select fa || '2' from no)) f), '{"societe": true, "nom": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": "Zone industrielle, 4000 Sousse", "telephone": "+21620000001"}'::jsonb,
  'au nom de la société demandée, avec son matricule et son adresse : rien d''autre ne la remplace');
insert into public.commandes (id, boutique_id, origine, canal, saisie_par, contact_nom, contact_telephone, mode_livraison, sur_place, sous_total_millimes, total_millimes)
values (tests.nouvel_id('comptoir'), tests.id('A'), 'manuelle', 'magasin', tests.id('proprio_a'), 'Client comptoir', '+21600000000', 'retrait', true, 50000, 50000);
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes) values (tests.id('A'), tests.id('comptoir'), tests.id('disj'), 'Disjoncteur', 50000, 1, 50000);
update public.commandes set statut = 'confirmee' where id = tests.id('comptoir');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('comptoir');
select tests.connecte('proprio_a');
select is(pg_temp.carte('comptoir') #>> '{client,nom}', null, 'au comptoir sans nom : la carte ne l''invente pas');
select is(tests.indice($$ select pg_temp.faire('comptoir') $$), 'nom', 'il faut un nom');
select is(tests.indice($$ select pg_temp.faire('comptoir', 'X') $$), 'nom', 'un vrai');
select is(tests.indice($$ select pg_temp.faire('comptoir', 'Karim Sassi', repeat('a', 301)) $$), 'adresse', 'une adresse qui tient');
select is(pg_temp.faire('comptoir', '  Karim   Sassi ', '3 rue Ibn Khaldoun, Sfax'), (select fa || '3' from no), 'les refus n''ont pas laissé de trou dans les numéros');
reset role;
select is((select f.contenu #>> '{client,nom}' || ' / ' || (f.contenu #>> '{client,adresse}') from pg_temp.f((select fa || '3' from no)) f), 'Karim Sassi / 3 rue Ibn Khaldoun, Sfax', 'le nom et l''adresse donnés');

-- ---------------------------------------------------------------------
-- 3. Figée
-- ---------------------------------------------------------------------
select is(tests.indice($$ update public.factures set total_millimes = 1 where numero like 'FA-%-0001' $$), 'facture', 'un montant ne change plus');
select is(tests.indice($$ update public.factures set contenu = '{}' where numero like 'FA-%-0001' $$), 'facture', 'ni ce qu''elle porte');
select is(tests.indice($$ delete from public.factures where numero like 'FA-%-0001' $$), 'facture', 'elle ne s''efface pas');
select is(tests.indice(format($$ delete from public.commandes where id = %L $$, tests.id('hajer'))), 'facture', 'ni avec sa commande');
update public.reglages set valeur = '"Autre SARL"' where boutique_id = tests.id('A') and cle = 'legal.raison_sociale';
select is((select f.contenu #>> '{vendeur,raison_sociale}' from pg_temp.f((select fa || '1' from no)) f), 'Essai SARL', 'la boutique change de nom : la facture faite garde le sien');
update public.reglages set valeur = '"Essai SARL"' where boutique_id = tests.id('A') and cle = 'legal.raison_sociale';

-- ---------------------------------------------------------------------
-- 4. La commande facturée ne bouge plus
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.faire('prete'), (select fa || '4' from no), 'confirmée, pas encore partie : elle se facture');
select is(public.gestion_modifier_commande(tests.id('A'), pg_temp.n('prete'), '[]'::jsonb, false, null) ->> 'raison', 'facturee', 'ses articles ne changent plus');
select is(public.gestion_modifier_contact(tests.id('A'), pg_temp.n('prete'), '{"nom": "Autre Nom", "telephone": "20000001"}') ->> 'raison', 'facturee', 'ni le nom');
select is(public.gestion_modifier_livraison(tests.id('A'), pg_temp.n('prete'), '{"ligne1": "2 rue", "ville": "Sfax", "gouvernorat": "sfax"}', false, null) ->> 'raison', 'facturee', 'ni l''adresse');
select is(tests.indice($$ select public.gestion_regler_facturation(tests.id('A'), pg_temp.n('prete'), '{"raison_sociale": "Autre", "matricule_fiscal": "1234567A"}') $$), 'facturee', 'ni la société : il faut un avoir');
reset role;
select is(private.commande_incorrigeable(c), 'confirmee', 'le client non plus') from public.commandes c where c.id = tests.id('prete');
select ok(private.vente_a_garder(c), 'elle est de celles qu''on garde') from public.commandes c where c.id = tests.id('prete');

-- ---------------------------------------------------------------------
-- 5. Un remboursement : son avoir, au taux de la pièce
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(jsonb_array_length(pg_temp.carte('hajer') -> 'a_faire'), 0, 'rien à corriger');
select lives_ok($$ select pg_temp.rendre('hajer', 'hajer_disj', 1, 45000) $$, 'Hajer rapporte un disjoncteur, payé 45');
select is((pg_temp.carte('hajer') #> '{a_faire,0}') - 'le', jsonb_build_object('remboursement_id', pg_temp.dernier_remboursement('hajer'), 'montant_millimes', 45000, 'raison', 'rendu', 'mode', 'especes', 'deduit_millimes', 0), 'un avoir manque');
select is(jsonb_array_length(public.gestion_factures(tests.id('A')) -> 'a_faire'), 1, 'le registre le compte');
select tests.connecte('vendeur_a');
select is(pg_temp.avoir('hajer', pg_temp.dernier_remboursement('hajer')), (select av || '1' from no), 'le vendeur le fait : sa propre suite de numéros');
select is(tests.indice($$ select pg_temp.avoir('hajer', pg_temp.dernier_remboursement('hajer')) $$), 'change', 'pas deux fois');
select is(tests.indice($$ select pg_temp.avoir('hajer', null, 'Erreur de nom') $$), 'role', 'mais n''annule pas une facture : la direction et la comptabilité');
reset role;
select is(pg_temp.taux((select av || '1' from no)), '19 : 37815/45000', '45 000 / 1,19 = 37 815,1');
select is((select f.contenu #> '{lignes,0}' ->> 'nom' from pg_temp.f((select av || '1' from no)) f), '1 × Disjoncteur', 'il dit la pièce');
select is((select f.motif || ' · ' || (f.contenu #>> '{facture,numero}') || ' · ' || (f.contenu #>> '{rendu,mode}') from pg_temp.f((select av || '1' from no)) f), 'Retour du client · ' || (select fa || '1' from no) || ' · especes', 'pourquoi, sur quelle facture, et comment l''argent est rendu');
select is((select x.ht from private.tva_retours(tests.id('A'), array[tests.id('hajer')]) x), 37815::bigint, 'le même hors taxe que la TVA du mois');
select is((private.retour_a_annuler(tests.id('A'), c) ->> 'raison'), 'Son avoir est déjà fait sur la facture.', 'le retour ne se reprend plus') from public.commandes c where c.id = tests.id('hajer');
select is(private.facture_en_cours(tests.id('A'), tests.id('hajer')), (select fa || '1' from no), 'la facture reste en cours');

-- ---------------------------------------------------------------------
-- 6. S'être trompé : l'avoir annule, une autre se fait
-- ---------------------------------------------------------------------
select tests.connecte('compta_a');
select is(tests.indice($$ select pg_temp.avoir('hajer') $$), 'motif', 'annuler demande un motif');
select is(tests.indice($$ select pg_temp.avoir('hajer', null, repeat('a', 201)) $$), 'motif', 'court');
select is(pg_temp.avoir('hajer', null, 'Erreur de nom'), (select av || '2' from no), 'la comptabilité l''annule');
reset role;
-- Ce qui restait : 97 − 45 = 52 à 19 % (81,513 − 37,815 = 43,698 HT), 96,300 à 7 %.
select is(pg_temp.taux((select av || '2' from no)), '19 : 43698/52000 ; 7 : 90000/96300', 'il porte ce qui restait');
select is((select sum(f.ht_millimes) || '/' || sum(f.total_millimes) from public.factures f where f.commande_id = tests.id('hajer') and f.genre = 'avoir'), '171513/193300', 'ses avoirs font la facture, au millime');
select is((select a.numero from pg_temp.f((select fa || '1' from no)) f join public.factures a on a.id = f.annulee_par), (select av || '2' from no), 'elle dit par quoi elle est annulée');
select is(private.facture_en_cours(tests.id('A'), tests.id('hajer')), null, 'la commande n''a plus de facture');
select tests.connecte('compta_a');
select is(tests.indice($$ select pg_temp.avoir('hajer', null, 'Encore') $$), 'sans_facture', 'plus rien à annuler');
select is(pg_temp.faire('hajer', 'Hajer Bensalah'), (select fa || '5' from no), 'refaite au bon nom, au numéro suivant');
reset role;
select is((select f.total_millimes from pg_temp.f((select fa || '5' from no)) f), 193300::bigint, 'entière');
-- La nouvelle facture est entière ; les 45 dinars rendus se retirent d'elle aussi.
select is((select a.montant from private.avoirs_a_faire(tests.id('A'), tests.id('hajer')) a), 45000::bigint, 'le disjoncteur rendu a de nouveau son avoir à faire, sur elle');
select tests.connecte('compta_a');
select is(pg_temp.avoir('hajer', pg_temp.dernier_remboursement('hajer')), (select av || '3' from no), 'il se fait');
select is(jsonb_array_length(pg_temp.carte('hajer') -> 'a_faire'), 0, 'tout est juste');
select is(jsonb_array_length(pg_temp.carte('hajer') -> 'documents'), 5, 'la carte garde les cinq documents');
select is(public.gestion_facture(tests.id('A'), (select fa || '5' from no)) ->> 'hote', 'essai-a.test', 'la comptabilité ouvre la facture, avec l''adresse de la boutique pour le lien du client');

-- ---------------------------------------------------------------------
-- 7. Annulée, refusée, tout rendu
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.faire('partie'), (select fa || '6' from no), 'une autre, en route');
select lives_ok($$ select public.gestion_annuler(tests.id('A'), pg_temp.n('prete'), 'confirmee', 'Le client ne la veut plus') $$, 'une commande facturée s''annule');
select is((pg_temp.carte('prete') #> '{a_faire,0}') - 'le', '{"remboursement_id": null, "montant_millimes": 193300, "raison": "annulee", "mode": null, "deduit_millimes": 0}'::jsonb, 'son avoir manque : toute la facture');
select is(pg_temp.avoir('prete'), (select av || '4' from no), 'le motif vient tout seul');
reset role;
select is((select f.motif from pg_temp.f((select av || '4' from no)) f), 'Commande annulée', 'Commande annulée');
select is((select f.contenu -> 'lignes' from pg_temp.f((select av || '4' from no)) f), (select f.contenu -> 'lignes' from pg_temp.f((select fa || '4' from no)) f), 'les lignes de la facture, telles quelles');
select tests.connecte('proprio_a');
-- Refusée à la porte par erreur : le refus se défait, elle se facture de nouveau.
select lives_ok($$ select public.gestion_refuser(tests.id('A'), pg_temp.n('partie'), 'expediee', 'client', null) $$, 'une commande facturée, refusée à la porte');
select is(pg_temp.carte('partie') #>> '{a_faire,0,raison}', 'refusee', 'son avoir manque aussi');
select is(pg_temp.avoir('partie'), (select av || '5' from no), 'il se fait');
reset role;
select is((select f.motif from pg_temp.f((select av || '5' from no)) f), 'Commande refusée à la livraison', 'il dit le refus');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_defaire_geste(tests.id('A'), pg_temp.n('partie'), 'refusee') $$, 'le refus se défait');
select is(pg_temp.faire('partie'), (select fa || '7' from no), 'et elle se facture de nouveau, au numéro suivant');
select lives_ok($$ select pg_temp.rendre('slim', 'slim_cable', 1, 193300, 'avoir') $$, 'Slim a tout rendu, en avoir');
select is(pg_temp.carte('slim') ->> 'empechee', 'rembourse', 'tout rendu : plus rien à facturer');
select is(tests.indice($$ select pg_temp.faire('slim') $$), 'rembourse', 'la base refuse aussi');

-- Une pièce reprise à moitié prix : l'avoir suit l'argent rendu.
select lives_ok($$ select pg_temp.rendre('bati', 'bati_disj', 1, 19330) $$, 'un disjoncteur rapporté, repris à moitié prix');
select is(pg_temp.avoir('bati', pg_temp.dernier_remboursement('bati')), (select av || '6' from no), 'son avoir');
reset role;
select is(pg_temp.taux((select av || '6' from no)), '19 : 16244/19330', 'au taux de la pièce rapportée, pour l''argent rendu');

-- ---------------------------------------------------------------------
-- 8. Un échange avec un écart de prix
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temp table faits (qui text primary key, r jsonb);
insert into faits select 'echange', public.gestion_echanger(tests.id('A'), pg_temp.n('comptoir'), gen_random_uuid()::text,
  (select jsonb_build_array(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.commande_id = tests.id('comptoir')),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('disj2'), 'quantite', 1)), 'taille', null, '{"mode": "place"}', '{}', false, 20000, 0);
select is(public.gestion_faire_facture(tests.id('A'), (select r ->> 'numero' from faits), 'Karim Sassi') ->> 'numero', (select fa || '8' from no), 'contre une pièce à 70 : 20 à payer, une facture de 20');
reset role;
select is(pg_temp.taux((select fa || '8' from no)), '19 : 16807/20000', 'l''écart seul : la facture d''origine porte le reste');
select is((select (f.contenu #>> '{lignes,0,remise_millimes}') || ' ' || (f.contenu #>> '{commande,echange_de}') from pg_temp.f((select fa || '8' from no)) f), '50000 ' || pg_temp.n('comptoir'), 'l''ancienne pièce reprise, et de quelle commande');
-- Puis elle est rapportée : 70 rendus, dont 20 sur la facture de l'échange et 50 sur celle d'origine.
insert into tests.ids (nom, id) select 'ech_commande', c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = (select r ->> 'numero' from faits);
insert into tests.ids (nom, id) select 'ech_ligne', l.id from public.commande_lignes l where l.commande_id = tests.id('ech_commande');
insert into public.commande_remboursements (id, boutique_id, commande_id, montant_millimes, mode) values (tests.nouvel_id('rendu_70'), tests.id('A'), tests.id('ech_commande'), 70000, 'especes');
select is((select string_agg(p.part::text || ' ' || f.numero, ', ' order by f.numero) from private.factures_du_remboursement(tests.id('A'), tests.id('rendu_70')) p join public.factures f on f.id = p.facture_id),
  '50000 ' || (select fa || '3' from no) || ', 20000 ' || (select fa || '8' from no), 'rendue plus tard, l''argent se partage entre les deux factures');
select tests.connecte('proprio_a');
select is(pg_temp.avoir('ech_commande', tests.id('rendu_70')), (select av || '7' from no), 'l''avoir de l''échange');
select is(pg_temp.avoir('comptoir', tests.id('rendu_70')), (select av || '8' from no), 'et celui de l''origine');
reset role;
select is((select string_agg(f.total_millimes::text, ' ' order by f.rang) from public.factures f where f.remboursement_id = tests.id('rendu_70')), '20000 50000', 'vingt et cinquante');
select is(private.facture_en_cours(tests.id('A'), tests.id('comptoir')), null, 'toutes deux soldées');

-- ---------------------------------------------------------------------
-- 9. Ce que le client en lit
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is((select x -> 'facture' ->> 'numero' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = pg_temp.n('bati')), (select fa || '2' from no), 'dans son compte : sa facture');
select is((select x -> 'facture' ->> 'societe' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = pg_temp.n('bati')), 'Bâtiplus SARL', 'à quel nom');
select ok((select x #>> '{facture,documents,0,jeton}' ~ '^[0-9a-f]{64}$' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = pg_temp.n('bati')), 'et de quoi l''ouvrir');
select is((select jsonb_array_length(x #> '{facture,documents}') from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = pg_temp.n('hajer')), 5, 'les avoirs aussi');
select tests.anonyme();
select is(public.suivre_commande(tests.id('A'), pg_temp.n('bati'), '20000001') #>> '{facture,numero}', (select fa || '2' from no), 'par le suivi sans compte : son numéro');
select ok(not (public.suivre_commande(tests.id('A'), pg_temp.n('bati'), '20000001')::text ~ 'jeton'), 'jamais son lien : la facture porte une adresse et un matricule');
select ok(not has_function_privilege('anon', 'public.facture_par_lien(uuid,text)', 'execute') and not has_function_privilege('authenticated', 'public.facture_par_lien(uuid,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.facture_courriel(uuid,text)', 'execute'), 'le lien et l''e-mail : au serveur seul');
reset role;
create temp table liens as select f.numero, f.jeton from public.factures f where f.boutique_id = tests.id('A'); grant select on liens to service_role, authenticated;
select tests.service();
select is(public.facture_par_lien(tests.id('A'), (select jeton from liens where numero = (select fa || '1' from no))) ->> 'annulee_par', (select av || '2' from no), 'le lien ouvre la facture, et dit qu''elle est annulée');
select is(public.facture_par_lien(tests.id('B'), (select jeton from liens where numero = (select fa || '1' from no))), null, 'pas depuis une autre boutique');
select is(public.facture_par_lien(tests.id('A'), 'zz'), null, 'ni avec un autre lien');
select is(public.facture_courriel(tests.id('A'), (select fa || '2' from no)) ->> 'email', 'client_a@tests.skanecom.local', 'l''e-mail part à l''adresse de son compte');

-- ---------------------------------------------------------------------
-- 10. L'envoyer, le registre, l'export : huit factures (1 229,800) moins huit avoirs (714,230)
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is((select count(*)::int from jsonb_object_keys(public.gestion_suites(tests.id('A'))) k where k = 'facture'), 1, 'demandée par une société : elle est à remettre');
select lives_ok(format($$ select public.gestion_facture_envoyee(tests.id('A'), %L, 'walid@tests.skanecom.local') $$, (select fa || '2' from no)), 'l''e-mail est parti');
select is((select count(*)::int from jsonb_object_keys(public.gestion_suites(tests.id('A'))) k where k = 'facture'), 0, 'elle ne l''est plus');
select is(public.gestion_facture(tests.id('A'), (select fa || '2' from no)) ->> 'envoyee_a', 'walid@tests.skanecom.local', 'on lit où');
select is(tests.indice($$ select public.gestion_facture_envoyee(tests.id('A'), 'FA-1999-0001', 'x@y.tn') $$), 'facture', 'une facture qui n''existe pas');
select is(public.gestion_facture(tests.id('A'), 'FA-1999-0001'), null, 'ne se lit pas');
select is((select row(x ->> 'nombre', x ->> 'factures', x ->> 'avoirs', x ->> 'total_millimes')::text from public.gestion_factures(tests.id('A')) x),
  (select row(count(*)::text, (count(*) filter (where numero like 'FA%'))::text, (count(*) filter (where numero like 'AV%'))::text, '515570')::text from liens), 'le registre : tout, avoirs retirés');
select is(jsonb_array_length(public.gestion_factures(tests.id('A'), null, 'bâtiplus') -> 'documents'), 2, 'la recherche : une société, sa facture et son avoir');
select is((public.gestion_factures(tests.id('A'), '2020-01-01') ->> 'nombre')::int, 0, 'un autre mois : rien');
select is(jsonb_array_length(public.gestion_factures(tests.id('A'), null, null, 2, 1) -> 'documents'), 2, 'page par page');
select is(public.gestion_factures(tests.id('A')) -> 'mois', jsonb_build_array(to_char(now() at time zone 'Africa/Tunis', 'YYYY-MM')), 'les mois où il y en a');
create temp table export as select x from jsonb_array_elements(public.gestion_export_factures(tests.id('A'), current_date - 1, current_date + 1)) x;
select is((select sum((x ->> 'ttc')::bigint) || ' ' || sum((x ->> 'ht')::bigint + (x ->> 'tva')::bigint) from export), '515570 515570', 'l''export : les mêmes totaux, avoirs en moins');
select is((select x ->> 'facture' from export where x ->> 'numero' = (select av || '1' from no)), (select fa || '1' from no), 'un avoir dit sa facture');
select tests.connecte('lecture_a');
select lives_ok($$ select public.gestion_factures(tests.id('A')) $$, 'la lecture seule lit le registre');
select is(tests.indice($$ select public.gestion_export_factures(tests.id('A'), current_date, current_date) $$), 'role', 'mais n''exporte pas');
select is(tests.indice($$ select pg_temp.faire('attend') $$), 'role', 'ni n''en fait');
select tests.connecte('vendeur_a');
select is(tests.indice($$ select public.gestion_factures(tests.id('A')) $$), 'role', 'le magasin n''a pas le registre');
select tests.connecte('proprio_b');
select is(tests.indice($$ select public.gestion_facture(tests.id('A'), (select fa || '1' from no)) $$), 'role', 'une autre boutique ne lit rien');
select is(tests.indice($$ select public.gestion_facture_commande(tests.id('A'), pg_temp.n('hajer')) $$), 'role', 'ni la carte');

-- ---------------------------------------------------------------------
-- 11. Le timbre, la mention ; sans TVA ; un taux qui manque
-- ---------------------------------------------------------------------
reset role;
select is(tests.indice($$ insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'facture.timbre_millimes', '10001') $$), 'limite', 'un timbre de dix dinars au plus');
select is(tests.indice($$ insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'facture.mention', to_jsonb(repeat('a', 301))) $$), 'limite', 'une mention qui tient au bas de la page');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'facture.timbre_millimes', '1000'), (tests.id('A'), 'facture.mention', '"RIB 08 000"');
select pg_temp.commande('timbree');
select tests.connecte('proprio_a');
create temp table timbree as select pg_temp.faire('timbree') as numero;
reset role;
select is((select row(f.total_millimes, f.timbre_millimes, f.contenu ->> 'mention')::text from pg_temp.f((select numero from timbree)) f), '(193300,1000,"RIB 08 000")', 'le timbre à part, la mention figée');
delete from public.reglages where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
select pg_temp.commande('mixte');
update public.commande_lignes set tva = null where commande_id = tests.id('mixte') and variante_id = tests.id('disj');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.faire('mixte') $$), 'tva', 'un taux connu et un autre non : on ne devine pas');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('B'), 'legal.raison_sociale', '"B"'), (tests.id('B'), 'legal.adresse', '"Sfax"'), (tests.id('B'), 'legal.matricule_fiscal', '"1234567C"');
update public.commandes set statut = 'confirmee', sous_total_millimes = 99000, total_millimes = 99000 where id = tests.id('commande_ab_b');
select tests.connecte('proprio_b');
select is((public.gestion_facture_commande(tests.id('B'), pg_temp.n('commande_ab_b')) ->> 'sans_tva')::boolean, true, 'une boutique sans aucun taux : la carte le dit');
select is(public.gestion_faire_facture(tests.id('B'), pg_temp.n('commande_ab_b')) ->> 'numero', 'FA-' || pg_temp.annee() || '-0001', 'chaque boutique a ses numéros');
select is(public.gestion_faire_avoir(tests.id('B'), pg_temp.n('commande_ab_b'), null, 'Essai') ->> 'numero', 'AV-' || pg_temp.annee() || '-0001', 'et ses avoirs');
reset role;
select is((select string_agg(f.ht_millimes || '/' || f.total_millimes || ' ' || (f.contenu -> 'taux')::text, ' ' order by f.genre desc) from public.factures f where f.boutique_id = tests.id('B')),
  '99000/99000 [{"ht": 99000, "ttc": 99000, "taux": null}] 99000/99000 [{"ht": 99000, "ttc": 99000, "taux": null}]', 'sans TVA : le prix, et rien d''inventé');

-- ---------------------------------------------------------------------
-- 12. SkanFact relié : c'est lui, et jamais les deux
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'skanfact') on conflict (boutique_id, module) do update set actif = true;
insert into plateforme.skanfact_connexions (boutique_id, entreprise, nom, cle_chiffree, etat, tva_produits, tva_livraison, moment, gestes, expire_le)
  values (tests.id('A'), '00000000-0000-4000-8888-00000000e333', 'Essai', repeat('x', 60), 'connectee', '19', '19', 'livraison', '{}', now() + interval '1 year');
select pg_temp.commande('chez_skanfact', 'confirmee');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.faire('chez_skanfact') $$), 'skanfact', 'relié : la facture se fait avec SkanFact');
select is(tests.indice($$ select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('bati')) $$), 'facturee', 'celle faite ici ne part pas en plus chez SkanFact');
reset role;
select private.skanfact_mettre(tests.id('A'), tests.id('timbree'), 'facture', 'essai');
select is((select count(*)::int from public.skanfact_envois s where s.commande_id = tests.id('timbree')), 0, 'par aucun chemin');
select private.skanfact_mettre(tests.id('A'), tests.id('chez_skanfact'), 'facture', 'essai');
select is((select count(*)::int from public.skanfact_envois s where s.commande_id = tests.id('chez_skanfact')), 1, 'une commande sans facture ici part comme avant');
update plateforme.skanfact_connexions set etat = 'coupee', cle_chiffree = null where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.faire('chez_skanfact') $$), 'skanfact', 'coupé un moment : ses numéros continuent chez SkanFact');
select public.gestion_skanfact_deconnecter(tests.id('A'));
select ok(pg_temp.faire('chez_skanfact') like 'FA-%', 'débranché pour de bon : elle se fait ici');
reset role;
select is((select s.etat from public.skanfact_envois s where s.commande_id = tests.id('chez_skanfact')), 'annule', 'et l''envoi resté en file ne partira pas');
update public.skanfact_envois set etat = 'fait', fait_le = now(), commande_id = tests.id('mixte'), reponse = '{"facture": {"numero": "F-9"}}' where commande_id = tests.id('chez_skanfact');
select is(private.facture_empechee(c), 'skanfact_faite', 'faite chez SkanFact : pas une seconde fois ici') from public.commandes c where c.id = tests.id('mixte');

-- Confirmée puis facturée : « Confirmée » ne se défait qu'une fois la facture annulée.
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_appel(tests.id('A'), pg_temp.n('attend'), 'appel', 'confirmee') $$, 'confirmée au téléphone');
select ok(pg_temp.faire('attend') like 'FA-%', 'puis facturée');
select is(public.gestion_geste_defaisable(tests.id('A'), pg_temp.n('attend')) ->> 'raison', 'Sa facture est faite : annulez-la d''abord par un avoir.', 'le geste ne se défait plus');
select lives_ok($$ select public.gestion_faire_avoir(tests.id('A'), pg_temp.n('attend'), null, 'Erreur') $$, 'annulée par un avoir');
select is((public.gestion_geste_defaisable(tests.id('A'), pg_temp.n('attend')) ->> 'possible')::boolean, true, 'il se défait de nouveau');
select is((public.gestion_facture(tests.id('A'), (select fa || '1' from no)) ->> 'vitrine_ouverte')::boolean, true, 'la vitrine est ouverte : son lien s''ouvre');
reset role;

-- ---------------------------------------------------------------------
-- 13. La relecture du 24/12 : l'argent d'un échange n'a pas deux avoirs, et SkanFact branché, débranché, rebranché
-- ---------------------------------------------------------------------
delete from public.reglages where boutique_id = tests.id('A') and cle = 'facture.timbre_millimes';
-- Une vente de 50 au magasin (« <nom> »), échangée contre une pièce à 70 : 20 encaissés (« <nom>_e »).
create function pg_temp.vente_echangee(p_nom text) returns void language plpgsql as $$
declare v_l uuid := gen_random_uuid(); v_r jsonb;
begin
  insert into public.commandes (id, boutique_id, origine, canal, saisie_par, contact_nom, contact_telephone, mode_livraison, sur_place, sous_total_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), 'manuelle', 'magasin', tests.id('proprio_a'), 'Karim Sassi', '+21600000000', 'retrait', true, 50000, 50000);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (v_l, tests.id('A'), tests.id(p_nom), tests.id('disj'), 'Disjoncteur', 50000, 1, 50000);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
  update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom);
  perform tests.connecte('proprio_a');
  v_r := public.gestion_echanger(tests.id('A'), pg_temp.n(p_nom), gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', v_l, 'quantite', 1, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('disj2'), 'quantite', 1)), 'taille', null, '{"mode": "place"}', '{}', false, 20000, 0);
  execute 'reset role';
  insert into tests.ids (nom, id) select p_nom || '_e', c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = v_r ->> 'numero';
end; $$;
-- De l'argent rendu sur l'échange ; chacun à son heure.
create function pg_temp.rendu(p_nom text, p_echange text, p_montant bigint, p_minute integer) returns uuid language sql security definer as $$
  insert into public.commande_remboursements (id, boutique_id, commande_id, montant_millimes, mode, created_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id(p_echange), p_montant, 'especes', now() + make_interval(mins => p_minute)) returning id $$;
-- Les avoirs à faire pour un remboursement : « 10000 sur <commande> ».
create function pg_temp.dus(p_rendu text) returns text language sql stable security definer as $$
  select string_agg(a.montant || ' sur ' || i.nom, ', ' order by i.nom) from private.avoirs_a_faire(tests.id('A')) a join tests.ids i on i.id = a.commande_id where a.remboursement_id = tests.id(p_rendu) $$;

-- Seule la vente d'origine est facturée : les 10 rendus sont pris sur les 20 de l'échange, sa facture à elle reste juste.
select pg_temp.vente_echangee('e1');
select tests.connecte('proprio_a');
select ok(pg_temp.faire('e1') like 'FA-%', 'une vente facturée, puis échangée ; l''échange, pas encore');
reset role;
select pg_temp.rendu('r1', 'e1_e', 10000, 1);
select is(pg_temp.dus('r1'), null, 'dix rendus sur l''échange : la facture d''origine n''a rien à corriger');
select tests.connecte('proprio_a');
select ok(pg_temp.faire('e1_e') like 'FA-%', 'l''échange se facture après');
reset role;
select is(pg_temp.dus('r1'), '10000 sur e1_e', 'son avoir se propose, sur sa facture');
select tests.connecte('proprio_a');
select ok(pg_temp.avoir('e1_e', tests.id('r1')) like 'AV-%', 'il se fait');
reset role;
select is(pg_temp.dus('r1'), null, 'une fois');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.avoir('e1', tests.id('r1')) $$), 'change', 'pas une seconde fois, sur l''autre facture');
reset role;

-- Deux fois quinze rendus : vingt sur l'échange, dix sur l'origine, jamais plus que l'argent rendu.
select pg_temp.vente_echangee('e2');
select tests.connecte('proprio_a');
select pg_temp.faire('e2'); select pg_temp.faire('e2_e');
reset role;
select pg_temp.rendu('r2', 'e2_e', 15000, 2), pg_temp.rendu('r3', 'e2_e', 15000, 3);
select is(pg_temp.dus('r2') || ' ; ' || pg_temp.dus('r3'), '15000 sur e2_e ; 10000 sur e2, 5000 sur e2_e', 'le premier sur l''échange, le second à cheval');
select tests.connecte('proprio_a');
select pg_temp.avoir('e2_e', tests.id('r3')); select pg_temp.avoir('e2_e', tests.id('r2')); select pg_temp.avoir('e2', tests.id('r3'));
reset role;
select is((select sum(f.total_millimes)::int from public.factures f where f.remboursement_id in (tests.id('r2'), tests.id('r3'))), 30000, 'trente rendus, trente d''avoirs, dans n''importe quel ordre');
select is(coalesce(pg_temp.dus('r2'), pg_temp.dus('r3')), null, 'plus rien à faire');

-- La facture de l'échange, annulée pour un nom faux après un avoir : l'origine n'est toujours pas concernée.
select pg_temp.vente_echangee('e3');
select tests.connecte('proprio_a');
select pg_temp.faire('e3'); select pg_temp.faire('e3_e');
reset role;
select pg_temp.rendu('r4', 'e3_e', 15000, 4);
select tests.connecte('proprio_a');
select pg_temp.avoir('e3_e', tests.id('r4')); select pg_temp.avoir('e3_e', null, 'Erreur de nom');
reset role;
select is(pg_temp.dus('r4'), null, 'annulée : l''avoir ne passe pas sur la facture d''origine');
select tests.connecte('proprio_a');
select pg_temp.faire('e3_e');
reset role;
select is(pg_temp.dus('r4'), '15000 sur e3_e', 'refaite en entier : l''argent rendu s''en retire');
select tests.connecte('proprio_a');
select pg_temp.avoir('e3_e', tests.id('r4'));
reset role;
select is((select sum(case f.genre when 'avoir' then -f.total_millimes else f.total_millimes end)::int from public.factures f where f.commande_id = tests.id('e3_e')), 5000, 'factures moins avoirs : vingt payés, quinze rendus');

-- Tout rapporté avant d'avoir facturé la vente d'origine : il n'y a plus rien à y facturer.
select pg_temp.vente_echangee('e4');
select pg_temp.rendu('r5', 'e4_e', 70000, 5);
select is((select string_agg(private.facture_empechee(c), ' ' order by c.created_at, c.numero) from public.commandes c where c.id in (tests.id('e4'), tests.id('e4_e'))), 'rembourse rembourse', 'la pièce de l''échange rapportée : ni l''un ni l''autre ne se facture');

-- SkanFact relié après coup : l'échange facturé là-bas, la vente d'origine ici.
select pg_temp.vente_echangee('e5'); select pg_temp.vente_echangee('e6');
select tests.connecte('proprio_a');
select pg_temp.faire('e5'); select pg_temp.faire('e6');
reset role;
insert into plateforme.skanfact_connexions (boutique_id, entreprise, nom, cle_chiffree, etat, tva_produits, tva_livraison, moment, gestes, expire_le)
  values (tests.id('A'), '00000000-0000-4000-8888-00000000e333', 'Essai', repeat('x', 60), 'connectee', '19', '19', 'livraison', '{}', now() + interval '1 year');
select private.skanfact_mettre(tests.id('A'), tests.id('e5_e'), 'facture', 'e5'), private.skanfact_mettre(tests.id('A'), tests.id('e6_e'), 'facture', 'e6');
update public.skanfact_envois set etat = 'fait', fait_le = now(), corps = '{}', reponse = '{"facture": {"numero": "F-20"}}' where commande_id in (tests.id('e5_e'), tests.id('e6_e')) and genre = 'facture';
select pg_temp.rendu('r6', 'e5_e', 10000, 6), pg_temp.rendu('r7', 'e6_e', 70000, 7);
select private.skanfact_avoir_client(c, tests.id('r6'), 10000, 'Retour') from public.commandes c where c.id = tests.id('e5_e');
select private.skanfact_avoir_client(c, tests.id('r7'), 70000, 'Retour') from public.commandes c where c.id = tests.id('e6_e');
select is((select string_agg(coalesce(s.montant_millimes, r.montant_millimes)::text, ' ' order by r.created_at) from public.skanfact_envois s join public.commande_remboursements r on r.id = s.remboursement_id where s.remboursement_id in (tests.id('r6'), tests.id('r7'))),
  '10000 20000', 'chez SkanFact : la part de l''échange, pas plus que sa facture');
select is(coalesce(pg_temp.dus('r6'), 'rien') || ' ; ' || pg_temp.dus('r7'), 'rien ; 50000 sur e6', 'ici : la part de la vente d''origine');

-- Débranché, facturé ici, rebranché ; refusée à la porte, puis le refus se défait : elle ne repart pas chez SkanFact.
select pg_temp.commande('allers', 'confirmee');
select private.skanfact_mettre(tests.id('A'), tests.id('allers'), 'facture', 'allers'), private.skanfact_mettre(tests.id('A'), tests.id('allers'), 'paiement', 'avoir');
create temp table connexion as select * from plateforme.skanfact_connexions where boutique_id = tests.id('A');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select ok(pg_temp.faire('allers') like 'FA-%', 'SkanFact débranché : elle se fait ici');
reset role;
select is((select string_agg(s.genre || ' ' || s.etat, ', ') from public.skanfact_envois s where s.commande_id = tests.id('allers')), 'facture annule', 'ce qui attendait dans la file en sort, paiement compris');
insert into plateforme.skanfact_connexions select * from connexion;
update public.commandes set statut = 'expediee' where id = tests.id('allers');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_refuser(tests.id('A'), pg_temp.n('allers'), 'expediee', 'client', null) $$, 'rebranché ; elle est refusée');
select lives_ok($$ select public.gestion_defaire_geste(tests.id('A'), pg_temp.n('allers'), 'refusee') $$, 'par erreur : le refus se défait');
reset role;
select is((select s.etat from public.skanfact_envois s where s.commande_id = tests.id('allers') and s.genre = 'facture'), 'annule', 'facturée ici, elle ne revient pas dans la file');
update public.skanfact_envois set etat = 'a_envoyer', prochain_essai = now() where commande_id = tests.id('allers') and genre = 'facture';
select is(jsonb_array_length(public.skanfact_file(tests.id('A'), pg_temp.n('allers')) -> 'envois'), 0, 'et la file ne la donnerait pas');
update public.skanfact_envois set etat = 'annule' where commande_id = tests.id('allers');

-- Annulée ici, puis faite chez SkanFact : le client lit la bonne.
select pg_temp.commande('la_bas', 'livree', '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": null}');
delete from public.skanfact_envois where commande_id = tests.id('la_bas');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select pg_temp.faire('la_bas');
select lives_ok($$ select public.gestion_facture_remise(tests.id('A'), pg_temp.n('la_bas'), true) $$, 'remise au client');
select pg_temp.avoir('la_bas', null, 'Matricule faux'); select pg_temp.faire('la_bas');
reset role;
select is((select c.facture_remise_le from public.commandes c where c.id = tests.id('la_bas')), null, 'refaite : le client a encore la première, elle est de nouveau à remettre');
select ok(private.facture_a_remettre(c), 'le rappel le dit') from public.commandes c where c.id = tests.id('la_bas');
select tests.connecte('proprio_a');
select pg_temp.avoir('la_bas', null, 'Faite chez SkanFact');
reset role;
insert into plateforme.skanfact_connexions select * from connexion;
select private.skanfact_mettre(tests.id('A'), tests.id('la_bas'), 'facture', 'la_bas');
update public.skanfact_envois set etat = 'fait', fait_le = now(), corps = '{}', reponse = '{"facture": {"numero": "F-12"}}' where commande_id = tests.id('la_bas');
select is((select row(x ->> 'numero', x ->> 'societe', jsonb_array_length(x -> 'documents'))::text from public.commandes c, private.facture_pour_acheteur(c) x where c.id = tests.id('la_bas')), '(F-12,"Bâtiplus SARL",4)', 'il lit le numéro de SkanFact, et garde ses documents');

-- Partie vers SkanFact sans réponse, puis débranché : y est-elle ? On demande de regarder, puis elle se fait.
select pg_temp.commande('en_route', 'confirmee');
select private.skanfact_mettre(tests.id('A'), tests.id('en_route'), 'facture', 'en_route');
update public.skanfact_envois set corps = '{"essai": 1}', essais = 3 where commande_id = tests.id('en_route');
select is(private.facture_empechee(c), 'skanfact_faite', 'relié : elle est en train de partir') from public.commandes c where c.id = tests.id('en_route');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.faire('en_route') $$), 'skanfact_en_route', 'débranché : elle y est peut-être déjà');
select is(pg_temp.carte('en_route') ->> 'empechee', 'skanfact_en_route', 'la carte le dit');
select ok(public.gestion_faire_facture(tests.id('A'), pg_temp.n('en_route'), null, null, true) ->> 'numero' like 'FA-%', 'vérifiée, elle se fait ici');
select pg_temp.avoir('en_route', null, 'Essai');
reset role;
select ok(not private.deja_facturee(tests.id('A'), tests.id('en_route')), 'annulée, la commande se corrige de nouveau');

-- « Livrée » dit la date sur la facture : ce geste ne se défait qu'une fois la facture annulée ; faite avant, si.
select pg_temp.commande('trop_vite', 'expediee'), pg_temp.commande('avant', 'expediee');
select tests.connecte('proprio_a');
select pg_temp.faire('avant');
reset role;
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id in (tests.id('trop_vite'), tests.id('avant'));
select tests.connecte('proprio_a');
select pg_temp.faire('trop_vite');
select is(public.gestion_geste_defaisable(tests.id('A'), pg_temp.n('trop_vite')) ->> 'raison', 'Sa facture est faite : annulez-la d''abord par un avoir.', 'facturée « livrée le… » : le geste ne se défait plus');
select is((public.gestion_geste_defaisable(tests.id('A'), pg_temp.n('avant')) ->> 'possible')::boolean, true, 'facturée avant de partir : il se défait');
reset role;

-- Un prix à la pièce qui ne tombe pas rond : quantité × prix − remise fait la ligne.
select pg_temp.commande('ronde', 'recue');
delete from public.commande_lignes where commande_id = tests.id('ronde');
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes, remise_lot_millimes) values (tests.id('A'), tests.id('ronde'), tests.id('disj'), 'Disjoncteur', 68333, 3, 160000, 45000);
update public.commandes set sous_total_millimes = 160000, remise_millimes = 0, frais_livraison_millimes = 0, total_millimes = 160000, statut = 'confirmee' where id = tests.id('ronde');
select is((select l.quantite * l.prix_millimes - l.remise_millimes || ' ' || l.ttc from public.commandes c, private.lignes_de_facture(c) l where c.id = tests.id('ronde') and l.genre = 'article'), '160000 160000', 'la ligne tombe juste');

-- ---------------------------------------------------------------------
-- 14. Chaque avoir au taux de ce qui revient, et le même taux dans la TVA du mois
-- ---------------------------------------------------------------------
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values (tests.nouvel_id('p_amp'), tests.id('A'), 'ampoule', 'Ampoule', true, 7);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('amp'), tests.id('A'), tests.id('p_amp'), 'AMP', '{}', 12500, 100), (tests.nouvel_id('disj3'), tests.id('A'), tests.id('p_disj'), 'DISJ-3', '{"couleur": "Bleu"}', 50000, 100);
-- « [["amp", 2], ["disj", 1]] » au prix du catalogue, livrée et payée ; ses lignes : « <nom>_amp ».
create function pg_temp.vendre(p_nom text, p_articles jsonb, p_remise bigint default 0) returns void language plpgsql security definer as $$
declare s bigint; begin
  select sum(v.prix_millimes * (a ->> 1)::int) into s from jsonb_array_elements(p_articles) a join public.variantes v on v.id = tests.id(a ->> 0);
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, livraison_code_postal, sous_total_millimes, remise_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Hajer Ben Salah', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', '1000', s, p_remise, s - p_remise);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  select tests.nouvel_id(p_nom || '_' || (a ->> 0)), tests.id('A'), tests.id(p_nom), v.id, a ->> 0, v.prix_millimes, (a ->> 1)::int, v.prix_millimes * (a ->> 1)::int from jsonb_array_elements(p_articles) a join public.variantes v on v.id = tests.id(a ->> 0);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom); update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom);
end; $$;
-- Une pièce contre une autre ; l'échange s'appelle « <nom>_e », sa ligne « <nom>_e_l ».
create function pg_temp.troquer(p_nom text, p_ligne text, p_contre text, p_encaisse bigint, p_rend bigint, p_remise jsonb default '{"mode": "place"}') returns void language plpgsql as $$
declare r jsonb; begin
  perform tests.connecte('proprio_a');
  r := public.gestion_echanger(tests.id('A'), pg_temp.n(p_nom), gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_ligne), 'quantite', 1, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), 'taille', null, p_remise, '{"mode": "especes"}', false, p_encaisse, p_rend);
  execute 'reset role';
  insert into tests.ids (nom, id) select p_nom || '_e', c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = r ->> 'numero';
  insert into tests.ids (nom, id) select p_nom || '_e_l', l.id from public.commande_lignes l where l.commande_id = tests.id(p_nom || '_e');
end; $$;
-- L'argent rendu en dernier sur cette commande ; et ce que la TVA du mois en dit : « 19 : 42017/50000 ».
create function pg_temp.rendu_dernier(p_nom text) returns uuid language sql stable security definer as $$ select id from public.commande_remboursements where commande_id = tests.id(p_nom) and montant_millimes > 0 order by created_at desc, id desc limit 1 $$;
create function pg_temp.rendu_du_mois(p_nom text) returns text language sql stable security definer as $$
  select string_agg(coalesce(x.taux::text, 'sans') || ' : ' || coalesce(x.ht::text, '?') || '/' || x.ttc, ' ; ' order by x.taux desc nulls last) from private.tva_retours(tests.id('A'), array[tests.id(p_nom)]) x $$;

-- Deux ampoules (7 %) à 12,500 et un disjoncteur (19 %) à 50, code de 5 : 23,333 et 46,667. Les ampoules reviennent, 23,400 rendus :
-- 23,333 à 7 % (tout ce qu'il y en avait), et les 67 millimes de trop à 19 %.
select pg_temp.vendre('t1', '[["amp", 2], ["disj", 1]]', 5000);
select tests.connecte('proprio_a'); select pg_temp.faire('t1'); select pg_temp.rendre('t1', 't1_amp', 2, 23400);
create temp table av14 as select 't1'::text as qui, pg_temp.avoir('t1', pg_temp.rendu_dernier('t1')) as numero; reset role; grant all on av14 to authenticated;
select is(pg_temp.taux((select numero from av14 where qui = 't1')), '19 : 56/67 ; 7 : 21807/23333', 'rendu un peu plus que les pièces : leur taux d''abord, l''excédent seul ailleurs');
select is(pg_temp.rendu_du_mois('t1'), '19 : 56/67 ; 7 : 21807/23333', 'la TVA du mois dit pareil');

-- Un disjoncteur à 70 (19 %) et un câble à 107 (7 %) ; le disjoncteur contre un à 50 : 20 rendus, à 19 %. 20 000 / 1,19 = 16 806,7.
select pg_temp.vendre('t2', '[["disj2", 1], ["cable", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('t2'); reset role;
select pg_temp.troquer('t2', 't2_disj2', 'disj', 0, 20000);
select tests.connecte('proprio_a'); insert into av14 select 't2', pg_temp.avoir('t2', pg_temp.rendu_dernier('t2')); reset role;
select is(pg_temp.taux((select numero from av14 where qui = 't2')), '19 : 16807/20000', 'l''écart d''un échange : au taux de la pièce échangée, pas du câble resté chez le client');
select is(pg_temp.rendu_du_mois('t2'), '19 : 16807/20000', 'la TVA du mois aussi');

-- Un disjoncteur à 50 et un câble ; le disjoncteur contre un à 70 (20 payés, facturés), puis rapporté : 70 rendus, dont 50 sur la vente d'origine.
select pg_temp.vendre('t3', '[["disj", 1], ["cable", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('t3'); reset role;
select pg_temp.troquer('t3', 't3_disj', 'disj2', 20000, 0);
select tests.connecte('proprio_a'); select pg_temp.faire('t3_e'); select pg_temp.rendre('t3_e', 't3_e_l', 1, 70000);
insert into av14 select 't3', pg_temp.avoir('t3', pg_temp.rendu_dernier('t3_e')); reset role;
select is(pg_temp.taux((select numero from av14 where qui = 't3')), '19 : 42017/50000', 'la part qui remonte à la vente d''origine : au taux de la pièce partie dans l''échange');

-- Un seul taux : échangé sans écart, puis rapporté. La vente s'annule, dans les factures comme dans la TVA du mois.
select pg_temp.vendre('t4', '[["disj", 1]]');
select pg_temp.troquer('t4', 't4_disj', 'disj3', 0, 0);
select tests.connecte('proprio_a'); select pg_temp.rendre('t4_e', 't4_e_l', 1, 50000); reset role;
select is(pg_temp.rendu_du_mois('t4_e'), '19 : 42017/50000', 'échangé sans écart, puis rapporté : la TVA du mois garde son taux');
-- Un disjoncteur (19 %) contre un câble (7 %, 57 payés), puis rapporté : 57 à 7 %, 50 à 19 %. 57 000 / 1,07 = 53 271,03.
select pg_temp.vendre('t5', '[["disj", 1]]');
select pg_temp.troquer('t5', 't5_disj', 'cable', 57000, 0);
select tests.connecte('proprio_a'); select pg_temp.rendre('t5_e', 't5_e_l', 1, 107000); reset role;
select is(pg_temp.rendu_du_mois('t5_e'), '19 : 42017/50000 ; 7 : 53271/57000', 'chaque part au taux de sa vente');
-- Trois ampoules à 12,500, 3 de remise : la ligne fait 34,500 ; deux en valent 23, la troisième 11,500. Toutes rendues, il ne reste rien.
select pg_temp.vendre('t8', '[["amp", 3]]', 3000);
select tests.connecte('proprio_a');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.n('t8')) #>> '{lignes,0,valeur_millimes}', '34500', 'le formulaire de retour lit la valeur de toute la ligne');
select pg_temp.rendre('t8', 't8_amp', 2, 20000), pg_temp.rendre('t8', 't8_amp', 1, 14500); reset role;
select is((select sum(x.ttc)::int || ' ' || sum(x.ht)::int from private.tva_retours(tests.id('A'), array[tests.id('t8')]) x), (select sum(v.ttc)::int || ' ' || sum(v.ht)::int from private.tva_ventes(tests.id('A'), array[tests.id('t8')]) v), 'une retenue, puis le reste : une fois tout rendu, la TVA du mois retombe à zéro');
-- Un partage qui déborde : la place d'un taux, puis les autres, puis rien.
select is(private.repartit(100, '{"7": 1}', '{"7": 30, "19": 50}'), '{"": 20, "7": 30, "19": 50}'::jsonb, 'ce qui dépasse tout ce qui a été vendu reste sans taux');
select is(private.repartit(10, null, '{"7": 1, "13": 1, "19": 1}'), '{"": 7, "7": 1, "13": 1, "19": 1}'::jsonb, 'sans poids : au prorata de la place');

-- L'échange part avec le livreur, qui rendra 20 : rien n'est encore rendu, l'avoir ne se propose pas.
select pg_temp.vendre('t6', '[["disj2", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('t6'); reset role;
select pg_temp.troquer('t6', 't6_disj2', 'disj', 0, 20000, '{"mode": "envoi", "piece": "livreur"}');
select tests.connecte('proprio_a');
select is(jsonb_array_length(pg_temp.carte('t6') -> 'a_faire'), 0, 'l''échange n''est pas livré : aucun avoir à faire');
select is(tests.indice($$ select pg_temp.avoir('t6', pg_temp.rendu_dernier('t6')) $$), 'change', 'ni par la porte de derrière');
reset role;
update public.commandes set statut = 'expediee' where id = tests.id('t6_e'); update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('t6_e');
select tests.connecte('proprio_a');
select is(pg_temp.carte('t6') #>> '{a_faire,0,montant_millimes}', '20000', 'livré : l''avoir de l''écart se propose');
select ok(pg_temp.avoir('t6', pg_temp.rendu_dernier('t6')) like 'AV-%', 'il se fait');
select throws_like($$ select public.gestion_defaire_geste(tests.id('A'), pg_temp.n('t6_e'), 'livree') $$, '%avoir%', 'ensuite, « Livrée » ne se défait plus : l''échange ne pourrait plus s''effacer');
reset role;
-- Refusé à la porte : tout se défait, la facture reste entière.
select pg_temp.vendre('t7', '[["disj2", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('t7'); reset role;
select pg_temp.troquer('t7', 't7_disj2', 'disj', 0, 20000, '{"mode": "envoi", "piece": "livreur"}');
update public.commandes set statut = 'expediee' where id = tests.id('t7_e'); update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('t7_e');
select is((select c.rembourse_millimes from public.commandes c where c.id = tests.id('t7')), 0::bigint, 'refusé : le client garde sa pièce, rien n''est rendu');
select tests.connecte('proprio_a');
select is(jsonb_array_length(pg_temp.carte('t7') -> 'a_faire'), 0, 'et la facture n''a rien à corriger');
reset role;

-- ---------------------------------------------------------------------
-- 15. Facturée ici, puis SkanFact
-- ---------------------------------------------------------------------
select pg_temp.commande('soldee'), pg_temp.commande('encours'), pg_temp.commande('en_partie');
select tests.connecte('proprio_a');
select pg_temp.faire('soldee'); select pg_temp.rendre('soldee', 'soldee_disj', 2, 193300); select pg_temp.avoir('soldee', pg_temp.rendu_dernier('soldee'));
select pg_temp.faire('encours');
select pg_temp.rendre('en_partie', 'en_partie_disj', 1, 45000);
reset role;
insert into plateforme.skanfact_connexions select * from connexion;
select tests.connecte('proprio_a');
-- (une seule reste à facturer : « en_partie » ; les autres sont facturées ici, toutes rendues, ou des échanges sans écart)
select is(public.gestion_skanfact(tests.id('A')) #>> '{compteurs,avant}', '1', 'SkanFact ne compte ni celles facturées ici, ni celles toutes rendues, ni un échange sans écart');
select is(tests.indice($$ select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('soldee')) $$), 'rembourse', 'facturée ici, toute rendue : elle ne se facture pas là-bas');
select lives_ok($$ select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('en_partie')) $$, 'rendue en partie : elle s''y facture');
reset role;
select is((select string_agg(s.genre || coalesce(' ' || r.montant_millimes, ''), ', ' order by s.genre) from public.skanfact_envois s left join public.commande_remboursements r on r.id = s.remboursement_id
  where s.commande_id = tests.id('en_partie') and s.genre in ('facture', 'retour')), 'facture, retour 45000', 'et les 45 déjà rendus partent avec elle, en avoir');
-- En file, faite ici, annulée ici : SkanFact rebranché la fait à la livraison.
update plateforme.skanfact_connexions set moment = 'confirmation' where boutique_id = tests.id('A');
select pg_temp.commande('revient', 'confirmee');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select tests.connecte('proprio_a'); select pg_temp.faire('revient'); select pg_temp.avoir('revient', null, 'Erreur de nom'); reset role;
insert into plateforme.skanfact_connexions select * from connexion;
update public.commandes set statut = 'expediee' where id = tests.id('revient');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('revient');
select is((select s.etat from public.skanfact_envois s where s.commande_id = tests.id('revient') and s.genre = 'facture'), 'a_envoyer', 'livrée, sa facture part chez SkanFact');
-- L'avoir déjà porté chez SkanFact par la vente d'origine ne se refait pas ici.
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select pg_temp.vente_echangee('e7');
insert into plateforme.skanfact_connexions select * from connexion;
select private.skanfact_mettre(tests.id('A'), tests.id('e7'), 'facture', 'e7');
update public.skanfact_envois set etat = 'fait', fait_le = now(), corps = '{}', reponse = '{"facture": {"numero": "F-30"}}' where commande_id = tests.id('e7');
select pg_temp.rendu('r8', 'e7_e', 15000, 8);
select private.skanfact_avoir_client(c, tests.id('r8'), 15000, 'Retour') from public.commandes c where c.id = tests.id('e7_e');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select tests.connecte('proprio_a'); select pg_temp.faire('e7_e'); reset role;
select is(pg_temp.dus('r8'), null, 'les quinze rendus ont leur avoir chez SkanFact : pas un second ici');

-- ---------------------------------------------------------------------
-- 16. À qui, à quelle adresse ; un onglet resté ouvert ; l'envoi
-- ---------------------------------------------------------------------
select pg_temp.commande('sans_adresse'), pg_temp.commande('cadeau'), pg_temp.commande('longue', 'livree', '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": null}');
update public.commandes set livraison_nom = 'Sonia Trabelsi', livraison_ligne1 = '14 rue des Jasmins' where id = tests.id('cadeau');
update public.commandes set livraison_ligne1 = rpad('Résidence', 190, 'e'), livraison_ligne2 = rpad('Bâtiment', 190, 't') where id = tests.id('longue');
create function pg_temp.au_nom_de(p_nom text) returns jsonb language sql volatile security definer as $$ select f.contenu -> 'client' from public.factures f where f.commande_id = tests.id(p_nom) and f.genre = 'facture' and f.annulee_par is null $$;
select tests.connecte('proprio_a');
select pg_temp.faire('sans_adresse', null, ''), pg_temp.faire('cadeau'), pg_temp.faire('longue');
select is(pg_temp.au_nom_de('sans_adresse') - 'telephone', '{"societe": false, "nom": "Hajer Ben Salah", "matricule_fiscal": null, "adresse": null}'::jsonb, 'l''adresse vidée : la facture n''en porte pas');
select is(pg_temp.carte('cadeau') #>> '{client,adresse}', null, 'livrée à quelqu''un d''autre : son adresse ne se propose pas');
select is(pg_temp.au_nom_de('cadeau') #>> '{nom}', 'Hajer Ben Salah', 'elle est au nom de qui commande');
select ok(char_length(pg_temp.au_nom_de('longue') ->> 'adresse') > 380, 'l''adresse longue d''une livraison passe entière');
-- La société que la boutique connaît : sa dernière facture, sa fiche, son compte pro.
reset role;
select pg_temp.commande('connue');
select tests.connecte('proprio_a');
select is(pg_temp.carte('connue') #>> '{societe_connue,raison_sociale}', 'Bâtiplus SARL', 'elle a déjà demandé une facture de société : la carte le dit');
select is(pg_temp.carte('longue') -> 'societe_connue', 'null'::jsonb, 'une commande qui porte sa société n''en propose pas d''autre');
reset role;
update public.clients set raison_sociale = 'Fiche SARL', matricule_fiscal = '1234567' where id = tests.id('fiche_client_a');
select tests.connecte('proprio_a');
select is(pg_temp.carte('connue') -> 'societe_connue', '{"raison_sociale": "Fiche SARL", "matricule_fiscal": null, "adresse": null}'::jsonb, 'sa fiche d''abord ; un matricule incomplet ne compte pas');
select is(tests.indice($$ select public.gestion_faire_facture(tests.id('A'), pg_temp.n('connue'), null, null, false, true) $$), 'facturation', 'à son nom : il faut le matricule');
reset role;
update public.clients set matricule_fiscal = '7654321C/A/M/000' where id = tests.id('fiche_client_a');
select tests.connecte('vendeur_a');
select lives_ok($$ select public.gestion_faire_facture(tests.id('A'), pg_temp.n('connue'), null, null, false, true) $$, 'le vendeur la fait à son nom');
select is(pg_temp.au_nom_de('connue'),
  '{"societe": true, "nom": "Fiche SARL", "matricule_fiscal": "7654321C/A/M/000", "adresse": "1 rue de Rome, 1000 Tunis", "telephone": "+21620000001"}'::jsonb, 'faite au nom de la société, avec son matricule');
reset role;
select is((select c.facturation ->> 'raison_sociale' from public.commandes c where c.id = tests.id('connue')), 'Fiche SARL', 'la commande le garde : l''export de la TVA dit la même');
select ok(private.facture_a_remettre(c), 'elle est à remettre') from public.commandes c where c.id = tests.id('connue');
select pg_temp.commande('tapee'), pg_temp.commande('videe');
select tests.connecte('vendeur_a');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('tapee'), null, ' 12 rue du Lac,  Tunis ', false, true), public.gestion_faire_facture(tests.id('A'), pg_temp.n('videe'), null, '', false, true);
select is(array[pg_temp.au_nom_de('tapee') ->> 'nom', pg_temp.au_nom_de('tapee') ->> 'adresse'], array['Fiche SARL', '12 rue du Lac, Tunis'], 'sa société n''a pas d''adresse : celle qu''on écrit');
select is(pg_temp.au_nom_de('videe') -> 'adresse', 'null'::jsonb, '… ou aucune, si on la vide');
reset role;
-- Un onglet resté ouvert : la facture qu'il montre n'est plus la bonne.
create temp table vues as select pg_temp.n('connue') as commande, private.facture_en_cours(tests.id('A'), tests.id('connue')) as premiere; grant select on vues to authenticated;
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.avoir('connue', null, 'x') $$), 'motif', 'un motif d''un signe : une phrase, pas une erreur technique');
select pg_temp.avoir('connue', null, 'Erreur de nom'); select pg_temp.faire('connue');
select is(tests.indice($$ select public.gestion_faire_avoir(tests.id('A'), v.commande, null, 'Erreur de nom', v.premiere) from vues v $$), 'change', 'annuler la première une seconde fois n''annule pas la bonne');
-- L'envoi : une vraie adresse, et le journal dit à qui, sans l'écrire en entier.
select is(tests.indice($$ select public.gestion_facture_envoyee(tests.id('A'), v.premiere, null) from vues v $$), 'email', 'envoyée à personne : refusé');
select lives_ok($$ select public.gestion_facture_envoyee(tests.id('A'), v.premiere, ' hajer@exemple.tn ') from vues v $$, 'l''ancienne, annulée, se renvoie');
select is(pg_temp.carte('connue') -> 'email', null, 'la carte ne donne pas l''e-mail du client');
reset role;
select ok(private.facture_a_remettre(c), 'mais la bonne reste à remettre') from public.commandes c where c.id = tests.id('connue');
select is((select j.apres ->> 'a' from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'facture.envoyee' and j.cible = (select premiere from vues)), 'h•••@exemple.tn', 'le journal dit à qui');

-- ---------------------------------------------------------------------
-- 17. La seconde relecture du 24/12 : ce qu'on propose de rendre, la livraison d'un échange, un mois passé
-- ---------------------------------------------------------------------
create function pg_temp.propose(p_nom text) returns text language sql stable as $$
  select string_agg(l.x ->> 'valeur_millimes', ' ') from jsonb_array_elements(public.gestion_retours_commande(tests.id('A'), pg_temp.n(p_nom)) -> 'lignes') l(x) $$;
create function pg_temp.dans_son_compte(p_nom text) returns jsonb language sql stable security definer as $$
  select private.compte_de_commande(c) -> 'valeurs' from public.commandes c where c.id = tests.id(p_nom) $$;
create function pg_temp.parts(p_nom text) returns text language sql stable security definer as $$
  select string_agg(x.part || '+' || x.report, ' ' order by x.le) from private.parts_rendues(tests.id('A'), tests.id(p_nom)) x $$;

-- Une pièce à 50 contre une à 70, 20 encaissés : rapportée, elle vaut 70 pour le client, pas l'écart. Sans écart, 50.
select pg_temp.vendre('u1', '[["disj", 1]]'); select pg_temp.troquer('u1', 'u1_disj', 'disj2', 20000, 0);
select pg_temp.vendre('u6', '[["amp", 2], ["disj", 1]]', 5000);
select pg_temp.vendre('u2', '[["disj", 1]]'); select pg_temp.troquer('u2', 'u2_disj', 'disj3', 0, 0);
select tests.connecte('proprio_a');
select is(pg_temp.propose('u1_e') || ' / ' || pg_temp.propose('u2_e'), '70000 / 50000', 'une pièce reçue en échange se rend à son prix entier : l''écart et l''ancienne pièce');
reset role;
select is((select string_agg(x.valeur::text, ' ' order by l.created_at, l.id) || ' ' || sum(x.valeur) from public.commandes c cross join lateral private.valeurs_des_lignes(c) x join public.commande_lignes l on l.id = x.ligne_id where c.id = tests.id('t2')),
  (select string_agg(l.total_ligne_millimes::text, ' ' order by l.created_at, l.id) || ' 177000' from public.commande_lignes l where l.commande_id = tests.id('t2')), 'une vente ordinaire : la valeur de chaque ligne');
-- Deux ampoules à 23,333 en tout : échangées une par une, elles valent 11,666 puis 11,667, comme rendues.
select is((select string_agg((private.chiffre_echange(c, jsonb_build_array(jsonb_build_object('ligne_id', tests.id('u6_amp'), 'quantite', q)), jsonb_build_array(jsonb_build_object('variante_id', tests.id('disj'), 'quantite', 1)), false, false, false, true)) ->> 'credit_millimes', ' ' order by q)
  from public.commandes c, generate_series(1, 2) q where c.id = tests.id('u6')), '11666 23333', 'l''échange compte les pièces comme le retour, au même millime');
-- Le SAV propose la même part : deux ampoules à 23,333 en tout, pas deux fois 11,667.
insert into public.sav_demandes (id, rang, numero, boutique_id, client_id, commande_id, ligne_id, produit_nom, description, quantite) values
  (tests.nouvel_id('sav_u'), 333, 'SAV-00333', tests.id('A'), tests.id('fiche_client_a'), tests.id('t1'), tests.id('t1_amp'), 'Ampoule', 'Elles ne s''allument plus', 2);
create temp table sav_u as select numero from public.sav_demandes where id = tests.id('sav_u'); grant select on sav_u to authenticated;
select tests.connecte('proprio_a');
select is((select row(r ->> 'quantite', r ->> 'valeur_millimes')::text from (select public.gestion_sav(tests.id('A'), (select numero from sav_u)) -> 'retour' as r) x), '(2,23333)', 'le SAV lit la valeur de toute la ligne, comme la commande');
reset role;
-- Réglé avec un avoir de 60 : le client a bien payé ses deux disjoncteurs 100, et non 40.
insert into public.codes_promo (id, boutique_id, code, type, valeur, avoir) values (tests.nouvel_id('avoir_u'), tests.id('A'), 'AVOIR-U333', 'montant', 60000, true);
select pg_temp.vendre('u3', '[["disj", 2]]');
update public.commandes set code_promo_id = tests.id('avoir_u'), code_promo = 'AVOIR-U333', remise_millimes = 60000, total_millimes = 40000 where id = tests.id('u3');
select is(pg_temp.dans_son_compte('u3'), jsonb_build_object(tests.id('u3_disj'), 100000), 'dans son compte : ce qu''il a payé, l''avoir compté comme un paiement');
select is(pg_temp.dans_son_compte('u1_e'), 'null'::jsonb, 'vendue sur place : pas de rétractation, rien à dire');

-- L'échange part à domicile : 20 d'écart et 6 de livraison. La pièce rapportée seule rend 20 ici et 50 sur la vente d'origine ;
-- la livraison, gardée, reste facturée. Rendue après coup, elle fait le reste.
select pg_temp.vendre('u4', '[["disj", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('u4'); reset role;
select pg_temp.troquer('u4', 'u4_disj', 'disj2', 26000, 0, '{"mode": "envoi", "piece": "la", "frais": true}');
update public.commandes set statut = 'expediee' where id = tests.id('u4_e'); update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('u4_e');
select tests.connecte('proprio_a'); select pg_temp.faire('u4_e');
select is(pg_temp.propose('u4_e'), '70000', 'avec une livraison payée, la pièce vaut toujours 70');
select pg_temp.rendre('u4_e', 'u4_e_l', 1, 70000); reset role;
select is(pg_temp.parts('u4_e') || ' / ' || pg_temp.parts('u4'), '20000+50000 / 50000+0', 'la livraison de l''échange n''est pas rendue avec la pièce');
select is(pg_temp.rendu_du_mois('u4_e'), '19 : 58824/70000', 'la TVA du mois : la pièce, pas la livraison');
select is((select private.tout_rendu(o) || ' ' || private.tout_rendu(e) from public.commandes o, public.commandes e where o.id = tests.id('u4') and e.id = tests.id('u4_e')), 'true false', 'il reste la livraison à facturer');
select tests.connecte('proprio_a');
insert into av14 select 'u4', pg_temp.avoir('u4', pg_temp.rendu_dernier('u4_e')); insert into av14 select 'u4_e', pg_temp.avoir('u4_e', pg_temp.rendu_dernier('u4_e')); reset role;
select is((select string_agg(f.total_millimes::text, ' ' order by a.qui) from av14 a cross join lateral pg_temp.f(a.numero) f where a.qui like 'u4%'), '50000 20000', 'deux avoirs, chacun sa part');
update public.commandes set rembourse_millimes = rembourse_millimes + 6000 where id = tests.id('u4_e');
select pg_temp.rendu('u4_port', 'u4_e', 6000, 9);
select is(pg_temp.parts('u4_e'), '20000+50000 6000+0', 'la livraison rendue ensuite : sur l''échange');
select is((select private.tout_rendu(e) from public.commandes e where e.id = tests.id('u4_e')), true, 'et il ne reste rien');

-- Un geste de 10 sur une vente à deux taux, le mois d'avant ; le câble revient ensuite : la TVA de ce geste ne bouge pas.
select pg_temp.vendre('u5', '[["disj", 1], ["cable", 1]]');
insert into public.commande_remboursements (id, boutique_id, commande_id, montant_millimes, mode, created_at) values (tests.nouvel_id('geste'), tests.id('A'), tests.id('u5'), 10000, 'especes', now() - interval '20 days');
update public.commandes set rembourse_millimes = 10000 where id = tests.id('u5');
create temp table geste as select string_agg(x.taux || ':' || x.ttc || '/' || x.ht, ' ' order by x.taux) as dit from private.rendus_de(tests.id('A'), tests.id('u5')) x where x.remboursement_id = tests.id('geste'); grant select on geste to authenticated;
select tests.connecte('proprio_a'); select pg_temp.rendre('u5', 'u5_cable', 1, 100000); reset role;
select is((select string_agg(x.taux || ':' || x.ttc || '/' || x.ht, ' ' order by x.taux) from private.rendus_de(tests.id('A'), tests.id('u5')) x where x.remboursement_id = tests.id('geste')), (select dit from geste), 'un retour de ce mois ne change pas la TVA d''un mois passé');
select matches((select dit from geste), '^7:.* 19:', 'le geste se partage entre les deux taux');

-- SkanFact : le même argent n'a pas deux avoirs, que l'on facture d'abord la vente ou l'échange.
create function pg_temp.la_bas(p_nom text) returns void language sql security definer as $$
  select private.skanfact_mettre(tests.id('A'), tests.id(p_nom), 'facture', p_nom);
  update public.skanfact_envois set etat = 'fait', fait_le = now(), corps = '{}', reponse = '{"facture": {"numero": "F-40"}}' where commande_id = tests.id(p_nom) and genre = 'facture' $$;
create function pg_temp.avoirs_la_bas(p_rendu text) returns text language sql stable security definer as $$
  select string_agg(i.nom || ' ' || coalesce(s.montant_millimes, r.montant_millimes), ', ' order by i.nom) from public.skanfact_envois s join public.commande_remboursements r on r.id = s.remboursement_id join tests.ids i on i.id = s.commande_id
   where s.remboursement_id = tests.id(p_rendu) and s.genre = 'retour' and s.etat <> 'annule' $$;
select pg_temp.vente_echangee('v1'), pg_temp.vente_echangee('v2');
select pg_temp.vendre('v3', '[["disj", 1], ["cable", 1]]'); select pg_temp.troquer('v3', 'v3_disj', 'disj2', 20000, 0);
select pg_temp.vendre('v4', '[["disj", 1]]'); select pg_temp.troquer('v4', 'v4_disj', 'disj2', 26000, 0, '{"mode": "envoi", "piece": "la", "frais": true}');
update public.commandes set statut = 'expediee' where id = tests.id('v4_e'); update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('v4_e');
insert into plateforme.skanfact_connexions select * from connexion;
select pg_temp.la_bas('v1'), pg_temp.la_bas('v2_e');
select pg_temp.rendu('v1_r', 'v1_e', 15000, 10), pg_temp.rendu('v2_r', 'v2_e', 70000, 11);
select private.skanfact_avoir_client(c, tests.id('v1_r'), 15000, 'Retour') from public.commandes c where c.id = tests.id('v1_e');
select private.skanfact_avoir_client(c, tests.id('v2_r'), 70000, 'Retour') from public.commandes c where c.id = tests.id('v2_e');
select is(pg_temp.avoirs_la_bas('v1_r') || ' ; ' || pg_temp.avoirs_la_bas('v2_r'), 'v1 15000 ; v2_e 70000', 'une seule vente facturée là-bas : elle porte tout');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('v1_e')) $$, 'puis l''échange s''y facture');
select is(tests.indice($$ select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('v2')) $$), 'rembourse', 'la vente d''origine, toute rendue, non');
reset role;
select is(pg_temp.avoirs_la_bas('v1_r'), 'v1 15000', 'les quinze rendus n''y ont pas un second avoir');
-- Les deux facturées là-bas, quarante rendus : 20 sur l'échange, 20 sur la vente, et leurs taux partent avec eux.
select pg_temp.la_bas('v3'), pg_temp.la_bas('v3_e');
select pg_temp.rendu('v3_r', 'v3_e', 40000, 12);
select private.skanfact_avoir_client(c, tests.id('v3_r'), 40000, 'Retour') from public.commandes c where c.id = tests.id('v3_e');
select is(pg_temp.avoirs_la_bas('v3_r'), 'v3 20000, v3_e 20000', 'les deux facturées : chacune sa part');
update public.skanfact_envois set prochain_essai = now() where remboursement_id = tests.id('v3_r');
select is((select e -> 'retour_client' -> 'taux' from jsonb_array_elements(public.skanfact_file(tests.id('A'), pg_temp.n('v3')) -> 'envois') e where e ->> 'genre' = 'retour'), '[{"tva": "19", "montant": 20000}]'::jsonb,
  'la part de la vente d''origine : au taux de la pièce échangée, pas du câble gardé');
select pg_temp.la_bas('v4'), pg_temp.la_bas('v4_e');
select pg_temp.rendu('v4_r', 'v4_e', 70000, 13);
select private.skanfact_avoir_client(c, tests.id('v4_r'), 70000, 'Retour') from public.commandes c where c.id = tests.id('v4_e');
select is(pg_temp.avoirs_la_bas('v4_r'), 'v4 50000, v4_e 20000', 'la livraison de l''échange, gardée, n''est pas reprise là-bas non plus');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');

-- « À remettre » : tout rendu et l'avoir fait, le rappel s'éteint ; annulée pour une erreur, il reste.
select pg_temp.commande('w1', 'livree', '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": null}'), pg_temp.commande('w2', 'livree', '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": null}');
select tests.connecte('proprio_a');
select pg_temp.faire('w1'), pg_temp.faire('w2');
select pg_temp.rendre('w1', 'w1_disj', 2, 193300); select pg_temp.avoir('w1', pg_temp.rendu_dernier('w1')); select pg_temp.avoir('w2', null, 'Erreur de nom');
select is((pg_temp.carte('w1') ->> 'tout_rendu') || ' ' || (pg_temp.carte('w2') ->> 'tout_rendu'), 'true false', 'la carte dit si tout est rendu');
reset role;
select is((select string_agg(private.facture_a_remettre(c)::text, ' ' order by c.numero) from public.commandes c where c.id in (tests.id('w1'), tests.id('w2'))), 'false true', 'toute rendue, il n''y a plus de facture à remettre ; à refaire, si');

-- Une société fait livrer chez quelqu'un : sans adresse de facturation, celle de la livraison reste la sienne.
select pg_temp.commande('w3', 'livree', '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": null}');
update public.commandes set livraison_nom = 'Le gardien' where id = tests.id('w3');
select tests.connecte('proprio_a');
select is(pg_temp.carte('w3') #>> '{client,adresse}', '1 rue de Rome, 1000 Tunis', 'reçue par un autre, la facture d''une société garde l''adresse de la livraison');
reset role;

-- La société connue : ce que sa fiche ne dit pas se prend à sa dernière facture, si c'est la même.
insert into public.clients (id, boutique_id, nom, telephone, raison_sociale) values (tests.nouvel_id('fiche_w'), tests.id('A'), 'Karim', '+21620000333', 'BATIPLUS  sarl');
select pg_temp.commande('w4', 'livree', '{"raison_sociale": "Batiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": {"ligne1": "Zone industrielle", "ville": "Sousse", "code_postal": "4000"}}'), pg_temp.commande('w5');
update public.commandes set client_id = tests.id('fiche_w') where id in (tests.id('w4'), tests.id('w5'));
select is((select private.societe_connue(c) from public.commandes c where c.id = tests.id('w5')), '{"raison_sociale": "BATIPLUS  sarl", "matricule_fiscal": "1234567A/M/000", "adresse": {"ligne1": "Zone industrielle", "ville": "Sousse", "code_postal": "4000"}}'::jsonb, 'sa fiche dit le nom, sa dernière facture le matricule et l''adresse');
update public.clients set matricule_fiscal = '7654321C/A/M/000' where id = tests.id('fiche_w');
select is((select private.societe_connue(c) from public.commandes c where c.id = tests.id('w5')), '{"raison_sociale": "BATIPLUS  sarl", "matricule_fiscal": "7654321C/A/M/000", "adresse": null}'::jsonb, 'un autre matricule : une autre société, on ne mélange pas');
update public.clients set raison_sociale = 'Bâtiplus', matricule_fiscal = '1234567a' where id = tests.id('fiche_w');
select is((select private.societe_connue(c) from public.commandes c where c.id = tests.id('w5')) #>> '{adresse,ville}', 'Sousse', 'le même matricule, écrit autrement : la même société');

-- ---------------------------------------------------------------------
-- 18. La troisième relecture du 24/12
-- ---------------------------------------------------------------------
-- Dans la vraie vie, chaque geste a son heure : ce qui vient d'être écrit recule de tant de minutes.
create function pg_temp.a_eu_lieu(p_minutes integer) returns void language sql security definer as $$
  update public.commande_remboursements set created_at = now() - make_interval(mins => p_minutes) where boutique_id = tests.id('A') and created_at = now();
  update public.commande_retours set created_at = now() - make_interval(mins => p_minutes) where boutique_id = tests.id('A') and created_at = now() $$;
-- Un échange de plusieurs pièces : « [["disj", 1]] » de <p_de> contre « [["cable", 2]] » ; il s'appelle <p_nom>, ses lignes « <p_nom>_cable ».
create function pg_temp.troquer_tout(p_de text, p_nom text, p_rend jsonb, p_contre jsonb, p_encaisse bigint, p_rendu bigint, p_ecart jsonb default '{"mode": "especes"}') returns void language plpgsql as $$
declare r jsonb; begin
  perform tests.connecte('proprio_a');
  r := public.gestion_echanger(tests.id('A'), pg_temp.n(p_de), gen_random_uuid()::text,
    (select jsonb_agg(jsonb_build_object('ligne_id', tests.id(p_de || '_' || (a ->> 0)), 'quantite', (a ->> 1)::int, 'remettre', true)) from jsonb_array_elements(p_rend) a),
    (select jsonb_agg(jsonb_build_object('variante_id', tests.id(a ->> 0), 'quantite', (a ->> 1)::int)) from jsonb_array_elements(p_contre) a), 'taille', null, '{"mode": "place"}', p_ecart, false, p_encaisse, p_rendu);
  execute 'reset role';
  insert into tests.ids (nom, id) select p_nom, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = r ->> 'numero';
  insert into tests.ids (nom, id) select p_nom || '_' || v.nom, l.id from public.commande_lignes l join tests.ids v on v.id = l.variante_id where l.commande_id = tests.id(p_nom);
end; $$;
-- Ce que la vente vaut après ses retours, à la TVA du mois : « 7 : 100000/107000 ».
create function pg_temp.reste_du_mois(p_nom text) returns text language sql stable security definer as $$
  select string_agg(z.taux || ' : ' || z.ht || '/' || z.ttc, ' ; ' order by z.taux desc) from (
    select y.taux, sum(y.ttc) as ttc, sum(y.ht) as ht from (
      select v.taux, v.ttc, v.ht from private.tva_ventes(tests.id('A'), array[tests.id(p_nom)]) v
      union all select r.taux, -r.ttc, -r.ht from private.tva_retours(tests.id('A'), array[tests.id(p_nom)]) r) y group by 1) z where z.ttc <> 0 or z.ht <> 0 $$;

-- Un disjoncteur (19 %) et un câble (7 %) sur deux partent contre une pièce à 50 : 107 rendus. L'échange s'annule, la pièce
-- gardée, 50 rendus : il lui reste un câble. L'écart rendu prenait le taux des autres pièces.
select pg_temp.vendre('y1', '[["disj", 1], ["cable", 2]]');
select pg_temp.troquer_tout('y1', 'y1_e', '[["disj", 1], ["cable", 1]]', '[["disj3", 1]]', 0, 107000); select pg_temp.a_eu_lieu(9);
select tests.connecte('proprio_a');
select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('y1_e'), 'rendre', 50000, 'especes', null); reset role; select pg_temp.a_eu_lieu(8);
select is(pg_temp.reste_du_mois('y1'), '7 : 100000/107000', 'échange annulé, pièce gardée : il reste le câble, à son taux');
-- Une pièce à 70 déjà revenue, puis un câble contre une ampoule, puis l'échange annulé : il reste l'autre pièce à 70.
select pg_temp.vendre('y2', '[["disj2", 2], ["cable", 1]]');
select tests.connecte('proprio_a'); select pg_temp.rendre('y2', 'y2_disj2', 1, 70000); reset role; select pg_temp.a_eu_lieu(9);
select pg_temp.troquer_tout('y2', 'y2_e', '[["cable", 1]]', '[["amp", 1]]', 0, 94500); select pg_temp.a_eu_lieu(8);
select tests.connecte('proprio_a');
select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('y2_e'), 'rendre', 12500, 'especes', null); reset role; select pg_temp.a_eu_lieu(7);
select is(pg_temp.reste_du_mois('y2'), '19 : 58823/70000', 'une pièce déjà revenue avant ne prend rien de cet argent');

-- Une pièce contre deux (50 encaissés), l'une des deux échangée à son tour, l'autre rapportée (40), puis la dernière (50) :
-- 10 sur le premier échange, 40 sur la vente. Un de ces deux avoirs fait, le retour d'avant ne s'annule plus : il déplacerait l'autre.
select pg_temp.vendre('y3', '[["disj", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('y3'); reset role;
select pg_temp.troquer_tout('y3', 'y3_a', '[["disj", 1]]', '[["disj3", 2]]', 50000, 0); select pg_temp.a_eu_lieu(9);
select tests.connecte('proprio_a'); select pg_temp.faire('y3_a'); reset role;
select pg_temp.troquer_tout('y3_a', 'y3_b', '[["disj3", 1]]', '[["disj", 1]]', 0, 0); select pg_temp.a_eu_lieu(8);
select tests.connecte('proprio_a'); select pg_temp.rendre('y3_a', 'y3_a_disj3', 1, 40000); reset role; select pg_temp.a_eu_lieu(7);
select tests.connecte('proprio_a'); select pg_temp.rendre('y3_b', 'y3_b_disj', 1, 50000); reset role; select pg_temp.a_eu_lieu(6);
create temp table y3 as select pg_temp.rendu_dernier('y3_a') as premier, pg_temp.rendu_dernier('y3_b') as second; grant select on y3 to authenticated;
select is((select string_agg(i.nom || ' ' || a.montant, ', ' order by i.nom) from private.avoirs_a_faire(tests.id('A')) a join tests.ids i on i.id = a.commande_id join y3 on y3.second = a.remboursement_id), 'y3 40000, y3_a 10000', 'le dernier rendu se partage entre l''échange et la vente');
select tests.connecte('proprio_a');
select is(public.gestion_retour_annulable(tests.id('A'), pg_temp.n('y3_a')) ->> 'possible', 'true', 'aucun avoir fait : le retour d''avant s''annule encore');
select pg_temp.avoir('y3', (select second from y3));
select is(public.gestion_retour_annulable(tests.id('A'), pg_temp.n('y3_a')) ->> 'raison', 'Un avoir est déjà fait pour de l''argent rendu après ce retour : l''annuler changerait sa part.', 'l''avoir d''après fait : il ne s''annule plus, et on dit pourquoi');
select throws_like($$ select public.gestion_annuler_retour(tests.id('A'), pg_temp.n('y3_a'), (select premier from y3)) $$, '%après ce retour%', 'ni par la porte de derrière');
select matches(pg_temp.avoir('y3_a', (select second from y3)), '^AV-', 'l''autre avoir se fait');
reset role;
select is((select sum(f.total_millimes) from public.factures f, y3 where f.remboursement_id = y3.second), 50000::numeric, 'deux avoirs, 50 en tout pour 50 rendus');
-- De même, un échange qui avait rendu un écart ne s'efface plus.
select pg_temp.vendre('y4', '[["disj", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('y4'); reset role;
select pg_temp.troquer_tout('y4', 'y4_a', '[["disj", 1]]', '[["disj3", 2]]', 50000, 0); select pg_temp.a_eu_lieu(9);
select tests.connecte('proprio_a'); select pg_temp.faire('y4_a'); reset role;
select pg_temp.troquer_tout('y4_a', 'y4_b', '[["disj3", 1]]', '[["amp", 1]]', 0, 37500); select pg_temp.a_eu_lieu(8);
select tests.connecte('proprio_a'); select pg_temp.rendre('y4_a', 'y4_a_disj3', 1, 50000); reset role; select pg_temp.a_eu_lieu(7);
select tests.connecte('proprio_a'); select pg_temp.avoir('y4', pg_temp.rendu_dernier('y4_a'));
select throws_like($$ select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('y4_b'), 'comme_avant') $$, '%rendu après cet échange%Gardez la pièce rendue%', 'l''échange d''avant ne s''efface plus : on garde la pièce, on rend l''argent');
reset role;

-- La valeur de chaque pièce reçue en échange : 167 de pièces (les mêmes articles, au prix qu'il les avait payés, et 20 de plus)
-- pour 147 donnés, les 20 offerts. Sans millime perdu.
select pg_temp.vendre('y5', '[["disj", 1], ["cable", 1]]', 10000);
select pg_temp.troquer_tout('y5', 'y5_e', '[["disj", 1], ["cable", 1]]', '[["disj2", 1], ["cable", 1]]', 0, 0, '{"cadeau": true}');
select is((select string_agg(x.valeur::text, ' ' order by x.valeur) || ' = ' || sum(x.valeur) from public.commandes c cross join lateral private.valeurs_des_lignes(c) x where c.id = tests.id('y5_e')), '58813 88187 = 147000', 'une partie offerte : chaque pièce vaut sa part de ce qu''il a donné');

-- Un cadeau livré ailleurs, au nom de la société connue, qui n'a pas d'adresse : aucune, plutôt que celle du destinataire.
insert into public.clients (id, boutique_id, nom, telephone, raison_sociale, matricule_fiscal) values (tests.nouvel_id('fiche_y'), tests.id('A'), 'Hajer', '+21620000444', 'Fiche SARL', '7654321C/A/M/000');
select pg_temp.commande('y6');
update public.commandes set client_id = tests.id('fiche_y'), livraison_nom = 'Sonia Trabelsi', livraison_ligne1 = '14 rue des Jasmins' where id = tests.id('y6');
select tests.connecte('proprio_a');
select is(pg_temp.carte('y6') #> '{client,adresse}', 'null'::jsonb, 'la carte ne montre pas l''adresse du destinataire');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('y6'), null, null, false, true); reset role;
select is(pg_temp.au_nom_de('y6') -> 'adresse', 'null'::jsonb, 'la facture non plus');
-- Annulée puis refaite : la commande porte maintenant la société, son adresse reste vide.
select tests.connecte('proprio_a'); select pg_temp.avoir('y6', null, 'Erreur de prix');
select is(pg_temp.carte('y6') #> '{client,adresse}', 'null'::jsonb, 'annulée : la carte ne la montre toujours pas');
select pg_temp.faire('y6'); reset role;
select is(pg_temp.au_nom_de('y6') - 'telephone', '{"societe": true, "nom": "Fiche SARL", "matricule_fiscal": "7654321C/A/M/000", "adresse": null}'::jsonb, 'refaite : la société, sans l''adresse de l''autre');

-- Demandée, puis tout rendu avant qu'elle soit faite : on ne la promet plus.
select pg_temp.commande('y7', 'livree', '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "adresse": null}');
create function pg_temp.promise(p_nom text) returns text language sql stable security definer as $$
  select coalesce(private.facture_pour_acheteur(c) ->> 'societe', 'rien') || ', ' || (private.compte_de_commande(c) ->> 'tout_rendu') from public.commandes c where c.id = tests.id(p_nom) $$;
select is(pg_temp.promise('y7'), 'Bâtiplus SARL, false', 'demandée : « la boutique vous la remet »');
select tests.connecte('proprio_a'); select pg_temp.rendre('y7', 'y7_disj', 2, 193300); reset role;
select is(pg_temp.promise('y7'), 'rien, true', 'tout rendu : plus de promesse, et plus de « Demander une facture »');

-- SkanFact : la vente d'origine n'a pas plus d'avoirs que sa facture. Trois pièces facturées là-bas ; débranché, échange contre
-- trois câbles (171 encaissés) ; rebranché, un câble revient ; l'échange s'y facture ; les deux autres reviennent.
select pg_temp.vendre('y8', '[["disj", 3]]');
insert into plateforme.skanfact_connexions select * from connexion; select pg_temp.la_bas('y8'); delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select pg_temp.troquer_tout('y8', 'y8_e', '[["disj", 3]]', '[["cable", 3]]', 171000, 0);
insert into plateforme.skanfact_connexions select * from connexion;
create function pg_temp.avoirs_de(p_nom text) returns text language sql stable security definer as $$
  select string_agg(coalesce(s.montant_millimes, r.montant_millimes)::text, '+' order by r.created_at) || '=' || sum(coalesce(s.montant_millimes, r.montant_millimes))
    from public.skanfact_envois s join public.commande_remboursements r on r.id = s.remboursement_id where s.commande_id = tests.id(p_nom) and s.genre = 'retour' and s.etat <> 'annule' $$;
select tests.connecte('proprio_a'); select pg_temp.rendre('y8_e', 'y8_e_cable', 1, 107000); reset role; select pg_temp.a_eu_lieu(9);
select is(pg_temp.avoirs_de('y8'), '107000=107000', 'l''échange n''est pas facturé là-bas : tout va sur la vente');
select tests.connecte('proprio_a'); select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('y8_e'));
select pg_temp.rendre('y8_e', 'y8_e_cable', 1, 107000); reset role; select pg_temp.a_eu_lieu(8);
select tests.connecte('proprio_a'); select pg_temp.rendre('y8_e', 'y8_e_cable', 1, 107000); reset role; select pg_temp.a_eu_lieu(7);
select is(pg_temp.avoirs_de('y8') || ' ; ' || pg_temp.avoirs_de('y8_e'), '107000+43000=150000 ; 107000+64000=171000', 'tout rendu : 150 sur la vente, 171 sur l''échange, comme leurs factures');

-- En file là-bas, rien de parti, 45 rendus ; débranché, la facture et son avoir se font ici : plus rien n'attend.
create function pg_temp.file(p_nom text) returns text language sql stable security definer as $$
  select string_agg(s.genre || ' ' || s.etat, ', ' order by s.genre, s.cle) from public.skanfact_envois s where s.commande_id = tests.id(p_nom) $$;
select pg_temp.commande('y9'), pg_temp.commande('y10');
select tests.connecte('proprio_a'); select pg_temp.rendre('y9', 'y9_disj', 1, 45000), pg_temp.rendre('y10', 'y10_disj', 1, 45000); reset role;
select is(pg_temp.file('y9'), 'facture a_envoyer, retour a_envoyer', 'livrée puis rendue en partie : la facture et son avoir attendent');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select tests.connecte('proprio_a'); select pg_temp.faire('y9'); select pg_temp.avoir('y9', pg_temp.rendu_dernier('y9')); reset role;
select is(pg_temp.file('y9'), 'facture annule', 'faite ici : son avoir ne reste pas en file là-bas');
-- Reliée à une autre entreprise : la facture repart, et l'avoir des 45 avec elle.
insert into plateforme.skanfact_connexions select * from connexion;
select public.skanfact_connecter(tests.id('A'), tests.id('proprio_a'), '00000000-0000-4000-8888-00000000e334', 'Autre', '{ventes.boutique.facturer,ventes.pieces.voir}', repeat('x', 60), now() + interval '1 year');
select is(pg_temp.file('y10'), 'facture annule, retour annule', 'reliée à une autre entreprise : rien ne part tout seul');
select tests.connecte('proprio_a'); select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('y10')); reset role;
select is(pg_temp.file('y10') || ' ; ' || pg_temp.avoirs_de('y10'), 'facture a_envoyer, retour a_envoyer ; 45000=45000', '« Facturer » : les 45 déjà rendus partent avec elle');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
-- Un échange sans écart ne se facture jamais : il ne compte pas dans « pas facturées ».
select pg_temp.vendre('y11', '[["disj", 1]]'); select pg_temp.troquer_tout('y11', 'y11_e', '[["disj", 1]]', '[["disj3", 1]]', 0, 0);
insert into plateforme.skanfact_connexions select * from connexion;
select tests.connecte('proprio_a');
create temp table y11 as select (public.gestion_skanfact(tests.id('A')) #>> '{compteurs,avant}')::int as n;
select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('y11'));
select is((select n from y11) - (public.gestion_skanfact(tests.id('A')) #>> '{compteurs,avant}')::int, 1, 'la vente facturée quitte le compte');
select throws_like($$ select public.gestion_skanfact_facturer(tests.id('A'), pg_temp.n('y11_e')) $$, 'Rien n''a été payé en plus sur cet échange%', 'l''échange, lui, ne se facture pas');
reset role;
select is((select count(*) from public.commandes k where k.id = tests.id('y11_e') and k.total_millimes + private.regle_par_avoir(k) > 0), 0::bigint, 'et il n''y est pas');
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');
select has_index('public', 'skanfact_envois', 'skanfact_envois_remboursement', array['boutique_id', 'remboursement_id'], 'le registre retrouve les envois d''un remboursement sans tout relire');

-- ---------------------------------------------------------------------
-- 19. La dernière relecture du 24/12
-- ---------------------------------------------------------------------
create function pg_temp.a_faire(p_nom text) returns text language sql stable security definer as $$
  select coalesce(string_agg(a.montant::text, '+' order by a.montant), 'rien') from private.avoirs_a_faire(tests.id('A'), tests.id(p_nom)) a $$;
-- Un échange porté chez le client : <p_etat> 'expediee' (en route) ou 'livree'.
create function pg_temp.porter(p_de text, p_nom text, p_ligne text, p_q integer, p_contre text, p_qc integer, p_encaisse bigint, p_rend bigint, p_etat text) returns void language plpgsql as $$
declare r jsonb; begin
  perform tests.connecte('proprio_a');
  r := public.gestion_echanger(tests.id('A'), pg_temp.n(p_de), gen_random_uuid()::text, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_ligne), 'quantite', p_q, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', p_qc)), 'taille', null, '{"mode": "envoi", "piece": "livreur"}', '{"mode": "especes"}', false, p_encaisse, p_rend);
  execute 'reset role';
  insert into tests.ids (nom, id) select p_nom, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = r ->> 'numero';
  insert into tests.ids (nom, id) select p_nom || '_' || v.nom, l.id from public.commande_lignes l join tests.ids v on v.id = l.variante_id where l.commande_id = tests.id(p_nom);
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  if p_etat = 'livree' then update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom); end if;
end; $$;

-- Trois pièces contre trois câbles (171 encaissés), l'un des câbles échangé contre le même ; il revient d'abord, puis un autre.
-- L'avoir du second fait, le premier ne s'annule plus : les retours se suivent dans l'autre ordre qu'au point 18.
select pg_temp.vendre('z1', '[["disj", 3]]');
select tests.connecte('proprio_a'); select pg_temp.faire('z1'); reset role;
select pg_temp.troquer_tout('z1', 'z1_a', '[["disj", 3]]', '[["cable", 3]]', 171000, 0); select pg_temp.a_eu_lieu(90);
select tests.connecte('proprio_a'); select pg_temp.faire('z1_a'); reset role;
select pg_temp.troquer_tout('z1_a', 'z1_b', '[["cable", 1]]', '[["cable", 1]]', 0, 0); select pg_temp.a_eu_lieu(80);
select tests.connecte('proprio_a'); select pg_temp.rendre('z1_b', 'z1_b_cable', 1, 107000); reset role; select pg_temp.a_eu_lieu(70);
select tests.connecte('proprio_a'); select pg_temp.rendre('z1_a', 'z1_a_cable', 1, 107000); reset role; select pg_temp.a_eu_lieu(60);
create temp table z1 as select pg_temp.rendu_dernier('z1_b') as premier, pg_temp.rendu_dernier('z1_a') as second; grant select on z1 to authenticated;
select is(pg_temp.parts('z1_a') || ' / ' || pg_temp.parts('z1'), '107000+0 64000+43000 / 43000+0', 'le second retour se partage : 64 sur l''échange, 43 sur la vente');
select tests.connecte('proprio_a'); select pg_temp.avoir('z1', (select second from z1));
select throws_like($$ select public.gestion_annuler_retour(tests.id('A'), pg_temp.n('z1_b'), (select premier from z1)) $$, '%Un avoir est déjà fait pour de l''argent rendu après ce retour%', 'le retour du dernier échange ne s''annule plus non plus');
select pg_temp.avoir('z1_a', (select second from z1)); reset role;
select is((select sum(f.total_millimes) from public.factures f, z1 where f.remboursement_id = z1.second), 107000::numeric, 'deux avoirs, 107 en tout pour 107 rendus');
-- Le même, au bout d'une chaîne : l'écart du dernier échange, trois commandes plus loin.
select pg_temp.vendre('z2', '[["disj", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('z2'); reset role;
select pg_temp.troquer_tout('z2', 'z2_a', '[["disj", 1]]', '[["disj3", 2]]', 50000, 0); select pg_temp.a_eu_lieu(90);
select tests.connecte('proprio_a'); select pg_temp.faire('z2_a'); reset role;
select pg_temp.troquer_tout('z2_a', 'z2_b', '[["disj3", 1]]', '[["disj", 1]]', 0, 0); select pg_temp.a_eu_lieu(80);
select pg_temp.troquer_tout('z2_b', 'z2_c', '[["disj", 1]]', '[["amp", 1]]', 0, 37500); select pg_temp.a_eu_lieu(70);
select tests.connecte('proprio_a'); select pg_temp.rendre('z2_a', 'z2_a_disj3', 1, 50000); reset role; select pg_temp.a_eu_lieu(60);
select tests.connecte('proprio_a'); select pg_temp.avoir('z2', pg_temp.rendu_dernier('z2_a'));
select throws_like($$ select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('z2_c'), 'comme_avant') $$, '%rendu après cet échange%', 'au bout de la chaîne aussi : l''échange ne s''efface plus');
reset role;

-- Un retour dont l'argent tient tout entier dans l'écart : l'avoir du suivant ne bouge pas, on le laisse s'annuler.
select pg_temp.vendre('z3', '[["disj", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('z3'); reset role;
select pg_temp.troquer_tout('z3', 'z3_a', '[["disj", 1]]', '[["cable", 1], ["amp", 2]]', 82000, 0); select pg_temp.a_eu_lieu(9);
select tests.connecte('proprio_a'); select pg_temp.faire('z3_a'); reset role;
select pg_temp.troquer_tout('z3_a', 'z3_b', '[["amp", 1]]', '[["amp", 1]]', 0, 0); select pg_temp.a_eu_lieu(8);
select tests.connecte('proprio_a'); select pg_temp.rendre('z3_a', 'z3_a_amp', 1, 12500); reset role; select pg_temp.a_eu_lieu(7);
select tests.connecte('proprio_a'); select pg_temp.rendre('z3_b', 'z3_b_amp', 1, 12500); reset role; select pg_temp.a_eu_lieu(6);
select tests.connecte('proprio_a'); select pg_temp.avoir('z3_a', pg_temp.rendu_dernier('z3_b'));
select is(public.gestion_retour_annulable(tests.id('A'), pg_temp.n('z3_a')) ->> 'possible', 'true', 'un avoir fait ensuite, dont la part ne change pas : le retour s''annule encore');
reset role;

-- Une nouvelle pièce en route (37,500 à rendre à la remise), une autre rapportée entre-temps. Refusée à la porte, l'échange
-- s'efface : l'avoir de l'autre ne l'en empêche pas, et ces 37,500 ne comptent plus.
select pg_temp.vendre('z4', '[["disj", 2]]');
select tests.connecte('proprio_a'); select pg_temp.faire('z4'); reset role;
select pg_temp.porter('z4', 'z4_a', 'z4_disj', 2, 'disj3', 2, 0, 0, 'livree'); select pg_temp.a_eu_lieu(90);
select pg_temp.porter('z4_a', 'z4_b', 'z4_a_disj3', 1, 'amp', 1, 0, 37500, 'expediee'); select pg_temp.a_eu_lieu(80);
select tests.connecte('proprio_a'); select pg_temp.rendre('z4_a', 'z4_a_disj3', 1, 50000);
select matches(pg_temp.avoir('z4', pg_temp.rendu_dernier('z4_a')), '^AV-', 'l''autre pièce, rapportée : son avoir se fait, sa part ne dépend pas de l''échange en route');
select public.gestion_refuser(tests.id('A'), pg_temp.n('z4_b'), 'expediee', 'client', null); reset role;
select is((select c.rembourse_millimes || ' ; ' || (select string_agg(r.montant_millimes::text, ', ') from public.commande_remboursements r where r.commande_id = c.id) from public.commandes c where c.id = tests.id('z4_a')),
  '50000 ; 50000', 'refusée à la porte : seuls les 50 rendus restent');
-- Le même, quand la part de l'autre retour en dépend : son avoir attend que l'échange soit remis, ou refusé.
select pg_temp.vendre('z5', '[["disj", 1]]'); select pg_temp.vendre('z6', '[["disj", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('z5'), pg_temp.faire('z6'); reset role;
select pg_temp.porter('z5', 'z5_a', 'z5_disj', 1, 'disj3', 2, 50000, 0, 'livree'), pg_temp.porter('z6', 'z6_a', 'z6_disj', 1, 'disj3', 2, 50000, 0, 'livree'); select pg_temp.a_eu_lieu(90);
select tests.connecte('proprio_a'); select pg_temp.faire('z5_a'), pg_temp.faire('z6_a'); reset role;
select pg_temp.porter('z5_a', 'z5_b', 'z5_a_disj3', 1, 'amp', 1, 0, 37500, 'expediee'), pg_temp.porter('z6_a', 'z6_b', 'z6_a_disj3', 1, 'amp', 1, 0, 37500, 'expediee'); select pg_temp.a_eu_lieu(80);
select tests.connecte('proprio_a'); select pg_temp.rendre('z5_a', 'z5_a_disj3', 1, 50000), pg_temp.rendre('z6_a', 'z6_a_disj3', 1, 50000); reset role; select pg_temp.a_eu_lieu(70);
select is(pg_temp.a_faire('z5') || ' / ' || pg_temp.a_faire('z5_a'), 'rien / rien', 'l''échange est en route : on ne sait pas encore ce que chaque facture doit corriger');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.avoir('z5', pg_temp.rendu_dernier('z5_a')) $$), 'change', 'ni par la porte de derrière');
select public.gestion_refuser(tests.id('A'), pg_temp.n('z5_b'), 'expediee', 'client', null); reset role;
select is(pg_temp.a_faire('z5') || ' / ' || pg_temp.a_faire('z5_a'), 'rien / 50000', 'refusé : les 50 vont sur l''échange');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('z6_b');
select is(pg_temp.a_faire('z6') || ' / ' || pg_temp.a_faire('z6_a'), '37500 / 12500+37500', 'remis : 50 et 37,500 se partagent entre les deux factures');

-- La vente facturée ici, l'échange chez SkanFact : ses avoirs y partent, même encore en file. On n'annule plus ce qui les a précédés.
select pg_temp.vendre('z7', '[["disj", 1]]');
select tests.connecte('proprio_a'); select pg_temp.faire('z7'); reset role;
insert into plateforme.skanfact_connexions select * from connexion;
select pg_temp.troquer_tout('z7', 'z7_a', '[["disj", 1]]', '[["disj3", 2]]', 50000, 0); select pg_temp.a_eu_lieu(9);
select pg_temp.la_bas('z7_a');
select pg_temp.troquer_tout('z7_a', 'z7_b', '[["disj3", 1]]', '[["amp", 1]]', 0, 37500); select pg_temp.a_eu_lieu(8);
select tests.connecte('proprio_a'); select pg_temp.rendre('z7_a', 'z7_a_disj3', 1, 50000); reset role; select pg_temp.a_eu_lieu(7);
select is(pg_temp.avoirs_de('z7_a') || ' / ' || pg_temp.a_faire('z7'), '37500+12500=50000 / 37500', 'là-bas, 50 pour l''échange ; ici, le reste pour la vente');
select tests.connecte('proprio_a');
select throws_like($$ select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('z7_b'), 'comme_avant') $$, '%rendu après cet échange%', 'l''échange d''avant ne s''efface plus : ces avoirs changeraient');
reset role;
delete from plateforme.skanfact_connexions where boutique_id = tests.id('A');

-- L'échange annulé, la pièce gardée : ce retour-là ne s'annule pas à son tour, le client aurait la pièce et l'argent.
select pg_temp.vendre('z8', '[["disj2", 1]]');
select pg_temp.troquer_tout('z8', 'z8_a', '[["disj2", 1]]', '[["disj", 1]]', 0, 20000); select pg_temp.a_eu_lieu(9);
select tests.connecte('proprio_a'); select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('z8_a'), 'rendre', 50000, 'especes', null);
select is(public.gestion_retour_annulable(tests.id('A'), pg_temp.n('z8')) ->> 'raison', 'Il vient d''un échange annulé.', 'le retour d''un échange annulé ne s''annule pas');
reset role;

-- Réglée en partie, puis rapportée : l'avoir dit ce qui est déduit et ce qui est rendu.
select pg_temp.vendre('z9', '[["disj2", 2]]');
update public.commandes set mode_paiement = 'echeance', reglement_moyen = 'virement', reglement_delai = 30, regle_millimes = 60000 where id = tests.id('z9');
select tests.connecte('proprio_a'); select pg_temp.faire('z9'); select pg_temp.rendre('z9', 'z9_disj2', 2, 140000, 'virement');
select is((pg_temp.carte('z9') #> '{a_faire,0}') - 'le' - 'remboursement_id', '{"montant_millimes": 140000, "raison": "rendu", "mode": "virement", "deduit_millimes": 80000}'::jsonb, 'un avoir de 140 manque : 80 déduits, 60 rendus');
select pg_temp.avoir('z9', pg_temp.dernier_remboursement('z9'));
reset role;
select is((select (f.contenu -> 'rendu') - 'le' || jsonb_build_object('total', f.total_millimes) from public.factures f where f.commande_id = tests.id('z9') and f.genre = 'avoir'),
  '{"mode": "virement", "code": null, "deduit_millimes": 80000, "total": 140000}'::jsonb, 'l''avoir de 140 le garde écrit');

-- Les numéros se suivent, sans trou ni doublon.
select is((select string_agg(distinct f.genre, ',') from (select genre, boutique_id, annee, rang, row_number() over (partition by boutique_id, genre, annee order by rang) as attendu from public.factures) f where f.rang <> f.attendu), null, 'aucun trou, dans aucune boutique');

-- Au-delà de 9 999, un numéro garde tous ses chiffres : il se coupait, et la boutique ne facturait plus.
update public.compteurs_factures set dernier = 9999 where boutique_id = tests.id('A') and genre = 'facture';
select pg_temp.commande('dix_mille');
select tests.connecte('proprio_a');
select is(pg_temp.faire('dix_mille'), 'FA-' || pg_temp.annee() || '-10000', 'la dix millième');
reset role;
update public.compteurs_commandes set dernier = 99999 where boutique_id = tests.id('A');
select pg_temp.commande('cent_mille', 'recue');
select ok(pg_temp.n('cent_mille') like '%-100000', 'et la cent millième commande de l''année');

select * from finish();
rollback;

