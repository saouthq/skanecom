-- =====================================================================
-- 220 · Les réglages dans leurs deux états : ce que la base fait d'un
--       réglage, essayé allumé ET éteint (un choix : chaque valeur ; un
--       entier : le défaut, une autre valeur, la borne 0). Ce fichier
--       comble les états qu'aucun test ne prouvait ; la matrice
--       (application/essais/couverture-reglages-etats.json) cite, pour
--       chaque réglage, le test qui prouve chaque état.
-- =====================================================================
begin;
\ir outils.psql

select plan(48);

-- ---------------------------------------------------------------------
-- Outils du fichier
-- ---------------------------------------------------------------------
-- L'indice (HINT) d'un refus, ou NULL si la requête passe (ses effets sont toujours annulés).
create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end;
$$;

create function tests.panier(p_variante uuid, p_quantite integer default 1) returns jsonb
language sql as $$ select jsonb_build_array(jsonb_build_object('variante_id', p_variante, 'quantite', p_quantite)) $$;

-- Une commande en invité dans A (une pièce du sac de voyage), comme la vitrine la passe.
create function tests.passer(p_cle text, p_telephone text, p_passage text default null) returns jsonb
language sql as $$
  select public.passer_commande(tests.id('A'), p_cle, tests.panier(tests.id('v_220')),
    jsonb_build_object('nom', 'Amel Ben Salah', 'telephone', p_telephone, 'accepte_conditions', true),
    jsonb_build_object('ligne1', '12 rue de Marseille', 'ville', 'Tunis', 'gouvernorat', 'tunis'),
    (public.devis_commande(tests.id('A'), tests.panier(tests.id('v_220')), 'tunis') ->> 'total_millimes')::bigint,
    null, null, p_passage)
$$;

-- Une commande de la vitrine écrite directement (les déclencheurs jouent).
create function tests.commande_vitrine(p_nom text, p_fiche text, p_total bigint default 189000) returns uuid
language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville,
                                livraison_gouvernorat, origine, sous_total_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id(p_fiche), 'Client essai', '+21620000001', '1 rue de Rome', 'Tunis',
          'tunis', 'vitrine', p_total, p_total)
  returning id
$$;

create function tests.demande(p_boutique text, p_sujet text, p_empreinte text) returns jsonb
language sql as $$
  select public.contact_envoyer(tests.id(p_boutique), 'Salma Ben Youssef', '22 334 455', null, p_sujet,
                                'Un appartement à repenser avant l''été.', null, '/contact', p_empreinte)
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Un sac de voyage bien approvisionné ; A prend les invités.
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('p_220'), tests.id('A'), tests.id('cat_a'), 'sac-voyage-220', 'Sac de voyage', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('v_220'), tests.id('A'), tests.id('p_220'), 'SAC-220', '{}', 10000, 1000);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false');


-- ---------------------------------------------------------------------
-- commande.courriel_equipe : l'équipe prévenue de chaque commande de la
-- vitrine et de chaque annulation par le client — ou non
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'commande.courriels_client', 'true'), (tests.id('A'), 'commande.annulation_client', 'true');
select tests.commande_vitrine('cmd_equipe_coupe', 'fiche_client_a');
select is((select array_agg(evenement order by evenement) from public.courriels_commandes where commande_id = tests.id('cmd_equipe_coupe')),
  array['recue'], 'commande.courriel_equipe coupé (défaut) : une commande de la vitrine prévient le client, pas l''équipe');

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true');
select tests.commande_vitrine('cmd_equipe_allume', 'fiche_client_a');
select is((select array_agg(evenement order by evenement) from public.courriels_commandes where commande_id = tests.id('cmd_equipe_allume')),
  array['equipe', 'recue'], 'commande.courriel_equipe allumé : l''équipe est prévenue de la commande de la vitrine');

-- L'annulation par le client lui-même.
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'commande.courriel_equipe';
select numero as n_equipe_coupe from public.commandes where id = tests.id('cmd_equipe_coupe') \gset
select numero as n_equipe_allume from public.commandes where id = tests.id('cmd_equipe_allume') \gset
select tests.connecte('client_a');
select is(public.annuler_ma_commande(tests.id('A'), :'n_equipe_coupe') ->> 'ok', 'true', 'le client annule sa commande reçue');
reset role;
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('cmd_equipe_coupe') and evenement = 'equipe_annulee'), 0,
  'commande.courriel_equipe coupé : l''annulation par le client ne part pas à l''équipe');
