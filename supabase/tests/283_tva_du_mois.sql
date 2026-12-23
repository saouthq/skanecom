-- =====================================================================
-- 283 · De quoi déclarer la TVA du mois (…_tva_du_mois) : par taux, au millime,
--       retours déduits. Les montants attendus sont calculés à la main.
-- =====================================================================
begin;
\ir outils.psql

select plan(53);

create function tests.commande_de(p_numero text) returns public.commandes language sql volatile security definer set search_path = '' as $$
  select c from public.commandes c where c.boutique_id = tests.id('A') and c.numero = p_numero $$;
create temp table n (qui text primary key, numero text);
grant all on n to authenticated, anon;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.panier(p_articles jsonb) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('variante_id', tests.id(a.key), 'quantite', a.value::int)) from jsonb_each_text(p_articles) a $$;
-- « 19 % : 17,647 + 3,353 = 21,000 ; … », dans l'ordre des taux.
create function tests.ventile(p_qui text) returns text language sql volatile security definer set search_path = '' as $$
  select string_agg(coalesce(t.taux::text, '?') || ' : ' || coalesce(t.ht::text, '?') || '+' || coalesce((t.ttc - t.ht)::text, '?') || '=' || t.ttc, ' ; ' order by t.taux desc nulls last)
    from (select x.taux, sum(x.ht) as ht, sum(x.ttc) as ttc from tests.commande_de(tests.n(p_qui)) c cross join lateral private.tva_ventes(c.boutique_id, array[c.id]) x group by 1) t $$;
create function tests.rendu(p_qui text) returns text language sql volatile security definer set search_path = '' as $$
  select string_agg(coalesce(x.taux::text, '?') || ' : ' || coalesce(x.ht::text, '?') || '+' || coalesce((x.ttc - x.ht)::text, '?') || '=' || x.ttc, ' ; ' order by x.le, x.taux desc nulls last)
    from tests.commande_de(tests.n(p_qui)) c cross join lateral private.tva_retours(c.boutique_id, array[c.id]) x $$;
create function tests.lignes_de(p_qui text) returns table (sku text, ttc bigint, ht bigint, taux smallint) language sql volatile security definer set search_path = '' as $$
  select l.sku, x.ttc, x.ht, x.taux from tests.commande_de(tests.n(p_qui)) c cross join lateral private.tva_ventes(c.boutique_id, array[c.id]) x left join public.commande_lignes l on l.id = x.ligne_id $$;
create function tests.rend(p_qui text, p_sku text, p_q integer, p_montant bigint, p_mode text default 'especes') returns jsonb language sql volatile as $$
  select public.gestion_retour_client(tests.id('A'), tests.n(p_qui),
    (select jsonb_build_array(jsonb_build_object('ligne_id', l.id, 'quantite', p_q, 'remettre', true)) from public.commande_lignes l join public.commandes c on c.id = l.commande_id
      where c.boutique_id = tests.id('A') and c.numero = tests.n(p_qui) and l.sku = p_sku), 'defaut', null, p_montant, p_mode) $$;
create function tests.mois(p_mois text default '2026-11') returns jsonb language sql volatile as $$
  select public.gestion_tva_periode(tests.id('A'), (p_mois || '-01')::date, ((p_mois || '-01')::date + interval '1 month' - interval '1 day')::date) $$;
create function tests.taux(p_t integer, p_cle text, p_mois text default '2026-11') returns bigint language sql volatile as $$
  select (x ->> p_cle)::bigint from jsonb_array_elements(tests.mois(p_mois) -> 'taux') x where (x ->> 'taux')::int = p_t $$;
select tests.cree_utilisateur('compta_a'), tests.cree_utilisateur('vendeur_a');

insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values
  (tests.nouvel_id('p7'), tests.id('A'), 'cable-7', 'Câble', true, 7), (tests.nouvel_id('p19'), tests.id('A'), 'disjoncteur', 'Disjoncteur', true, null),
  (tests.nouvel_id('p0'), tests.id('A'), 'livre', 'Guide', true, 0);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('cable'), tests.id('A'), tests.id('p7'), 'CABLE', '{}', 412750, 50),
  (tests.nouvel_id('disj'), tests.id('A'), tests.id('p19'), 'DISJ', '{}', 7500, 500),
  (tests.nouvel_id('guide'), tests.id('A'), tests.id('p0'), 'GUIDE', '{}', 5000, 50);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'livraison.frais_fixes_millimes', '6000'), (tests.id('A'), 'livraison.mode_frais', '"fixe"'),
  (tests.id('A'), 'livraison.seuil_gratuite_millimes', '0')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin'), (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'retrait.adresse', '"1 rue"'), (tests.id('A'), 'retrait.ville', '"Sfax"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('compta_a'), 'comptable');
select public.gestion_ajouter_membre(tests.id('A'), tests.id('vendeur_a'), 'vendeur');

-- ---------------------------------------------------------------------
-- Deux taux, une remise, la livraison
-- ---------------------------------------------------------------------
-- Un câble à 412,750 (7 %) et deux disjoncteurs à 7,500 (19 %) : 427,750. Remise de 10,000 : 9,649 sur le câble et
-- 0,351 sur les disjoncteurs (9 649,328 et 350,672 ; le millime qui reste va à la plus grande part perdue).
-- 7 %  : 412,750 − 9,649 = 403,101 → 403 101 / 1,07 = 376 729,91 → 376,730 HT et 26,371 de TVA.
-- 19 % : 15,000 − 0,351 + 6,000 de livraison = 20,649 → 20 649 / 1,19 = 17 352,10 → 17,352 HT et 3,297 de TVA.
insert into n select 'pro', public.gestion_saisir_commande(tests.id('A'), 'cle-283-pro-00000001', 'telephone', '{"nom": "Walid Hamdi", "telephone": "20123456"}',
  tests.panier('{"cable": 1, "disj": 2}'), '{"mode": "domicile", "ligne1": "Route de Matmata", "ville": "Gabès", "gouvernorat": "gabes"}', '{"remise_millimes": "10000"}', true, null, 423750) ->> 'numero';
select is(tests.ventile('pro'), '19 : 17352+3297=20649 ; 7 : 376730+26371=403101', 'deux taux, la remise partagée, la livraison au sien');
select is((select sum(x.ttc)::bigint from tests.lignes_de('pro') x), 423750::bigint, 'ensemble : ce que le client paie, au millime');
-- Ligne à ligne : 14,649 de disjoncteurs → 12 310,08 → 12,310 ; la livraison a le reste, 17,352 − 12,310 = 5,042.
select is((select string_agg(coalesce(x.sku, 'livraison') || ' ' || x.ttc || ' ' || x.ht, ' ; ' order by x.taux, x.sku nulls last) from tests.lignes_de('pro') x),
  'CABLE 403101 376730 ; DISJ 14649 12310 ; livraison 6000 5042', 'ligne à ligne, les HT s''additionnent juste');

select public.gestion_regler_facturation(tests.id('A'), tests.n('pro'), '{"raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000"}');
select is(tests.mois() ->> 'ventes', '0', 'pas encore livrée : rien à déclarer');
select public.gestion_expedier(tests.id('A'), tests.n('pro'), 'confirmee', 'First Delivery');
select public.gestion_livrer(tests.id('A'), tests.n('pro'), 'expediee');

-- Au comptoir : quatre disjoncteurs et un guide, 35,000. 30 000 / 1,19 = 25 210,08 → 25,210 et 4,790.
insert into n select 'comptoir', public.gestion_saisir_commande(tests.id('A'), 'cle-283-comptoir-01', 'magasin', '{}', tests.panier('{"disj": 4, "guide": 1}'), '{"mode": "comptoir"}', '{}', true, null, 35000) ->> 'numero';
select is(tests.ventile('comptoir'), '19 : 25210+4790=30000 ; 0 : 5000+0=5000', 'au comptoir, et un article à 0 %');
-- Une vente refusée, une annulée : jamais.
insert into n select 'refusee', public.gestion_saisir_commande(tests.id('A'), 'cle-283-refusee-001', 'telephone', '{"nom": "Karim", "telephone": "20777666"}', tests.panier('{"cable": 1}'),
  '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}', true, null, 418750) ->> 'numero';
