-- =====================================================================
-- 456 · « Il a déjà payé », relu (…_deja_paye_relu ; alpha, Nadia N113) : la
--       même page renvoyée après coup, deux appuis sur « C'est rendu », une
--       « Livrée » défaite, un chèque rendu en espèces, la carte et les
--       espèces ensemble ; l'échange et l'avoir payés d'avance ; et l'argent
--       recompté au millime après tout cela.
-- =====================================================================
begin;
\ir outils.psql

select plan(42);


create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end $$;
create function tests.lieu(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.lieux_stock where boutique_id = tests.id('A') and nom = p_nom $$;
create function tests.cmd(p_numero text) returns public.commandes language sql security definer as $$
  select * from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;
create function tests.le(p_numero text) returns jsonb language sql security definer as $$
  select coalesce(jsonb_agg(jsonb_build_object('moyen', r.moyen, 'montant', r.montant_millimes, 'motif', r.annule_motif, 'par', r.rendu_par, 'papier', r.papier_millimes) order by r.annule_le nulls first, r.montant_millimes), '[]')
    from public.reglements r where r.boutique_id = tests.id('A') and p_numero = any (r.numeros) $$;
create function tests.reglement(p_numero text) returns uuid language sql security definer as $$
  select r.id from public.reglements r where r.boutique_id = tests.id('A') and p_numero = any (r.numeros) and r.annule_le is null order by r.created_at desc limit 1 $$;

-- Aujourd'hui à Tunis : la base est à l'heure de Greenwich, et de minuit à une heure elle en est encore à la veille.
create function tests.auj() returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date $$;
create function tests.jour(p date) returns text language sql security definer as $$ select private.jour_dit(p) $$;
create function tests.en_route() returns bigint language sql security definer as $$ select (private.colis_en_route(tests.id('A')) ->> 'en_route_millimes')::bigint $$;

do $$ begin perform tests.cree_utilisateur(u) from unnest(array['compta_a', 'vendeur_a', 'vendeur_2']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable'), (tests.id('A'), tests.id('vendeur_a'), 'vendeur'), (tests.id('A'), tests.id('vendeur_2'), 'vendeur');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro'), (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-1', '{"couleur": "Grise"}', 34000, 500, true),
  (tests.nouvel_id('broche'), tests.id('A'), tests.id('produit_a'), 'BRO-1', '{"couleur": "Dorée"}', 15000, 500, true);
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Commandes au téléphone : 34 et 6 de livraison ; ou à retirer.
create function pg_temp.commande(p_mode text default 'domicile', p_tel text default '20999888') returns text language sql as $$
  select public.gestion_saisir_commande(tests.id('A'), 'cle-456-' || gen_random_uuid()::text, 'telephone', jsonb_build_object('nom', 'Ridha', 'telephone', p_tel),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else jsonb_build_object('mode', p_mode) end,
    '{}', true, null, case when p_mode = 'domicile' then 40000 else 34000 end) ->> 'numero' $$;
create function pg_temp.paye(p_numero text, p_montant bigint, p_moyen text default 'especes', p_le date default null, p_ref text default null, p_lieu text default null, p_cle text default null) returns jsonb language sql as $$
  select public.gestion_deja_paye(tests.id('A'), p_numero, p_moyen, p_montant, p_le, p_ref, p_lieu, p_cle) $$;
create function pg_temp.fiche(p_numero text) returns jsonb language sql as $$ select public.gestion_reglement_commande(tests.id('A'), p_numero) $$;
-- La caisse d'un jour (0 : aujourd'hui), toutes ensemble ou celle d'un magasin.
create function pg_temp.caisse(p_jours integer default 0, p_lieu text default null) returns text language sql as $$
  select concat_ws(' ', coalesce(sum((c ->> 'dans_la_caisse')::bigint), 0), coalesce(sum((c ->> 'carte')::bigint), 0), coalesce(sum((c ->> 'carte_rendue')::bigint), 0))
    from jsonb_array_elements(public.gestion_caisse_periode(tests.id('A'), tests.auj() - p_jours, tests.auj() - p_jours, tests.lieu(p_lieu)) -> 'caisses') c $$;
create temp table n (nom text primary key, numero text);
grant all on n to authenticated, service_role;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function pg_temp.part(p_numero text) returns void language sql as $$
  select public.gestion_expedier(tests.id('A'), p_numero, 'confirmee', 'Aramex', null) $$;
create function pg_temp.livre(p_numero text) returns void language sql as $$
  select pg_temp.part(p_numero); select public.gestion_livrer(tests.id('A'), p_numero, 'expediee') $$;


create function tests.etat(p text) returns text language sql security definer as $$
  select concat_ws(' ', (tests.cmd(p)).statut, (tests.cmd(p)).mode_paiement, (tests.cmd(p)).statut_paiement, (tests.cmd(p)).regle_millimes, private.a_rendre(tests.cmd(p))) $$;
create function tests.dit(p text) returns jsonb language sql security definer as $$ select private.dit_a_l_acheteur(tests.cmd(p)) $$;
create function tests.dernier_avoir() returns text language sql security definer as $$
  select code from public.codes_promo where boutique_id = tests.id('A') and avoir order by created_at desc limit 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('manteau'), tests.id('A'), tests.id('produit_a'), 'MAN-1', '{"couleur": "Bleue"}', 64000, 500, true);