update public.reglages set valeur = 'true' where boutique_id = tests.id('A') and cle = 'commande.courriel_equipe';
select tests.connecte('client_a');
select is(public.annuler_ma_commande(tests.id('A'), :'n_equipe_allume') ->> 'ok', 'true', 'il annule l''autre');
reset role;
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('cmd_equipe_allume') and evenement = 'equipe_annulee'), 1,
  'commande.courriel_equipe allumé : l''annulation par le client part à l''équipe');


-- ---------------------------------------------------------------------
-- commande.messages_client : chaque valeur (« aucun » et « sms » : test 159)
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.messages_client', '"whatsapp"');
update public.commandes set statut = 'confirmee' where id = tests.id('commande_ab_a');
select is((select evenement || '/' || canal from public.messages_commandes where commande_id = tests.id('commande_ab_a')), 'confirmee/whatsapp',
  'commande.messages_client = whatsapp : « confirmée » part par WhatsApp');
update public.reglages set valeur = '"aucun"' where boutique_id = tests.id('A') and cle = 'commande.messages_client';
update public.commandes set statut = 'expediee' where id = tests.id('commande_ab_a');
select is((select count(*)::int from public.messages_commandes where commande_id = tests.id('commande_ab_a') and evenement = 'expediee'), 0,
  'commande.messages_client = aucun, choisi : l''étape suivante ne part plus');


-- ---------------------------------------------------------------------
-- fidelite.actif, fidelite.palier_millimes et fidelite.remise_pourcentage
-- (Promotions ouvert : un bon est un code promo ; 600 TND livrés, au-dessus
-- du palier par défaut de 500 TND)
-- ---------------------------------------------------------------------
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict do nothing;
select tests.commande_vitrine('cmd_fid_coupe', 'fiche_client_a', 600000);
update public.commandes set statut = 'livree' where id = tests.id('cmd_fid_coupe');
select is((select count(*)::int from public.fidelite_bons where client_id = tests.id('fiche_client_a')), 0,
  'fidelite.actif coupé (défaut) : 600 TND livrés, Promotions ouvert, aucun bon');
select tests.connecte('client_a');
select is((public.ma_fidelite(tests.id('A')) ->> 'actif')::boolean, false, 'fidelite.actif coupé : la cliente ne voit aucun programme');
reset role;

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'fidelite.actif', 'true');
select results_eq($$ select private.reglage(tests.id('A'), 'fidelite.palier_millimes'), private.reglage(tests.id('A'), 'fidelite.remise_pourcentage') $$,
  $$ values ('500000'::jsonb, '5'::jsonb) $$, 'fidelite.palier_millimes et fidelite.remise_pourcentage : rien de réglé, leurs défauts (500 TND, 5 %)');
select tests.commande_vitrine('cmd_fid_allume', 'fiche_client_ab_a', 600000);
update public.commandes set statut = 'livree' where id = tests.id('cmd_fid_allume');
select results_eq($$ select b.palier, p.valeur::int from public.fidelite_bons b join public.codes_promo p on p.id = b.code_promo_id
                     where b.client_id = tests.id('fiche_client_ab_a') $$,
  $$ values (1, 5) $$,
  'fidelite.actif allumé : 600 TND livrés franchissent le palier par défaut (fidelite.palier_millimes, 500 TND) : un bon de 5 % (fidelite.remise_pourcentage par défaut)');
select tests.connecte('client_ab');
select results_eq($$ select (f ->> 'palier')::bigint, (f ->> 'remise')::int, (f ->> 'reste')::bigint from (select public.ma_fidelite(tests.id('A')) f) x $$,
  $$ values (500000::bigint, 5, 400000::bigint) $$,
  'la cliente lit le palier par défaut (500 TND), la remise par défaut (5 %) et ce qui lui manque pour le suivant');
reset role;


-- ---------------------------------------------------------------------
-- commande.mode_confirmation = telephonique (défaut) et
-- commande.max_en_attente à une autre valeur que 3 ou 0
-- ---------------------------------------------------------------------
select is(private.reglage(tests.id('A'), 'commande.mode_confirmation'), '"telephonique"'::jsonb,
  'commande.mode_confirmation : rien de réglé, le défaut (telephonique)');
