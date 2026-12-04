-- =====================================================================
-- 204 · Les gestes groupés du catalogue (migration …_catalogue_lot) :
--       vitrine, mise en avant, rayon, marque — et leur annulation (24 h).
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

-- Un produit sans déclinaison en vente : il ne peut pas aller en vitrine.
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('produit_vide'), tests.id('A'), tests.id('cat_a'), 'sans-declinaison', 'Sans déclinaison', false);
insert into public.categories (id, boutique_id, slug, nom_fr, actif) values
  (tests.nouvel_id('cat_cabine'), tests.id('A'), 'cabine', 'Cabine', true);
update public.produits set marque = 'DeWalt' where id = tests.id('produit_a');

create function pg_temp.lot(p_ids uuid[], p_geste text, p_valeur text default null) returns jsonb language sql as $$
  select public.gestion_catalogue_lot(tests.id('A'), p_ids, p_geste, p_valeur) $$;
create function pg_temp.annule(p_lot jsonb) returns jsonb language sql as $$
  select public.gestion_annuler_catalogue_lot(tests.id('A'), (p_lot ->> 'lot_id')::uuid) $$;
grant execute on function pg_temp.lot(uuid[], text, text), pg_temp.annule(jsonb) to authenticated;
create temp table l (cle text primary key, r jsonb) on commit drop;
grant all on l to authenticated;

-- ---------------------------------------------------------------------
-- Qui peut
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok($$ select pg_temp.lot(array[tests.id('produit_a_brouillon')], 'publier') $$, '42501', null,
  'un préparateur ne fait pas de geste groupé sur le catalogue');

-- ---------------------------------------------------------------------
-- En vitrine : ceux qui peuvent y aller ; les autres, la raison
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
insert into l values ('vitrine', pg_temp.lot(array[tests.id('produit_a'), tests.id('produit_a_brouillon'), tests.id('produit_vide'), tests.id('produit_b')], 'publier'));
select is((select r - 'lot_id' - 'ignores_noms' - 'valeur' - 'rayon' from l where cle = 'vitrine'),
  '{"faits": 1, "deja": 1, "ignores": 1, "libelle": "1 produit mis en vitrine"}'::jsonb,
  'un mis en vitrine, un y était déjà, un ne peut pas (et celui d''une autre boutique n''est pas vu)');
select is((select r -> 'ignores_noms' -> 0 ->> 'raison' from l where cle = 'vitrine'), 'aucune déclinaison en vente', 'la raison est dite');
reset role;
select ok((select publie from public.produits where id = tests.id('produit_a_brouillon')), 'le brouillon est en vitrine');
select ok(not (select publie from public.produits where id = tests.id('produit_vide')), 'le produit sans déclinaison reste en brouillon');
select ok((select publie from public.produits where id = tests.id('produit_b')), 'le produit de l''autre boutique ne bouge pas');

-- Annulé : il revient en brouillon ; une seconde fois, non.
select tests.connecte('proprio_a');
select is((select pg_temp.annule(r) ->> 'rendus' from l where cle = 'vitrine'), '1', 'le geste s''annule');
reset role;
select ok(not (select publie from public.produits where id = tests.id('produit_a_brouillon')), 'le produit revient en brouillon');
select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.annule(r) from l where cle = 'vitrine' $$, '%déjà annulé%', 'un geste annulé ne s''annule pas deux fois');

-- ---------------------------------------------------------------------
-- Rayon : rangés ; un produit retouché depuis n'est pas ramené
-- ---------------------------------------------------------------------
insert into l values ('rayon', pg_temp.lot(array[tests.id('produit_a'), tests.id('produit_a_brouillon')], 'rayon', tests.id('cat_cabine')::text));
select is((select r ->> 'libelle' from l where cle = 'rayon'), '2 produits rangés dans « Cabine »', 'deux produits rangés');
reset role;
select is((select count(*)::int from public.produits where categorie_id = tests.id('cat_cabine')), 2, 'ils sont dans le rayon');
update public.produits set categorie_id = null where id = tests.id('produit_a');
select tests.connecte('proprio_a');
select is((select pg_temp.annule(r) - 'libelle' from l where cle = 'rayon'), '{"rendus": 1, "gardes": 1}'::jsonb,
  'l''annulation ramène l''un, garde celui retouché depuis');
reset role;
select is((select categorie_id from public.produits where id = tests.id('produit_a_brouillon')), tests.id('cat_a'), 'il revient dans son rayon d''avant');
select is((select categorie_id from public.produits where id = tests.id('produit_a')), null, 'l''autre reste tel qu''on l''a retouché');
select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.lot(array[tests.id('produit_a')], 'rayon', tests.id('cat_b')::text) $$, 'Rayon inconnu', 'pas le rayon d''une autre boutique');
select throws_like($$ select pg_temp.lot(array[tests.id('produit_a')], 'rayon', 'pas-un-id') $$, 'Rayon inconnu', 'ni un rayon illisible');

-- ---------------------------------------------------------------------
-- Marque : une marque connue garde son écriture
-- ---------------------------------------------------------------------
insert into l values ('marque', pg_temp.lot(array[tests.id('produit_a_brouillon'), tests.id('produit_vide')], 'marque', ' dewalt '));
reset role;
select is((select marque from public.produits where id = tests.id('produit_a_brouillon')), 'DeWalt', 'la marque connue garde son écriture');

-- Mis en avant.
select tests.connecte('proprio_a');
select is(pg_temp.lot(array[tests.id('produit_a'), tests.id('produit_a_brouillon')], 'avant') ->> 'faits', '2', 'mis en avant');
reset role;
select is((select count(*)::int from public.produits where boutique_id = tests.id('A') and mis_en_avant), 2, 'ils sont mis en avant');

-- ---------------------------------------------------------------------
-- Plus de 24 heures
-- ---------------------------------------------------------------------
update public.catalogue_lots set created_at = now() - interval '25 hours' where id = (select (r ->> 'lot_id')::uuid from l where cle = 'marque');
select tests.connecte('proprio_a');
select throws_like($$ select pg_temp.annule(r) from l where cle = 'marque' $$, 'Plus de 24 heures%', 'au-delà de 24 heures, il ne s''annule plus');

select * from finish();
rollback;
