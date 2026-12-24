-- =====================================================================
-- 333 · Une facture simple dans toutes les formules (…_facture_simple) :
--       figée, numérotée sans trou, corrigée par un avoir ; le même millime
--       que la TVA du mois ; et jamais deux factures pour une commande.
--       Les montants attendus sont calculés à la main.
-- =====================================================================
begin;
\ir outils.psql

select plan(144);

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
    {"genre": "article", "nom": "Disjoncteur", "detail": null, "quantite": 2, "prix_millimes": 50000, "remise_millimes": 10000, "taux": 19, "ht": 75630, "ttc": 90000},
    {"genre": "livraison", "nom": "Livraison", "detail": null, "quantite": 1, "prix_millimes": 7000, "remise_millimes": 0, "taux": 19, "ht": 5883, "ttc": 7000}]'::jsonb, 'chaque ligne : le prix affiché, la remise, le hors taxe');
select is((select f.contenu -> 'vendeur' from pg_temp.f((select fa || '1' from no)) f) - 'telephone' - 'email' - 'rne' - 'forme_juridique',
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
select is((pg_temp.carte('hajer') #> '{a_faire,0}') - 'le', jsonb_build_object('remboursement_id', pg_temp.dernier_remboursement('hajer'), 'montant_millimes', 45000, 'raison', 'rendu'), 'un avoir manque');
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

-- ---------------------------------------------------------------------
-- 7. Annulée, refusée, tout rendu
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.faire('partie'), (select fa || '6' from no), 'une autre, en route');
select lives_ok($$ select public.gestion_annuler(tests.id('A'), pg_temp.n('prete'), 'confirmee', 'Le client ne la veut plus') $$, 'une commande facturée s''annule');
select is((pg_temp.carte('prete') #> '{a_faire,0}') - 'le', '{"remboursement_id": null, "montant_millimes": 193300, "raison": "annulee"}'::jsonb, 'son avoir manque : toute la facture');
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

-- Les numéros se suivent, sans trou ni doublon.
select is((select string_agg(distinct f.genre, ',') from (select genre, boutique_id, annee, rang, row_number() over (partition by boutique_id, genre, annee order by rang) as attendu from public.factures) f where f.rang <> f.attendu), null, 'aucun trou, dans aucune boutique');

select * from finish();
rollback;

