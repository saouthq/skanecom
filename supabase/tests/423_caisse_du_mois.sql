-- =====================================================================
-- 423 · La caisse d'un magasin, par jour et par mois (Mourad N093) : son
--       janvier, compté à la main, ligne par ligne ; et les trente jours
--       qui n'oublient plus ce qui a été rendu.
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

do $$ begin perform tests.cree_utilisateur(u) from unnest(array['compta_a', 'vendeur_a']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable'), (tests.id('A'), tests.id('vendeur_a'), 'vendeur');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.lieux_stock (id, boutique_id, nom, retrait, adresse, ville, sert_les_commandes, position) values
  (tests.nouvel_id('sfax'), tests.id('A'), 'Sfax', true, 'Route de Tunis', 'Sfax', true, 1), (tests.nouvel_id('gabes'), tests.id('A'), 'Gabès', true, 'Avenue Bourguiba', 'Gabès', false, 2);

-- Un client est reparti avec ses articles, tel jour, de tel magasin.
create function pg_temp.vente(p_nom text, p_lieu text, p_le timestamp, p_total bigint, p_par text default null, p_mode text default 'cod', p_livraison text default 'retrait') returns void language sql as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, mode_paiement, reglement_moyen, reglement_delai, mode_livraison, lieu_id, paye_par, total_millimes, created_at, livree_at, cloturee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Karim', '+21620000001', case when p_livraison = 'domicile' then '1 rue de Rome' end, 'Sfax', 'sfax', 'livree', p_mode::public.mode_paiement,
          case when p_mode = 'echeance' then 'especes' end, case when p_mode = 'echeance' then 30 end, p_livraison, tests.id(p_lieu), p_par, p_total,
          p_le at time zone 'Africa/Tunis', p_le at time zone 'Africa/Tunis', p_le at time zone 'Africa/Tunis') $$;
create function pg_temp.rend(p_nom text, p_lieu text, p_le timestamp, p_montant bigint, p_mode text default 'especes') returns void language sql as $$
  insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, created_at, de_la_caisse, caisse_id)
  values (tests.id('A'), tests.id(p_nom), p_montant, p_mode, p_le at time zone 'Africa/Tunis', p_mode = 'especes', case when p_mode = 'especes' then tests.id(p_lieu) end) $$;

-- Le janvier de Khelil Matériaux (KHE-2027-00007 à 00027), au millime ; un an plus tôt.
select pg_temp.vente('g1', 'gabes', '2026-01-04 09:07', 21200), pg_temp.vente('s1', 'sfax', '2026-01-04 09:18', 2400), pg_temp.vente('g2', 'gabes', '2026-01-04 09:20', 7900),
       pg_temp.vente('g3', 'gabes', '2026-01-04 09:20', 4900), pg_temp.vente('s2', 'sfax', '2026-01-04 09:20', 7900), pg_temp.vente('s3', 'sfax', '2026-01-18 09:12', 0),
       pg_temp.vente('g4', 'gabes', '2026-01-18 09:12', 8900, 'carte'), pg_temp.vente('g5', 'gabes', '2026-01-18 09:25', 20800), pg_temp.vente('g6', 'gabes', '2026-01-18 09:26', 299600, 'especes'),
       pg_temp.vente('g7', 'gabes', '2026-01-18 09:26', 289000, 'carte');
-- Un colis livré à domicile en décembre, remboursé à Gabès le 4 janvier.
select pg_temp.vente('maison', 'sfax', '2025-12-28 10:00', 15000, null, 'cod', 'domicile'), pg_temp.rend('maison', 'gabes', '2026-01-04 09:17', 15000);
select pg_temp.rend('g6', 'gabes', '2026-01-18 09:27', 289000), pg_temp.rend('g2', 'gabes', '2026-01-18 09:30', 1900);
-- Rendu en avoir : rien ne sort.
select pg_temp.rend('s2', 'sfax', '2026-01-04 09:25', 7900, 'avoir');
-- Le 31 décembre à 23 h 30 et le 1er février à 0 h 30, à Tunis : ni l'un ni l'autre.
select pg_temp.vente('avant', 'sfax', '2025-12-31 23:30', 1000000), pg_temp.vente('apres', 'sfax', '2026-02-01 00:30', 1000000);

create function pg_temp.mois(p_lieu uuid default null) returns jsonb language sql as $$ select public.gestion_caisse_periode(tests.id('A'), '2026-01-01', '2026-01-31', p_lieu) $$;
select tests.connecte('compta_a');
create temporary table c as select x.* from jsonb_to_recordset(pg_temp.mois() -> 'caisses') x(nom text, especes bigint, reglements bigint, rendu bigint, dans_la_caisse bigint, carte bigint, carte_rendue bigint, cheque bigint, virement bigint, ventes int, retraits int);
select is((select dans_la_caisse from c where nom = 'Sfax'), 10300::bigint, 'janvier à Sfax : 10,300 en espèces, comme compté à la main');
select is((select dans_la_caisse from c where nom = 'Gabès'), 48500::bigint, '… à Gabès : 48,500 en espèces, ce qui a été rendu ôté');
select is((select carte from c where nom = 'Gabès'), 297900::bigint, '… et 297,900 par carte');
select is((select array_agg(nom order by nom) from c), '{Gabès,Sfax}'::text[], 'rien d''autre : la nuit du 31 est à décembre, celle du 1er à février');
select is((select row(especes, rendu, retraits)::text from c where nom = 'Gabès'), '(354400,305900,7)', '354,400 reçus, 305,900 rendus : le détail est là');

