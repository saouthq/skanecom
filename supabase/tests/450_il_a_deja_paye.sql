-- =====================================================================
-- 450 · « Il a déjà payé » : une commande à payer à la remise, réglée avant
--       (…_il_a_deja_paye ; alpha, Nadia N113, clients N074). Le livreur ne
--       demande rien, l'argent est dans la bonne caisse le bon jour, la vente
--       compte à la livraison ; annulée, elle dit quoi rendre. Et l'argent se
--       recompte au millime : caisse, terminal, banque, livreur, ventes.
-- =====================================================================
begin;
\ir outils.psql

select plan(95);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end $$;
create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.cmd(p_numero text) returns public.commandes language sql security definer as $$
  select * from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;
create function tests.le(p_numero text) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(jsonb_build_object('moyen', r.moyen, 'montant', r.montant_millimes, 'motif', r.annule_motif, 'par', r.rendu_par, 'papier', r.papier_millimes) order by r.annule_le nulls first, r.montant_millimes), '[]')
    from public.reglements r where r.boutique_id = tests.id('A') and p_numero = any (r.numeros) $$;
create function tests.reglement(p_numero text) returns uuid language sql security definer as $$
  select r.id from public.reglements r where r.boutique_id = tests.id('A') and p_numero = any (r.numeros) and r.annule_le is null order by r.created_at desc limit 1 $$;

-- Aujourd'hui à Tunis : la base est à l'heure de Greenwich, et de minuit à une heure elle en est encore à la veille.
create function tests.auj() returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date $$;
create function tests.jour(p date) returns text language sql security definer as $$ select private.jour_dit(p) $$;
create function tests.en_route() returns bigint language sql security definer as $$ select (private.colis_en_route(tests.id('A')) ->> 'en_route_millimes')::bigint $$;

do $$ begin perform tests.cree_utilisateur(u) from unnest(array['compta_a', 'vendeur_a', 'vendeur_2']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable'), (tests.id('A'), tests.id('vendeur_a'), 'vendeur'), (tests.id('A'), tests.id('vendeur_2'), 'vendeur');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-1', '{"couleur": "Grise"}', 34000, 500, true),
  (tests.nouvel_id('broche'), tests.id('A'), tests.id('produit_a'), 'BRO-1', '{"couleur": "Dorée"}', 15000, 500, true);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Commandes au téléphone : 34 et 6 de livraison ; ou à retirer.
create function pg_temp.commande(p_mode text default 'domicile', p_tel text default '20999888') returns text language sql as $$
  select public.gestion_saisir_commande(tests.id('A'), 'cle-450-' || gen_random_uuid()::text, 'telephone', jsonb_build_object('nom', 'Ridha', 'telephone', p_tel),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else jsonb_build_object('mode', p_mode) end,
    '{}', true, null, case when p_mode = 'domicile' then 40000 else 34000 end) ->> 'numero' $$;
create function pg_temp.paye(p_numero text, p_montant bigint, p_moyen text default 'especes', p_le date default null, p_ref text default null, p_lieu text default null, p_cle text default null) returns jsonb language sql as $$
  select public.gestion_deja_paye(tests.id('A'), p_numero, p_moyen, p_montant, p_le, p_ref, p_lieu, p_cle) $$;
create function pg_temp.fiche(p_numero text) returns jsonb language sql as $$ select public.gestion_reglement_commande(tests.id('A'), p_numero) $$;
-- La caisse d'un jour (0 : aujourd'hui), toutes ensemble ou celle d'un magasin.
create function pg_temp.caisse(p_jours integer default 0, p_lieu text default null) returns text language sql as $$
  select concat_ws(' ', coalesce(sum((c ->> 'dans_la_caisse')::bigint), 0), coalesce(sum((c ->> 'carte')::bigint), 0), coalesce(sum((c ->> 'carte_rendue')::bigint), 0))
    from jsonb_array_elements(public.gestion_caisse_periode(tests.id('A'), tests.auj() - p_jours, tests.auj() - p_jours, tests.lieu(p_lieu)) -> 'caisses') c $$;
