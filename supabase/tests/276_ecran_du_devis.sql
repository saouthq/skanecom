-- =====================================================================
-- 276 · L'écran du devis : la marge, ce qui manque, le client cherché (N038)
-- =====================================================================
begin;
\ir outils.psql

select plan(36);

update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'devis'), (tests.id('A'), 'comptes_pro');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true'), (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'paiement.echeance', 'true');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 57000, 0, true);
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('gaine'), 55500);
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), tests.id('gaine'), 40000);

-- Deux lieux : 10 gaines à Sfax, 4 à Gabès ; 50 attendues.
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Sfax', true, true), public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Gabès', false, false);
create temp table lieux as select l ->> 'id' as id, l ->> 'nom' as nom from jsonb_array_elements(public.gestion_lieux(tests.id('A')) -> 'lieux') l;
select public.gestion_reception_lieu(tests.id('A'), (select id::uuid from lieux where nom like '%Sfax'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 10)), 'Essai'),
       public.gestion_reception_lieu(tests.id('A'), (select id::uuid from lieux where nom like '%Gabès'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 4)), 'Essai'),
       public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Arrivage de janvier', current_date + 12, jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 50)), null);
select is(public.gestion_enregistrer_devis(tests.id('A'), null, 'cle-ecran-devis-00001', '{"telephone": "22 333 444", "raison_sociale": "Bâtiplus SARL", "nom": "Walid Hamdi"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 60, 'prix_millimes', 55600)), '{"frais": 60000}', false) ->> 'numero', 'DEV-00001', 'un devis de 60 gaines');

create function pg_temp.ligne() returns jsonb language sql as $$ select public.gestion_devis(tests.id('A'), 'DEV-00001') -> 'lignes' -> 0 $$;
select is((pg_temp.ligne() ->> 'stock')::int, 14, 'la ligne : 14 en stock pour 60');
select is((select string_agg(l ->> 'nom' || ' ' || (l ->> 'quantite'), ', ') from jsonb_array_elements(pg_temp.ligne() -> 'lieux') l where l ->> 'nom' like 'Magasin%'), 'Magasin Sfax 10, Magasin Gabès 4', '… où elles sont');
select results_eq($$ select a ->> 'nom', (a ->> 'quantite')::int, (a ->> 'date_prevue')::date from jsonb_array_elements(pg_temp.ligne() -> 'attendu') a $$, $$ values ('Arrivage de janvier'::text, 50, current_date + 12) $$, '… et ce qui est attendu');
select is((pg_temp.ligne() ->> 'tva')::int, 19, 'son taux de TVA');
select is((pg_temp.ligne() ->> 'prix_pro_millimes')::bigint, 55500::bigint, 'son prix pro');

-- ---------------------------------------------------------------------
-- La marge : à qui voit déjà les prix d'achat
-- ---------------------------------------------------------------------
select is(pg_temp.ligne() -> 'achat_millimes', 'null'::jsonb, 'les achats ne sont pas suivis : pas de prix d''achat');
select is(public.gestion_devis(tests.id('A'), 'DEV-00001') ->> 'marge', 'false', '… ni de marge');
select is((select count(*)::int from jsonb_array_elements(public.gestion_devis(tests.id('A'), 'DEV-00001') -> 'remise' -> 'lieux') x where x ->> 'nom' like 'Magasin%'), 2, 'pour noter un accord : ses magasins, si le client emporte tout');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');
select tests.connecte('proprio_a');
select is((pg_temp.ligne() ->> 'achat_millimes')::bigint, 40000::bigint, 'suivis : la direction voit le prix d''achat');
select is((select (v ->> 'achat_millimes')::bigint from jsonb_array_elements(public.gestion_devis_catalogue(tests.id('A')) -> 'produits') p, jsonb_array_elements(p -> 'variantes') v where v ->> 'sku' = 'GAINE-25'), 40000::bigint, '… au catalogue du devis aussi');
select tests.connecte('confirm_a');
select is(pg_temp.ligne() -> 'achat_millimes', 'null'::jsonb, 'la confirmation non');
select is(public.gestion_devis(tests.id('A'), 'DEV-00001') ->> 'marge', 'false', '… l''écran ne lui en parle pas');
select results_eq($$ select v -> 'achat_millimes', (v ->> 'prix_pro_millimes')::bigint, (v ->> 'stock')::int from jsonb_array_elements(public.gestion_devis_catalogue(tests.id('A')) -> 'produits') p, jsonb_array_elements(p -> 'variantes') v where v ->> 'sku' = 'GAINE-25' $$,
  $$ values ('null'::jsonb, 55500::bigint, 14) $$, 'son catalogue : le prix pro et le stock, pas l''achat');
select is(public.gestion_devis_catalogue(tests.id('A')) ->> 'direction', 'false', '… et l''écran sait qu''elle n''envoie pas');
select is((public.gestion_devis_stock(tests.id('A'), array[tests.id('gaine')]) -> tests.id('gaine')::text ->> 'stock')::int, 14, 'où trouver ce qui manque, pendant qu''on compose');
select is(public.gestion_devis_stock(tests.id('A'), array[tests.id('variante_b')]), '{}'::jsonb, '… jamais le stock d''une autre boutique');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_devis_catalogue(tests.id('A')) $$, '42501', null, 'la préparation ne compose pas de devis');
select throws_ok($$ select public.gestion_devis_stock(tests.id('A'), array[tests.id('gaine')]) $$, '42501', null, '… ni n''a cette question');

-- ---------------------------------------------------------------------
-- Le client, cherché (à ressemblance égale, la plus ancienne d'abord : les deux fiches n'ont pas le même âge)
-- ---------------------------------------------------------------------
reset role;
update public.clients set created_at = created_at - interval '1 day' where id = tests.id('fiche_client_a');
select tests.connecte('confirm_a');
create function pg_temp.trouve(p_q text) returns text language sql as $$ select string_agg(x ->> 'nom', ', ') from jsonb_array_elements(public.gestion_chercher_client(tests.id('A'), p_q)) x $$;
select is(pg_temp.trouve('batiplus'), 'Walid Hamdi', 'par sa société, sans accent');
select is(pg_temp.trouve('walid'), 'Walid Hamdi', 'par son nom');
select is(pg_temp.trouve('333 44'), 'Walid Hamdi', 'par un bout de son numéro');
select is(pg_temp.trouve('zzzz'), null, 'personne : une liste vide');
select is(public.gestion_chercher_client(tests.id('A'), 'w'), '[]'::jsonb, 'une lettre : trop court');
select is(pg_temp.trouve('client a'), 'Client A, Client AB', 'plusieurs : le plus proche d''abord');
select tests.connecte('proprio_a');
select public.gestion_ouvrir_compte_pro(tests.id('A'), '{"telephone": "22 333 444"}');
select public.gestion_regler_conditions_pro(tests.id('A'), (public.gestion_chercher_client(tests.id('A'), 'batiplus') -> 0 ->> 'id')::uuid, 'cheque', 30);
select results_eq($$ select x ->> 'pro', x -> 'reglement' from (select public.gestion_chercher_client(tests.id('A'), 'batiplus') -> 0 x) q $$, $$ values ('Bâtiplus SARL'::text, '{"moyen": "cheque", "delai": 30}'::jsonb) $$, 'son compte professionnel et ses conditions l''accompagnent');
select is(public.gestion_devis(tests.id('A'), 'DEV-00001') -> 'client' -> 'reglement', '{"moyen": "cheque", "delai": 30}'::jsonb, 'l''écran du devis les propose d''office');

-- Un seul lieu : pas de « où ».
reset role;
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'stock.lieux';
select tests.connecte('proprio_a');
select is(pg_temp.ligne() -> 'lieux', 'null'::jsonb, 'un seul lieu de stock : l''écran n''en parle pas');

-- Le compte en ligne du client : un brouillon de l'équipe n'y paraît pas.
select public.gestion_enregistrer_devis(tests.id('A'), null, 'cle-ecran-devis-00002', '{"telephone": "20 000 001"}'::jsonb || '{"nom": "Client A"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 2)), '{}', false);
select tests.connecte('client_a');
select is(jsonb_array_length(public.mes_devis(tests.id('A'))), 0, '« Mes devis » : rien, l''équipe y travaille encore');
select throws_ok($$ select public.refuser_devis(tests.id('A'), 'DEV-00002') $$, '23514', null, '… et rien à refuser');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_devis(tests.id('A'), 'DEV-00002', null, null, jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 2)), '{"frais": 0}', true);
select tests.connecte('client_a');
select results_eq($$ select x ->> 'numero', x ->> 'origine', (x ->> 'total_millimes')::bigint from jsonb_array_elements(public.mes_devis(tests.id('A'))) x $$, $$ values ('DEV-00002'::text, 'equipe'::text, 114000::bigint) $$, 'envoyé, il le trouve aussi dans son compte');
select is(public.demander_devis(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1))) ->> 'numero', 'DEV-00003', 'et peut demander les siens : ceux de l''équipe ne comptent pas dans ses trois');

