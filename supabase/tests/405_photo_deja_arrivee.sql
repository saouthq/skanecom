-- =====================================================================
-- 405 · Photos en lot : « Reprendre » ne range pas deux fois une photo
--       déjà arrivée (reste du premier tour)
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

select tests.nouvel_id('lot_1'), tests.nouvel_id('lot_2');
create function pg_temp.ajoute(p_lot text, p_nom text) returns uuid language sql as $$
  select public.gestion_ajouter_photo_du_lot(tests.id('A'), tests.id(p_lot), tests.id('produit_a_brouillon'), null,
    'essai-a/produits/' || tests.id('produit_a_brouillon') || '/' || p_nom || '-1200.webp', 'Une photo')
$$;
create function pg_temp.photos() returns bigint language sql security definer as $$
  select count(*) from public.produit_images where boutique_id = tests.id('A') and produit_id = tests.id('produit_a_brouillon')
$$;
create function pg_temp.places() returns int language sql security definer as $$ select (private.photos_max() - pg_temp.photos())::int $$;
create temp table avant as select pg_temp.photos() as n;
grant select on avant to authenticated;

select tests.connecte('proprio_a');
create temp table premiere as select pg_temp.ajoute('lot_1', 'aaaaaaaaaaaa') as id;
select is(pg_temp.photos(), (select n + 1 from avant), 'la photo est rangée ; sa réponse se perd');
select is(pg_temp.ajoute('lot_2', 'aaaaaaaaaaaa'), (select id from premiere), 'renvoyée par « Reprendre » : la même, déjà là');
select is(pg_temp.photos(), (select n + 1 from avant), 'et l''article ne la montre qu''une fois');
select is(jsonb_array_length(public.gestion_lots_photos(tests.id('A'))), 1, 'aucun envoi vide dans la liste');
select isnt(pg_temp.ajoute('lot_2', 'bbbbbbbbbbbb'), (select id from premiere), 'une autre photo, elle, s''ajoute');

-- La douzième photo, renvoyée, n'est pas une photo de trop.
select count(pg_temp.ajoute('lot_2', 'c' || lpad(g::text, 11, '0'))) from generate_series(1, pg_temp.places()) g;
select throws_like($$ select pg_temp.ajoute('lot_2', 'dddddddddddd') $$, '%a déjà 12 photos%', 'l''article est plein');
select is(pg_temp.ajoute('lot_2', 'aaaaaaaaaaaa'), (select id from premiere), 'une photo déjà rangée se reconnaît quand même');

-- L'envoi retiré, la photo s'en va : la renvoyer la remet.
select public.gestion_retirer_lot_photos(tests.id('A'), tests.id('lot_1'));
select isnt(pg_temp.ajoute('lot_2', 'aaaaaaaaaaaa'), (select id from premiere), 'retirée puis renvoyée : elle revient');
reset role;

select * from finish();
rollback;
