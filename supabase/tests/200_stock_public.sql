-- =====================================================================
-- 200 · Le stock public (migration …_stock_public, revue de Luna, doc. 6) :
--       exact au seuil d'alerte ou en dessous, « assez » (999) au-dessus, le seuil caché
--       (…_stock_public_assez : 999, le plafond d'une ligne, pour que la vitrine ne bride
--       ni la quantité ni un minimum de commande).
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

create function pg_temp.stock(p integer) returns void language plpgsql as $$
begin
  perform set_config('skanecom.ecriture_stock', 'on', true);
  update public.variantes set stock = p, seuil_alerte_stock = 3 where id = tests.id('variante_a');
end $$;
create function pg_temp.vu() returns jsonb language sql as $$
  select v from public.vitrine_produits p, jsonb_array_elements(p.variantes) v where v ->> 'id' = tests.id('variante_a')::text $$;
grant execute on function pg_temp.vu() to anon, authenticated;
update public.produits set publie = true where id = (select produit_id from public.variantes where id = tests.id('variante_a'));

select pg_temp.stock(40);
set role anon;
select is(pg_temp.vu() ->> 'stock', '999', 'au-dessus du seuil : « assez » (999), pas le vrai chiffre');
reset role;
update public.variantes set quantite_min = 100 where id = tests.id('variante_a');
set role anon;
select ok(pg_temp.vu() -> 'precommande' is null or jsonb_typeof(pg_temp.vu() -> 'precommande') = 'null', 'vendue par 100 : en stock, pas proposée en précommande');
select ok((pg_temp.vu() ->> 'stock')::int >= (pg_temp.vu() ->> 'quantite_min')::int, 'et la vitrine voit assez pour son minimum');
reset role;
update public.variantes set quantite_min = 1 where id = tests.id('variante_a');
set role anon;
select is(pg_temp.vu() ->> 'faible', 'false', 'et pas « bientôt épuisée »');
select ok(not (pg_temp.vu() ? 'seuil_alerte_stock'), 'le seuil d''alerte ne se lit plus');
reset role;

select pg_temp.stock(2);
set role anon;
select is(pg_temp.vu() ->> 'stock', '2', 'au seuil ou en dessous : le chiffre exact (« Plus que 2 »)');
select is(pg_temp.vu() ->> 'faible', 'true', 'et « bientôt épuisée »');
reset role;

select pg_temp.stock(0);
set role anon;
select is(pg_temp.vu() ->> 'stock', '0', 'épuisée : 0');
select throws_ok($$ select stock from public.variantes limit 1 $$, '42501', null, 'un visiteur ne lit plus la colonne du vrai stock');
reset role;
select tests.connecte('client_a');
select throws_ok($$ select seuil_alerte_stock from public.variantes limit 1 $$, '42501', null, 'un client non plus, ni le seuil');
reset role;
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_produit(%L, %L) $$, tests.id('A'),
  (select produit_id from public.variantes where id = tests.id('variante_a'))), 'l''équipe garde son stock exact par ses fonctions');

select * from finish();
rollback;
