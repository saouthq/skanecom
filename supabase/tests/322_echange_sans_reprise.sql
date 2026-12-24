-- =====================================================================
-- 322 · Remplacer une pièce sans reprendre l'ancienne
--       (…_echange_sans_reprise) : rien à reprendre au livreur, rien en
--       stock ; la demande de SAV se clôt avec ; refusé ou annulé, tout
--       revient. Et le client lit la différence avant de demander.
-- =====================================================================
begin;
\ir outils.psql

select plan(46);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.echange_client_jours', '14')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('assiette'), tests.id('A'), tests.id('cat_a'), 'assiette-322', 'Assiette', true),
  (tests.nouvel_id('housse'),   tests.id('A'), tests.id('cat_a'), 'housse-322',   'Housse',   true);
insert into public.produit_options (boutique_id, produit_id, cle, label_fr) values (tests.id('A'), tests.id('housse'), 'taille', 'Taille');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('v_assiette'), tests.id('A'), tests.id('assiette'), 'ASS-322', '{}', 25000, 10),
  (tests.nouvel_id('v_50'), tests.id('A'), tests.id('housse'), 'HOU-50', '{"taille": "50"}', 49500, 3),
  (tests.nouvel_id('v_40'), tests.id('A'), tests.id('housse'), 'HOU-40', '{"taille": "40"}', 39500, 5),
  (tests.nouvel_id('v_60'), tests.id('A'), tests.id('housse'), 'HOU-60', '{"taille": "60"}', 59500, 2);

-- Six assiettes et deux housses 50, livrées.
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                              sous_total_millimes, frais_livraison_millimes, total_millimes, transporteur)
values (tests.nouvel_id('hajer'), tests.id('A'), tests.id('fiche_client_a'), 'Hajer', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 249000, 7000, 256000, 'Sami');
insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku, prix_unitaire_millimes, quantite, total_ligne_millimes) values
  (tests.nouvel_id('l_assiette'), tests.id('A'), tests.id('hajer'), tests.id('v_assiette'), 'Assiette', null, 'ASS-322', 25000, 6, 150000),
  (tests.nouvel_id('l_housse'),   tests.id('A'), tests.id('hajer'), tests.id('v_50'), 'Housse', '50', 'HOU-50', 49500, 2, 99000);
update public.commandes set statut = 'confirmee' where id = tests.id('hajer');
update public.commandes set statut = 'expediee' where id = tests.id('hajer');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('hajer');

create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('hajer') $$;
create function pg_temp.stock() returns integer language sql security definer as $$ select stock from public.variantes where id = tests.id('v_assiette') $$;
create function pg_temp.demande(p_nom text) returns public.commande_demandes language sql security definer as $$ select * from public.commande_demandes where id = tests.id(p_nom) $$;
create function pg_temp.sav(p_nom text, p_ligne text, p_quantite integer) returns text language sql security definer as $$
  insert into public.sav_demandes (id, boutique_id, client_id, commande_id, ligne_id, produit_nom, description, quantite, rang, numero)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), tests.id('hajer'), tests.id(p_ligne), 'Article', 'Arrivée cassée dans son carton', p_quantite, 90 + length(p_nom), 'SAV-322-' || p_nom)
  returning numero $$;
create function pg_temp.etat_sav(p_nom text) returns text language sql security definer as $$ select concat_ws('/', statut, issue) from public.sav_demandes where id = tests.id(p_nom) $$;
create function pg_temp.echange(p_cle text, p_ligne text, p_contre text, p_remise jsonb, p_raison text default 'defaut', p_simuler boolean default false, p_rendre bigint default 0)
returns jsonb language sql as $$
  select public.gestion_echanger(tests.id('A'), pg_temp.num(), p_cle, jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_ligne), 'quantite', 1, 'remettre', true)),
           jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_contre), 'quantite', 1)), p_raison, null, p_remise, '{"mode": "especes"}', p_simuler, 0, p_rendre) $$;