create temp table n (nom text primary key, numero text);
grant all on n to authenticated, service_role;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function pg_temp.part(p_numero text) returns void language sql as $$
  select public.gestion_expedier(tests.id('A'), p_numero, 'confirmee', 'Aramex', null) $$;
create function pg_temp.livre(p_numero text) returns void language sql as $$
  select pg_temp.part(p_numero); select public.gestion_livrer(tests.id('A'), p_numero, 'expediee') $$;

-- ---------------------------------------------------------------------
-- 1. Le cadeau de Ridha : 40 en espèces, le livreur ne demande rien
-- ---------------------------------------------------------------------
select tests.connecte('vendeur_a');
insert into n select 'ridha', pg_temp.commande();
select is((tests.cmd(pg_temp.n('ridha'))).mode_paiement::text, 'cod', 'payable au livreur');
select is(pg_temp.fiche(pg_temp.n('ridha')) ->> 'a_payer_millimes', '40000', 'la fiche propose de noter 40');
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('ridha'), 30000) $$), 'change', 'un acompte : non, toute la somme');
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('ridha'), 40000, 'traite') $$), 'moyen', 'une traite n''est pas de l''argent reçu');
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('ridha'), 40000, 'especes', tests.auj() + 1) $$), 'date', 'pas demain');
select is(pg_temp.paye(pg_temp.n('ridha'), 40000, 'especes', null, null, null, 'cle-450-ridha-0001') - 'id', '{"montant_millimes": 40000, "partie": false, "rejoue": false}'::jsonb, 'le vendeur note les 40');
select is(pg_temp.paye(pg_temp.n('ridha'), 40000, 'especes', null, null, null, 'cle-450-ridha-0001') ->> 'rejoue', 'true', 'deux appuis : un seul règlement');
select is(tests.le(pg_temp.n('ridha')), '[{"moyen": "especes", "montant": 40000, "motif": null, "par": null, "papier": null}]'::jsonb, 'il n''y en a bien qu''un');
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('ridha'), 40000) $$), 'deja', 'et plus rien à payer');
select is((tests.cmd(pg_temp.n('ridha'))).statut_paiement::text, 'paye', 'elle est payée');
select is((select c ->> 'payee_avance' from jsonb_array_elements(public.gestion_liste_commandes(tests.id('A'), 'toutes') -> 'commandes') c where c ->> 'numero' = pg_temp.n('ridha')), 'true', 'la liste le dit, au lieu de « se règle à échéance »');
select ok(public.gestion_commande(tests.id('A'), pg_temp.n('ridha')) -> 'historique' @> '[{"commentaire": "Règlement reçu avant la remise : 40,000 TND en espèces."}]', 'l''historique le garde');
select is(public.gestion_ma_caisse(tests.id('A')) #>> '{caisse,dans_la_caisse}', null, '(pas encore de magasin : pas de caisse à lui montrer)');
select is(tests.indice($$ select pg_temp.fiche(pg_temp.n('ridha')) $$), null, 'la fiche se lit');
select is(pg_temp.fiche(pg_temp.n('ridha')) ->> 'a_payer_millimes', null, 'et ne propose plus de payer');
select tests.connecte('proprio_a');
select is((select jsonb_build_object('total', x ->> 'total', 'statut', x ->> 'statut_paiement') from jsonb_array_elements(public.gestion_bordereaux(tests.id('A'), array[pg_temp.n('ridha')]) -> 'commandes') x),
  '{"total": "40000", "statut": "paye"}'::jsonb, 'le bordereau la dit payée');
select is(pg_temp.caisse(), '40000 0 0', '40 de plus dans la caisse de ce soir');
select pg_temp.part(pg_temp.n('ridha'));
select is(tests.en_route(), 0::bigint, 'le livreur n''a rien à rapporter');
select public.gestion_livrer(tests.id('A'), pg_temp.n('ridha'), 'expediee');
select is(public.gestion_encaissements(tests.id('A')) -> 'a_recevoir', '[]'::jsonb, 'livrée : rien à attendre d''Aramex');
select is(pg_temp.caisse(), '40000 0 0', 'les 40 ne comptent pas deux fois');
select is(public.gestion_reglements_dus(tests.id('A')) -> 'clients', '[]'::jsonb, 'elle ne doit rien');
select is((public.gestion_bilan_mois(tests.id('A')) ->> 'livre_millimes')::bigint, 40000::bigint, 'la vente est au bilan du mois, livrée');
select lives_ok(format($$ select public.gestion_annuler_reglement(tests.id('A'), %L) $$, tests.reglement(pg_temp.n('ridha'))), 'la direction peut encore corriger une livraison mal notée…');
select is(public.gestion_reglements_dus(tests.id('A')) #>> '{clients,0,du_millimes}', '40000', '… le client doit alors les 40');
select is(public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n('ridha')], 'especes', 40000, tests.auj()) ->> 'reste_millimes', '0', '(il les a payés, finalement)');

