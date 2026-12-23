-- =====================================================================
-- 324 · Le rythme des ventes d'une boutique jeune (…_rythme_des_ventes) :
--       sur les jours où l'article était là, et « ne tiendra pas » se
--       distingue de « sous le seuil d'alerte ».
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

update public.variantes set actif = false where boutique_id = tests.id('A');
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie, created_at) values
  (tests.nouvel_id('jeune'), tests.id('A'), tests.id('cat_a'), 'jeune-324', 'Carafe', true, now() - interval '20 days'),
  (tests.nouvel_id('vieux'), tests.id('A'), tests.id('cat_a'), 'vieux-324', 'Vase',   true, now() - interval '200 days'),
  (tests.nouvel_id('court'), tests.id('A'), tests.id('cat_a'), 'court-324', 'Bougie', true, now() - interval '3 days');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, seuil_alerte_stock) values
  (tests.nouvel_id('v_jeune'), tests.id('A'), tests.id('jeune'), 'CAR-324', '{}', 45000, 4, 5),
  (tests.nouvel_id('v_vieux'), tests.id('A'), tests.id('vieux'), 'VAS-324', '{}', 65000, 4, 5),
  (tests.nouvel_id('v_court'), tests.id('A'), tests.id('court'), 'BOU-324', '{}', 28000, 4, 0);
-- Le journal d'une version neuve ne date pas d'avant elle.
delete from public.stock_mouvements where variante_id in (tests.id('v_jeune'), tests.id('v_vieux'), tests.id('v_court'));
-- Une carafe et un vase vendus il y a deux jours, deux bougies hier.
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, livraison_ligne1, livraison_ville, livraison_gouvernorat)
values (tests.nouvel_id('vente'), tests.id('A'), tests.id('fiche_client_a'), 'Hajer', '+21620000001', 166000, 0, 166000, now() - interval '2 days', '1 rue de Rome', 'Tunis', 'tunis');
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes) values
  (tests.id('A'), tests.id('vente'), tests.id('v_jeune'), 'Carafe', 'CAR-324', 45000, 2, 90000),
  (tests.id('A'), tests.id('vente'), tests.id('v_vieux'), 'Vase', 'VAS-324', 65000, 1, 65000);
delete from public.stock_mouvements where variante_id in (tests.id('v_jeune'), tests.id('v_vieux'), tests.id('v_court'));

select tests.connecte('proprio_a');
create temp table t as select public.gestion_stock_tableau(tests.id('A')) as t;
grant select on t to authenticated;
create function pg_temp.ligne(p_v text) returns jsonb language sql as $$ select l from t, jsonb_array_elements(t.t -> 'a_commander') l where l ->> 'variante_id' = tests.id(p_v)::text $$;
select is((pg_temp.ligne('v_jeune') ->> 'jours')::int, 20, 'la carafe est là depuis vingt jours : son rythme se compte sur vingt');
select is((pg_temp.ligne('v_jeune') ->> 'couverture_jours')::int, 20, 'deux restantes, deux vendues en vingt jours : elles tiennent vingt jours');
select is((pg_temp.ligne('v_vieux') ->> 'jours')::int, 60, 'le vase, depuis des mois : soixante jours');
select is((pg_temp.ligne('v_vieux') ->> 'couverture_jours')::int, 180, '… et ses trois pièces en tiennent cent quatre-vingts');
select is((select (t.t #>> '{chiffres,a_commander}')::int from t), 2, 'deux références à commander');
select is((select (t.t #>> '{chiffres,bientot}')::int from t), 1, '… une seule qui ne tiendra pas trois semaines ; l''autre est sous son seuil');
select is(pg_temp.ligne('v_court'), null, 'la bougie, sans vente et au-dessus de son seuil : rien à commander');
reset role;
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, livraison_ligne1, livraison_ville, livraison_gouvernorat)
values (tests.nouvel_id('vente2'), tests.id('A'), tests.id('fiche_client_a'), 'Hajer', '+21620000001', 56000, 0, 56000, now() - interval '1 day', '1 rue de Rome', 'Tunis', 'tunis');
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes) values
  (tests.id('A'), tests.id('vente2'), tests.id('v_court'), 'Bougie', 'BOU-324', 28000, 2, 56000);
delete from public.stock_mouvements where variante_id = tests.id('v_court');
select tests.connecte('proprio_a');
select is((select (l ->> 'jours')::int from jsonb_array_elements(public.gestion_stock_tableau(tests.id('A')) -> 'a_commander') l where l ->> 'variante_id' = tests.id('v_court')::text),
  14, 'trois jours d''existence : le rythme se compte sur quatorze, pas sur trois');

select * from finish();
rollback;
