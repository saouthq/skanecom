-- =====================================================================
-- 412 · Annuler une commande déjà partie : ce n'est pas un refus, le stock
--       ne remonte que si le colis est là, l'argent reçu et la facture
--       suivent (…_annuler_apres_le_depart ; alpha, nadia N108)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true'),
  (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"'), (tests.id('A'), 'catalogue.tva_defaut', '"19"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('p_gilet'), tests.id('A'), 'gilet-412', 'Gilet', true);
insert into public.produit_options (boutique_id, produit_id, cle, label_fr) values (tests.id('A'), tests.id('p_gilet'), 'taille', 'Taille');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('gilet'), tests.id('A'), tests.id('p_gilet'), 'GIL-S', '{"taille": "S"}', 60000, 50), (tests.nouvel_id('gilet_m'), tests.id('A'), tests.id('p_gilet'), 'GIL-M', '{"taille": "M"}', 60000, 50);

-- Deux gilets à 60, 7 de livraison : 127, jusqu'à l'étape dite. Le stock en sort avec la ligne.
create function pg_temp.commande(p_nom text, p_jusque text default 'expediee', p_retrait boolean default false) returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, mode_livraison, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes, transporteur)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Yosra Ben Ali', '+21620000001', case when p_retrait then 'retrait' else 'domicile' end, '1 rue de Rome', 'Tunis', 'tunis', 120000, 7000, 127000, 'Rapide-Poste');
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id(p_nom || '_l'), tests.id('A'), tests.id(p_nom), tests.id('gilet'), 'Gilet', 'GIL-S', 60000, 2, 120000);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
  if p_jusque = 'confirmee' then return; end if;
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  if p_jusque = 'livree' then update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom); end if;
end; $$;
create function pg_temp.n(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function pg_temp.c(p_nom text) returns public.commandes language sql stable security definer as $$ select * from public.commandes where id = tests.id(p_nom) $$;
create function pg_temp.stock() returns integer language sql stable security definer as $$ select stock from public.variantes where id = tests.id('gilet') $$;
create function pg_temp.annule(p_nom text, p_cause text, p_colis text, p_motif text default null) returns text language plpgsql as $$
begin
  perform public.gestion_annuler_partie(tests.id('A'), pg_temp.n(p_nom), 'expediee', p_cause, p_colis, p_motif);
  return (pg_temp.c(p_nom)).statut;
end $$;
create function pg_temp.t() returns jsonb language sql stable as $$ select public.gestion_tableau_de_bord(tests.id('A'), 7) -> 'courante' $$;
create function pg_temp.p() returns jsonb language sql stable as $$ select public.gestion_chiffres_periode(tests.id('A'), current_date - 1, current_date + 1) $$;
create function pg_temp.b() returns jsonb language sql stable as $$ select public.gestion_bilan_mois(tests.id('A')) $$;
create function pg_temp.lue(p_nom text) returns jsonb language sql as $$
  select c from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.n(p_nom) $$;
create function pg_temp.bouge(p_nom text) returns integer language sql stable security definer as $$
  select coalesce(sum(delta), 0)::int from public.stock_mouvements where commande_id = tests.id(p_nom) $$;

select pg_temp.commande(x) from unnest('{perdue,client,route,autre,defaite,vendue}'::text[]) x;
select pg_temp.commande('prete', 'expediee', true), pg_temp.commande('pas_partie', 'confirmee');

-- ---------------------------------------------------------------------
-- Qui, quand, et ce qu'il faut dire
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.gestion_annuler_partie(uuid, text, text, text, text, text, date)', 'execute'), 'pas sans se connecter');
select tests.connecte('prepa_a');
select is(tests.indice($$ select pg_temp.annule('perdue', 'perdue', 'perdu') $$), 'role', 'la préparation n''annule pas une vente');
select tests.connecte('proprio_b');
select is(tests.indice($$ select pg_temp.annule('perdue', 'perdue', 'perdu') $$), 'role', 'ni la boutique d''à côté');
select tests.connecte('confirm_a');
select is(tests.indice($$ select pg_temp.annule('perdue', null, 'perdu') $$), 'motif', 'il faut un motif');
select is(tests.indice($$ select pg_temp.annule('perdue', 'autre', 'perdu', ' ') $$), 'motif', '« autre » s''écrit : le client le lit');
select is(tests.indice($$ select pg_temp.annule('perdue', 'jamais_arrivee', null) $$), 'colis', 'et dire où est le colis');
select is(tests.indice($$ select public.gestion_annuler_partie(tests.id('A'), pg_temp.n('pas_partie'), null, 'client', 'revenu') $$), 'change', 'pas encore partie : c''est l''autre geste');
select tests.connecte('proprio_a');
create temp table chiffres as select pg_temp.t() as t, pg_temp.p() as p, pg_temp.b() as b, pg_temp.stock() as stock, public.gestion_client(tests.id('A'), '20000001') as fiche;
reset role;
create temp table refus as select nb_refus from public.clients where id = tests.id('fiche_client_a');

-- ---------------------------------------------------------------------
-- Jamais arrivée, et perdue : le stock ne remonte pas
-- ---------------------------------------------------------------------
insert into public.commande_demandes (boutique_id, commande_id, genre, voie) values (tests.id('A'), tests.id('perdue'), 'a_annuler', 'suivi');
insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (tests.id('A'), tests.id('perdue'), 'retard', 'Je veux annuler maintenant.');
select tests.connecte('confirm_a');
select is(pg_temp.annule('perdue', 'jamais_arrivee', 'perdu'), 'annulee', 'annulée, pas refusée');
select is(tests.indice($$ select pg_temp.annule('perdue', 'jamais_arrivee', 'perdu') $$), 'change', 'deux clics : une seule fois');
select is((pg_temp.c('perdue')).motif_annulation, 'Le colis n''est jamais arrivé', 'avec son vrai motif');
select is((pg_temp.c('perdue')).refus_origine, null, 'et rien d''un refus');
select isnt((pg_temp.c('perdue')).colis_perdu_le, null, 'le colis est perdu');
select is((pg_temp.c('perdue')).stock_reintegre, false, 'ses pièces ne sont pas remises en vente');
select is(pg_temp.stock(), (select stock from chiffres), 'le stock n''a pas bougé');
reset role;
select is((select issue from public.commande_demandes where commande_id = tests.id('perdue') and genre = 'a_annuler'), 'acceptee', 'l''annulation demandée au suivi est faite, pas « classée »');
select is((select traitee_le from public.commande_demandes where commande_id = tests.id('perdue') and genre = 'retard'), null, 'son mot attend toujours une réponse');
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('perdue') and evenement = 'annulee'), 1, 'le client reçoit l''e-mail d''annulation');