create function pg_temp.annule(p text) returns void language sql as $$ select public.gestion_annuler(tests.id('A'), p, 'confirmee', 'Il a changé d''avis') $$;
create function pg_temp.a_porter() returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(x ->> 'reference', (x ->> 'montant_millimes')::bigint)), '[]') from jsonb_array_elements(public.gestion_reglements_dus(tests.id('A')) -> 'a_porter') x $$;

select tests.connecte('proprio_a');

-- ---------------------------------------------------------------------
-- 1. La même page, renvoyée après que le paiement a été défait
-- ---------------------------------------------------------------------
insert into n select 'cle', pg_temp.commande();
select pg_temp.paye(pg_temp.n('cle'), 40000, 'especes', null, null, null, 'cle-456-refaite-0001');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('cle')));
select is(tests.indice($$ select pg_temp.paye(pg_temp.n('cle'), 40000, 'especes', null, null, null, 'cle-456-refaite-0001') $$), 'defait', 'elle ne répond pas « c''est payé » : le paiement a été défait');
select is(tests.etat(pg_temp.n('cle')), 'confirmee cod en_attente 0 0', 'et le livreur demandera bien les 40');
select lives_ok($$ select pg_temp.paye(pg_temp.n('cle'), 40000, 'especes', null, null, null, 'cle-456-refaite-0002') $$, 'une page neuve : il se note de nouveau');
select pg_temp.livre(pg_temp.n('cle'));
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('cle')));
select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n('cle')], 'especes', 40000, tests.auj(), null, null, 'cle-456-encaisse-0001');
select public.gestion_annuler_reglement(tests.id('A'), tests.reglement(pg_temp.n('cle')));
select is(tests.indice($$ select public.gestion_noter_reglement(tests.id('A'), array[pg_temp.n('cle')], 'especes', 40000, tests.auj(), null, null, 'cle-456-encaisse-0001') $$), 'defait', 'dans Encaissements aussi');

-- ---------------------------------------------------------------------
-- 2. Livrée, son paiement défait, puis « Livrée » défaite : elle se paie à la remise
-- ---------------------------------------------------------------------
select is(tests.etat(pg_temp.n('cle')), 'livree echeance en_attente 0 0', 'livrée, plus rien de reçu : il doit les 40');
select is(public.gestion_defaire_geste(tests.id('A'), pg_temp.n('cle')), 'expediee', 'elle n''était pas livrée, finalement');
select is(tests.etat(pg_temp.n('cle')) || ' ' || tests.en_route(), 'expediee cod en_attente 0 0 40000', 'le livreur demande les 40 : elle ne reste pas « à régler à la boutique »');
select is(pg_temp.fiche(pg_temp.n('cle')) ->> 'avance', 'false', 'et la fiche ne la dit plus payée d''avance');
select public.gestion_livrer(tests.id('A'), pg_temp.n('cle'), 'expediee');
select is(tests.etat(pg_temp.n('cle')), 'livree cod paye 0 0', 'livrée, payée au livreur');