-- ---------------------------------------------------------------------
-- 2. Ce que lit le client, et la facture
-- ---------------------------------------------------------------------
insert into n select 'vir', pg_temp.commande();
select pg_temp.paye(pg_temp.n('vir'), 40000, 'virement', tests.auj() - 3, 'VIR 4471');
select is(public.gestion_commande(tests.id('A'), pg_temp.n('vir')) -> 'reglement',
  jsonb_build_object('moyen', 'virement', 'delai', 0, 'echeance_le', null, 'regle_millimes', 40000, 'reste_millimes', 0, 'avance', true, 'a_rendre_millimes', 0, 'regle_le', tests.auj() - 3, 'regle_par', 'virement', 'reference', 'VIR 4471'),
  'payée, le jour, comment, et sa référence');
select is(pg_temp.caisse(3), '0 0 0', 'un virement arrive à la banque : dans aucune caisse');
select ok(public.gestion_commande(tests.id('A'), pg_temp.n('vir')) #> '{historique}' @> jsonb_build_array(jsonb_build_object('commentaire', 'Règlement reçu avant la remise : 40,000 TND par virement (VIR 4471), le ' || tests.jour(tests.auj() - 3) || '.')), 'le jour, quand ce n''est pas aujourd''hui');
select pg_temp.livre(pg_temp.n('vir'));
insert into n select 'facture', public.gestion_faire_facture(tests.id('A'), pg_temp.n('vir'), 'Ridha', '1 rue de Rome, Tunis', true) ->> 'numero';
select ok((public.gestion_facture(tests.id('A'), pg_temp.n('facture')) #> '{contenu,paiement,reglement}') @> jsonb_build_object('regle_le', tests.auj() - 3, 'regle_par', 'virement', 'reference', 'VIR 4471'),
  'la facture peut dire « payée le…, par virement »');

-- ---------------------------------------------------------------------
-- 3. Se tromper, ou rendre : elle se paie de nouveau à la remise
-- ---------------------------------------------------------------------
insert into n select 'erreur', pg_temp.commande();
select tests.connecte('vendeur_a');
select pg_temp.paye(pg_temp.n('erreur'), 40000);
select tests.connecte('vendeur_2');
select isnt(tests.indice(format($$ select public.gestion_annuler_reglement(tests.id('A'), %L) $$, tests.reglement(pg_temp.n('erreur')))), null, 'un autre vendeur ne défait pas ce que son collègue a encaissé');
select tests.connecte('vendeur_a');
select is(public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('erreur'))), '{"montant_millimes": 40000, "skanfact": false, "a_payer": true, "partie": false}'::jsonb, 'celui qui l''a noté, si');
select is((tests.cmd(pg_temp.n('erreur'))).mode_paiement::text || ' ' || (tests.cmd(pg_temp.n('erreur'))).statut_paiement || ' ' || (tests.cmd(pg_temp.n('erreur'))).regle_millimes || ' ' || (tests.cmd(pg_temp.n('erreur'))).payee_avance, 'cod en_attente 0 false', 'le livreur demandera les 40');
select ok(public.gestion_commande(tests.id('A'), pg_temp.n('erreur')) -> 'historique' @> '[{"commentaire": "Règlement annulé (erreur de saisie) : 40,000 TND. Elle se paie de nouveau à la livraison."}]', 'avec sa trace');
select tests.connecte('proprio_a');
select is(pg_temp.caisse(), '40000 0 0', 'jamais entré : la caisse ne garde que les 40 de la première');

