-- =====================================================================
-- 209 · Les fonctions que rien n'essayait encore (mesure de couverture du
--       05/12 : ni les tests pgTAP ni les six parcours ne les appelaient).
--       Chacune : ce qu'elle rend, et qui n'a pas le droit de l'appeler.
-- =====================================================================
begin;
\ir outils.psql

select plan(62);

create function pg_temp.lieu(p_nom text) returns uuid language sql as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom
$$;
create function pg_temp.dans(p_nom text) returns integer language sql as $$
  select coalesce((select s.quantite from public.stock_lieux s
                    where s.boutique_id = tests.id('A') and s.lieu_id = pg_temp.lieu(p_nom) and s.variante_id = tests.id('variante_a')), 0)
$$;
grant execute on function pg_temp.lieu(text), pg_temp.dans(text) to authenticated;

-- ---------------------------------------------------------------------
-- Caractéristiques : la liste « à compléter » d'une caractéristique
-- ---------------------------------------------------------------------
insert into public.attributs (id, boutique_id, cle, label_fr, type, unite)
values (tests.nouvel_id('attr_poids'), tests.id('A'), 'poids_essai', 'Poids', 'texte', 'kg');
update public.produits set caracteristiques = caracteristiques || '{"poids_essai": "3,2 kg"}' where id = tests.id('produit_a');

select tests.connecte('proprio_a');
select is(public.gestion_a_completer(tests.id('A'), tests.id('attr_poids')) #>> '{attribut,label}', 'Poids', 'à compléter : la caractéristique est nommée');
select is((public.gestion_a_completer(tests.id('A'), tests.id('attr_poids')) ->> 'reste')::int,
  (select count(*)::int from public.produits where boutique_id = tests.id('A') and not caracteristiques ? 'poids_essai'),
  'le reste : les produits de la boutique qui ne l''ont pas');
select ok(not exists (select 1 from jsonb_array_elements(public.gestion_a_completer(tests.id('A'), tests.id('attr_poids')) -> 'produits') x
                       where (x ->> 'id')::uuid = tests.id('produit_a')), 'un produit déjà renseigné n''y est pas');
select is(jsonb_array_length(public.gestion_a_completer(tests.id('A'), tests.id('attr_poids'), 1) -> 'produits'), 1, 'la limite est tenue');
select is(public.gestion_a_completer(tests.id('A'), gen_random_uuid()), null, 'une caractéristique inconnue : rien');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_a_completer(%L, %L) $$, tests.id('A'), tests.id('attr_poids')), '42501', null,
  'l''équipe d''une autre boutique ne lit pas la liste');

-- ---------------------------------------------------------------------
-- Achats : les coûts et les arrivages (suivi des achats coupé, puis allumé)
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_couts(%L) $$, tests.id('A')), '%coupé%', 'coupé : pas de coûts');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_cout(tests.id('A'), tests.id('variante_a'), 120000);
select is(public.gestion_couts(tests.id('A')) ->> tests.id('variante_a')::text, '120000', 'les coûts : le prix d''achat posé, par déclinaison');
select is(public.gestion_couts_produit(tests.id('A'), tests.id('produit_a')) ->> tests.id('variante_a')::text, '120000',
  'les coûts d''un produit : la déclinaison chiffrée');
select is((select count(*)::int from jsonb_object_keys(public.gestion_couts_produit(tests.id('A'), tests.id('produit_a')))),
  (select count(*)::int from public.variantes where produit_id = tests.id('produit_a')), 'et toutes ses déclinaisons, même sans prix (pour les saisir)');

reset role;
insert into public.fournisseurs (id, boutique_id, nom) values (tests.nouvel_id('fourn_209'), tests.id('A'), 'Atlas Bagages');
insert into public.arrivages (id, boutique_id, nom, date_prevue, fournisseur_id)
values (tests.nouvel_id('arr_209'), tests.id('A'), 'Conteneur de janvier', current_date + 10, tests.id('fourn_209'));
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite)
values (tests.id('A'), tests.id('arr_209'), tests.id('variante_a'), 12);
insert into public.arrivage_prix (boutique_id, arrivage_id, variante_id, prix_achat_millimes)
values (tests.id('A'), tests.id('arr_209'), tests.id('variante_a'), 118000);
select tests.connecte('proprio_a');
select is(public.gestion_arrivages_achats(tests.id('A')) #>> array['arrivages', tests.id('arr_209')::text, 'fournisseur'], 'Atlas Bagages',
  'un arrivage attendu : son fournisseur');