select public.gestion_expedier(tests.id('A'), tests.n('refusee'), 'confirmee');
select public.gestion_refuser(tests.id('A'), tests.n('refusee'), 'expediee', 'client');
-- Une prête au retrait, pas encore retirée.
insert into n select 'prete', public.gestion_saisir_commande(tests.id('A'), 'cle-283-prete-00001', 'telephone', '{"nom": "Hichem", "telephone": "20999888"}', tests.panier('{"disj": 1}'), '{"mode": "retrait"}', '{}', true, null, 7500) ->> 'numero';
select public.gestion_expedier(tests.id('A'), tests.n('prete'), 'confirmee');

-- Tout se passe en novembre 2026 : la livraison le 10, le comptoir le 30 à 23 h 30 (heure de Tunis).
reset role;
update public.commandes set livree_at = '2026-11-10 10:00+01' where boutique_id = tests.id('A') and numero = tests.n('pro');
update public.commandes set livree_at = '2026-11-30 23:30+01' where boutique_id = tests.id('A') and numero = tests.n('comptoir');

-- ---------------------------------------------------------------------
-- Les retours
-- ---------------------------------------------------------------------
-- Un disjoncteur revient : la première pièce des 14,649 vaut 7,324 → 6 154,62 → 6,155 et 1,169.
select tests.connecte('proprio_a');
select tests.rend('pro', 'DISJ', 1, 7324);
select is(tests.rendu('pro'), '19 : 6155+1169=7324', 'une pièce rendue à son prix : à son taux');
reset role;
update public.commande_remboursements set created_at = '2026-11-20 10:00+01' where boutique_id = tests.id('A');
update public.commande_retours set created_at = '2026-11-20 10:00+01' where boutique_id = tests.id('A');
-- Le second vaut 7,325 ; à eux deux 14,649 → 12,310 : le second porte 12,310 − 6,155 = 6,155.
select tests.connecte('proprio_a');
select tests.rend('pro', 'DISJ', 1, 7325);
select is(tests.rendu('pro'), '19 : 6155+1169=7324 ; 19 : 6155+1170=7325', 'les deux rendus font exactement ce qui avait été vendu');
reset role;
update public.commande_remboursements set created_at = '2026-12-02 10:00+01' where boutique_id = tests.id('A') and montant_millimes = 7325;
update public.commande_retours z set created_at = '2026-12-02 10:00+01' from public.commande_remboursements r where r.id = z.remboursement_id and r.montant_millimes = 7325;

select tests.connecte('compta_a');
-- Novembre : 19 % : 17,352 + 25,210 − 6,155 = 36,407 HT ; 3,297 + 4,790 − 1,169 = 6,918 de TVA. 7 % : 376,730 et 26,371.
select is(tests.mois() ->> 'ventes' || ' ' || (tests.mois() ->> 'retours'), '2 1', 'novembre : deux ventes, un retour');
select is(tests.taux(19, 'ventes_ht') || ' ' || tests.taux(19, 'ventes_tva') || ' ' || tests.taux(19, 'ventes_ttc'), '42562 8087 50649', '19 % : vendu');
select is(tests.taux(19, 'retours_ht') || ' ' || tests.taux(19, 'retours_tva') || ' ' || tests.taux(19, 'retours_ttc'), '6155 1169 7324', '19 % : rendu');
select is(tests.taux(19, 'ht') || ' ' || tests.taux(19, 'tva') || ' ' || tests.taux(19, 'ttc'), '36407 6918 43325', '19 % : à déclarer');
select is(tests.taux(7, 'ht') || ' ' || tests.taux(7, 'tva') || ' ' || tests.taux(7, 'ttc'), '376730 26371 403101', '7 %');
select is(tests.taux(0, 'ht') || ' ' || tests.taux(0, 'tva') || ' ' || tests.taux(0, 'ttc'), '5000 0 5000', 'et l''exonéré');
-- 36,407 + 376,730 + 5,000 = 418,137 ; 6,918 + 26,371 = 33,289 ; 451,426 = 423,750 + 35,000 − 7,324.
select is(tests.mois() -> 'total', '{"ht": 418137, "tva": 33289, "ttc": 451426, "ventes_ttc": 458750, "retours_ttc": 7324}', 'le total : ce qui est entré, moins ce qui est ressorti');
select is(tests.mois() -> 'sans_taux', 'null'::jsonb, 'aucun article sans taux');
select is(tests.mois() -> 'livraison', '{"taux": 19, "ttc": 6000}', 'dont la livraison');
-- Décembre : le second disjoncteur, seul.
select is(tests.mois('2026-12') -> 'total', '{"ht": -6155, "tva": -1170, "ttc": -7325, "ventes_ttc": 0, "retours_ttc": 7325}', 'décembre : le retour de décembre, même sans vente');
select is(tests.mois('2026-10') -> 'taux', '[]'::jsonb, 'octobre : rien');

