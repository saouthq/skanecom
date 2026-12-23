-- =====================================================================
-- 246 · La TVA par article : le taux, la marge hors taxe, SkanFact, le devis
-- =====================================================================
begin;
\ir outils.psql

select plan(40);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');

-- ---------------------------------------------------------------------
-- Le taux d'un article, et celui de la boutique (catalogue.tva_defaut)
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_produit(tests.id('A'), tests.id('produit_a')) -> 'tva', 'null'::jsonb, 'un article n''a pas de taux tant qu''on ne le dit pas');
select is(public.gestion_produit(tests.id('A'), tests.id('produit_a')) -> 'tva_defaut', 'null'::jsonb, 'catalogue.tva_defaut vide : la boutique ne s''occupe pas de TVA');
select throws_ok($$ select public.gestion_enregistrer_tva(tests.id('A'), tests.id('produit_a'), '18') $$, '23514', null, 'un taux inconnu est refusé');
select throws_ok($$ select public.gestion_enregistrer_tva(tests.id('A'), tests.id('produit_b'), '19') $$, 'P0002', null, 'ni le produit d''une autre boutique');
select throws_ok($$ select public.gestion_enregistrer_tva(tests.id('B'), tests.id('produit_b'), '19') $$, '42501', null, 'ni dans une boutique où l''on n''est rien');
reset role; select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_enregistrer_tva(tests.id('A'), tests.id('produit_a'), '19') $$, '42501', null, 'la préparation ne change pas un taux');
select is((public.gestion_tva_etat(tests.id('A')) ->> 'avec_taux')::int, 0, 'toute l''équipe lit l''état de la TVA : aucun article n''a de taux');
reset role; select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_tva(tests.id('A'), tests.id('produit_a'), '7') $$, 'le propriétaire pose 7 %');
select lives_ok($$ select public.gestion_enregistrer_tva(tests.id('A'), tests.id('produit_a'), '7') $$, 'le même taux une seconde fois : rien ne change');
reset role;
select is((select tva::int from public.produits where id = tests.id('produit_a')), 7, 'le taux est sur l''article');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'produit.tva'), 1, 'au journal, une fois');
select tests.connecte('proprio_a');
select set_config('tests.copie', public.gestion_dupliquer_produit(tests.id('A'), tests.id('produit_a')) ->> 'id', true);
reset role;
select is((select tva::int from public.produits where id = current_setting('tests.copie')::uuid), 7, 'la copie d''un article garde son taux');

-- ---------------------------------------------------------------------
-- La marge de Mourad : 412,750 TTC à 7 %, acheté 307,926 HT
-- ---------------------------------------------------------------------
select is(private.ht_de(412750, 7::smallint), 385748::bigint, '412,750 TTC à 7 % font 385,748 HT');
select is(private.ht_de(45000, 19::smallint), 37815::bigint, '45,000 TTC à 19 % font 37,815 HT');
select is(private.ht_de(45000, 0::smallint), 45000::bigint, 'exonéré : le HT est le TTC');
select is(private.ht_de(45000, null), 45000::bigint, 'taux inconnu : le montant tel quel, à l''appelant de le dire');

update public.variantes set prix_millimes = 412750 where id = tests.id('variante_a');
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), tests.id('variante_a'), 307926);
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat)
values (tests.nouvel_id('cmd'), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue', 'Tunis', 'tunis');
insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
values (tests.nouvel_id('ligne'), tests.id('A'), tests.id('cmd'), tests.id('variante_a'), 'Disjoncteur', 412750, 1, 412750);
select is((select tva::int from public.commande_lignes where id = tests.id('ligne')), 7, 'le taux se fige sur la ligne vendue');
select numero as cmd_numero from public.commandes where id = tests.id('cmd') \gset

select tests.connecte('proprio_a');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'marge', '77822', 'la marge est hors taxe : 385,748 − 307,926 = 77,822');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'base', '385748', 'et sa base, le HT des ventes');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'lignes_sans_tva', '0', 'aucune ligne sans taux');
-- Le taux corrigé ensuite ne réécrit pas la vente.
select public.gestion_enregistrer_tva(tests.id('A'), tests.id('produit_a'), '19');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'marge', '77822', 'un taux corrigé après coup ne change pas une vente passée');
select public.gestion_enregistrer_tva(tests.id('A'), tests.id('produit_a'), '');
reset role;

-- Une vente d'avant le taux : elle prend celui d'aujourd'hui, sinon la marge reste sur le TTC et le dit.
update public.commande_lignes set tva = null where id = tests.id('ligne');
select tests.connecte('proprio_a');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'marge', '104824', 'taux inconnu : la marge reste celle du prix TTC (comme avant)');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'lignes_sans_tva', '1', 'et la réponse dit que le taux manque');
select public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": "19"}');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'marge', (round(412750 * 100 / 119.0) - 307926)::text, 'catalogue.tva_defaut à 19 : la marge des articles sans taux passe au HT à 19 %');
select public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": "13"}');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'base', round(412750 * 100 / 113.0)::text, 'catalogue.tva_defaut à 13 : le HT à 13 %');
select public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": "7"}');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'base', '385748', 'catalogue.tva_defaut à 7 : le HT à 7 %');
select public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": "0"}');
select is(public.gestion_marge_commande(tests.id('A'), :'cmd_numero') ->> 'lignes_sans_tva', '0', 'catalogue.tva_defaut à 0 : exonéré, le taux est connu et la marge ne réclame plus rien');
select throws_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": "20"}') $$, null, null, 'un taux par défaut qui n''existe pas en Tunisie est refusé');
select public.gestion_enregistrer_reglages(tests.id('A'), '{"catalogue.tva_defaut": "7"}');
reset role;