select is(public.gestion_arrivages_achats(tests.id('A')) #>> array['arrivages', tests.id('arr_209')::text, 'prix', tests.id('variante_a')::text], '118000',
  'et ses prix d''achat');
select ok(public.gestion_arrivages_achats(tests.id('A')) -> 'fournisseurs' @> jsonb_build_array(jsonb_build_object('nom', 'Atlas Bagages')),
  'la liste des fournisseurs pour en choisir un');
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_arrivages_achats(%L) $$, tests.id('A')), '42501', null, 'un confirmateur ne voit pas les achats');
select throws_ok(format($$ select public.gestion_couts_produit(%L, %L) $$, tests.id('A'), tests.id('produit_a')), '42501', null, 'ni les coûts d''un produit');

-- ---------------------------------------------------------------------
-- Lieux de stock : inventaire et réception à un lieu dit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
reset role;
create temp table avant on commit drop as
  select pg_temp.dans('Magasin') as magasin, pg_temp.dans('Dépôt') as depot,
         coalesce((select x.reserve from private.stock_reserve_lieux(tests.id('A')) x
                    where x.variante_id = tests.id('variante_a') and x.lieu_id = pg_temp.lieu('Magasin')), 0) as reserve;
grant select on avant to authenticated;

select tests.connecte('prepa_a');
select is(public.gestion_reception_lieu(tests.id('A'), pg_temp.lieu('Dépôt'),
            jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 4)), 'BL 209') is not null, true,
  'une réception au dépôt');
reset role;
select is(pg_temp.dans('Dépôt'), (select depot + 4 from avant), 'les pièces entrent au dépôt…');
select is(pg_temp.dans('Magasin'), (select magasin from avant), '… et pas au magasin');
select is(current_setting('skanecom.lieu', true), '', 'le lieu choisi ne reste pas collé à la suite de la transaction');
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_reception_lieu(%L, %L, '[]') $$, tests.id('A'), gen_random_uuid()), 'P0002', null,
  'un lieu inconnu est refusé');

select is(public.gestion_inventaire_lieu(tests.id('A'), pg_temp.lieu('Magasin'),
            jsonb_build_object(tests.id('variante_a')::text, (select magasin + reserve from avant)::text)),
  '{"ecarts": 0, "confirmes": 1, "pieces": 0, "manquent": [], "a_recompter": []}'::jsonb, 'un inventaire juste : confirmé, aucun écart');
select is(public.gestion_inventaire_lieu(tests.id('A'), pg_temp.lieu('Magasin'),
            jsonb_build_object(tests.id('variante_a')::text, (select magasin + reserve + 3 from avant)::text, tests.id('variante_a_inactive')::text, '  ')),
  '{"ecarts": 1, "confirmes": 0, "pieces": 3, "manquent": [], "a_recompter": []}'::jsonb, 'trois pièces de plus comptées : un écart de +3 (une case vide est ignorée)');
reset role;
select is(pg_temp.dans('Magasin'), (select magasin + 3 from avant), 'le magasin tient le compte');
select is(pg_temp.dans('Dépôt'), (select depot + 4 from avant), 'le dépôt n''a pas bougé');
select tests.connecte('prepa_a');
select throws_like(format($$ select public.gestion_inventaire_lieu(%L, %L, %L) $$, tests.id('A'), pg_temp.lieu('Magasin'),
  jsonb_build_object(tests.id('variante_a')::text, '-2')), 'Quantité invalide%', 'une quantité négative est refusée');
select throws_like(format($$ select public.gestion_inventaire_lieu(%L, %L, '[1, 2]') $$, tests.id('A'), pg_temp.lieu('Magasin')),
  'Comptage illisible%', 'un comptage qui n''est pas une liste de déclinaisons est refusé');
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_inventaire_lieu(%L, %L, '{}') $$, tests.id('A'), pg_temp.lieu('Magasin')), '42501', null,
  'un confirmateur ne fait pas l''inventaire');

-- ---------------------------------------------------------------------
-- La lettre : supprimer un brouillon, et seulement un brouillon
-- ---------------------------------------------------------------------
reset role;
insert into public.lettre_campagnes (id, boutique_id, sujet, texte) values
  (tests.nouvel_id('brouillon_209'), tests.id('A'), 'Les nouveautés', 'Bonjour, voici les nouveautés de la semaine.');