create temp table faits (qui text primary key, r jsonb); grant all on faits to authenticated;
create function pg_temp.de(p text) returns text language sql as $$ select r ->> 'numero' from faits where qui = p $$;
create function pg_temp.vers(p_numero text, p_statut public.statut_commande) returns void language sql security definer as $$
  update public.commandes set statut = p_statut, refus_origine = case when p_statut = 'refusee' then 'client'::public.origine_refus end where boutique_id = tests.id('A') and numero = p_numero $$;

-- ---------------------------------------------------------------------
-- Ce que lit le client avant de demander
-- ---------------------------------------------------------------------
create temp table vu on commit drop as select private.demandes_pour_acheteur(c) as d from public.commandes c where c.id = tests.id('hajer');
select is((select d #> array['echange_possible', 'restes', tests.id('l_housse')::text] from vu), '2'::jsonb, 'il lui reste deux housses à échanger');
select is((select jsonb_agg(v ->> 'ecart_millimes' order by v ->> 'libelle') from vu, jsonb_array_elements(d #> array['echange_possible', 'versions', tests.id('l_housse')::text]) v),
  '["-10000", "10000"]'::jsonb, 'la 40 : 10 dinars de moins ; la 60 : 10 de plus');

-- ---------------------------------------------------------------------
-- Une assiette cassée, remplacée sans reprise
-- ---------------------------------------------------------------------
select is(pg_temp.sav('une', 'l_assiette', 1), 'SAV-322-une', 'elle a signalé une assiette cassée');
select tests.connecte('proprio_a');
select is(public.gestion_sav(tests.id('A'), 'SAV-322-une') #>> '{ligne,id}', tests.id('l_assiette')::text, 'la demande de SAV dit quelle ligne remplacer');
select is(pg_temp.stock(), 4, 'quatre assiettes en stock');
select is(pg_temp.echange('x', 'l_assiette', 'v_assiette', '{"mode": "envoi", "piece": "garde"}', p_simuler => true) #>> '{nouvelles,0,stock}', '4', 'chiffré : la cassée ne compte pas comme une pièce à redonner');
select is(pg_temp.echange('x', 'l_assiette', 'v_assiette', '{"mode": "place", "piece": "garde"}', p_simuler => true) #>> '{nouvelles,0,stock}', '5', '(sur place, elle est là : elle compte)');
insert into faits select 'une', pg_temp.echange('cle-322-assiette-01', 'l_assiette', 'v_assiette', '{"mode": "envoi", "piece": "garde"}');
select is((select r ->> 'enregistre' from faits where qui = 'une'), 'true', 'l''échange est enregistré');
select is(pg_temp.stock(), 3, 'une neuve est réservée, l''ancienne n''est pas entrée');
select is((public.gestion_echange(tests.id('A'), pg_temp.de('une')) #> '{lui,rendues,0}') - '{id,nom,libelle,quantite,note,en_catalogue}'::text[],
  '{"gardee": true, "attendue": false, "remis_en_stock": false}'::jsonb, 'l''ancienne est gardée : ni attendue, ni remise en vente');
select is(pg_temp.etat_sav('une'), 'resolue/echange', 'sa demande de SAV est résolue : échangée');
select is(public.gestion_sav(tests.id('A'), 'SAV-322-une') #>> '{historique,-1,note}', 'Remplacée par la commande ' || pg_temp.de('une'), '… et dit par quelle commande');
select is(public.gestion_sav(tests.id('A'), 'SAV-322-une') #> '{retour,faits,0,gardee}', 'true'::jsonb, '… et que l''ancienne n''est pas revenue');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.num()) #> '{retours,0,gardee}', 'true'::jsonb, 'la commande d''origine aussi');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.num()) -> 'lignes' @> jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l_assiette'), 'retournees', 1)), true, 'on ne la remplacera pas deux fois');
reset role;
select ok((select e.commentaire like '%le client garde l''ancienne%' from public.commande_evenements e where e.commande_id = tests.id('hajer') order by e.created_at desc, e.id desc limit 1), 'l''historique le dit');
select ok((select t.arrivee_le is null from public.commande_retours t where t.commande_id = tests.id('hajer')), 'elle n''est jamais arrivée');
select is((select private.echange_pour_acheteur(c) - '{echange_de,echanges,rendu}'::text[] from public.commandes c where c.boutique_id = tests.id('A') and c.numero = pg_temp.de('une')),
  '{"gardee": true, "a_rendre": null, "echange_credit_millimes": 25000}'::jsonb, 'le client lit qu''il n''a rien à rendre, et ce que l''ancienne couvre');

-- Annulé avant le départ : tout revient ; pas de pièce à lui payer.
select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_annuler_echange(tests.id('A'), %L, 'rendre', 25000, 'especes') $$, pg_temp.de('une'))), 'suite', 'elle a gardé sa pièce : rien à lui rembourser');
select is(public.gestion_annuler_echange(tests.id('A'), pg_temp.de('une'), 'comme_avant') ->> 'ok', 'true', 'annulé : comme avant');
select is(pg_temp.stock(), 4, 'la neuve revient en vente');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.num()) -> 'lignes' @> jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l_assiette'), 'retournees', 0)), true, 'la commande est entière');

-- Refusé à la porte : l'échange s'efface seul.
insert into faits select 'refus', pg_temp.echange('cle-322-assiette-02', 'l_assiette', 'v_assiette', '{"mode": "envoi", "piece": "garde"}');
select pg_temp.vers(pg_temp.de('refus'), 'expediee');
select pg_temp.vers(pg_temp.de('refus'), 'refusee');
select is((public.gestion_echange(tests.id('A'), pg_temp.de('refus')) #>> '{lui,a_regler}'), 'false', 'refusé : rien à régler');
select is(public.gestion_retours_commande(tests.id('A'), pg_temp.num()) -> 'lignes' @> jsonb_build_array(jsonb_build_object('ligne_id', tests.id('l_assiette'), 'retournees', 0)), true, '… la première pièce compte de nouveau');
select is(pg_temp.etat_sav('une'), 'en_cours', '… et la demande de SAV s''est rouverte : rien n''a été remplacé');
select is(public.gestion_avancer_sav(tests.id('A'), 'SAV-322-une', 'en_cours', 'refusee', 'non_constate', 'Elle les a retrouvées entières') ->> 'statut', 'refusee', '(close)');

-- ---------------------------------------------------------------------
-- La demande de SAV ne se clôt que si l'échange y répond
-- ---------------------------------------------------------------------
reset role;
select is(pg_temp.sav('trois', 'l_assiette', 3), 'SAV-322-trois', 'trois assiettes cassées');
select is(pg_temp.sav('decousue', 'l_housse', 1), 'SAV-322-decousue', 'et une housse décousue');
select tests.connecte('proprio_a');
-- Elle attend aussi une 60, à la place de sa housse 50 : l'assiette n'y répond pas.
reset role;
insert into public.commande_demandes (id, boutique_id, commande_id, genre, ligne_id, variante_id) values (tests.nouvel_id('veut_60'), tests.id('A'), tests.id('hajer'), 'echange', tests.id('l_housse'), tests.id('v_60'));
select tests.connecte('proprio_a');
insert into faits select 'partiel', pg_temp.echange('cle-322-assiette-03', 'l_assiette', 'v_assiette', '{"mode": "envoi", "piece": "garde"}');
select is(pg_temp.etat_sav('trois'), 'nouvelle', 'une sur trois remplacée : la demande reste ouverte');
select is((select traitee_le from pg_temp.demande('veut_60')), null, 'une assiette remplacée ne répond pas à la demande sur la housse');
insert into faits select 'neuve', pg_temp.echange('cle-322-housse-0000', 'l_housse', 'v_50', '{"mode": "envoi", "piece": "garde"}');
select is((select traitee_le from pg_temp.demande('veut_60')), null, 'la même housse, neuve, pour un défaut : elle attend toujours sa 60');
select is(pg_temp.etat_sav('decousue'), 'resolue/echange', 'la housse décousue remplacée : sa demande est close');
select is(public.gestion_annuler_echange(tests.id('A'), pg_temp.de('neuve'), 'comme_avant') ->> 'ok', 'true', '(annulé)');
select is(pg_temp.etat_sav('decousue'), 'en_cours', 'l''échange annulé : la demande de SAV se rouvre');
select is((select e.note from public.sav_evenements e where e.sav_id = tests.id('decousue') order by e.created_at desc, e.statut_apres limit 1) like 'La commande % est annulée : la pièce n''est pas remplacée', true, 'et dit pourquoi');
insert into faits select 'taille', pg_temp.echange('cle-322-housse-0001', 'l_housse', 'v_40', '{"mode": "envoi", "piece": "livreur"}', 'taille', p_rendre => 10000);
select is((select r ->> 'a_rendre_millimes' from faits where qui = 'taille'), '10000', 'la housse 40 : 10 dinars à rendre, comme annoncé');
select is(pg_temp.etat_sav('decousue'), 'en_cours', 'échangée pour la taille, pas pour le défaut : la demande reste ouverte');
select is((public.gestion_echange(tests.id('A'), pg_temp.de('taille')) #> '{lui,rendues,0}') - '{id,nom,libelle,quantite,note,en_catalogue}'::text[],
  '{"gardee": false, "attendue": true, "remis_en_stock": false}'::jsonb, 'celle-là, le livreur la reprend');
select is((select issue from pg_temp.demande('veut_60')), 'acceptee', 'échangée pour la taille, contre une autre que demandé : la boutique a répondu');
reset role;
select is((select private.demandes_pour_acheteur(c) #> array['echange_possible', 'restes', tests.id('l_housse')::text] from public.commandes c where c.id = tests.id('hajer')), '1'::jsonb, 'il lui reste une housse à échanger');
select is(tests.indice($$ update public.commande_retours set gardee = true where attendue and commande_id = tests.id('hajer') $$) is null, false, 'gardée et attendue à la fois : impossible');

-- Le SMS du départ ne demande l'autre pièce que si le livreur l'attend.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.messages_client', '"sms"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select pg_temp.vers(pg_temp.de('partiel'), 'expediee');
select pg_temp.vers(pg_temp.de('taille'), 'expediee');
create temp table envoyes on commit drop as select m from jsonb_array_elements(public.messages_commandes_file(tests.id('A'), 50)) m where m ->> 'evenement' = 'expediee';
select is((select m #> '{commande,a_rendre}' from envoyes where m #>> '{commande,numero}' = pg_temp.de('partiel')), 'false'::jsonb, 'elle garde l''assiette cassée : le SMS ne lui demande rien');
select is((select m #> '{commande,a_rendre}' from envoyes where m #>> '{commande,numero}' = pg_temp.de('taille')), 'true'::jsonb, 'sa housse 50, le livreur la reprend : le SMS le dit');
select ok(not has_function_privilege('anon', 'public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)', 'execute'), 'le visiteur n''échange rien');
select ok(not has_function_privilege('authenticated', 'private.echange_pour_acheteur(public.commandes)', 'execute')
      and not has_function_privilege('authenticated', 'private.demandes_pour_acheteur(public.commandes)', 'execute'), 'les lectures du client restent fermées');
select is((select count(*)::integer from public.commande_retours t where t.boutique_id = tests.id('A') and t.gardee and (t.remis_en_stock or t.attendue)), 0, 'aucune pièce gardée n''est comptée revenue');

select * from finish();
rollback;
