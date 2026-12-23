-- =====================================================================
-- 264 · Retirer dans plusieurs magasins (…_magasins_retrait) : qui l'ouvre,
--       ce que chaque magasin a du panier, le magasin gardé par la commande
-- =====================================================================
begin;
\ir outils.psql

select plan(46);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.panier(p_noire integer, p_rouge integer default 0) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('variante_id', v, 'quantite', q)) from (values (tests.id('variante_a'), p_noire), (tests.id('rouge'), p_rouge)) x(v, q) where q > 0 $$;
create function tests.contact() returns jsonb language sql as $$ select '{"nom": "Amel Ben Salah", "telephone": "20123456", "accepte_conditions": true}'::jsonb $$;
create function tests.commande_de(p_numero text) returns public.commandes language sql stable security definer set search_path = '' as $$
  select c from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 150000, 6);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'),
  (tests.id('A'), 'retrait.adresse', '"Route de Tunis, km 3"'), (tests.id('A'), 'retrait.ville', '"Sfax"'), (tests.id('A'), 'retrait.delai_heures', '4');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Sans lieu ouvert : tout comme avant
-- ---------------------------------------------------------------------
create temp table cadre_avant on commit drop as select public.boutique_publique('essai-a') as c;
select ok(not (c ? 'magasins'), 'un seul stock : le cadre ne parle pas de magasins') from cadre_avant;
select ok(not (public.devis_commande(tests.id('A'), tests.panier(1), null, 'retrait') ? 'magasins'), 'ni le devis');
select is(public.devis_commande(tests.id('A'), tests.panier(1), null, 'retrait') #>> '{retrait,adresse}', 'Route de Tunis, km 3', 'le retrait se fait à l''adresse des réglages');
create temp table avant on commit drop as
  select public.passer_commande(tests.id('A'), 'cle-264-reglages-0001', tests.panier(1), tests.contact(), '{"mode": "retrait"}', 189000) ->> 'numero' as numero;
select is((select c.magasin from avant, tests.commande_de(numero) c), null, 'la commande ne garde aucun magasin');
select is((select c.lieu_id from avant, tests.commande_de(numero) c), null, 'ni aucun lieu');
grant select on avant to authenticated, anon;

-- ---------------------------------------------------------------------
-- Ouvrir un lieu au retrait
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Sfax');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Magasin Gabès');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Dépôt');
reset role;
select is(public.boutique_publique('essai-a') - 'categories', (select c - 'categories' from cadre_avant), 'des lieux, aucun ouvert au retrait : la vitrine ne change pas');