select tests.anonyme();
create temp table premiere on commit drop as select tests.passer('essai-220-attente-1-a', '20 220 001') as r;
reset role;
select is((select statut::text from public.commandes c, premiere p where c.boutique_id = tests.id('A') and c.numero = p.r ->> 'numero'), 'recue',
  'commande.mode_confirmation = telephonique (défaut) : la commande attend l''appel, reçue');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.max_en_attente', '1');
select tests.anonyme();
select is(tests.indice($$ select tests.passer('essai-220-attente-1-b', '20 220 001') $$), 'en_attente',
  'commande.max_en_attente = 1 : une commande attend déjà pour ce numéro, la deuxième est refusée');
select is(tests.indice($$ select tests.passer('essai-220-attente-2-a', '20 220 002') $$), null,
  'commande.max_en_attente = 1 : un autre numéro commande');
reset role;


-- ---------------------------------------------------------------------
-- commande.max_par_visiteur, à sa valeur par défaut (10 par heure)
-- ---------------------------------------------------------------------
select is(private.reglage(tests.id('A'), 'commande.max_par_visiteur'), '10'::jsonb, 'commande.max_par_visiteur : rien de réglé, le défaut (10)');
insert into private.visiteurs_gestes (boutique_id, geste, empreinte)
  select tests.id('A'), 'commande', private.empreinte_visiteur(tests.id('A'), 'ip-220') from generate_series(1, 9);
select tests.service();
select public.commande_passage(tests.id('A'), 'ip-220') as p220a \gset
select public.commande_passage(tests.id('A'), 'ip-220') as p220b \gset
select tests.anonyme();
select is(tests.passer('essai-220-visiteur-10', '20 220 010', :'p220a') ->> 'rejouee', 'false',
  'commande.max_par_visiteur par défaut (10) : neuf commandes dans l''heure, la dixième passe');
select is(tests.indice(format($$ select tests.passer('essai-220-visiteur-11', '20 220 011', %L) $$, :'p220b')), 'essais',
  'commande.max_par_visiteur par défaut (10) : la onzième du même visiteur est refusée');
reset role;


-- ---------------------------------------------------------------------
-- stock.retour_au_colis_revenu coupé (défaut) : le refus rend le stock
-- aussitôt (allumé : test 153, le stock attend « Colis revenu »)
-- ---------------------------------------------------------------------
select is(private.reglage(tests.id('A'), 'stock.retour_au_colis_revenu'), 'false'::jsonb, 'stock.retour_au_colis_revenu : rien de réglé, le défaut (coupé)');
select numero as n_refus from public.commandes where id = tests.id('commande_a') \gset
select stock as stock_avant from public.variantes where id = tests.id('variante_a') \gset
select tests.connecte('confirm_a');
select public.gestion_appel(tests.id('A'), :'n_refus', 'appel', 'confirmee', null);
reset role; select tests.connecte('prepa_a');
select public.gestion_expedier(tests.id('A'), :'n_refus', 'confirmee', 'Aramex', null);
reset role; select tests.connecte('confirm_a');
select lives_ok(format('select public.gestion_refuser(%L, %L, ''expediee'', ''client'', null)', tests.id('A'), :'n_refus'),
  'le colis est refusé à la livraison');
reset role;
select ok((select stock_reintegre and statut = 'refusee' from public.commandes where id = tests.id('commande_a'))
      and (select stock from public.variantes where id = tests.id('variante_a')) = :stock_avant + 1,
  'stock.retour_au_colis_revenu coupé (défaut) : le refus rend la pièce au stock aussitôt, sans attendre le colis');


-- ---------------------------------------------------------------------
-- stock.lieux : l'onglet « Lieux » du stock (lib/gestion/stock.ts, lieuxActifs)
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is((public.gestion_lieux(tests.id('A')) ->> 'actif')::boolean, false, 'stock.lieux coupé (défaut) : un seul stock, pas d''onglet « Lieux »');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true');
select tests.connecte('proprio_a');
select is((public.gestion_lieux(tests.id('A')) ->> 'actif')::boolean, true, 'stock.lieux allumé : les lieux s''ouvrent, l''onglet « Lieux » paraît');
reset role;