insert into public.lettre_campagnes (id, boutique_id, sujet, texte, statut, lancee_le) values
  (tests.nouvel_id('partie_209'), tests.id('A'), 'Les soldes', 'Bonjour, les soldes commencent demain matin.', 'envoyee', now());
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_supprimer_campagne(%L, %L) $$, tests.id('A'), tests.id('brouillon_209')), '42501', null,
  'un confirmateur ne supprime pas une lettre');
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_supprimer_campagne(%L, %L) $$, tests.id('A'), tests.id('brouillon_209')), 'le propriétaire supprime son brouillon');
select throws_like(format($$ select public.gestion_supprimer_campagne(%L, %L) $$, tests.id('A'), tests.id('partie_209')),
  'Seul un brouillon se supprime%', 'une lettre partie ne se supprime pas (elle reste dans l''historique)');
reset role;
select is((select array_agg(id) from public.lettre_campagnes where id in (tests.id('brouillon_209'), tests.id('partie_209'))),
  array[tests.id('partie_209')], 'il ne reste que la lettre partie');

-- ---------------------------------------------------------------------
-- Transporteur connecté : le compte (serveur seul) et le retirer
-- ---------------------------------------------------------------------
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select public.transporteur_brancher(tests.id('A'), tests.id('proprio_a'), 'simulation', null, null, 'essai');
select tests.service();
select is(public.transporteur_compte(tests.id('A')) ->> 'transporteur', 'simulation', 'le serveur lit le compte branché');
select is(public.transporteur_compte(tests.id('B')), null, 'rien pour une boutique sans transporteur');
reset role; select tests.connecte('proprio_a');
select throws_ok(format($$ select public.transporteur_compte(%L) $$, tests.id('A')), '42501', null,
  'pas même le propriétaire : la clé chiffrée ne sort pas du serveur');
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_transporteur_retirer(%L) $$, tests.id('A')), '42501', null, 'un confirmateur ne débranche pas');
select tests.connecte('proprio_a');
select is(public.gestion_transporteur_retirer(tests.id('A')), true, 'le propriétaire débranche');
select is(public.gestion_transporteur_retirer(tests.id('A')), false, 'une seconde fois : rien à retirer');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'transporteur.retirer'), 1,
  'le retrait est tracé une fois');

-- ---------------------------------------------------------------------
-- Konnect : repasser une commande au paiement en ligne (serveur seul)
-- ---------------------------------------------------------------------
select c.id as k_id from public.commandes c where c.boutique_id = tests.id('A') and c.statut_paiement <> 'paye' order by c.created_at limit 1 \gset
update public.commandes set mode_paiement = 'cod' where id = :'k_id';
select tests.service();
select public.konnect_a_reessayer(:'k_id');
select is((select mode_paiement::text from public.commandes where id = :'k_id'), 'cod',
  'paiement à la livraison ouvert : la commande reste au paiement à la livraison');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.cod_actif', 'false')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.service();
select public.konnect_a_reessayer(:'k_id');
select is((select mode_paiement::text from public.commandes where id = :'k_id'), 'konnect',
  'paiement à la livraison fermé : la commande repasse au paiement en ligne');
reset role; select tests.anonyme();
select throws_ok(format($$ select public.konnect_a_reessayer(%L) $$, :'k_id'), '42501', null, 'un visiteur ne touche pas au paiement d''une commande');

-- ---------------------------------------------------------------------
-- La fidélité vue par le client
-- ---------------------------------------------------------------------
reset role; select tests.anonyme();
select throws_ok(format($$ select public.ma_fidelite(%L) $$, tests.id('A')), '42501', null, 'un visiteur sans compte n''y a pas accès');
reset role; select tests.connecte('inconnu');
select is(public.ma_fidelite(tests.id('A')) - 'actif', '{"cumul": 0, "bons": []}'::jsonb, 'un compte sans fiche client dans la boutique : rien de cumulé');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'fidelite.actif', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('client_a');
select is((public.ma_fidelite(tests.id('A')) ->> 'actif')::boolean, false, 'allumée sans le module Promotions : éteinte (un bon est un code promo)');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict do nothing;
select tests.connecte('client_a');
select ok((public.ma_fidelite(tests.id('A')) ->> 'actif')::boolean and public.ma_fidelite(tests.id('A')) ? 'cumul' and public.ma_fidelite(tests.id('A')) ? 'reste',
  'avec Promotions : la cliente voit le programme, son cumul et ce qui lui reste');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'fidelite.remise_pourcentage', '12')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('client_a');
