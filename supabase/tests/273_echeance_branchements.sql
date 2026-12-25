-- =====================================================================
-- 273 · À échéance, ce qui s'y branche : livreur, chiffres, SkanFact, exports
-- =====================================================================
begin;
\ir outils.psql

select plan(45);

update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'skanfact');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.echeance', 'true'), (tests.id('A'), 'commande.correction_client', 'true'), (tests.id('A'), 'commande.annulation_client', 'true');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal, reglement_moyen, reglement_delai)
values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000', 'cheque', 30);
insert into plateforme.skanfact_connexions (boutique_id, entreprise, nom, cle_chiffree, etat, tva_produits, tva_livraison, moment, gestes, expire_le)
  values (tests.id('A'), '00000000-0000-4000-8888-00000000e001', 'Khelil', repeat('x', 60), 'connectee', '19', '19', 'livraison', '{}', now() + interval '1 year');

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 100000, 500, true);

-- Deux commandes du même jour : l'une à échéance (les conditions du client), l'autre d'un particulier, au livreur.
create function pg_temp.commande(p_nom text, p_client text, p_total bigint) returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, sous_total_millimes, frais_livraison_millimes, total_millimes, transporteur)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id(p_client), 'Walid Hamdi', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'confirmee', p_total - 6000, 6000, p_total, 'Aramex');
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id(p_nom || '_l'), tests.id('A'), tests.id(p_nom), tests.id('gaine'), 'Gaine 25 mm', p_total - 6000, 1, p_total - 6000);
$$;
select pg_temp.commande('pro', 'fiche_client_a', 106000), pg_temp.commande('part', 'fiche_client_ab_a', 56000);
create function tests.cmd(p_nom text) returns public.commandes language sql security definer as $$ select * from public.commandes where id = tests.id(p_nom) $$;
create function pg_temp.num(p_nom text) returns text language sql as $$ select (tests.cmd(p_nom)).numero $$;
select is((tests.cmd('pro')).mode_paiement::text, 'echeance', 'témoin : la commande du professionnel est à échéance');
select is((tests.cmd('part')).mode_paiement::text, 'cod', '… celle du particulier, à la livraison');

-- ---------------------------------------------------------------------
-- Le bordereau, la liste, la fiche, l'acheteur
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create function pg_temp.bordereau(p_nom text) returns jsonb language sql as $$ select public.gestion_bordereaux(tests.id('A'), array[pg_temp.num(p_nom)]) -> 'commandes' -> 0 $$;
select results_eq($$ select b ->> 'paiement', b -> 'reglement' ->> 'moyen', (b -> 'reglement' ->> 'delai')::int from (select pg_temp.bordereau('pro') b) q $$,
  $$ values ('echeance'::text, 'cheque'::text, 30) $$, 'le bordereau : rien à encaisser, et pourquoi');
select is(pg_temp.bordereau('part') -> 'reglement', 'null'::jsonb, '… l''autre s''encaisse, comme avant');
select results_eq($$ select x ->> 'numero', (x ->> 'a_echeance')::boolean from jsonb_array_elements(public.gestion_liste_commandes(tests.id('A'), 'a_preparer') -> 'commandes') x order by 2 desc $$,
  $$ values (pg_temp.num('pro'), true), (pg_temp.num('part'), false) $$, 'la liste des commandes la distingue');
select is(public.gestion_commande(tests.id('A'), pg_temp.num('pro')) -> 'reglement' ->> 'moyen', 'cheque', 'la fiche dit le règlement');
select ok((public.gestion_commande_modifiable(tests.id('A'), pg_temp.num('pro')) ->> 'ok')::boolean, 'à échéance et rien de reçu : ses articles se modifient');
select ok((public.gestion_modifier_livraison(tests.id('A'), pg_temp.num('pro'), '{"ligne1": "2 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', true) ->> 'ok')::boolean, '… son adresse aussi');
select tests.connecte('client_a');
select is((select x -> 'reglement' ->> 'moyen' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = pg_temp.num('pro')), 'cheque', 'l''acheteur lit son règlement dans « Mes commandes »');

-- ---------------------------------------------------------------------
-- Livrées : ce que doit le livreur, ce que doit le client
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_expedier(tests.id('A'), pg_temp.num(x), 'confirmee', 'Aramex', null), public.gestion_livrer(tests.id('A'), pg_temp.num(x), 'expediee') from unnest(array['pro', 'part']) x;
select is((select sum((g ->> 'total_millimes')::bigint)::bigint from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'a_recevoir') g), 56000::bigint, 'le livreur ne doit que ce qu''il a encaissé');
select throws_like($$ select public.gestion_enregistrer_versement(tests.id('A'), 'Aramex', array[pg_temp.num('pro')], 106000, current_date) $$, '%rien à encaisser%', 'son argent n''entre pas dans un versement');
select results_eq($$ select (c ->> 'encaisse')::bigint, (c -> 'du' ->> 'du_millimes')::bigint from (select public.gestion_client(tests.id('A'), tests.id('fiche_client_a')::text) -> 'chiffres' c) q $$,
  $$ values (0::bigint, 106000::bigint) $$, 'la fiche du client : rien d''encaissé, 106 dus');