-- ---------------------------------------------------------------------
-- paiement.konnect_actif : compte branché, module ouvert, paiement à la
-- livraison coupé — seul le réglage décide
-- ---------------------------------------------------------------------
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'paiement_en_ligne') on conflict do nothing;
select tests.service();
select public.konnect_brancher(tests.id('A'), tests.id('proprio_a'), '5f7a209aeb3f76490ac4a3d1', 'chiffre-de-test-xxxxxxxxxxxx', 'wXyZ', 'essai');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.cod_actif', 'false');
select ok(not private.konnect_pret(tests.id('A')), 'paiement.konnect_actif coupé (défaut) : le compte branché ne suffit pas, Konnect n''est pas prêt');
select tests.anonyme();
select is(tests.indice($$ select tests.passer('essai-220-konnect-coupe', '20 220 021') $$), 'paiement',
  'paiement.konnect_actif coupé, paiement à la livraison coupé : rien ne se commande');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.konnect_actif', 'true');
select ok(private.konnect_pret(tests.id('A')), 'paiement.konnect_actif allumé : Konnect est prêt');
select tests.anonyme();
select is(tests.indice($$ select tests.passer('essai-220-konnect-allume', '20 220 022') $$), null,
  'paiement.konnect_actif allumé : la commande part, payée en ligne ensuite');
reset role;
delete from public.reglages where boutique_id = tests.id('A') and cle in ('paiement.cod_actif', 'paiement.konnect_actif');


-- ---------------------------------------------------------------------
-- commande.prefixe_numero : rempli, vide
-- ---------------------------------------------------------------------
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat)
values (tests.nouvel_id('cmd_prefixe'), tests.id('A'), tests.id('fiche_invite_a'), 'Invité', '+21620000003', '1 rue de Rome', 'Tunis', 'tunis');
select ok((select numero from public.commandes where id = tests.id('cmd_prefixe')) ~ '^MAY-[0-9]{4}-[0-9]{5}$',
  'commande.prefixe_numero rempli (« MAY ») : MAY-2026-00…');
delete from public.reglages where boutique_id = tests.id('A') and cle = 'commande.prefixe_numero';
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat)
values (tests.nouvel_id('cmd_sans_prefixe'), tests.id('A'), tests.id('fiche_invite_a'), 'Invité', '+21620000003', '1 rue de Rome', 'Tunis', 'tunis');
select ok((select numero from public.commandes where id = tests.id('cmd_sans_prefixe')) ~ '^ESS-[0-9]{4}-[0-9]{5}$',
  'commande.prefixe_numero vide : les trois premières lettres de la boutique (essai-a → ESS-2026-00…)');


-- ---------------------------------------------------------------------
-- livraison.mode_frais, livraison.frais_fixes_millimes,
-- livraison.seuil_gratuite_millimes (B : rien de réglé ; sa zone, Sfax, 5 TND)
-- ---------------------------------------------------------------------
select tests.anonyme();
select is(public.frais_livraison_millimes(tests.id('B'), 'sfax', 100000), 7000::bigint,
  'livraison.mode_frais = fixe (défaut) : le tarif fixe partout, même là où une zone existe');
select is(public.frais_livraison_millimes(tests.id('B'), 'tunis', 100000), 7000::bigint,
  'livraison.frais_fixes_millimes par défaut : 7,000 TND');
select is(public.frais_livraison_millimes(tests.id('B'), 'tunis', 50000000), 7000::bigint,
  'livraison.seuil_gratuite_millimes par défaut (0) : jamais offerte, même pour 50 000 TND d''articles');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('B'), 'livraison.mode_frais', '"zone"');
select tests.anonyme();
select results_eq($$ select public.frais_livraison_millimes(tests.id('B'), 'sfax', 100000), public.frais_livraison_millimes(tests.id('B'), 'tunis', 100000) $$,
  $$ values (5000::bigint, 7000::bigint) $$,
  'livraison.mode_frais = zone : le tarif de la zone (Sfax, 5,000) ; hors zone, le tarif fixe');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('B'), 'livraison.frais_fixes_millimes', '8000');
select tests.anonyme();
select is(public.frais_livraison_millimes(tests.id('B'), 'tunis', 100000), 8000::bigint,
  'livraison.frais_fixes_millimes = 8 000 : 8,000 TND hors zone');