create temporary table j as select x.* from jsonb_to_recordset(pg_temp.mois() -> 'jours') x(jour date, nom text, especes bigint, rendu bigint, dans_la_caisse bigint, carte bigint);
select results_eq('select jour, nom, dans_la_caisse, carte from j', $$ values ('2026-01-04'::date, 'Sfax', 10300::bigint, 0::bigint), ('2026-01-04', 'Gabès', 19000, 0), ('2026-01-18', 'Sfax', 0, 0), ('2026-01-18', 'Gabès', 29500, 297900) $$, 'jour par jour, magasin par magasin');
select is((select sum(dans_la_caisse) from j), (select sum(dans_la_caisse) from c), 'la somme des jours est celle du mois');
select is(jsonb_array_length(pg_temp.mois(tests.id('sfax')) -> 'caisses'), 1, 'un seul magasin, si on le demande');
-- Un jour du mois dit ce que l'écran du soir disait ce soir-là.
reset role;
select is((select sum((private.caisse_tenue_par(tests.id('A'), tests.id('gabes'), d::date, null) ->> 'dans_la_caisse')::bigint)::bigint from generate_series('2026-01-01'::date, '2026-01-31', '1 day') d), 48500::bigint, 'trente et un soirs de Gabès font son mois');

select tests.connecte('compta_a');
create temporary table e as select x.* from jsonb_to_recordset(public.gestion_export_caisse(tests.id('A'), '2026-01-01', '2026-01-31')) x(jour date, lieu text, especes bigint, rendu bigint, dans_la_caisse bigint, carte bigint, cheque bigint);
select is((select sum(dans_la_caisse) from e where lieu = 'Gabès'), 48500::numeric, 'le tableur : la même somme');
select is((select count(*)::int from e where jour is null), 0, '… chaque ligne a son jour');
select is((select count(*)::int from e where cheque is not null), 0, '… et un moyen jamais employé reste vide : sa colonne ne paraît pas');
reset role;
select is((select j.apres ->> 'lignes' from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'export.caisse'), '4', 'l''export se lit au journal');

-- ---------------------------------------------------------------------
-- Les trente jours : une vente plus vieille, rendue dedans
-- ---------------------------------------------------------------------
create function pg_temp.il_y_a(p_jours integer) returns timestamp language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours + interval '9 hours' $$;
select pg_temp.vente('v1', 'gabes', pg_temp.il_y_a(35), 7900), pg_temp.vente('v2', 'gabes', pg_temp.il_y_a(21), 329300, 'especes'), pg_temp.rend('v1', 'gabes', pg_temp.il_y_a(21), 1900);
select tests.connecte('proprio_a');
create function pg_temp.trente(p_nom text) returns bigint language sql as $$ select (x ->> 'trente_millimes')::bigint from jsonb_array_elements(public.gestion_encaissements(tests.id('A')) -> 'au_magasin') x where x ->> 'nom' = p_nom $$;
select is(pg_temp.trente('Gabès'), 327400::bigint, '329,300 vendus, 1,900 rendus sur une vente plus vieille : 327,400 sont entrés');
reset role;
-- Un professionnel règle sa commande en espèces : la caisse les a ; un virement, non.
select pg_temp.vente('pro', 'gabes', pg_temp.il_y_a(40), 60000, null, 'echeance', 'domicile');
insert into public.reglements (boutique_id, client_id, moyen, montant_millimes, recu_le, numeros)
select tests.id('A'), tests.id('fiche_client_a'), m.moyen, 20000, pg_temp.il_y_a(3)::date, array[(select numero from public.commandes where id = tests.id('pro'))] from (values ('especes'), ('virement')) m(moyen);
-- Et ce qui revient sur une carte ressort du magasin aussi.
select pg_temp.rend('v2', 'gabes', pg_temp.il_y_a(2), 5000, 'carte');
select tests.connecte('proprio_a');
select is(pg_temp.trente('Gabès'), 342400::bigint, '+ 20,000 réglés en espèces, − 5,000 rendus sur une carte');
select is(pg_temp.trente('Sfax'), 0::bigint, 'à Sfax, rien');
select is((select sum(especes + reglements - rendu + carte - carte_rendue)::bigint from jsonb_to_recordset(public.gestion_caisse_periode(tests.id('A'), pg_temp.il_y_a(29)::date, pg_temp.il_y_a(0)::date) -> 'caisses')
  x(especes bigint, reglements bigint, rendu bigint, carte bigint, carte_rendue bigint)), 342400::bigint, 'la même source : trente jours ici ou là, la même somme');

-- ---------------------------------------------------------------------
-- Qui regarde
-- ---------------------------------------------------------------------
select throws_ok($$ select public.gestion_caisse_periode(tests.id('A'), '2026-01-31', '2026-01-01') $$, '23514', null, 'des dates à l''envers se disent');
select tests.connecte('vendeur_a');
select throws_ok($$ select public.gestion_caisse_periode(tests.id('A'), '2026-01-01', '2026-01-31') $$, '42501', null, 'le vendeur a sa caisse du soir, pas le mois');
select throws_ok($$ select public.gestion_export_caisse(tests.id('A'), '2026-01-01', '2026-01-31') $$, '42501', null, '… ni le tableur');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_caisse_periode(tests.id('A'), '2026-01-01', '2026-01-31') $$, '42501', null, 'une autre boutique, non plus');
select is(jsonb_array_length(public.gestion_caisse_periode(tests.id('B'), '2026-01-01', '2026-01-31') -> 'jours'), 0, '… et ne voit rien de A');
select tests.anonyme();
select throws_ok($$ select public.gestion_caisse_periode(tests.id('A'), '2026-01-01', '2026-01-31') $$, '42501', null, 'ni un visiteur');
reset role;
select is(has_function_privilege('authenticated', 'private.caisse_jours(uuid,date,date,uuid,uuid)', 'execute'), false, 'la source ne s''appelle pas de l''extérieur');

select * from finish();
rollback;