-- ---------------------------------------------------------------------
-- 3. Rendre : deux appuis, et la carte avec les espèces
-- ---------------------------------------------------------------------
insert into n select 'jamais', pg_temp.commande();
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('jamais'), 40000, 'especes') $$), 'change', 'jamais payée d''avance : rien à rendre, et on le dit');
insert into n select 'mixte', pg_temp.commande();
select pg_temp.paye(pg_temp.n('mixte'), 40000, 'carte', tests.auj() - 1);
select public.gestion_modifier_commande(tests.id('A'), pg_temp.n('mixte'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1), jsonb_build_object('variante_id', tests.id('broche'), 'quantite', 1)), false, 55000);
select pg_temp.paye(pg_temp.n('mixte'), 15000, 'especes', tests.auj() - 1);
select pg_temp.annule(pg_temp.n('mixte'));
select is(public.gestion_rendre_avance(tests.id('A'), pg_temp.n('mixte'), 55000, 'carte'), '{"montant_millimes": 40000, "reste_millimes": 15000}'::jsonb, 'sur sa carte : les 40 qu''elle a payés, et il reste 15');
select is(tests.etat(pg_temp.n('mixte')) || ' ' || pg_temp.caisse(), 'annulee echeance en_attente 15000 15000 0 0 40000', 'le terminal a rendu 40, les 15 attendent');
select is(tests.dit(pg_temp.n('mixte')) ->> 'avance_rendue_millimes', '40000', 'le client lit que 40 lui sont revenus');
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('mixte'), 55000, 'carte') $$), 'change', 'la même page renvoyée : la somme n''est plus la même');
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('mixte'), 15000, 'carte') $$), 'moyen', 'la carte n''a plus rien à reprendre');
select is(public.gestion_rendre_avance(tests.id('A'), pg_temp.n('mixte'), 15000, 'especes'), '{"montant_millimes": 15000}'::jsonb, 'les 15 en espèces');
select is(tests.indice($$ select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('mixte'), 15000, 'especes') $$), 'deja', 'deux appuis : c''est fait, une fois');
select is(tests.etat(pg_temp.n('mixte')) || ' ' || pg_temp.caisse() || ' / ' || pg_temp.caisse(1), 'annulee cod en_attente 0 0 -15000 0 40000 / 15000 40000 0', 'entrés hier, ressortis aujourd''hui');

-- ---------------------------------------------------------------------
-- 4. Un chèque dont l'argent est rendu en espèces est toujours dans le tiroir
-- ---------------------------------------------------------------------
insert into n select 'cheque', pg_temp.commande();
select pg_temp.paye(pg_temp.n('cheque'), 40000, 'cheque', null, 'CH-7');
select pg_temp.annule(pg_temp.n('cheque'));
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('cheque'), 40000, 'especes');
select is(pg_temp.a_porter(), '[["CH-7", 40000]]'::jsonb, '40 sortis de la caisse : le chèque de 40 reste à porter à la banque');
select lives_ok($$ select public.gestion_porter_en_banque(tests.id('A'), (public.gestion_reglements_dus(tests.id('A')) #>> '{a_porter,0,id}')::uuid) $$, 'il y part');
select is(pg_temp.a_porter(), '[]'::jsonb, 'et n''est plus à porter');
insert into n select 'rendu', pg_temp.commande();
select pg_temp.paye(pg_temp.n('rendu'), 40000, 'cheque', null, 'CH-8');
select pg_temp.annule(pg_temp.n('rendu'));
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('rendu'), 40000, 'cheque');
select is(pg_temp.a_porter(), '[]'::jsonb, 'son chèque rendu : rien à porter');
insert into n select 'partage', pg_temp.commande();
select pg_temp.paye(pg_temp.n('partage'), 40000, 'cheque', null, 'CH-9');
select public.gestion_modifier_commande(tests.id('A'), pg_temp.n('partage'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('broche'), 'quantite', 1)), false, 21000);
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('partage'), 19000, 'especes');
select pg_temp.annule(pg_temp.n('partage'));
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('partage'), 21000, 'especes');
select is(pg_temp.a_porter(), '[["CH-9", 40000]]'::jsonb, 'rendu en deux fois : un seul chèque à porter, de 40');