reset role;
update public.reglages set valeur = '0' where boutique_id = tests.id('B') and cle = 'livraison.frais_fixes_millimes';
select tests.anonyme();
select is(public.frais_livraison_millimes(tests.id('B'), 'tunis', 100000), 0::bigint,
  'livraison.frais_fixes_millimes = 0 : la livraison au tarif fixe est offerte');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('B'), 'livraison.seuil_gratuite_millimes', '300000');
select tests.anonyme();
select results_eq($$ select public.frais_livraison_millimes(tests.id('B'), 'sfax', 299999), public.frais_livraison_millimes(tests.id('B'), 'sfax', 300000) $$,
  $$ values (5000::bigint, 0::bigint) $$,
  'livraison.seuil_gratuite_millimes = 300 000 : la zone se paie sous le seuil, offerte dès le seuil');
reset role;


-- ---------------------------------------------------------------------
-- livraison.supplement_poids : le devis, une tranche posée
-- ---------------------------------------------------------------------
insert into public.tranches_poids (boutique_id, jusqu_a_grammes, supplement_millimes) values (tests.id('B'), null, 4000);
update public.variantes set poids_grammes = 9000 where id = tests.id('variante_b');
select tests.anonyme();
select is(coalesce((public.devis_commande(tests.id('B'), tests.panier(tests.id('variante_b')), 'sfax') ->> 'supplement_poids_millimes')::bigint, 0), 0::bigint,
  'livraison.supplement_poids coupé (défaut) : une tranche existe, le colis de 9 kg ne paie rien de plus');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('B'), 'livraison.supplement_poids', 'true');
select tests.anonyme();
select results_eq($$ select (d ->> 'supplement_poids_millimes')::bigint, (d ->> 'frais_livraison_millimes')::bigint
                      from (select public.devis_commande(tests.id('B'), tests.panier(tests.id('variante_b')), 'sfax') d) x $$,
  $$ values (4000::bigint, 9000::bigint) $$,
  'livraison.supplement_poids allumé : la tranche s''ajoute aux frais de la zone (5 + 4 TND)');
reset role;


-- ---------------------------------------------------------------------
-- vitrine.contact_sujets : vide, rempli
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'vitrine.formulaire_contact', 'true'),
  (tests.id('A'), 'vitrine.contact_sujets', to_jsonb(E'Cuisine\nBureaux'::text)),
  (tests.id('B'), 'vitrine.formulaire_contact', 'true');
select tests.service();
select is(tests.indice($$ select tests.demande('B', 'Cuisine', 'poste-220-1') $$), 'sujet',
  'vitrine.contact_sujets vide : la boutique ne propose aucun objet, un objet envoyé est refusé');
select ok(tests.demande('B', null, 'poste-220-2') ? 'numero', 'vitrine.contact_sujets vide : la demande sans objet part');
select ok(tests.demande('A', 'Cuisine', 'poste-220-3') ? 'numero', 'vitrine.contact_sujets rempli : un objet de la liste part');
select is(tests.indice($$ select tests.demande('A', 'Yacht', 'poste-220-4') $$), 'sujet',
  'vitrine.contact_sujets rempli : un objet hors de la liste est refusé');
reset role;


-- ---------------------------------------------------------------------
-- vitrine.prix_masques : le flux Google (…_reglages_deux_etats) —
-- les prix masqués n'existent qu'en site vitrine
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'seo.flux_google', 'true');
select tests.anonyme();
select cmp_ok((select count(*) from public.vitrine_flux(tests.id('A'))), '>', 0::bigint,
  'vitrine.prix_masques coupé (défaut) : le flux Google liste les produits');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'vitrine.prix_masques', 'true');
select tests.anonyme();
select cmp_ok((select count(*) from public.vitrine_flux(tests.id('A'))), '>', 0::bigint,
  'vitrine.prix_masques allumé sur une boutique en ligne : sans effet, ses prix se voient, son flux reste publié');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'vitrine.site_vitrine', 'true');
select tests.anonyme();
select is((select count(*) from public.vitrine_flux(tests.id('A'))), 0::bigint,
  'vitrine.prix_masques allumé en site vitrine : ni prix ni flux');
reset role;
delete from public.reglages where boutique_id = tests.id('A') and cle = 'vitrine.prix_masques';
select tests.anonyme();
select cmp_ok((select count(*) from public.vitrine_flux(tests.id('A'))), '>', 0::bigint,
  'vitrine.prix_masques coupé en site vitrine : les prix se voient, le flux est publié');
reset role;

select * from finish();
rollback;