-- ---------------------------------------------------------------------
-- À sa demande, et revenue ; et une autre, encore en chemin
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.annule('client', 'client', 'revenu'), 'annulee', 'le client n''en veut plus, le colis est revenu');
select is(pg_temp.stock(), (select stock + 2 from chiffres), 'les deux gilets sont de nouveau en vente');
select is(pg_temp.bouge('client'), 0, 'au journal du stock, sorties puis revenues');
select is(pg_temp.annule('route', 'autre', 'revient', '  Adresse introuvable '), 'annulee', 'celle-ci revient');
select is((pg_temp.c('route')).motif_annulation, 'Adresse introuvable', 'son motif, écrit à la main');
select is(pg_temp.stock(), (select stock + 2 from chiffres), 'le stock attend le colis');
select ok(public.gestion_stock_tableau(tests.id('A')) -> 'retours' @> jsonb_build_array(jsonb_build_object('numero', pg_temp.n('route'), 'pieces', 2, 'annulee', true)), 'le stock l''annonce parmi les colis qui reviennent');
select ok(not public.gestion_stock_tableau(tests.id('A')) -> 'retours' @> jsonb_build_array(jsonb_build_object('numero', pg_temp.n('perdue'))), 'pas celui qui est perdu');
select lives_ok($$ select public.gestion_colis_revenu(tests.id('A'), pg_temp.n('route')) $$, '« Colis revenu »');
select is(pg_temp.stock(), (select stock + 4 from chiffres), 'cette fois il est là');
select is(tests.indice($$ select public.gestion_colis_revenu(tests.id('A'), pg_temp.n('route')) $$), 'change', 'une seule fois');
select is(tests.indice($$ select public.gestion_colis_revenu(tests.id('A'), pg_temp.n('pas_partie')) $$), 'change', 'rien n''est attendu d''une commande pas partie');
select is(pg_temp.annule('autre', 'perdue', 'revient'), 'annulee', 'abîmée en route, elle revient peut-être');
select lives_ok($$ select public.gestion_colis_perdu(tests.id('A'), pg_temp.n('autre')) $$, '… puis finalement non');
select is((pg_temp.c('autre')).stock_reintegre, false, 'rien n''est remonté');
select is(pg_temp.annule('prete', 'client', null), 'annulee', 'prête au magasin : la pièce n''en est jamais sortie');
select is(pg_temp.stock(), (select stock + 6 from chiffres), 'elle remonte sans qu''on le demande');