select is((select (x ->> 'encaisse')::bigint from jsonb_array_elements(public.gestion_liste_clients(tests.id('A')) -> 'clients') x where x ->> 'id' = tests.id('fiche_client_a')::text), 0::bigint, 'la liste des clients non plus');
select is((public.gestion_aujourdhui(tests.id('A')) -> 'journee' ->> 'livrees_millimes')::bigint, 56000::bigint, '« encaissés aujourd''hui » : ce qui l''est');
create function pg_temp.argent() returns jsonb language sql as $$ select public.gestion_chiffres_periode(tests.id('A'), current_date - 1, current_date + 1) -> 'argent' $$;
select results_eq($$ select (a ->> 'livre_millimes')::bigint, (a ->> 'chez_livreurs_millimes')::bigint, (a ->> 'a_regler_millimes')::bigint, (a ->> 'recu_millimes')::bigint from (select pg_temp.argent() a) q $$,
  $$ values (162000::bigint, 56000::bigint, 106000::bigint, 0::bigint) $$, 'le tableau de bord : livré 162 = 56 chez le livreur + 106 chez le client + rien de reçu');

-- ---------------------------------------------------------------------
-- SkanFact : la facture à la livraison, chaque règlement ensuite
-- ---------------------------------------------------------------------
reset role;
create function pg_temp.envois(p_nom text) returns table (genre text, cle text) language sql as $$
  select e.genre, regexp_replace(e.cle, '[0-9a-f-]{36}$', '#') from public.skanfact_envois e where e.commande_id = tests.id(p_nom) and e.etat <> 'annule' order by e.cree_le, e.genre $$;
select results_eq($$ select genre from pg_temp.envois('pro') $$, $$ values ('facture'::text) $$, 'livrée : sa facture part, sans paiement');
select tests.service();
create function pg_temp.file(p_genre text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.skanfact_file(tests.id('A')) -> 'envois') x where x ->> 'genre' = p_genre and x -> 'commande' ->> 'id' = tests.id('pro')::text order by x ->> 'cle' limit 1 $$;
select is(pg_temp.file('facture') -> 'commande' ->> 'statut_paiement', 'en_attente', 'la facture n''est pas dite payée');
select is(pg_temp.file('facture') -> 'commande' ->> 'raison_sociale', 'Bâtiplus SARL', '… au nom de la société');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.num('pro')], 'cheque', 60000, current_date - 1, 'BIAT 0045120') $$, 'un premier chèque');
select lives_ok($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.num('pro')], 'virement', 46000, current_date, 'VIR-1') $$, 'puis un virement');
reset role;
select results_eq($$ select genre, cle from pg_temp.envois('pro') where genre = 'paiement' $$, $$ values ('paiement'::text, 'reglement-#'::text), ('paiement', 'reglement-#') $$, 'deux paiements en file, un par règlement');
select tests.service();
select results_eq($$ select x -> 'reglement' ->> 'moyen', (x -> 'reglement' ->> 'montant')::bigint, x -> 'reglement' ->> 'reference', (x -> 'reglement' ->> 'recu_le')::date
                       from jsonb_array_elements(public.skanfact_file(tests.id('A')) -> 'envois') x where x ->> 'genre' = 'paiement' and x -> 'commande' ->> 'id' = tests.id('pro')::text order by 2 desc $$,
  $$ values ('cheque'::text, 60000::bigint, 'BIAT 0045120'::text, current_date - 1), ('virement', 46000, 'VIR-1', current_date) $$, '… avec leur moyen, leur montant, leur date et leur référence');
select ok((pg_temp.file('facture') ->> 'paiement_a_part')::boolean, 'la facture ne redit pas ces paiements');
select tests.connecte('proprio_a');
select is(public.gestion_annuler_reglement(tests.id('A'), (select (r ->> 'id')::uuid from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'reglements') r where r ->> 'moyen' = 'cheque'), 'erreur') ->> 'skanfact', 'false',
  'annulé avant d''être parti : rien à corriger chez SkanFact');
reset role;
select is((select count(*)::int from pg_temp.envois('pro') where genre = 'paiement'), 1, '… il est sorti de la file');
update public.skanfact_envois set etat = 'fait', fait_le = now(), essais = 1 where commande_id = tests.id('pro') and genre = 'paiement';
select tests.connecte('proprio_a');
select is(public.gestion_annuler_reglement(tests.id('A'), (select (r ->> 'id')::uuid from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'reglements') r where r ->> 'moyen' = 'virement'), 'impaye') ->> 'skanfact', 'true',
  'déjà parti : l''écran dira de le corriger là-bas');

