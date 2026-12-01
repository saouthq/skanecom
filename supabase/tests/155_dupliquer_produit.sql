-- =====================================================================
-- 155 · Dupliquer un produit : une copie en brouillon, sans stock ni photo
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

update public.produits set marque = 'ROLLER', description_fr = 'Coque rigide' where id = tests.id('produit_a');
update public.variantes set prix_barre_millimes = prix_millimes + 1000 where id = tests.id('variante_a');

select tests.connecte('proprio_a');
create temp table copie on commit drop as
  select public.gestion_dupliquer_produit(tests.id('A'), tests.id('produit_a')) as r;
reset role;

select is((select p.nom_fr from public.produits p, copie where p.id = (copie.r ->> 'id')::uuid),
  (select nom_fr || ' (copie)' from public.produits where id = tests.id('produit_a')), 'la copie est nommée « … (copie) »');
select ok((select not p.publie from public.produits p, copie where p.id = (copie.r ->> 'id')::uuid), 'elle naît en brouillon');
select is((select p.marque || '|' || p.description_fr from public.produits p, copie where p.id = (copie.r ->> 'id')::uuid),
  'ROLLER|Coque rigide', 'marque et description reprises');
select is((select count(*)::int from public.variantes v, copie where v.produit_id = (copie.r ->> 'id')::uuid),
  (select count(*)::int from public.variantes where produit_id = tests.id('produit_a')), 'autant de déclinaisons');
select is((select sum(v.stock)::int from public.variantes v, copie where v.produit_id = (copie.r ->> 'id')::uuid), 0, 'sans stock : il se reçoit');
select ok((select bool_and(v.prix_barre_millimes is null) from public.variantes v, copie where v.produit_id = (copie.r ->> 'id')::uuid), 'sans prix barré');
select ok((select bool_and(v.sku <> o.sku and v.sku like o.sku || '-%')
           from public.variantes v join public.variantes o on o.produit_id = tests.id('produit_a') and o.options = v.options, copie
           where v.produit_id = (copie.r ->> 'id')::uuid), 'chaque référence reçoit un suffixe');

-- Un préparateur ne crée pas de fiche.
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_dupliquer_produit(tests.id('A'), tests.id('produit_a')) $$, null, null, 'refusé hors propriétaire/admin');
reset role;

select * from finish();
rollback;