-- ---------------------------------------------------------------------
-- Ni un refus dans les chiffres, ni dans la fiche du client
-- ---------------------------------------------------------------------
select is((pg_temp.t() ->> 'refusees')::int, (select (t ->> 'refusees')::int from chiffres), 'tableau de bord : aucun refus de plus');
select is(pg_temp.t() -> 'taux_refus', (select t -> 'taux_refus' from chiffres), 'le taux de refus ne bouge pas');
select is(pg_temp.t() -> 'colis_perdus', (select t -> 'colis_perdus' from chiffres), 'ni « dont perdus », qui se lit parmi les refusés');
select is((pg_temp.t() ->> 'annulees')::int - (select (t ->> 'annulees')::int from chiffres), 5, 'cinq annulées');
select is((pg_temp.t() ->> 'annulees_parties')::int, 4, 'dont quatre « après le départ » : le retrait était prêt, pas parti');
select is((pg_temp.p() ->> 'annulees_parties')::int, 4, 'sur une période aussi');
select is((pg_temp.p() ->> 'refusees')::int, (select (p ->> 'refusees')::int from chiffres), 'sans refus');
select is((pg_temp.b() ->> 'annulees_parties') || ' ' || (pg_temp.b() ->> 'annulees_perdues'), '4 2', 'le mois en argent dit les quatre qu''un livreur a portées, dont deux perdues ; pas le retrait au magasin');
select is(public.gestion_client(tests.id('A'), '20000001') #> '{chiffres,refusees}', (select fiche #> '{chiffres,refusees}' from chiffres), 'la fiche du client : aucun refus');
reset role;
select is((select nb_refus from public.clients where id = tests.id('fiche_client_a')), (select nb_refus from refus), 'et son compteur non plus');

-- ---------------------------------------------------------------------
-- Ce que le client lit
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.lue('perdue') ->> 'statut', 'annulee', 'il lit « Annulée »');
select is(pg_temp.lue('perdue') -> 'annulation', '{"par": "boutique", "partie": true, "cause": "jamais_arrivee", "motif": "Le colis n''est jamais arrivé", "revenu": false, "au_suivi": false}'::jsonb, 'et pourquoi');
select is(pg_temp.lue('perdue') ->> 'refus_origine', null, 'jamais « le colis est revenu à la boutique »');
select is(pg_temp.lue('client') -> 'annulation', '{"par": "demande", "partie": true, "cause": "plus_voulue", "motif": "Annulée à la demande du client, avant la livraison", "revenu": true, "au_suivi": false}'::jsonb, 'à sa demande : ce n''est pas la boutique qui annule');

-- ---------------------------------------------------------------------
-- La tournée et le versement du livreur
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select ok(not public.gestion_bordereaux(tests.id('A'), null, 'expediees') -> 'commandes' @> jsonb_build_array(jsonb_build_object('numero', pg_temp.n('perdue'))), 'elle quitte la tournée');
select ok(public.gestion_encaissements(tests.id('A'))::text !~ pg_temp.n('perdue'), 'et n''est attendue dans aucun versement');

-- ---------------------------------------------------------------------
-- L'argent déjà reçu, et la facture faite
-- ---------------------------------------------------------------------
reset role;
select pg_temp.commande('reglee');
update public.commandes set mode_paiement = 'echeance', reglement_moyen = 'virement', reglement_delai = 30, regle_millimes = 50000 where id = tests.id('reglee');
select tests.connecte('proprio_a');
create temp table facture as select public.gestion_faire_facture(tests.id('A'), pg_temp.n('reglee')) ->> 'numero' as numero;
select is(pg_temp.annule('reglee', 'perdue', 'perdu'), 'annulee', 'cinquante dinars d''avance, une facture faite, et le colis se perd');
select ok(public.gestion_reglements_dus(tests.id('A')) -> 'a_rendre' @> jsonb_build_array(jsonb_build_object('numero', pg_temp.n('reglee'), 'montant_millimes', 50000)), 'les cinquante dinars sont à rendre');
select is(public.gestion_reglements_dus(tests.id('A'))::text ~ ('"numero": "' || pg_temp.n('reglee') || '", "statut": "annulee", "total_millimes"'), false, 'et le reste n''est plus réclamé');
reset role;
select results_eq($$ select montant, raison from private.avoirs_a_faire(tests.id('A'), tests.id('reglee')) $$, $$ values (127000::bigint, 'annulee'::text) $$, 'sa facture attend un avoir du même montant');
select tests.connecte('proprio_a');
select isnt(public.gestion_faire_avoir(tests.id('A'), pg_temp.n('reglee')) ->> 'numero', null, 'qui se fait d''un geste');
reset role;
select is((select count(*)::int from private.avoirs_a_faire(tests.id('A'), tests.id('reglee'))), 0, 'et rien ne reste à faire');
select is((select total_millimes from public.factures where commande_id = tests.id('reglee') and genre = 'avoir'), 127000::bigint, 'au millime');