select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_regler_retrait_lieu(%L, %L, true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès"}') $$, tests.id('A'), tests.lieu('Magasin Gabès')),
  '42501', null, 'la préparation n''ouvre pas un magasin');
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_regler_retrait_lieu(%L, %L, true, '{"ville": "Gabès"}') $$, tests.id('A'), tests.lieu('Magasin Gabès')), '%adresse%', 'sans adresse, non');
select throws_like(format($$ select public.gestion_regler_retrait_lieu(%L, %L, true, '{"adresse": "Avenue Farhat Hached"}') $$, tests.id('A'), tests.lieu('Magasin Gabès')), '%ville%', 'ni sans ville');
select throws_like(format($$ select public.gestion_regler_retrait_lieu(%L, %L, true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "telephone": "12"}') $$, tests.id('A'), tests.lieu('Magasin Gabès')), '%8 chiffres%', 'un téléphone illisible se dit');
select throws_like(format($$ select public.gestion_regler_retrait_lieu(%L, %L, true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "delai_heures": "72", "delai_transfert_heures": "24"}') $$, tests.id('A'), tests.lieu('Magasin Gabès')),
  '%plus rapide%', 'faire venir un article n''est jamais plus rapide que préparer sur place');
select throws_like(format($$ select public.gestion_regler_retrait_lieu(%L, %L, true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "delai_heures": "0"}') $$, tests.id('A'), tests.lieu('Magasin Gabès')), '%720 heures%', 'un délai de zéro heure n''existe pas');
select lives_ok(format($$ select public.gestion_regler_retrait_lieu(%L, %L, true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "gouvernorat": "gabes", "telephone": "75 270 110", "horaires": "De 8 h à 18 h", "delai_heures": "2", "delai_transfert_heures": "48"}') $$,
  tests.id('A'), tests.lieu('Magasin Gabès')), 'le propriétaire ouvre Gabès au retrait');
select is((public.gestion_lieux(tests.id('A')) #>> '{lieux,1,telephone}'), '+21675270110', 'le téléphone est rangé au format du pays');
select is((public.gestion_lieux(tests.id('A')) #>> '{retrait_reglages,adresse}'), 'Route de Tunis, km 3', 'l''écran connaît l''adresse des réglages, à reprendre');
reset role;
select ok(exists (select 1 from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'lieu.retrait_ouvert' and cible = 'Magasin Gabès'), 'le journal le dit');

-- Un seul magasin ouvert : rien à choisir.
select is(jsonb_array_length(public.boutique_publique('essai-a') -> 'magasins'), 1, 'la vitrine montre le magasin ouvert, et lui seul');
select is(public.devis_commande(tests.id('A'), tests.panier(1), null, 'retrait') #>> '{retrait,nom}', 'Magasin Gabès', 'il remplace l''adresse des réglages');
create temp table seul on commit drop as
  select public.passer_commande(tests.id('A'), 'cle-264-un-seul-0001', tests.panier(0, 1), tests.contact(), '{"mode": "retrait"}', 150000) ->> 'numero' as numero;
select is((select c.lieu_id from seul, tests.commande_de(numero) c),
  tests.lieu('Magasin Gabès'), 'un seul magasin : la commande le prend sans qu''on choisisse');

-- ---------------------------------------------------------------------
-- Deux magasins : ce que chacun a du panier
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Magasin Sfax'), true, '{"adresse": "Route de Tunis", "ville": "Sfax", "delai_heures": "3", "delai_transfert_heures": "72"}');
select public.gestion_transferer_stock(tests.id('A'), tests.id('variante_a'), tests.lieu('Magasin Sfax'), tests.lieu('Magasin Gabès'), 2);
reset role;
-- (noire : 0 à Sfax, 2 à Gabès ; rouge : 5 à Sfax, 0 à Gabès)
select is((select string_agg(x.nom || ' ' || s.quantite, ', ' order by x.nom, s.quantite) from public.stock_lieux s join public.lieux_stock x on x.id = s.lieu_id where s.variante_id = tests.id('variante_a')),
  'Magasin Gabès 2, Magasin Sfax 0', 'la noire : deux à Gabès, plus une à Sfax');
create temp table devis on commit drop as select public.devis_commande(tests.id('A'), tests.panier(2, 1), null, 'retrait') -> 'magasins' as m;
select is(m #>> '{0,nom}', 'Magasin Sfax', 'les magasins dans l''ordre de la boutique') from devis;
select is(m #>> '{0,a_faire_venir}', '1', 'Sfax n''a pas la noire : un article à faire venir') from devis;
select is(m #>> '{0,pret_heures}', '72', 'et le délai qui va avec') from devis;
select is(m #>> '{1,a_faire_venir}', '1', 'Gabès n''a pas la rouge') from devis;
select is(public.devis_commande(tests.id('A'), tests.panier(2), null, 'retrait') #>> '{magasins,1,a_faire_venir}', '0', 'deux noires : tout est à Gabès');
select is(public.devis_commande(tests.id('A'), tests.panier(2), null, 'retrait') #>> '{magasins,1,pret_heures}', '2', 'prêtes dans son délai de préparation');
select ok(public.devis_commande(tests.id('A'), tests.panier(2), 'tunis', 'domicile') ? 'magasins', 'même à domicile : la carte du retrait dit déjà où');

select throws_like(format($$ select public.passer_commande(%L, 'cle-264-sans-choix-01', %L, %L, '{"mode": "retrait"}', 378000) $$, tests.id('A'), tests.panier(2), tests.contact()), '%Choisissez le magasin%', 'deux magasins : il faut choisir');
select throws_like(format($$ select public.passer_commande(%L, 'cle-264-depot-000001', %L, %L, %L, 378000) $$, tests.id('A'), tests.panier(2), tests.contact(),
  jsonb_build_object('mode', 'retrait', 'magasin', tests.lieu('Dépôt'))), '%ne propose plus le retrait%', 'un lieu qui n''est pas ouvert ne se choisit pas');
create temp table passee on commit drop as
  select public.passer_commande(tests.id('A'), 'cle-264-gabes-000001', tests.panier(2, 1), tests.contact(), jsonb_build_object('mode', 'retrait', 'magasin', tests.lieu('Magasin Gabès')), 528000) as r;
grant select on passee to authenticated, anon;
select is((select c.lieu_id from passee, tests.commande_de(r ->> 'numero') c), tests.lieu('Magasin Gabès'), 'la commande garde le magasin choisi');
select is((select c.magasin ->> 'adresse' from passee, tests.commande_de(r ->> 'numero') c), 'Avenue Farhat Hached', 'et son adresse');
select tests.anonyme();
create temp table suivie on commit drop as select public.commande_suivie(tests.id('A'), r ->> 'numero', r ->> 'jeton') -> 'retrait' as m from passee;
select is(m ->> 'nom', 'Magasin Gabès', 'la page de fin montre le même magasin') from suivie;
select is(m ->> 'telephone', '+21675270110', 'son téléphone') from suivie;
select is(m ->> 'delai_heures', '48', 'la rouge vient d''ailleurs : le délai est celui d''un article à faire venir') from suivie;
select is(m ->> 'a_faire_venir', '1', 'et on dit combien') from suivie;
reset role;
select is(public.commande_suivie(tests.id('A'), numero, 'x') , null, 'sans le bon jeton, rien') from avant;
select tests.connecte('proprio_a');
select is(public.gestion_commande(tests.id('A'), numero) #>> '{retrait,adresse}', 'Route de Tunis, km 3', 'la commande d''avant garde l''adresse des réglages') from avant;
select is(public.gestion_commande(tests.id('A'), r ->> 'numero') #>> '{retrait,nom}', 'Magasin Gabès', 'la fiche du backoffice dit le magasin') from passee;
reset role;
select is((private.commande_pour_acheteur(tests.id('A'), c.id)) #>> '{magasin,nom}', 'Magasin Gabès', '« Mes commandes » aussi') from passee, tests.commande_de(r ->> 'numero') c;

-- ---------------------------------------------------------------------
-- L'équipe choisit aussi ; un magasin fermé, retiré
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select is(jsonb_array_length(public.gestion_saisie(tests.id('A')) -> 'magasins'), 2, 'la saisie propose les deux magasins');
select is(public.gestion_chiffrer_saisie(tests.id('A'), '20999888', tests.panier(0, 1), '{"mode": "retrait"}') #>> '{magasins,0,a_faire_venir}', '0', 'et ce que chacun a de la commande');
select throws_like(format($$ select public.gestion_saisir_commande(%L, 'cle-264-saisie-00001', 'telephone', '{"nom": "Hichem", "telephone": "20999888"}', %L, '{"mode": "retrait"}', '{}', true, null, 150000) $$,
  tests.id('A'), tests.panier(0, 1)), '%Choisissez le magasin%', 'sans magasin, la saisie est refusée');
create temp table saisie on commit drop as
  select public.gestion_saisir_commande(tests.id('A'), 'cle-264-saisie-00002', 'telephone', '{"nom": "Hichem", "telephone": "20999888"}', tests.panier(0, 1),
    jsonb_build_object('mode', 'retrait', 'magasin', tests.lieu('Magasin Sfax')), '{}', true, null, 150000) ->> 'numero' as numero;
select is(public.gestion_commande(tests.id('A'), numero) #>> '{retrait,nom}', 'Magasin Sfax', 'la commande saisie se retire à Sfax') from saisie;

select tests.connecte('proprio_a');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Magasin Gabès'), false);
select is(public.gestion_commande(tests.id('A'), r ->> 'numero') #>> '{retrait,adresse}', 'Avenue Farhat Hached', 'Gabès fermé au retrait : la commande en cours garde son adresse') from passee;
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Magasin Sfax'), false);
reset role;
select is(public.devis_commande(tests.id('A'), tests.panier(0, 1), null, 'retrait') #>> '{retrait,adresse}', 'Route de Tunis, km 3', 'plus aucun lieu ouvert : l''adresse des réglages revient');
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_retirer_lieu(%L, %L) $$, tests.id('A'), tests.lieu('Magasin Gabès')), '%commandes en cours%', 'un lieu où des clients doivent venir ne se retire pas');
reset role;

select * from finish();
rollback;