-- N043 : trente gaines au devis, quatorze en stock. Son client l'accepte depuis son compte.
select tests.connecte('proprio_a');
select public.gestion_enregistrer_devis(tests.id('A'), null, 'cle-ecran-devis-00004', '{"telephone": "20 000 001"}', jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 30)), '{"frais": 0, "validite_jours": 1}', true);
select is((public.gestion_aujourdhui(tests.id('A')) -> 'modules' ->> 'devis_finissent')::int, 1, '« Aujourd''hui » rappelle celui qui expire demain, sans réponse');
select tests.connecte('client_a');
select results_eq($$ select x ->> 'complet', (x -> 'lignes' -> 0 -> 'precommande' ->> 'manque')::int from (select public.chiffre_devis(tests.id('A'), 'DEV-00004', 'tunis', 'domicile') x) q $$,
  $$ values ('true'::text, 16) $$, 'le devis s''accepte tel quel ; seize pièces sont encore à venir');
select ok(public.accepter_devis(tests.id('A'), 'DEV-00004', 'cle-accepte-devis-0004', '{"nom": "Client A", "telephone": "20 000 001", "accepte_conditions": true}', '{"ligne1": "1 rue", "ville": "Tunis", "gouvernorat": "tunis"}') ->> 'numero' is not null, 'accepté depuis son compte');
select results_eq($$ select (x ->> 'attend_pieces')::boolean from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x limit 1 $$, $$ values (true) $$, '« Mes commandes » dit qu''elle attend ses pièces');

select * from finish();
rollback;
