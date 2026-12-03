-- =====================================================================
-- 189 · Un produit ou une déclinaison ne se supprime plus par l'API en direct
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

select tests.connecte('proprio_a');
delete from public.variantes where boutique_id = tests.id('A');
delete from public.produits  where boutique_id = tests.id('A');
reset role;
select ok((select count(*) from public.produits where boutique_id = tests.id('A')) > 0,
  'le propriétaire ne supprime plus un produit de sa boutique en écrivant dans la table');
select ok((select count(*) from public.variantes where boutique_id = tests.id('A')) > 0, 'ni une déclinaison');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('produits', 'variantes') and cmd = 'DELETE'), 0,
  'aucune politique ne permet la suppression directe');

-- Le backoffice, lui, supprime toujours : un produit sans commande en cours, par sa fonction.
select tests.connecte('proprio_a');
insert into public.produits (boutique_id, slug, nom_fr) values (tests.id('A'), 'a-supprimer-189', 'À supprimer');
select lives_ok(
  format($$ select public.gestion_supprimer_produit(%L, (select id from public.produits where slug = 'a-supprimer-189')) $$, tests.id('A')),
  'la fonction du backoffice supprime toujours');
reset role;
select is((select count(*)::int from public.produits where slug = 'a-supprimer-189'), 0, 'le produit est parti, par la voie qui vérifie et qui trace');

select * from finish();
rollback;