-- Rendu un autre jour : entré ce jour-là, ressorti ce jour-ci.
select pg_temp.paye(pg_temp.n('erreur'), 40000, 'especes', tests.auj() - 5);
select is(pg_temp.caisse(5), '40000 0 0', 'reçus il y a cinq jours');
select is(tests.indice(format($$ select public.gestion_annuler_reglement(tests.id('A'), %L, 'rendu', 'carte') $$, tests.reglement(pg_temp.n('erreur')))), 'moyen', 'pas sur une carte : il n''avait pas payé par carte');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('erreur')), 'rendu', 'especes');
select is(pg_temp.caisse(5), '40000 0 0', 'ce jour-là n''a pas bougé');
select is(pg_temp.caisse(), '0 0 0', 'ils sortent de la caisse d''aujourd''hui (40 de Ridha, moins 40)');
select is((tests.cmd(pg_temp.n('erreur'))).mode_paiement::text, 'cod', 'et elle se paie à la remise');

-- La carte, dans le total du terminal.
select pg_temp.paye(pg_temp.n('erreur'), 40000, 'carte', tests.auj() - 5, 'ticket 88');
select is(pg_temp.caisse(5), '40000 40000 0', 'par carte : dans ce que dit le terminal, pas dans le tiroir');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('erreur')), 'rendu');
select is(pg_temp.caisse(), '0 0 40000', 'rien de dit : rendu comme reçu, sur la carte');

-- Un chèque revenu impayé.
select pg_temp.paye(pg_temp.n('erreur'), 40000, 'cheque', null, '0012');
select is(public.gestion_reglements_dus(tests.id('A')) #>> '{a_porter,0,reference}', '0012', 'un chèque : à porter à la banque');
select is(public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('erreur')), 'impaye') ->> 'a_payer', 'true', 'impayé : le livreur la fera payer');

-- ---------------------------------------------------------------------
-- 4. Déjà partie, et qui peut
-- ---------------------------------------------------------------------
select pg_temp.part(pg_temp.n('erreur'));
select is(pg_temp.paye(pg_temp.n('erreur'), 40000, 'virement') ->> 'partie', 'true', 'le colis est en route : l''écran dira de prévenir le livreur');
select is(tests.en_route(), 0::bigint, 'plus rien à attendre de lui');
select is(public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('erreur'))) ->> 'partie', 'true', 'défait en route : pareil');
select public.gestion_refuser(tests.id('A'), pg_temp.n('erreur'), 'expediee', 'client', null);
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('erreur'), 40000) $$), 'change', 'refusée : il n''y a plus rien à payer');
insert into n select 'roles', pg_temp.commande();
select tests.connecte('lecture_a');
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('roles'), 40000) $$), 'role', 'la lecture regarde');
select is(pg_temp.fiche(pg_temp.n('roles')) ->> 'a_payer_millimes', null, 'on ne lui propose rien');
select tests.connecte('proprio_b');
select ok(tests.indice($$ select pg_temp.paye(pg_temp.n('roles'), 40000) $$) is not null, 'une autre boutique non plus');
select tests.connecte('prepa_a');
select lives_ok($$ select pg_temp.paye(pg_temp.n('roles'), 40000) $$, 'la préparation encaisse au comptoir : elle peut');
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_annuler(tests.id('A'), pg_temp.n('roles'), 'confirmee', 'Il a changé d''avis') $$, 'annulée, payée');

