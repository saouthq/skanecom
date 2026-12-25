-- =====================================================================
-- 365 · Le rôle Comptabilité ne lit les prix d'achat et les marges que si la
--       boutique les lui ouvre (alpha, Mourad N084 ; …_comptable_et_prix_d_achat)
-- =====================================================================
begin;
\ir outils.psql

select plan(22);
do $$ begin perform tests.cree_utilisateur('sonia'); end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('sonia'), 'comptable');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('icta'), tests.id('A'), tests.id('produit_a'), 'ICTA', '{"couleur": "Grise"}', 62000, 0);
create temp table vu (qui text primary key, liste text[]); grant all on vu to authenticated;
create function tests.auj() returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date $$;
create function tests.icta() returns jsonb language sql volatile as $$ select l from jsonb_array_elements(public.gestion_export_stock_au(tests.id('A'), tests.auj())) l where l ->> 'reference' = 'ICTA' $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select tests.connecte('proprio_a');
select public.gestion_reception(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('icta'), 'quantite', 10)), 'Départ');
select public.gestion_enregistrer_cout(tests.id('A'), tests.id('icta'), 41200);

-- ---------------------------------------------------------------------
-- Éteint, comme à l'ouverture d'une boutique : ce que le rôle annonce
-- ---------------------------------------------------------------------
reset role;
select is((select defaut from plateforme.reglages_catalogue where cle = 'equipe.comptable_achats'), 'false'::jsonb, 'éteint d''office');
select tests.connecte('sonia');
insert into vu select 'avant', tests.ouvertes();
select is(public.gestion_stock_au(tests.id('A'), tests.auj()) -> 'valeur_achat', 'null'::jsonb, 'le stock à une date : aucune valeur d''achat');
select is(public.gestion_stock_au(tests.id('A'), tests.auj()) #> '{rayons,0,valeur_achat}', 'null'::jsonb, 'ni par rayon');
select is((public.gestion_stock_au(tests.id('A'), tests.auj()) ->> 'achats_reserves')::boolean, true, 'l''écran sait qu''ils sont suivis, mais réservés');
select ok((public.gestion_stock_au(tests.id('A'), tests.auj()) ->> 'pieces')::integer >= 10, 'elle a les pièces');
select is(tests.icta() -> 'vente', '62000'::jsonb, 'et leur prix de vente');
select ok(not (tests.icta() ?| '{achat,valeur_achat}'::text[]), 'le tableur n''en dit rien');
select is(public.gestion_bilan_mois(tests.id('A')) -> 'achats_millimes', 'null'::jsonb, 'le mois en argent non plus');
select throws_ok($$ select public.gestion_marges(tests.id('A')) $$, '42501', null, 'ni les marges');
select is(public.gestion_achats_etat(tests.id('A')), '{"actif": true, "lisible": false}'::jsonb, 'suivis, pas pour elle');
select is((select lit_achats from public.mes_acces() where boutique_id = tests.id('A')), false, 'son menu n''a pas « Marges »');

-- ---------------------------------------------------------------------
-- Allumé : elle les lit, sans pouvoir les changer
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'equipe.comptable_achats', 'true');
select tests.connecte('sonia');
insert into vu select 'apres', tests.ouvertes();
select is(tests.icta() -> 'valeur_achat', '412000'::jsonb, 'allumé : le tableur a la valeur d''achat (10 × 41,200)');
select is((public.gestion_stock_au(tests.id('A'), tests.auj()) ->> 'valeur_achat')::bigint, 412000::bigint, 'l''écran aussi');
select is(jsonb_typeof(public.gestion_bilan_mois(tests.id('A')) -> 'achats_millimes'), 'number', 'le mois en argent les déduit');
select is((public.gestion_marges(tests.id('A')) #>> '{stock,valeur_achat}')::bigint, 412000::bigint, 'et les marges s''ouvrent');
select is((select array_agg(x order by x) from unnest((select liste from vu where qui = 'apres')) x where x <> all ((select liste from vu where qui = 'avant')::text[])), '{marge_commande,marges}'::text[], 'deux lectures de plus, rien d''autre');
select throws_ok($$ select public.gestion_enregistrer_cout(tests.id('A'), tests.id('icta'), 1) $$, '42501', null, 'aucun prix d''achat à changer');
select is((select lit_achats from public.mes_acces() where boutique_id = tests.id('A')), true, 'son menu a « Marges »');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_marges(tests.id('A')) $$, '42501', null, 'le réglage n''ouvre rien à la préparation');
select is((select lit_achats from public.mes_acces() where boutique_id = tests.id('A')), false, 'ni à son menu');

-- Le suivi des achats coupé : à personne, et le mot juste.
reset role; update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'achats.suivi';
select tests.connecte('sonia');
select is((public.gestion_stock_au(tests.id('A'), tests.auj()) ->> 'achats_reserves')::boolean, false, 'pas suivis : ce n''est pas une question de rôle');
select is((select lit_achats from public.mes_acces() where boutique_id = tests.id('A')), false, 'et le menu n''a rien à montrer');

select * from finish();
rollback;
