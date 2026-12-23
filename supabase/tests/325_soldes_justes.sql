-- =====================================================================
-- 325 · Des soldes au pourcentage annoncé, et vus en entier (bêta, Slim S032, S034)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict do nothing;
insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, actif) values (tests.nouvel_id('cat_tissus'), tests.id('A'), null, 'tissus', 'Tissus', true);
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie, tva) values
  (tests.nouvel_id('p_foulard'), tests.id('A'), tests.id('cat_tissus'), 'foulard', 'Foulard', true, 19),
  (tests.nouvel_id('p_nappe'), tests.id('A'), tests.id('cat_tissus'), 'nappe', 'Nappe', true, 19);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('v_foulard_1'), tests.id('A'), tests.id('p_foulard'), 'FOU-1', '{"couleur":"Bleu"}', 14000, 4, true),
  (tests.nouvel_id('v_foulard_2'), tests.id('A'), tests.id('p_foulard'), 'FOU-2', '{"couleur":"Vert"}', 14000, 4, true),
  (tests.nouvel_id('v_nappe'), tests.id('A'), tests.id('p_nappe'), 'NAP-1', '{}', 39500, 4, true);

-- L'arrondi suit le pourcentage annoncé.
select is(private.prix_solde(14000, 15), 11900::bigint, '14 à −15 % : 11,900, pas 11 (−21 %)');
select is(private.prix_solde(39500, 30), 27500::bigint, '39,500 à −30 % : 27,500, au demi-dinar');
select is(private.prix_solde(95000, 30), 66500::bigint, '95 à −30 % : 66,500');
select is((select count(*) from generate_series(1000, 300000, 700) p, unnest(array[5, 10, 15, 20, 30, 50, 70]) r
            where private.prix_solde(p, r) * 100 > p * (100 - r)), 0::bigint, 'jamais moins que la remise promise');
select is((select count(*) from generate_series(20000, 300000, 700) p, unnest(array[5, 10, 15, 20, 30, 50, 70]) r
            where round((p - private.prix_solde(p, r)) * 100.0 / p) <> r), 0::bigint, 'dès 20 dinars, la vitrine affiche le pourcentage annoncé, à l''unité près');

-- L'aperçu : tous les prix, une ligne par article et par prix.
select tests.connecte('proprio_a');
create temp table vu as select public.gestion_apercu_soldes(tests.id('A'), tests.id('cat_tissus'), 15) as a;
select results_eq($$ select l ->> 'nom', (l ->> 'avant')::int, (l ->> 'apres')::int, (l ->> 'versions')::int from vu, jsonb_array_elements(a -> 'lignes') with ordinality x(l, n) order by n $$,
  $$ values ('Nappe', 39500, 33500, 1), ('Foulard', 14000, 11900, 2) $$, 'les deux articles, avant et après ; le foulard et ses deux couleurs sur une ligne');
select is((select a ->> 'achats' from vu), 'false', 'les achats ne sont pas suivis : rien sur la marge');

reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true') on conflict (boutique_id, cle) do update set valeur = 'true';
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), tests.id('v_foulard_1'), 10500);
insert into public.codes_promo (boutique_id, code, type, valeur, actif, fin, avoir) values
  (tests.id('A'), 'MERCI10', 'pourcentage', 10, true, null, false),
  (tests.id('A'), 'COUPE20', 'pourcentage', 20, false, null, false),
  (tests.id('A'), 'FINI30', 'pourcentage', 30, true, now() - interval '1 day', false),
  (tests.id('A'), 'AVOIR-1', 'montant', 20000, true, null, true);
select tests.connecte('proprio_a');
select results_eq($$ select (l ->> 'achat')::int, (l ->> 'tva')::int
                       from jsonb_array_elements(public.gestion_apercu_soldes(tests.id('A'), tests.id('cat_tissus'), 15) -> 'lignes') l where l ->> 'nom' = 'Foulard' $$,
  $$ values (10500, 19) $$, 'les achats suivis : le prix d''achat et le taux, pour dire la marge qui reste');
select is((select jsonb_agg(c ->> 'code') from jsonb_array_elements(public.gestion_apercu_soldes(tests.id('A'), tests.id('cat_tissus'), 15) -> 'codes') c),
  '["MERCI10"]'::jsonb, 'le code en cours s''ajoute aux prix : il est dit ; ni le coupé, ni le fini, ni l''avoir');

reset role; select tests.connecte('prepa_a');
select ok(coalesce((select bool_and(l -> 'achat' = 'null'::jsonb) from jsonb_array_elements(public.gestion_apercu_soldes(tests.id('A'), tests.id('cat_tissus'), 15) -> 'lignes') l), false),
  'un employé voit l''aperçu, jamais le prix d''achat');

-- Ce qui est montré est ce qui se fait.
reset role; select tests.connecte('proprio_a');
select is((public.gestion_lancer_soldes(tests.id('A'), 'Tissus', tests.id('cat_tissus'), 15) ->> 'declinaisons')::int, 3, 'lancée : les trois versions');
reset role;
select results_eq($$ select prix_millimes, prix_barre_millimes from public.variantes where id in (tests.id('v_foulard_1'), tests.id('v_nappe')) order by 1 $$,
  $$ values (11900::bigint, 14000::bigint), (33500::bigint, 39500::bigint) $$, 'aux prix de l''aperçu');

select * from finish();
rollback;