-- L'export : la somme de ses colonnes est celle de l'écran.
create temp table e on commit drop as select x from jsonb_array_elements(public.gestion_export_tva(tests.id('A'), '2026-11-01', '2026-11-30')) x;
select is((select sum((x ->> 'ht')::bigint) || ' ' || sum((x ->> 'tva')::bigint) || ' ' || sum((x ->> 'ttc')::bigint) from e), '418137 33289 451426', 'l''export s''additionne juste');
select is((select count(*)::int from e), 5, 'une ligne par vente et par taux, une par retour');
select is((select x ->> 'societe' || ' ' || (x ->> 'matricule') || ' ' || (x ->> 'paiement') from e where x ->> 'numero' = tests.n('pro') and x ->> 'taux' = '7'), 'Bâtiplus SARL 1234567A/M/000 cod', 'la société, son matricule');
select is((select x ->> 'ht' || ' ' || (x ->> 'nature') || ' ' || (x ->> 'paiement') from e where x ->> 'nature' = 'retour'), '-6155 retour especes', 'le retour, en moins');
select is((select x ->> 'paiement' from e where x ->> 'numero' = tests.n('comptoir') and x ->> 'taux' = '19'), 'comptoir', 'la vente au comptoir ne dit plus « à la livraison »');

-- Les deux fichiers de Sonia.
create temp table c on commit drop as select x from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x;
select is((select concat_ws(' ', x ->> 'societe', x ->> 'matricule', x ->> 'ht', x ->> 'tva', x ->> 'base_19', x ->> 'tva_19', x ->> 'base_7', x ->> 'tva_7') from c where x ->> 'numero' = tests.n('pro')),
  'Bâtiplus SARL 1234567A/M/000 394082 29668 17352 3297 376730 26371', 'les commandes : société, HT, TVA de chaque taux');
select is((select concat_ws(' ', x ->> 'total', x ->> 'rendu', x ->> 'reste') from c where x ->> 'numero' = tests.n('pro')), '423750 14649 409101', 'ce qui a été rendu, ce qui reste');
select is((select x ->> 'paiement' || ' ' || (x ->> 'sur_place') from c where x ->> 'numero' = tests.n('comptoir')), 'comptoir true', 'payée au comptoir');
select is((select x ->> 'paiement' || ' ' || (x ->> 'statut') || ' ' || (x ->> 'mode_livraison') from c where x ->> 'numero' = tests.n('prete')), 'retrait expediee retrait', 'prête au retrait, payée au retrait');
select is((select sum((x ->> 'ht')::bigint + (x ->> 'tva')::bigint - (x ->> 'total')::bigint) from c where x ->> 'numero' in (select numero from n)), 0::numeric, 'HT et TVA font le total de chaque commande');
create temp table a on commit drop as select x from jsonb_array_elements(public.gestion_export(tests.id('A'), 'articles')) x;
select is((select concat_ws(' ', x ->> 'total', x ->> 'net', x ->> 'taux', x ->> 'ht', x ->> 'tva', x ->> 'rendues', x ->> 'societe') from a where x ->> 'numero' = tests.n('pro') and x ->> 'reference' = 'DISJ'),
  '15000 14649 19 12310 2339 2 Bâtiplus SARL', 'les articles : le net payé, le taux, le HT, les pièces rendues');

