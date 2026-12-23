-- =====================================================================
-- 282 · Un magasin à la fois (…_un_magasin_a_la_fois) : ouvrir l'un sans fermer
--       l'autre ; les chiffres du stock d'un seul lieu
-- =====================================================================
begin;
\ir outils.psql

select plan(42);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.regle(p_lieu text, p_ouvert boolean, p_retrait jsonb default '{}') returns jsonb language sql volatile as $$
  select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu(p_lieu), p_ouvert, p_retrait) $$;
create function tests.proposes() returns text language sql volatile security definer set search_path = '' as $$
  select coalesce(string_agg((m ->> 'nom') || ' : ' || (m ->> 'adresse') || ', ' || (m ->> 'ville') || ' (' || (m ->> 'delai_heures') || ' h)', ' | '), 'réglages')
    from jsonb_array_elements(private.magasins_ouverts(tests.id('A'))) m $$;
create function tests.etat(p_lieu uuid default null, p_filtre text default 'tout') returns jsonb language sql volatile as $$ select public.gestion_etat_stock(tests.id('A'), null, null, p_filtre, 200, 0, p_lieu) $$;
select tests.cree_utilisateur('tarek'), tests.cree_utilisateur('bilel');

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, seuil_alerte_stock) values
  (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 150000, 20, 2),
  (tests.nouvel_id('verte'), tests.id('A'), tests.id('produit_a'), 'VAL-55-VERTE', '{"couleur": "Verte"}', 100000, 30, 2);
-- (les articles du jeu d'essai, hors du compte)
select set_config('skanecom.ecriture_stock', 'on', true);
update public.variantes set stock = 0, actif = false where boutique_id = tests.id('A') and id not in (tests.id('rouge'), tests.id('verte'));
select set_config('skanecom.ecriture_stock', '', true);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'stock.lieux', 'true'),
  (tests.id('A'), 'retrait.adresse', '"Route de Gabès km 4"'), (tests.id('A'), 'retrait.ville', '"Sfax"'), (tests.id('A'), 'retrait.horaires', '"De 8 h à 18 h"'), (tests.id('A'), 'retrait.delai_heures', '4')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Ouvrir Gabès sans fermer Sfax
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
select is(tests.proposes(), 'réglages', 'au départ : l''adresse des réglages');