-- ---------------------------------------------------------------------
-- 5. Annulée, refusée : ce qui est à rendre
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_reglements_dus(tests.id('A')) -> 'a_rendre', jsonb_build_array(jsonb_build_object('numero', pg_temp.n('roles'), 'client', 'Ridha', 'montant_millimes', 40000, 'statut', 'annulee', 'avance', true)), 'annulée : 40 à rendre');
select is(public.gestion_suites(tests.id('A')) #- '{avance_a_rendre,depuis}' #- '{avance_a_rendre,au_suivi}' -> 'avance_a_rendre', jsonb_build_object('nombre', 1, 'numero', pg_temp.n('roles')), 'Aujourd''hui le dit, avec la commande à ouvrir');
select is(pg_temp.fiche(pg_temp.n('roles')) ->> 'a_rendre_millimes', '40000', 'la fiche le dit aussi');
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('roles'), 30000, 'especes') $$), 'change', 'ni plus ni moins');
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('roles'), 40000, 'avoir') $$), 'moyen', 'comment ?');
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('roles'), 40000, 'carte') $$), 'moyen', 'pas sur une carte');
select is(public.gestion_rendre_avance(tests.id('A'), pg_temp.n('roles'), 40000, 'especes'), '{"montant_millimes": 40000}'::jsonb, 'rendus en espèces');
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('roles'), 40000, 'especes') $$), 'deja', 'deux appuis : rendus une fois');
select is(public.gestion_reglements_dus(tests.id('A')) -> 'a_rendre', '[]'::jsonb, 'plus rien à rendre');
select is((select sum((x ->> 'montant')::bigint) from jsonb_array_elements(tests.le(pg_temp.n('roles'))) x where x ->> 'motif' = 'rendu'), 40000::numeric, 'les 40 sont notés rendus');
insert into n select 'porte', pg_temp.commande();
select pg_temp.paye(pg_temp.n('porte'), 40000, 'virement');
select pg_temp.part(pg_temp.n('porte'));
select public.gestion_refuser(tests.id('A'), pg_temp.n('porte'), 'expediee', 'client', null);
select is(pg_temp.fiche(pg_temp.n('porte')) ->> 'a_rendre_millimes', '40000', 'refusée à la porte : 40 à rendre');
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('porte'), 40000, 'virement');
select is(public.gestion_defaire_geste(tests.id('A'), pg_temp.n('porte')), 'expediee', 'le refus était une erreur : il se défait…');
select is((tests.cmd(pg_temp.n('porte'))).mode_paiement::text || ' ' || tests.en_route(), 'cod 40000', '… et le livreur la fera payer, puisque l''argent est rendu');
select public.gestion_refuser(tests.id('A'), pg_temp.n('porte'), 'expediee', 'client', null);

-- ---------------------------------------------------------------------
-- 6. Changée après le paiement : ce qui manque, ce qui dépasse
-- ---------------------------------------------------------------------
insert into n select 'change', pg_temp.commande();
select pg_temp.paye(pg_temp.n('change'), 40000, 'cheque', tests.auj() - 2, '777');
select is(public.gestion_modifier_commande(tests.id('A'), pg_temp.n('change'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1), jsonb_build_object('variante_id', tests.id('broche'), 'quantite', 1)), false, 55000) ->> 'enregistree', 'true', 'une broche de plus');
select is(pg_temp.fiche(pg_temp.n('change')) ->> 'a_payer_millimes', '15000', 'il reste 15 à payer');
select is((tests.cmd(pg_temp.n('change'))).statut_paiement::text, 'en_attente', 'elle n''est plus toute payée');
select is(pg_temp.paye(pg_temp.n('change'), 15000) ->> 'montant_millimes', '15000', 'il les apporte');
select is(public.gestion_commande(tests.id('A'), pg_temp.n('change')) #>> '{reglement,regle_par}', null, 'deux moyens : on n''en nomme pas un seul');
select is(public.gestion_modifier_commande(tests.id('A'), pg_temp.n('change'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('broche'), 'quantite', 1)), false, 21000) ->> 'enregistree', 'true', 'plus que la broche : 21');
select is(pg_temp.fiche(pg_temp.n('change')) ->> 'a_rendre_millimes', '34000', '34 à lui rendre');
select is(public.gestion_reglements_dus(tests.id('A')) #>> '{a_rendre,0,montant_millimes}', '34000', 'et Encaissements le dit, elle n''est pourtant pas annulée');
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('change'), 34000, 'especes');
select is(tests.le(pg_temp.n('change')), '[{"moyen": "cheque", "montant": 21000, "motif": null, "par": null, "papier": 40000}, {"moyen": "especes", "montant": 15000, "motif": "rendu", "par": "especes", "papier": null}, {"moyen": "cheque", "montant": 19000, "motif": "rendu", "par": "especes", "papier": null}]'::jsonb,
  'le dernier reçu d''abord, et le chèque se partage : 21 gardés, 19 rendus');