-- Qui : la direction et la comptabilité.
select tests.connecte('vendeur_a');
select throws_ok($$ select tests.mois() $$, '42501', null, 'le magasin ne lit pas la TVA');
select throws_ok($$ select public.gestion_export_tva(tests.id('A'), '2026-11-01', '2026-11-30') $$, '42501', null, 'ni ne l''exporte');
select tests.connecte('lecture_a');
select lives_ok($$ select tests.mois() $$, 'la lecture seule la lit');
select throws_ok($$ select public.gestion_export_tva(tests.id('A'), '2026-11-01', '2026-11-30') $$, '42501', null, 'sans l''exporter');
select tests.connecte('proprio_b');
select throws_ok($$ select tests.mois() $$, '42501', null, 'une autre boutique, rien');

-- ---------------------------------------------------------------------
-- Un montant qui n'est pas le prix des pièces ; les pièces et la livraison
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
insert into n select 'geste', public.gestion_saisir_commande(tests.id('A'), 'cle-283-geste-00001', 'telephone', '{"nom": "Karim", "telephone": "20777666"}', tests.panier('{"disj": 1, "guide": 1}'),
  '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}', true, null, 18500) ->> 'numero';
select public.gestion_expedier(tests.id('A'), tests.n('geste'), 'confirmee');
select public.gestion_livrer(tests.id('A'), tests.n('geste'), 'expediee');
-- 1,000 rendu pour le disjoncteur abîmé (il vaut 7,500) : tout au taux du disjoncteur. 1 000 / 1,19 = 840,34 → 0,840.
select tests.rend('geste', 'DISJ', 1, 1000);
select is(tests.rendu('geste'), '19 : 840+160=1000', 'une retenue : le montant rendu, au taux de la pièce');
insert into n select 'tout', public.gestion_saisir_commande(tests.id('A'), 'cle-283-tout-000001', 'telephone', '{"nom": "Karim", "telephone": "20777666"}', tests.panier('{"guide": 2}'),
  '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', '{}', true, null, 16000) ->> 'numero';
select public.gestion_expedier(tests.id('A'), tests.n('tout'), 'confirmee');
select public.gestion_livrer(tests.id('A'), tests.n('tout'), 'expediee');
-- 10,000 de guides (0 %) et 6,000 de livraison (19 % : 5 042,02 → 5,042).
select tests.rend('tout', 'GUIDE', 2, 16000);
select is(tests.rendu('tout'), '19 : 5042+958=6000 ; 0 : 10000+0=10000', 'tout est rendu, livraison comprise : chacun à son taux');
select is(tests.ventile('tout'), '19 : 5042+958=6000 ; 0 : 10000+0=10000', 'exactement ce qui avait été vendu');

-- ---------------------------------------------------------------------
-- L'avoir : déduit le jour du retour, et la vente qu'il règle compte en entier
-- ---------------------------------------------------------------------
insert into n select 'avoir', public.gestion_saisir_commande(tests.id('A'), 'cle-283-avoir-00001', 'magasin', '{"nom": "Karim", "telephone": "20777666"}', tests.panier('{"disj": 2}'), '{"mode": "comptoir"}', '{}', true, null, 15000) ->> 'numero';
select tests.rend('avoir', 'DISJ', 2, 15000, 'avoir');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
reset role;
create temp table code on commit drop as select p.code from public.codes_promo p where p.boutique_id = tests.id('A') and p.avoir;
grant select on code to anon, authenticated;
select tests.anonyme();
insert into n select 'rachat', public.passer_commande(p_boutique_id => tests.id('A'), p_cle_idempotence => 'cle-283-rachat-0001', p_lignes => tests.panier('{"disj": 4}'),
  p_contact => '{"nom": "Karim", "telephone": "20777666", "accepte_conditions": true}', p_livraison => '{"ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}',
  p_total_attendu_millimes => 21000, p_code => (select code from code)) ->> 'numero';