create temp table r on commit drop as select tests.regle('Gabès', true, jsonb_build_object('adresse', 'Avenue Farhat Hached', 'ville', 'Gabès', 'garder', tests.lieu('Sfax'))) as r;
select is(r ->> 'aussi', 'Sfax', 'Gabès s''ouvre, et Sfax avec : l''adresse des réglages est la sienne') from r;
select is(r -> 'ne_sert_plus', 'null'::jsonb, 'aucune adresse perdue') from r;
select is(tests.proposes(), 'Sfax : Route de Gabès km 4, Sfax (4 h) | Gabès : Avenue Farhat Hached, Gabès (24 h)', 'les clients choisissent entre les deux, chacun à son adresse');
select is((select horaires from public.lieux_stock where id = tests.lieu('Sfax')), 'De 8 h à 18 h', 'avec ses horaires');
select is((tests.regle('Dépôt', true, jsonb_build_object('adresse', 'Zone industrielle', 'ville', 'Sfax', 'garder', tests.lieu('Sfax'))) -> 'aussi'), 'null'::jsonb, 'un troisième magasin : rien d''autre ne change');
select is(tests.regle('Dépôt', false) -> 'reste', 'null'::jsonb, 'en fermer un : les autres restent');
select tests.regle('Sfax', false);
select is(tests.regle('Gabès', false) ->> 'reste', 'Route de Gabès km 4, Sfax', 'fermer le dernier : l''adresse des réglages revient, et on le dit');
select is(tests.proposes(), 'réglages', 'c''est bien elle');
select is(tests.regle('Gabès', true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès"}') ->> 'ne_sert_plus', 'Route de Gabès km 4, Sfax', 'ouvrir Gabès seul : l''adresse qui ne sert plus est nommée');
select tests.regle('Gabès', false);
select is(tests.regle('Sfax', true, '{"adresse": "Route de Gabès km 4", "ville": "Sfax"}') -> 'ne_sert_plus', 'null'::jsonb, 'ouvrir Sfax à cette adresse : rien ne change pour les clients');
select tests.regle('Sfax', false);
select throws_ok($$ select tests.regle('Gabès', true, jsonb_build_object('adresse', 'Avenue Farhat Hached', 'ville', 'Gabès', 'garder', gen_random_uuid())) $$, 'P0002', null, 'un lieu inconnu se refuse');
select is(tests.proposes(), 'réglages', 'et rien ne s''est ouvert');
select tests.connecte('prepa_a');
select throws_ok($$ select tests.regle('Gabès', true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès"}') $$, '42501', null, 'la préparation ne règle pas les magasins');

-- ---------------------------------------------------------------------
-- Le stock d'un lieu : rouge aux deux (Gabès 6 sur 20), verte à Sfax
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_transferer_stock(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Gabès'), 6);
select public.gestion_ajouter_membre(tests.id('A'), tests.id('tarek'), 'vendeur', tests.lieu('Gabès')::text);
select public.gestion_ajouter_membre(tests.id('A'), tests.id('bilel'), 'preparateur');
select is(public.gestion_stock_tableau(tests.id('A')) #> '{chiffres}' ->> 'pieces', '50', 'la direction voit tout : cinquante pièces');
select is(public.gestion_stock_tableau(tests.id('A')) #> '{chiffres}' ->> 'valeur_millimes', '6000000', '6 000 TND');
select is(public.gestion_stock_tableau(tests.id('A')) -> 'lieu', 'null'::jsonb, 'sans lieu choisi');
select is(jsonb_array_length(public.gestion_stock_tableau(tests.id('A')) -> 'lieux'), 3, 'et peut en choisir un');
create temp table g on commit drop as select public.gestion_stock_tableau(tests.id('A'), tests.lieu('Gabès')) as t;
select is(t #>> '{chiffres,pieces}', '6', 'Gabès : six pièces') from g;
select is(t #>> '{chiffres,valeur_millimes}', '900000', '900 TND') from g;
select is(t #>> '{chiffres,references}', '1', 'une référence : la verte n''y a jamais été') from g;
select is(t #>> '{chiffres,ruptures}', '0', 'elle n''y est donc pas « en rupture »') from g;
select is(public.gestion_stock_tableau(tests.id('A'), gen_random_uuid()) #>> '{chiffres,pieces}', '50', 'un lieu inconnu : toute la boutique');

select tests.connecte('tarek');
grant select on g to authenticated;
create temp table t on commit drop as select public.gestion_stock_tableau(tests.id('A')) as t;
select is(t #>> '{chiffres,pieces}' || ' ' || (t #>> '{chiffres,valeur_millimes}'), '6 900000', 'Tarek voit le stock de Gabès, pas les 6 000 TND de l''entreprise') from t;
select is(t #>> '{lieu,nom}' || ' ' || coalesce(t ->> 'lieux', 'sans choix'), 'Gabès sans choix', 'l''écran le lui dit') from t;
select is(public.gestion_stock_tableau(tests.id('A'), tests.lieu('Sfax')) #>> '{chiffres,pieces}', '6', 'demander Sfax ne lui ouvre pas Sfax');
select is(tests.etat() ->> 'pieces' || ' ' || (tests.etat() ->> 'valeur_millimes'), '6 900000', '« Tout le stock » : les totaux de Gabès');
select is((select v -> 'lieux' ->> tests.lieu('Sfax')::text from jsonb_array_elements(tests.etat() -> 'produits') p, jsonb_array_elements(p -> 'variantes') v where v ->> 'sku' = 'VAL-55-VERTE'), '30', 'et il lit toujours ce que Sfax a : « on l''a à Sfax »');
select is(tests.etat(null, 'rupture') ->> 'total', '0', 'ce que Gabès n''a jamais tenu n''est pas une rupture');

-- Gabès vend ses rouges : à réassortir ICI, il y en a à Sfax.
select public.gestion_saisir_commande(tests.id('A'), 'cle-282-comptoir-001', 'magasin', '{}', jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 6)),
  jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu('Gabès')), '{}', true, null, 900000);
drop table t;
create temp table t on commit drop as select public.gestion_stock_tableau(tests.id('A')) as t;
select is(t #>> '{chiffres,ruptures}', '1', 'vendues : une rupture à Gabès') from t;
select is(t #>> '{a_commander,0,sku}' || ' ' || (t #>> '{a_commander,0,stock}') || ' ' || (t #>> '{a_commander,0,ailleurs}') || ' ' || (t #>> '{a_commander,0,vendus}'), 'VAL-55-ROUGE 0 14 6', 'la rouge : aucune ici, quatorze ailleurs, six vendues') from t;
select is(tests.etat(null, 'rupture') ->> 'total', '1', '« Tout le stock » la compte aussi');
select is((public.gestion_aujourdhui(tests.id('A')) #>> '{stock,ruptures}')::int, 1, 'et Aujourd''hui : un article à réassortir, le sien');
select tests.connecte('proprio_a');
select is((public.gestion_aujourdhui(tests.id('A')) #>> '{stock,ruptures}')::int, 0, 'pour la boutique, la rouge n''est pas épuisée');
select is(public.gestion_stock_tableau(tests.id('A')) #>> '{chiffres,ruptures}', '0', 'l''aperçu non plus');
select is(public.gestion_stock_tableau(tests.id('A'), tests.lieu('Sfax')) #>> '{a_commander,0,sku}', null, 'Sfax n''a rien vendu : rien à réassortir');
select is(tests.etat(tests.lieu('Sfax')) ->> 'pieces', '44', 'Sfax : quatorze rouges et trente vertes');
select is((tests.etat(tests.lieu('Sfax')) ->> 'pieces')::int + (tests.etat(tests.lieu('Gabès')) ->> 'pieces')::int + (tests.etat(tests.lieu('Dépôt')) ->> 'pieces')::int, (tests.etat() ->> 'pieces')::int, 'les lieux font la boutique, pièce pour pièce');
select is((select sum((tests.etat(x.id) ->> 'valeur_millimes')::bigint) from public.lieux_stock x where x.boutique_id = tests.id('A')), (tests.etat() ->> 'valeur_millimes')::numeric, 'et dinar pour dinar');

-- La préparation sans lieu suit toute la boutique ; un seul stock : comme avant.
select tests.connecte('bilel');
select is(public.gestion_stock_tableau(tests.id('A')) #>> '{chiffres,pieces}', '44', 'sans lieu de travail, on voit tout');
reset role;
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'stock.lieux';
select tests.connecte('tarek');
select is(public.gestion_stock_tableau(tests.id('A')) #>> '{chiffres,pieces}' || ' ' || coalesce(public.gestion_stock_tableau(tests.id('A')) ->> 'lieu', '-'), '44 -', 'plusieurs lieux coupés : tout le stock, sans lieu');
select is((select count(*)::int from jsonb_array_elements(tests.etat() -> 'produits') p, jsonb_array_elements(p -> 'variantes') v where not (v ->> 'tenu')::boolean), 0, 'et tout y est tenu');

select * from finish();
rollback;