-- ---------------------------------------------------------------------
-- Un échange en route : il se défait, le client garde sa pièce
-- ---------------------------------------------------------------------
select pg_temp.commande('origine', 'livree');
select tests.connecte('proprio_a');
create temp table faits as select public.gestion_echanger(tests.id('A'), pg_temp.n('origine'), 'echange-412-cle-1', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('origine_l'), 'quantite', 1, 'remettre', true)),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('gilet_m'), 'quantite', 1)), 'taille', null, '{"mode": "envoi", "piece": "livreur"}', '{"mode": "especes"}', false, 0, 0) as r;
select isnt((select r ->> 'numero' from faits), null, 'un gilet S contre un M, porté par le livreur');
reset role;
update public.commandes set statut = 'confirmee' where numero = (select r ->> 'numero' from faits) and boutique_id = tests.id('A') and statut <> 'confirmee';
update public.commandes set statut = 'expediee' where numero = (select r ->> 'numero' from faits) and boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_annuler_partie(tests.id('A'), (select r ->> 'numero' from faits), 'expediee', 'client', 'revenu') $$, 'annulé pendant qu''il est en route');
reset role;
select is((select count(*)::int from public.commande_remboursements x join public.commandes e on e.id = x.echange_id where e.numero = (select r ->> 'numero' from faits) and e.boutique_id = tests.id('A')), 0, 'l''échange s''est défait');
select is((select count(*)::int from public.commande_retours where commande_id = tests.id('origine')), 0, 'le client garde sa pièce, plus rien n''est attendu');
select is((select stock from public.variantes where id = tests.id('gilet_m')), 50, 'et le M est de nouveau en vente');

-- ---------------------------------------------------------------------
-- Par erreur : elle se défait
-- ---------------------------------------------------------------------
create temp table avant_defaire as select pg_temp.stock() as stock; grant all on avant_defaire to authenticated;
select tests.connecte('confirm_a');
select is(pg_temp.annule('defaite', 'client', 'revenu'), 'annulee', 'annulée sur la mauvaise commande');
select is(pg_temp.stock(), (select stock + 2 from avant_defaire), 'le stock est remonté');
select is(public.gestion_defaire_geste(tests.id('A'), pg_temp.n('defaite'), 'annulee'), 'expediee', 'le geste se défait');
select is(pg_temp.stock(), (select stock from avant_defaire), 'les gilets repartent avec elle');
select is((pg_temp.c('defaite')).motif_annulation, null, 'sans motif');
select is((pg_temp.c('defaite')).cloturee_at, null, 'elle n''est plus close');
select is((pg_temp.c('defaite')).stock_reintegre, false, 'et son stock est dehors');
reset role;
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('defaite') and evenement = 'annulee'), 0, 'l''e-mail d''annulation ne part pas');
select tests.connecte('confirm_a');
select is(pg_temp.annule('defaite', 'perdue', 'perdu'), 'annulee', 'annulée pour de bon, perdue');
reset role;
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('defaite') and evenement = 'annulee'), 1, 'et le client le sait');
select tests.connecte('confirm_a');
select is(public.gestion_defaire_geste(tests.id('A'), pg_temp.n('defaite'), 'annulee'), 'expediee', '« perdue », dit du même geste, se défait aussi');
select is((pg_temp.c('defaite')).colis_perdu_le, null, 'le colis n''est plus perdu');
select is(pg_temp.stock(), (select stock from avant_defaire), 'rien n''a bougé en stock');
-- Revendues entre-temps : non.
select is(pg_temp.annule('vendue', 'client', 'revenu'), 'annulee', 'une autre, revenue');
reset role;
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = 1 where id = tests.id('gilet');
select set_config('skanecom.ecriture_stock', '', true);
select tests.connecte('confirm_a');
select is(tests.indice($$ select public.gestion_defaire_geste(tests.id('A'), pg_temp.n('vendue'), 'annulee') $$), 'defaire', 'ses pièces sont revendues : elle ne se défait plus');

-- Annulée avant de partir : rien n'a changé.
select lives_ok($$ select public.gestion_annuler(tests.id('A'), pg_temp.n('pas_partie'), 'confirmee', 'Doublon') $$, 'pas partie : l''annulation d''avant');
select is((pg_temp.c('pas_partie')).stock_reintegre, true, 'rend toujours le stock aussitôt');

select * from finish();
rollback;