select is((select x ->> 'montant_millimes' from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'a_porter') x where x ->> 'reference' = '777'), '40000', 'mais c''est un chèque de 40 qu''on porte à la banque');
select is((tests.cmd(pg_temp.n('change'))).regle_millimes || ' ' || (tests.cmd(pg_temp.n('change'))).statut_paiement, '21000 paye', 'payée, juste');
select is(public.gestion_modifier_livraison(tests.id('A'), pg_temp.n('change'), '{"ligne1": "2 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', false, 21000) ->> 'enregistree', 'true', 'son adresse se corrige, payée');
select tests.connecte('service');
reset role;

-- ---------------------------------------------------------------------
-- 7. Deux magasins : la caisse où l'argent est entré
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
insert into n select 'gabes', pg_temp.commande();
select pg_temp.paye(pg_temp.n('gabes'), 40000, 'especes', tests.auj() - 9, null, tests.lieu('Gabès')::text);
select is(pg_temp.caisse(9, 'Gabès') || ' / ' || pg_temp.caisse(9, 'Sfax'), '40000 0 0 / 0 0 0', 'payée à Gabès : dans la caisse de Gabès');
select is(pg_temp.fiche(pg_temp.n('gabes')) #>> '{reglements,0,lieu}', 'Gabès', 'la fiche le dit');
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('ridha'), 1, 'especes', null, null, 'nulle-part') $$), 'change', '(une commande livrée ne se paie plus d''avance)');
insert into n select 'nulle', pg_temp.commande();
select is(tests.indice(format($$ select pg_temp.paye(pg_temp.n('nulle'), 40000, 'especes', null, null, %L) $$, gen_random_uuid())), 'lieu', 'une caisse qui n''existe pas');