-- Les marges du mois, avec un remboursement partiel : la part rendue sort aussi hors taxe.
update public.commandes set statut = 'livree', livree_at = now(), rembourse_millimes = 41275 where id = tests.id('cmd');
select tests.connecte('proprio_a');
select is((select (m ->> 'base')::bigint from jsonb_array_elements(public.gestion_marges(tests.id('A')) -> 'mois') m order by m ->> 'mois' desc limit 1),
  (385748 - round(41275 * 385748::bigint / 412750.0))::bigint, 'le mois : la base HT, remboursement déduit au prorata');
select is((public.gestion_marges(tests.id('A')) -> 'produits' -> 0 ->> 'marge')::bigint, 77822::bigint, 'ce qui rapporte le plus : la marge hors taxe');
reset role;

-- ---------------------------------------------------------------------
-- SkanFact : chaque ligne porte son taux ; sans taux, celui de la connexion
-- ---------------------------------------------------------------------
select is(private.tva_livraison(tests.id('A'))::int, 7, 'la livraison : le taux de la boutique tant que SkanFact n''en dit pas un');
insert into plateforme.skanfact_connexions (boutique_id, entreprise, nom, cle_chiffree, expire_le, tva_produits, tva_livraison)
values (tests.id('A'), gen_random_uuid(), 'Essai', repeat('x', 40), now() + interval '1 year', '13', '19');
insert into plateforme.modules_actifs (boutique_id, module, actif) values (tests.id('A'), 'skanfact', true) on conflict (boutique_id, module) do update set actif = true;
select is(private.tva_livraison(tests.id('A'))::int, 19, 'puis celui choisi pour la livraison dans la connexion');
insert into public.skanfact_envois (boutique_id, commande_id, genre, cle, entreprise)
select tests.id('A'), tests.id('cmd'), 'facture', 'essai-tva', c.entreprise from plateforme.skanfact_connexions c where c.boutique_id = tests.id('A')
on conflict do nothing;
select tests.service();
select is((public.skanfact_file(tests.id('A')) -> 'envois' -> 0 -> 'lignes' -> 0 ->> 'tva'), '7', 'la ligne part avec le taux de son article (ici celui de la boutique), pas celui de la connexion');
reset role;
delete from public.reglages where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
select tests.service();
select is((public.skanfact_file(tests.id('A')) -> 'envois' -> 0 -> 'lignes' -> 0 -> 'tva'), 'null'::jsonb, 'sans taux connu : rien, la connexion décide');
reset role;

-- ---------------------------------------------------------------------
-- Le devis dit le taux de chaque ligne
-- ---------------------------------------------------------------------
update public.produits set tva = 7 where id = tests.id('produit_a');
insert into public.devis (id, boutique_id, rang, numero, client_id) values (tests.nouvel_id('devis'), tests.id('A'), 9001, 'DEV-09001', tests.id('fiche_client_a'));
insert into public.devis_lignes (boutique_id, devis_id, variante_id, quantite, produit_nom, prix_catalogue_millimes) values
  (tests.id('A'), tests.id('devis'), tests.id('variante_a'), 2, 'Disjoncteur', 412750);
select tests.connecte('proprio_a');
select is(public.gestion_devis(tests.id('A'), 'DEV-09001') -> 'lignes' -> 0 ->> 'tva', '7', 'le devis porte le taux de chaque ligne');
select is(public.gestion_devis(tests.id('A'), 'DEV-09001') ->> 'tva_livraison', '19', 'et celui de la livraison');
reset role;

-- Côté client : le devis d'une société dit les taux, et que son compte est professionnel.
insert into plateforme.modules_actifs (boutique_id, module, actif) values (tests.id('A'), 'devis', true) on conflict (boutique_id, module) do update set actif = true;
select tests.connecte('client_a');
select is(public.mes_devis(tests.id('A')) -> 0 -> 'pro', 'false'::jsonb, 'un particulier : son devis reste en TTC');
select is(public.mes_devis(tests.id('A')) -> 0 -> 'lignes' -> 0 ->> 'tva', '7', 'le client lit le taux de chaque ligne');
reset role;
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal)
values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000');
select tests.connecte('client_a');
select is(public.mes_devis(tests.id('A')) -> 0 -> 'pro', 'true'::jsonb, 'un compte professionnel validé : son devis se lit aussi hors taxe');
select is(public.mes_devis(tests.id('A')) -> 0 ->> 'tva_livraison', '19', 'avec le taux de la livraison');
reset role;

select * from finish();
rollback;