reset role;
select is((select total_millimes || ' ' || remise_millimes from tests.commande_de(tests.n('rachat')) c), '21000 15000', 'quatre disjoncteurs et la livraison, 36,000, dont 15,000 réglés avec l''avoir');
-- 36 000 / 1,19 = 30 252,10 → 30,252 et 5,748 : la vente entière, pas les 21,000 versés en plus.
select is(tests.ventile('rachat'), '19 : 30252+5748=36000', 'la vente compte en entier : l''avoir est un moyen de payer');

-- ---------------------------------------------------------------------
-- Un article sans taux ne se devine pas
-- ---------------------------------------------------------------------
update public.reglages set valeur = '""' where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
update public.produits set tva = null where id = tests.id('p7');
select tests.connecte('proprio_a');
insert into n select 'sanstaux', public.gestion_saisir_commande(tests.id('A'), 'cle-283-sanstaux-01', 'magasin', '{}', tests.panier('{"cable": 1, "guide": 1}'), '{"mode": "comptoir"}', '{}', true, null, 417750) ->> 'numero';
select is(tests.ventile('sanstaux'), '0 : 5000+0=5000 ; ? : ?+?=412750', 'le câble sans taux : ni HT ni TVA, son montant est dit');
reset role;
update public.commandes set livree_at = '2026-09-10 10:00+01' where boutique_id = tests.id('A') and numero = tests.n('sanstaux');
select tests.connecte('proprio_a');
select is(tests.mois('2026-09') -> 'sans_taux', '{"ventes_ttc": 412750, "retours_ttc": 0}', 'compté à part');
select is(tests.mois('2026-09') #>> '{total,ttc}', '5000', 'hors du total à déclarer');
select is((select x ->> 'sans_taux' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x where x ->> 'numero' = tests.n('sanstaux')), '412750', 'l''export le dit aussi');

-- ---------------------------------------------------------------------
-- Trois cents commandes au hasard, recalculées autrement
-- ---------------------------------------------------------------------
reset role;
select setseed(0.283);
create temp table h on commit drop as select gen_random_uuid() as id, g, (1 + floor(random() * 5))::int as nb, (floor(random() * 9000))::bigint as frais, random() as r from generate_series(1, 300) g;
insert into public.commandes (id, boutique_id, numero, contact_nom, contact_telephone, mode_livraison, statut, statut_paiement, livraison_ligne1, livraison_ville, livraison_gouvernorat, frais_livraison_millimes, livree_at)
select h.id, tests.id('A'), 'HAS-' || h.g, 'Hasard', '+21620000000', 'domicile', 'livree', 'paye', 'rue', 'Tunis', 'tunis', h.frais, '2025-03-15 10:00+01' from h;
insert into public.commande_lignes (boutique_id, commande_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes, tva)
select tests.id('A'), h.id, 'Article ' || k, 'H' || k, x.p, x.q, x.p * x.q, (array[19, 19, 13, 7, 0])[1 + floor(random() * 5)::int]
  from h cross join lateral generate_series(1, h.nb) k cross join lateral (select (1 + floor(random() * 90000 + k * 0))::bigint as p, (1 + floor(random() * 9 + k * 0))::int as q) x;
update public.commandes c set sous_total_millimes = s.t, remise_millimes = floor(s.t * h.r * 0.4), total_millimes = s.t - floor(s.t * h.r * 0.4) + h.frais
  from h, lateral (select sum(l.total_ligne_millimes)::bigint as t from public.commande_lignes l where l.commande_id = h.id) s where c.id = h.id;
update public.reglages set valeur = '"19"' where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
create temp table v on commit drop as select x.* from private.tva_ventes(tests.id('A'), array(select id from h)) x;
select is((select count(*)::int from public.commandes c join (select commande_id, sum(ttc) as t from v group by 1) v on v.commande_id = c.id where v.t <> c.total_millimes), 0, 'chaque commande : ses parts font son total');
select is((select count(*)::int from (select commande_id, taux, sum(ttc) as ttc, sum(ht) as ht from v group by 1, 2) t where t.ht <> round(t.ttc * 100 / (100 + t.taux))), 0, 'chaque taux : le HT est l''arrondi du TTC, une seule fois');
select is((select count(*)::int from v join public.commande_lignes l on l.id = v.ligne_id join public.commandes c on c.id = l.commande_id
            where abs(v.ttc - (l.total_ligne_millimes - c.remise_millimes * l.total_ligne_millimes::numeric / c.sous_total_millimes)) >= 1), 0, 'chaque ligne porte sa part de remise, à moins d''un millime');
-- Tout rendre, pièce par pièce, en deux fois : le HT rendu est exactement le HT vendu.
insert into public.commande_remboursements (id, boutique_id, commande_id, montant_millimes, mode, created_at)
select gen_random_uuid(), tests.id('A'), v.commande_id, m.part, 'especes', '2025-04-01 10:00+01'::timestamptz + m.tour * interval '1 hour'
  from (select commande_id, ligne_id, ttc from v where ligne_id is not null and ttc > 0) v join public.commande_lignes l on l.id = v.ligne_id
  cross join lateral (values (0, private.prix_des_pieces(v.ttc, l.quantite, l.quantite / 2)), (1, v.ttc - private.prix_des_pieces(v.ttc, l.quantite, l.quantite / 2))) as m(tour, part)
 where m.part > 0 and l.sku = 'H1';
insert into public.commande_retours (boutique_id, commande_id, ligne_id, quantite, remis_en_stock, raison, remboursement_id, created_at)
select tests.id('A'), r.commande_id, l.id, case when r.created_at = '2025-04-01 10:00+01' then l.quantite / 2 else l.quantite - l.quantite / 2 end, false, 'autre', r.id, r.created_at
  from public.commande_remboursements r join public.commande_lignes l on l.commande_id = r.commande_id and l.sku = 'H1' where r.commande_id in (select id from h);
create temp table w on commit drop as select x.* from private.tva_retours(tests.id('A'), array(select id from h)) x;
select is((select sum(ttc) from w), (select sum(v.ttc) from v join public.commande_lignes l on l.id = v.ligne_id and l.sku = 'H1'), 'rendues en deux fois : le même montant');
select is((select count(*)::int from (select w.commande_id, sum(w.ttc) as ttc, sum(w.ht) as ht, min(w.taux) as taux, count(distinct w.taux) as nt from w group by 1) t where t.nt <> 1 or t.ht <> round(t.ttc * 100 / (100 + t.taux))), 0, 'et le même HT, au millime');
-- L'écran de mars 2025, recompté d'une autre façon.
select tests.connecte('compta_a');
select is((tests.mois('2025-03') #>> '{total,ttc}')::bigint, (select sum(total_millimes)::bigint from public.commandes where numero like 'HAS-%'), 'mars : le total des ventes');
select is((select sum((x ->> 'ht')::bigint + (x ->> 'tva')::bigint) from jsonb_array_elements(tests.mois('2025-03') -> 'taux') x), (tests.mois('2025-03') #>> '{total,ttc}')::numeric, 'HT et TVA de tous les taux le refont');
select is((select sum((x ->> 'ht')::bigint) || ' ' || sum((x ->> 'tva')::bigint) from jsonb_array_elements(public.gestion_export_tva(tests.id('A'), '2025-03-01', '2025-03-31')) x), (tests.mois('2025-03') #>> '{total,ht}') || ' ' || (tests.mois('2025-03') #>> '{total,tva}'), 'et l''export aussi');

-- Mourad N067 : le module allumé ne suffit pas à dire que les factures partent chez SkanFact.
reset role;
insert into plateforme.modules_actifs (boutique_id, module, actif) values (tests.id('A'), 'skanfact', true) on conflict (boutique_id, module) do update set actif = true;
select tests.connecte('compta_a');
select is(tests.mois() ->> 'skanfact', 'false', 'SkanFact allumé mais jamais relié : l''écran ne dit pas que les factures y partent');
reset role;
insert into plateforme.skanfact_connexions (boutique_id, entreprise, nom, cle_chiffree, expire_le, tva_produits, tva_livraison)
values (tests.id('A'), gen_random_uuid(), 'Essai', repeat('x', 40), now() + interval '1 year', '19', '19');
select tests.connecte('compta_a');
select is(tests.mois() ->> 'skanfact', 'true', 'relié : il le dit');

select * from finish();
rollback;