-- Réglée d'avance, avant toute facture : les deux partent quand elle est livrée.
reset role;
select pg_temp.commande('avance', 'fiche_client_a', 26000);
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.num('avance')], 'virement', 26000, current_date, 'VIR-2') $$, 'un virement avant la livraison');
select is((tests.cmd('avance')).statut_paiement::text, 'paye', 'payée d''avance');
select ok(not (public.gestion_commande_modifiable(tests.id('A'), pg_temp.num('avance')) ->> 'ok')::boolean, 'réglée : ses articles ne changent plus');
select public.gestion_expedier(tests.id('A'), pg_temp.num('avance'), 'confirmee', 'Aramex', null), public.gestion_livrer(tests.id('A'), pg_temp.num('avance'), 'expediee');
reset role;
select results_eq($$ select genre from pg_temp.envois('avance') order by 1 $$, $$ values ('facture'::text), ('paiement') $$, 'livrée : la facture et son paiement');

-- Refusée après un virement : à rendre.
select pg_temp.commande('refusee', 'fiche_client_a', 16000);
select tests.connecte('proprio_a');
select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.num('refusee')], 'virement', 16000, current_date, 'VIR-3');
select public.gestion_expedier(tests.id('A'), pg_temp.num('refusee'), 'confirmee', 'Aramex', null);
select public.gestion_refuser(tests.id('A'), pg_temp.num('refusee'), 'expediee', 'client', 'Pas la bonne taille');
select is(public.gestion_reglements_dus(tests.id('A')) -> 'a_rendre' -> 0 ->> 'numero', pg_temp.num('refusee'), 'refusée après son virement : l''argent est à rendre');
select lives_ok($$ select public.gestion_annuler_reglement(tests.id('A'), (select (r ->> 'id')::uuid from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'reglements') r where r ->> 'reference' = 'VIR-3'), 'rendu') $$, 'rendu');
select is(jsonb_array_length(public.gestion_reglements_dus(tests.id('A')) -> 'a_rendre'), 0, '… plus rien à rendre');

-- Un retour sur une commande due : elle doit moins.
reset role;
select pg_temp.commande('retour', 'fiche_client_a', 36000);
select tests.connecte('proprio_a');
select public.gestion_expedier(tests.id('A'), pg_temp.num('retour'), 'confirmee', 'Aramex', null), public.gestion_livrer(tests.id('A'), pg_temp.num('retour'), 'expediee');
select lives_ok($$ select public.gestion_retour_client(tests.id('A'), pg_temp.num('retour'), jsonb_build_array(jsonb_build_object('ligne_id', tests.id('retour_l'), 'quantite', 1)), 'defaut', null, 30000, 'deduit') $$, 'il rapporte la pièce');
select is((public.gestion_reglement_commande(tests.id('A'), pg_temp.num('retour')) ->> 'reste_millimes')::bigint, 6000::bigint, 'il ne doit plus que le reste');
select lives_ok($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.num('retour')], 'especes', 6000, current_date) $$, '… qu''il règle');
select is((tests.cmd('retour')).statut_paiement::text, 'paye', 'soldée');

-- ---------------------------------------------------------------------
-- L'export
-- ---------------------------------------------------------------------
select results_eq($$ select x ->> 'paiement', x ->> 'reglement_moyen', (x ->> 'echeance_le')::date, (x ->> 'regle')::bigint from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x where x ->> 'numero' = pg_temp.num('retour') $$,
  $$ values ('echeance'::text, 'cheque'::text, (now() at time zone 'Africa/Tunis')::date + 30, 6000::bigint) $$, 'les commandes : le moyen, l''échéance, le réglé');
select is((select count(*)::int from jsonb_array_elements(public.gestion_export(tests.id('A'), 'reglements'))), 5, 'les règlements, un par ligne, les annulés compris');
select is((select x ->> 'annule_motif' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'reglements')) x where x ->> 'reference' = 'VIR-1'), 'impaye', '… avec le motif d''un annulé');
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_export(tests.id('A'), 'reglements') $$, '42501', null, 'la confirmation n''exporte pas l''argent');

-- L'argent n'est lu qu'à travers les fonctions.
select tests.connecte('proprio_a');
select is((select count(*)::int from public.reglements) + (select count(*)::int from public.reglement_commandes), 0, 'les tables ne se lisent pas par l''API');
select throws_ok(format($$ insert into public.reglements (boutique_id, moyen, montant_millimes, recu_le, numeros) values (%L, 'cheque', 1, current_date, '{}') $$, tests.id('A')), '42501', null, '… ni ne s''écrivent');

-- L'acheteur : une commande dont une partie est réglée ne s'annule pas toute seule.
reset role;
select pg_temp.commande('mienne', 'fiche_client_a', 46000);
update public.commandes set statut = 'recue' where id = tests.id('mienne');
select tests.connecte('proprio_a');
select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.num('mienne')], 'virement', 10000, current_date);
select tests.connecte('client_a');
select is(public.annuler_ma_commande(tests.id('A'), pg_temp.num('mienne')) ->> 'raison', 'payee', 'le client n''annule pas seul une commande en partie réglée');
reset role;
select is(private.echeance_expiration(tests.id('mienne')), null, 'une commande à échéance ne s''annule pas d''office');

select * from finish();
rollback;
