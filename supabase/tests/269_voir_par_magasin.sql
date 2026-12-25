-- =====================================================================
-- 269 · Voir par magasin (…_voir_par_magasin) : tableau de bord, encaissements,
--       exports ; rien de neuf à un seul lieu.
-- =====================================================================
begin;
\ir outils.psql

select plan(37);

create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create temp table n (qui text primary key, numero text);
grant all on n to authenticated, anon;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
create function tests.livre(p_cle text, p_gouv text, p_q integer) returns text language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  v := public.passer_commande(tests.id('A'), 'cle-269-' || p_cle, jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', p_q)),
    '{"nom": "Walid Hamdi", "telephone": "20123456", "accepte_conditions": true}', jsonb_build_object('ligne1', '12 rue de la Paix', 'ville', 'Ville', 'gouvernorat', p_gouv), p_q * 150000 + 6000) ->> 'numero';
  update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero = v;
  update public.commandes set statut = 'expediee', transporteur = 'Aramex' where boutique_id = tests.id('A') and numero = v;
  update public.commandes set statut = 'livree', statut_paiement = 'paye' where boutique_id = tests.id('A') and numero = v;
  return v;
end $$;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 150000, 30);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.max_en_attente', '0'), (tests.id('A'), 'livraison.frais_fixes_millimes', '6000'),
  (tests.id('A'), 'livraison.mode_frais', '"fixe"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Un seul stock : rien de neuf
-- ---------------------------------------------------------------------
insert into n select 'avant', tests.livre('avant-0001', 'tunis', 1);
select tests.connecte('proprio_a');
create temp table un on commit drop as select public.gestion_tableau_de_bord(tests.id('A'), 30) as t, public.gestion_encaissements(tests.id('A')) as e;
select is((select t -> 'par_lieu' from un), 'null'::jsonb, 'un seul stock : le tableau de bord ne parle d''aucun lieu');
select is((select t -> 'lieux' from un), 'null'::jsonb, 'et n''en propose aucun');
select is((select e -> 'au_magasin' from un), 'null'::jsonb, 'les encaissements non plus');
select is((select t #>> '{courante,encaisse_millimes}' from un), '156000', 'les chiffres sont ceux d''avant');
select ok((select bool_and(x ->> 'lieu' is null) from jsonb_array_elements(public.gestion_export(tests.id('A'), 'stock')) x), 'le journal exporté ne dit aucun lieu : pas de colonne de plus');
select ok(not (public.gestion_export(tests.id('A'), 'commandes') -> 0) ? 'lieu', 'les commandes non plus');

-- ---------------------------------------------------------------------
-- Deux magasins : une vente au comptoir et un retrait à Gabès, des colis des deux
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
select tests.connecte('proprio_a');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Sfax');
select is(public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'par_lieu', 'null'::jsonb, 'un seul lieu nommé : toujours rien');
select public.gestion_enregistrer_lieu(tests.id('A'), null, 'Gabès');
select public.gestion_transferer_stock(tests.id('A'), tests.id('rouge'), tests.lieu('Sfax'), tests.lieu('Gabès'), 12);
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Gabès'), true, '{"adresse": "Avenue Farhat Hached", "ville": "Gabès", "delai_heures": 24, "delai_transfert_heures": 48}');
select public.gestion_regler_retrait_lieu(tests.id('A'), tests.lieu('Sfax'), true, '{"adresse": "Route de Tunis", "ville": "Sfax", "delai_heures": 24, "delai_transfert_heures": 48}');
select public.gestion_regler_desserte_lieu(tests.id('A'), tests.lieu('Gabès'), '{gabes}');
insert into n select 'sfax', tests.livre('sfax-00001', 'tunis', 1);
insert into n select 'gabes', tests.livre('gabes-0001', 'gabes', 2);
insert into n select 'comptoir', public.gestion_saisir_commande(tests.id('A'), 'cle-269-comptoir-001', 'magasin', '{"nom": "Hichem", "telephone": "20999888"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), jsonb_build_object('mode', 'comptoir', 'lieu', tests.lieu('Gabès')), '{}', true, null, 150000) ->> 'numero';
insert into n select 'retrait', public.gestion_saisir_commande(tests.id('A'), 'cle-269-retrait-0001', 'telephone', '{"nom": "Olfa", "telephone": "20999777"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), jsonb_build_object('mode', 'retrait', 'magasin', tests.lieu('Gabès')), '{}', true, null, 150000) ->> 'numero';
select public.gestion_expedier(tests.id('A'), tests.n('retrait'), 'confirmee');
select public.gestion_livrer(tests.id('A'), tests.n('retrait'), 'expediee');

create temp table t on commit drop as select public.gestion_tableau_de_bord(tests.id('A'), 30) as tout,
  public.gestion_tableau_de_bord(tests.id('A'), 30, tests.lieu('Gabès')) as gabes, public.gestion_tableau_de_bord(tests.id('A'), 30, tests.lieu('Sfax')) as sfax;
select is((select tout #>> '{courante,recues}' from t), '7', 'toute la boutique : sept commandes (deux du jeu d''essai)');
select is((select gabes #>> '{courante,recues}' from t), '3', 'Gabès : trois');
select is((select gabes #>> '{courante,encaisse_millimes}' from t), '606000', 'son livré : un colis de 306, une vente et un retrait de 150');
select is((select (gabes #>> '{courante,encaisse_millimes}')::bigint + (sfax #>> '{courante,encaisse_millimes}')::bigint from t), (select (tout #>> '{courante,encaisse_millimes}')::bigint - 156000 from t), 'les deux lieux font la boutique, moins la vente d''avant les lieux');
select is((select (tout #>> '{courante,recues}')::int - (select sum((x ->> 'recues')::int) from jsonb_array_elements(tout -> 'par_lieu') x) from t), 1::bigint, 'que l''écran sait compter à part');
select is((select gabes #>> '{argent,chez_livreurs_millimes}' from t), '306000', 'chez les livreurs, pour ses colis');
select is((select gabes -> 'par_lieu' from t), 'null'::jsonb, 'vu d''un lieu, pas de comparaison');
select is((select jsonb_array_length(gabes -> 'lieux') from t), 2, 'mais le choix des lieux reste');
select is((select x - 'id' from t, jsonb_array_elements(tout -> 'par_lieu') x where x ->> 'nom' = 'Gabès'),
  '{"nom": "Gabès", "recues": 3, "livrees": 3, "retraits": 1, "comptoir": 1, "encaisse_millimes": 606000}'::jsonb, 'côte à côte : commandes, retraits, comptoir, livré');
select is(public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 3, (now() at time zone 'Africa/Tunis')::date, tests.lieu('Gabès')) ->> 'encaisse_millimes', '606000', 'une période précise, pour un lieu');
select is(public.gestion_chiffres_periode(tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 3, (now() at time zone 'Africa/Tunis')::date) ->> 'recues', '7', 'ou pour tous');

-- Les encaissements d'un lieu.
create temp table e on commit drop as select public.gestion_encaissements(tests.id('A')) as tout, public.gestion_encaissements(tests.id('A'), tests.lieu('Gabès')) as gabes;
select is((select tout #>> '{a_recevoir,0,nombre}' from e), '3', 'à recevoir : trois colis');
select is((select gabes #>> '{a_recevoir,0,nombre}' from e), '1', 'dont un de Gabès');
select is((select gabes #>> '{a_recevoir,0,total_millimes}' from e), '306000', 'pour son montant');
select is((select jsonb_array_length(tout -> 'au_magasin') from e), 2, 'payé au magasin : les deux magasins de retrait');
select is((select x - 'id' - 'caisse' - 'hier' from e, jsonb_array_elements(tout -> 'au_magasin') x where x ->> 'nom' = 'Gabès'),
  '{"nom": "Gabès", "ventes": 1, "retraits": 1, "jour_millimes": 300000, "trente_millimes": 300000}'::jsonb, 'à Gabès : une vente et un retrait, aujourd''hui');
select is((select x ->> 'trente_millimes' from e, jsonb_array_elements(tout -> 'au_magasin') x where x ->> 'nom' = 'Sfax'), '0', 'à Sfax, rien encore');

-- Un versement qui couvre les deux lieux : 618 attendus (156 + 156 + 306), 600 reçus.
select public.gestion_enregistrer_versement(tests.id('A'), 'Aramex', array[tests.n('avant'), tests.n('sfax'), tests.n('gabes')], 600000, (now() at time zone 'Africa/Tunis')::date, null, null);
create temp table v on commit drop as select public.gestion_encaissements(tests.id('A')) as tout, public.gestion_encaissements(tests.id('A'), tests.lieu('Gabès')) as gabes;
select is((select tout #>> '{trente_jours,recu_millimes}' from v), '600000', 'toute la boutique : 600 reçus');
select is((select tout #>> '{trente_jours,ecart_millimes}' from v), '-18000', 'et 18 retenus');
select is((select gabes #>> '{versements,0,part,nombre}' from v), '1', 'vu de Gabès : un colis du versement');
select is((select gabes #>> '{versements,0,part,attendu}' from v), '306000', 'pour 306 attendus');
select is((select gabes #>> '{trente_jours,recu_millimes}' from v), '300000', 'sa part du reçu : 306 moins 6, les 18 retenus se partagent par colis, pas selon leur prix (Nadia N105)');
select is((select tout #> '{versements,0,part}' from v), 'null'::jsonb, 'vu de toute la boutique : le versement entier');
select is((select gabes -> 'a_recevoir' from v), '[]'::jsonb, 'plus rien à recevoir');

-- Les exports disent le lieu.
select is((select x ->> 'lieu' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'commandes')) x where x ->> 'numero' = tests.n('gabes')), 'Gabès', 'commandes : d''où elle part');
select is((select x ->> 'lieu' from jsonb_array_elements(public.gestion_export(tests.id('A'), 'stock')) x where x ->> 'commande' = tests.n('comptoir')), 'Gabès', 'journal du stock : où la pièce a été prise');
select ok((select count(*) from jsonb_array_elements(public.gestion_export(tests.id('A'), 'stock')) x where x ->> 'lieu' = 'Gabès') >= 3, 'à chaque ligne de Gabès');
select is((select string_agg(x ->> 'lieu', ',' order by x ->> 'lieu') from jsonb_array_elements(public.gestion_export(tests.id('A'), 'stock')) x where x ->> 'motif' = 'transfert'), 'Gabès,Sfax', 'un transfert : une ligne dans chaque lieu');

-- Un autre lieu, un autre commerce : rien.
select is(public.gestion_tableau_de_bord(tests.id('A'), 30, gen_random_uuid()) -> 'courante', '{}'::jsonb, 'un lieu inconnu : aucun chiffre');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_encaissements(tests.id('A'), null) $$, '42501', null, 'la préparation n''a toujours pas les encaissements');

select * from finish();
rollback;