-- ---------------------------------------------------------------------
-- 5. Avant ou après le départ : la fiche sait quand il a été noté
-- ---------------------------------------------------------------------
insert into n select 'route', pg_temp.commande();
select pg_temp.part(pg_temp.n('route'));
select pg_temp.paye(pg_temp.n('route'), 40000, 'especes', tests.auj() - 2);
select ok((pg_temp.fiche(pg_temp.n('route')) #>> '{reglements,0,note_le}')::timestamptz >= (public.gestion_commande(tests.id('A'), pg_temp.n('route')) ->> 'expediee_le')::timestamptz,
  'reçu il y a deux jours, noté colis parti : son bordereau demande encore les 40');

-- ---------------------------------------------------------------------
-- 6. Un échange, et un avoir : ce qui reste, payé d'avance
-- ---------------------------------------------------------------------
create function pg_temp.echange(p_de text, p_ecart bigint) returns text language sql as $$
  select public.gestion_echanger(tests.id('A'), p_de, gen_random_uuid()::text,
    jsonb_build_array(jsonb_build_object('ligne_id', public.gestion_retours_commande(tests.id('A'), p_de) #>> '{lignes,0,ligne_id}', 'quantite', 1, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('manteau'), 'quantite', 1)), 'taille', null, '{"mode": "envoi"}', '{}', false, p_ecart, 0) ->> 'numero' $$;
insert into n select 'achat', pg_temp.commande();
select pg_temp.paye(pg_temp.n('achat'), 40000, 'virement');
select pg_temp.livre(pg_temp.n('achat'));
insert into n select 'echange', pg_temp.echange(pg_temp.n('achat'), 30000);
select is(pg_temp.fiche(pg_temp.n('echange')) ->> 'a_payer_millimes', '30000', 'l''écart de l''échange se paie d''avance aussi');
select pg_temp.paye(pg_temp.n('echange'), 30000);
select public.gestion_annuler_echange(tests.id('A'), pg_temp.n('echange'), 'comme_avant');
select is(tests.etat(pg_temp.n('echange')) || ' / ' || tests.etat(pg_temp.n('achat')), 'annulee echeance paye 30000 30000 / livree echeance paye 40000 0', 'l''échange annulé : les 30 sont à rendre, l''achat n''a pas bougé');
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('echange'), 30000, 'especes');
insert into n select 'egal', pg_temp.echange(pg_temp.n('achat'), 30000);
select pg_temp.paye(pg_temp.n('egal'), 30000);
select pg_temp.part(pg_temp.n('egal'));
select public.gestion_livrer(tests.id('A'), pg_temp.n('egal'), 'expediee');
select is(tests.etat(pg_temp.n('egal')), 'livree echeance paye 30000 0', 'livré, il ne doit rien');

insert into n select 'source', pg_temp.commande();
select pg_temp.livre(pg_temp.n('source'));
select public.gestion_retour_client(tests.id('A'), pg_temp.n('source'), jsonb_build_array(jsonb_build_object('ligne_id', public.gestion_retours_commande(tests.id('A'), pg_temp.n('source')) #>> '{lignes,0,ligne_id}', 'quantite', 1, 'remettre', true)), 'taille', null, 34000, 'avoir');
insert into n select 'avoir', public.gestion_saisir_commande(tests.id('A'), 'cle-456-' || gen_random_uuid()::text, 'telephone', '{"nom": "Ridha", "telephone": "20999888"}', jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
  '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', jsonb_build_object('code', tests.dernier_avoir()), true, null, 6000) ->> 'numero';
select is(pg_temp.fiche(pg_temp.n('avoir')) ->> 'a_payer_millimes', '6000', 'son avoir paie le foulard : il reste la livraison');
select pg_temp.paye(pg_temp.n('avoir'), 6000);
select pg_temp.part(pg_temp.n('avoir'));
select is(public.gestion_changer_prix_en_route(tests.id('A'), pg_temp.n('avoir'), null, true, 6000) ->> 'a_rendre_millimes', '6000', 'la livraison offerte en route : les 6 sont à lui rendre');
select public.gestion_refuser(tests.id('A'), pg_temp.n('avoir'), 'expediee', 'client', null);
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('avoir'), 6000, 'especes');
select is(tests.dit(pg_temp.n('avoir')) ->> 'avoir_revenu_millimes' || ' ' || (tests.dit(pg_temp.n('avoir')) ->> 'avance_rendue_millimes'), '34000 6000', 'refusée : l''avoir revient à 34, et les 6 sont rendus');

-- ---------------------------------------------------------------------
-- 7. Le compte, au millime
-- ---------------------------------------------------------------------
reset role;
create temp table compte as
  select (select sum(x.especes + x.reglements - x.rendu) from private.caisse_jours(tests.id('A'), tests.auj() - 40, tests.auj()) x) as tiroir,
         (select sum(x.carte - x.carte_rendue) from private.caisse_jours(tests.id('A'), tests.auj() - 40, tests.auj()) x) as terminal,
         (select sum(r.montant_millimes) from public.reglements r where r.boutique_id = tests.id('A') and r.moyen in ('cheque', 'virement') and (r.annule_le is null or private.cheque_garde(r))) as banque,
         (select sum(private.du_livreur(c)) from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'livree' and private.par_livreur(c)) as livreur;
-- Tiroir : 40 en route (route), 15 − 15 (mixte), − 40 et − 40 rendus sur les deux chèques gardés, 30 − 30 et 30 (échanges), 6 − 6 (avoir). Banque : le virement de 40, les deux chèques de 40.
-- Chez le livreur : « cle » et « source », 40 chacune.
select is((select concat_ws(' ', tiroir, terminal, banque, livreur) from compte), '-10000 0 120000 80000', 'caisse, terminal, banque, livreur : comptés à la main');
select is((select tiroir + terminal + banque + livreur from compte),
  (select sum(c.total_millimes) filter (where c.statut = 'livree') + sum(c.regle_millimes) filter (where c.statut = 'expediee') from public.commandes c where c.boutique_id = tests.id('A') and c.numero in (select numero from n))::numeric,
  'la somme fait ce qui est livré, plus ce qui est payé et encore en route');

-- ---------------------------------------------------------------------
-- 8. Sa fiche : ce qu'il a payé d'avance, et ce qui est à lui rendre (…_avance_sur_la_fiche_client)
-- ---------------------------------------------------------------------
create function tests.client(p_numero text) returns text language sql security definer as $$ select (tests.cmd(p_numero)).client_id::text $$;
create function pg_temp.sa_fiche(p_numero text) returns text language sql as $$
  select concat_ws(' ', c ->> 'encaisse', c ->> 'avance', c ->> 'a_rendre') from (select public.gestion_client(tests.id('A'), tests.client(p_numero)) -> 'chiffres' as c) x $$;
select tests.connecte('proprio_a');
insert into n select 'sienne', pg_temp.commande('domicile', '55111222');
select pg_temp.paye(pg_temp.n('sienne'), 40000);
select is(pg_temp.sa_fiche(pg_temp.n('sienne')), '0 40000 0', 'payée, pas livrée : rien de vendu, mais ses 40 se lisent');
select pg_temp.livre(pg_temp.n('sienne'));
insert into n select 'laissee', pg_temp.commande('domicile', '55111222');
select pg_temp.paye(pg_temp.n('laissee'), 40000, 'virement');
select public.gestion_annuler(tests.id('A'), pg_temp.n('laissee'), 'confirmee', 'Il a changé d''avis');
select is(pg_temp.sa_fiche(pg_temp.n('sienne')), '40000 0 40000', 'livrée : encaissée ; l''autre annulée : ses 40 sont à lui rendre');
select public.gestion_rendre_avance(tests.id('A'), pg_temp.n('laissee'), 40000, 'virement');
select is(pg_temp.sa_fiche(pg_temp.n('sienne')), '40000 0 0', 'rendus : il ne reste que ce qui est livré');

-- ---------------------------------------------------------------------
-- 9. Ce qui l'entoure : ses articles, le bordereau du livreur, la carte, SkanFact
-- ---------------------------------------------------------------------
select is((select x ->> 'motif' from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'a_recevoir') g, jsonb_array_elements(g -> 'sans_encaisser') x where x ->> 'numero' = pg_temp.n('sienne')),
  'avance', 'Encaissements : porté par le livreur, rien à lui réclamer, « déjà payé » et non « à échéance »');
insert into n select 'carte', pg_temp.commande('domicile', '55111333');
select pg_temp.paye(pg_temp.n('carte'), 40000, 'carte');
select is(public.gestion_commande_modifiable(tests.id('A'), pg_temp.n('carte')) ->> 'ok', 'true', 'payée d''avance : ses articles se changent encore, l''écart se paie ou se rend');
select pg_temp.livre(pg_temp.n('carte'));
reset role;
select is(private.reste_sur_carte(tests.id('A'), (tests.cmd(pg_temp.n('carte'))).id), 40000::bigint, 'sa carte a payé 40 : c''est ce qu''elle peut reprendre');

-- SkanFact, facture à la confirmation : le paiement reçu avant y part avec elle, et une seule fois.
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'skanfact') on conflict (boutique_id, module) do update set actif = true;
insert into plateforme.skanfact_connexions (boutique_id, entreprise, nom, gestes, cle_chiffree, expire_le, etat, moment)
values (tests.id('A'), '00000000-0000-4000-8888-00000000e001', 'Essai SARL', '{}', repeat('x', 40), now() + interval '1 year', 'connectee', 'confirmation');
create function tests.envois(p text) returns text language sql security definer as $$
  select string_agg(e.genre || case when e.cle like 'reglement-%' then ' ' || (select r.moyen from public.reglements r where 'reglement-' || r.id::text = e.cle) else '' end, ', ' order by e.genre, e.cle)
    from public.skanfact_envois e where e.boutique_id = tests.id('A') and e.commande_id = (tests.cmd(p)).id and e.etat <> 'annule' $$;
select tests.connecte('proprio_a');
insert into n select 'avant', pg_temp.commande('domicile', '55111444');
reset role;
update public.commandes set statut = 'recue' where boutique_id = tests.id('A') and numero = pg_temp.n('avant');
delete from public.skanfact_envois where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select pg_temp.paye(pg_temp.n('avant'), 40000, 'virement');
select is(tests.envois(pg_temp.n('avant')), null, 'pas encore confirmée : ni facture ni paiement chez SkanFact');
reset role;
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero = pg_temp.n('avant');
select is(tests.envois(pg_temp.n('avant')), 'facture, paiement virement', 'confirmée : la facture part, avec le virement déjà reçu');
select tests.connecte('proprio_a');
select pg_temp.livre(pg_temp.n('avant'));
select is(tests.envois(pg_temp.n('avant')), 'facture, paiement virement', 'livrée : pas de second paiement');
insert into n select 'apres', pg_temp.commande('domicile', '55111555');
select pg_temp.paye(pg_temp.n('apres'), 40000, 'carte');
select is(tests.envois(pg_temp.n('apres')), 'facture, paiement carte', 'déjà facturée quand il paie : son paiement y part tout de suite');

select * from finish();
rollback;