-- ---------------------------------------------------------------------
-- 8. L'échange et l'avoir d'une commande payée d'avance
-- ---------------------------------------------------------------------
insert into n select 'carte', pg_temp.commande();
select pg_temp.paye(pg_temp.n('carte'), 40000, 'carte', tests.auj() - 12, 'ticket 12');
select pg_temp.livre(pg_temp.n('carte'));
select ok(public.gestion_retours_commande(tests.id('A'), pg_temp.n('carte'))::text like '%"carte_millimes": 40000%', 'payée par carte d''avance : la carte peut être recréditée');
select lives_ok($$ select public.gestion_retour_client(tests.id('A'), pg_temp.n('carte'), jsonb_build_array(jsonb_build_object('ligne_id', (public.gestion_retours_commande(tests.id('A'), pg_temp.n('carte')) #>> '{lignes,0,ligne_id}'), 'quantite', 1, 'remettre', true)), 'taille', null, 34000, 'carte') $$, 'elle rapporte le foulard : 34 sur sa carte');
select ok(public.gestion_retours_commande(tests.id('A'), pg_temp.n('carte'))::text not like '%"carte_millimes": 40000%', 'il n''en reste que 6');
select is(split_part(pg_temp.caisse(), ' ', 3), '74000', 'le terminal a rendu 40 et 34 aujourd''hui');

-- ---------------------------------------------------------------------
-- 9. Le compte, au millime : ce qui est entré, moins ce qui est rendu, plus ce que tient le livreur, c'est ce qui est vendu
-- ---------------------------------------------------------------------
insert into n select 'cod', pg_temp.commande();
select pg_temp.livre(pg_temp.n('cod'));
select pg_temp.livre(pg_temp.n('gabes'));
select pg_temp.livre(pg_temp.n('change'));
reset role;
create temp table compte as
  select (select sum(x.especes + x.reglements - x.rendu) from private.caisse_jours(tests.id('A'), tests.auj() - 40, tests.auj()) x) as tiroir,
         (select sum(x.carte - x.carte_rendue) from private.caisse_jours(tests.id('A'), tests.auj() - 40, tests.auj()) x) as terminal,
         -- (chèques et virements : reçus, moins rendus par virement)
         (select coalesce(sum(r.montant_millimes) filter (where r.moyen in ('cheque', 'virement') and (r.annule_le is null or r.rendu_par is not null)), 0)
               - coalesce(sum(r.montant_millimes) filter (where r.rendu_par in ('cheque', 'virement')), 0) from public.reglements r where r.boutique_id = tests.id('A')) as banque,
         (select coalesce(sum(private.du_livreur(c)), 0) from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'livree' and private.par_livreur(c)) as livreur,
         (select sum(c.total_millimes - c.rembourse_millimes) from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'livree' and c.numero in (select numero from n)) as vendu;
grant select on compte to authenticated;
select is((select tiroir || ' ' || terminal || ' ' || banque || ' ' || livreur from compte),
  -- 40 Ridha, 40 − 40, − 40 rendus, + 15 − 34 de la broche, 40 à Gabès, + 40 préparation ; carte 40 − 40, 40 − 34 ; virement 40, chèque 40 gardé en entier ; et 40 chez Aramex.
  '61000 6000 80000 40000', 'dans les caisses, au terminal, à la banque, chez le livreur');
select is((select tiroir + terminal + banque + livreur from compte), (select vendu from compte), 'et la somme fait exactement ce qui est vendu, retours ôtés');
select tests.connecte('proprio_a');
select is((public.gestion_encaissements(tests.id('A')) #>> '{a_recevoir,0,total_millimes}')::bigint, (select livreur from compte)::bigint, 'Encaissements attend du livreur la seule qui se payait à la porte');
select is((public.gestion_bilan_mois(tests.id('A')) ->> 'livre_millimes')::bigint, (select vendu from compte)::bigint, 'le bilan du mois compte les mêmes ventes');
reset role;
select is((private.argent_livre(tests.id('A'), now() - interval '30 days', null, null) ->> 'recu_millimes')::bigint, (select (vendu - livreur) from compte)::bigint, '« encaissé » : tout, sauf ce que tient le livreur');
select is((private.argent_livre(tests.id('A'), now() - interval '30 days', null, null) ->> 'a_regler_millimes')::bigint, 0::bigint, 'personne ne doit rien');
select is((select coalesce(sum(j.ttc), 0) from private.tva_journal(tests.id('A'), tests.auj() - 1, tests.auj(), null) j)::bigint, (select vendu from compte)::bigint, 'la TVA est comptée à la livraison, sur les mêmes ventes');

-- Rien n'a changé pour les règlements d'avant : une ligne sans « rendu_par » ne revient dans aucune caisse.
update public.reglements set rendu_par = null where boutique_id = tests.id('A') and annule_motif = 'rendu' and moyen = 'especes';
select ok(split_part(pg_temp.caisse(5), ' ', 1) = '0', 'rendu avant cette règle : ce jour-là reste comme il était') from (select tests.connecte('proprio_a')) x;
select tests.anonyme();
select throws_ok($$ select public.gestion_deja_paye(tests.id('A'), 'x', 'especes', 1) $$, '42501', null, 'un visiteur n''appelle pas ces gestes');
select throws_ok($$ select public.gestion_rendre_avance(tests.id('A'), 'x', 1, 'especes') $$, '42501', null, 'ni celui-là');
reset role;

select * from finish();
rollback;
