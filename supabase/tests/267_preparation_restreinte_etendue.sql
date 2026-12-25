-- =====================================================================
-- 267 · La préparation restreinte tient sa promesse (N023) : les commandes, le
--       catalogue, le stock et le SAV, et rien d'autre de tout le backoffice.
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

insert into public.lieux_stock (id, boutique_id, nom, sert_les_commandes, recoit_les_arrivages) values (tests.nouvel_id('lieu'), tests.id('A'), 'Magasin', true, true);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'legal.raison_sociale', '"Essai A SARL"'), (tests.id('A'), 'compte.obligatoire', 'false')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
create temp table vu (qui text primary key, liste text[]);
grant all on vu to authenticated;

-- Réglage éteint : tout, comme avant.
select tests.connecte('prepa_a');
insert into vu select 'avant', tests.ouvertes();
select ok((select liste from vu where qui = 'avant') @> '{paniers,liste_demandes,liste_avis,codes_promo,soldes,lots,reglages,pages,liste_clients,liste_devis,alertes_retour,avancer_demande}'::text[], 'réglage éteint : la préparation voit tout, comme avant');
select ok((select count(*) from public.reglages) >= 2, 'et lit les réglages');
select is((select a.restreint from public.mes_acces() a where a.boutique_id = tests.id('A')), false, 'l''écran le sait');

reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'equipe.preparation_restreinte', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

select tests.connecte('prepa_a');
insert into vu select 'apres', tests.ouvertes();
select is((select array_agg(x order by x) from unnest((select liste from vu where qui = 'avant')) x where x <> all ((select liste from vu where qui = 'apres')::text[])),
  (select array_agg(f order by f) from unnest('{accueil,alertes_etat,alertes_retour,apercu_soldes,apparence,avancer_demande,avis_etat,client,codes_promo,compte_pro,comptes_pro,conditions,conditions_etat,conditions_version,conseils,demandes_etat,devis,devis_etat,ecrire_a_la_demande,fidelite_client,formule,journal,lettre_etat,liste_avis,liste_clients,liste_demandes,liste_devis,lots,pages,paniers,paniers_etat,pro_etat,promotions_etat,rayons_a_choisir,reglages,search_console,simulation_permise,soldes,visites_etat,vitesse}'::text[]) f),
  'allumé : ceci se ferme, d''un coup');
select ok((select liste from vu where qui = 'apres') @> '{liste_commandes,commande,bordereaux,expedier,livrer,refuser,liste_produits,produit,rayons,attributs,referencement,stock_tableau,inventaire,transferer_stock,sav,liste_sav,avancer_sav,ticket,aujourdhui,ma_caisse}'::text[],
  'elle garde les commandes, sa caisse, le catalogue, le stock, le SAV et l''assistance');
select throws_like($$ select public.gestion_paniers(tests.id('A')) $$, '%seuls les commandes, le catalogue, le stock et le SAV%', 'le refus dit pourquoi : les paniers');
select throws_ok($$ select public.gestion_liste_demandes(tests.id('A'), 'toutes') $$, '42501', null, 'les demandes de contact');
select throws_ok($$ select public.gestion_avancer_demande(tests.id('A'), 'D-1', 'nouvelle', 'en_cours', null) $$, '42501', null, 'ni les lire, ni les prendre');
select throws_ok($$ select public.gestion_liste_avis(tests.id('A')) $$, '42501', null, 'les avis');
select throws_ok($$ select public.gestion_codes_promo(tests.id('A')) $$, '42501', null, 'les codes de réduction');
select throws_ok($$ select public.gestion_soldes(tests.id('A')) $$, '42501', null, 'les prix barrés');
select throws_ok($$ select public.gestion_reglages(tests.id('A')) $$, '42501', null, 'les réglages');
select throws_ok($$ select public.gestion_alertes_retour(tests.id('A')) $$, '42501', null, 'les numéros de ceux qui attendent une pièce');
select is(public.gestion_acces_etat(tests.id('A')) ->> 'fichier_clients', 'false', 'le menu le sait');
select is(public.gestion_coquille(tests.id('A')) -> 'gestion_paniers_etat', 'null'::jsonb, 'et ne montre plus les paniers');
select is((select a.restreint from public.mes_acces() a where a.boutique_id = tests.id('A')), true, 'l''écran aussi');
select is(public.gestion_aujourdhui(tests.id('A')) #> '{modules,avis}', 'null'::jsonb, 'Aujourd''hui ne compte plus les avis');

-- Les lectures directes suivent.
select is((select array_agg(r.cle) from public.reglages r), '{legal.raison_sociale}'::text[], 'des réglages, ceux de ses écrans seulement');
select is((select count(*) from public.clients), 0::bigint, 'aucun client');
select is((select count(*) from public.codes_promo), 0::bigint, 'aucun code');
select ok((select count(*) from public.variantes) > 0, 'les articles, oui');
select is((select array_agg(distinct p.tablename::text) from pg_policies p where p.schemaname = 'public' and p.cmd = 'SELECT' and p.qual ~ 'mes_boutiques(_entieres)?\(''\{[^}]*preparateur' and p.qual not like '%vendeur%'),
  '{catalogue_lot_lignes,catalogue_lots,sav_demandes,sav_evenements}'::text[], 'le SAV et les lots du catalogue');

-- Le reste de l'équipe n'est pas touché, ni la préparation d'une autre boutique.
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_paniers(tests.id('A')) $$, 'la confirmation garde les paniers');
select tests.connecte('lecture_a');
select lives_ok($$ select public.gestion_reglages(tests.id('A')) $$, 'la lecture seule, les réglages');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_liste_clients(tests.id('A')) $$, 'le propriétaire, tout');
reset role;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('B'), tests.id('prepa_a'), 'preparateur');
select tests.connecte('prepa_a');
select lives_ok($$ select public.gestion_reglages(tests.id('B')) $$, 'ailleurs, où le réglage est éteint, elle voit tout');
select throws_ok($$ select public.gestion_reglages(tests.id('A')) $$, '42501', null, 'et toujours pas ici');

select * from finish();
rollback;