select is((public.ma_fidelite(tests.id('A')) ->> 'remise')::int, 12, 'la remise de fidélité réglée (12 %) est celle annoncée à la cliente');
reset role;
update public.reglages set valeur = '1' where boutique_id = tests.id('A') and cle = 'fidelite.remise_pourcentage';
select is((private.fidelite_reglages(tests.id('A'))).remise, 1, 'la plus petite remise permise : 1 %');
select throws_ok($$ update public.reglages set valeur = '45' where boutique_id = tests.id('A') and cle = 'fidelite.remise_pourcentage' $$,
  '23514', 'La remise de fidélité va de 1 à 30 %.', 'au-delà de 30 % : refusé à l''enregistrement, et dit');

-- ---------------------------------------------------------------------
-- Console : les démonstrations qui peuvent en remplir une autre ; simuler l'activité
-- ---------------------------------------------------------------------
reset role;
update plateforme.boutiques set demonstration = true where id = tests.id('B');
insert into plateforme.boutiques (id, slug, nom, statut, demonstration)
  values (tests.nouvel_id('demo209'), 'demo-209', 'Démo 209', 'en_preparation', true);
select tests.service();
select ok(exists (select 1 from public.console_sources_demonstration(tests.id('demo209')) s where s.id = tests.id('A')),
  'une démonstration qui a des produits peut en remplir une autre');
select ok(not exists (select 1 from public.console_sources_demonstration(tests.id('A')) s where s.id = tests.id('A')),
  'jamais elle-même');
reset role; select tests.connecte('proprio_a');
select throws_ok(format($$ select * from public.console_sources_demonstration(%L) $$, tests.id('A')), '42501', null, 'réservé au serveur de la console');

reset role;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('prod209'), tests.id('demo209'), 'sac-209', 'Sac 209', true);
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock, actif) values (tests.id('demo209'), tests.id('prod209'), 'SAC-209', 45000, 30, true);
select tests.service();
select throws_ok(format($$ select public.console_simuler_activite(%L, %L, 3) $$, tests.id('proprio_a'), tests.id('demo209')), '42501', null,
  'simuler : réservé aux administrateurs de la plateforme');
select ok((public.console_simuler_activite(tests.id('admin_plateforme'), tests.id('demo209'), 3) ->> 'commandes')::int >= 0,
  'un administrateur simule l''activité d''une démonstration neuve');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('demo209') and action = 'boutique.activite_simulee'), 1,
  'la simulation est tracée');

-- ---------------------------------------------------------------------
-- Le préfixe des numéros de commande, réglé par la console
-- ---------------------------------------------------------------------
reset role; select tests.service();
select throws_ok(format($$ select public.console_regler_prefixe_commandes(%L, %L, 'ESA') $$, tests.id('proprio_a'), tests.id('A')), '42501', null,
  'le préfixe : réservé aux administrateurs de la plateforme');
select throws_like(format($$ select public.console_regler_prefixe_commandes(%L, %L, 'É S') $$, tests.id('admin_plateforme'), tests.id('A')),
  'Le préfixe fait de 2 à 6 lettres%', 'un préfixe avec espace ou accent est refusé, et l''exemple est donné');
select is(public.console_regler_prefixe_commandes(tests.id('admin_plateforme'), tests.id('A'), ' mya '), 'MYA', 'MYA posé (en capitales, sans espaces)');
reset role;
insert into public.commandes (boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat)
values (tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis')
returning numero ~ '^MYA-\d{4}-\d{5}$' as numero_mya \gset
select ok(:'numero_mya'::boolean, 'la commande suivante porte le nouveau préfixe');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'boutique.prefixe_commandes'), 1, 'le changement est tracé');
select tests.service();
select is(public.console_regler_prefixe_commandes(tests.id('admin_plateforme'), tests.id('A'), ''), 'ESS',
  'vidé : retour au préfixe par défaut, les trois premières lettres de l''adresse');
reset role;
select is((select count(*)::int from public.reglages where boutique_id = tests.id('A') and cle = 'commande.prefixe_numero'), 0, 'et le réglage disparaît');

-- La santé des boutiques dit le jour d'ouverture (la dernière mise « active »), pour la console.
reset role;
insert into plateforme.journal_audit (acteur, boutique_id, action, cible, at)
values (tests.id('admin_plateforme'), tests.id('B'), 'boutique.statut', 'active', now() - interval '3 days');
select tests.service();
select ok(((select x ->> 'ouverte_le' from jsonb_array_elements(public.console_sante(tests.id('admin_plateforme'))) x where (x ->> 'id')::uuid = tests.id('B'))::timestamptz
            between now() - interval '3 days 1 minute' and now() - interval '3 days' + interval '1 minute'),
  'la santé d''une boutique dit le jour de son ouverture');
reset role;

select * from finish();
rollback;
