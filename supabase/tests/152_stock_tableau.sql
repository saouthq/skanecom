-- =====================================================================
-- 152 · Le stock en un écran : tableau, inventaire en série, journal
-- =====================================================================
begin;
\ir outils.psql

select plan(6);

select tests.connecte('proprio_a');
select ok((public.gestion_stock_tableau(tests.id('A')) -> 'chiffres' ->> 'references')::int >= 1, 'le tableau compte les références en vente');
select ok(jsonb_typeof(public.gestion_stock_tableau(tests.id('A')) -> 'a_commander') = 'array', 'la liste « à commander » est là');

-- Un inventaire : on compte l'étagère (le stock à vendre + les pièces promises à des commandes pas encore
-- parties). Une déclinaison comptée deux de plus, une autre confirmée.
reset role;
create temp table v as
  select v.id, v.stock, coalesce(r.reserve, 0) as reserve
    from public.variantes v left join private.stock_reserve(tests.id('A')) r on r.variante_id = v.id
   where v.boutique_id = tests.id('A') and v.actif order by v.sku limit 2;
grant select on v to authenticated;
select tests.connecte('proprio_a');
select is(public.gestion_inventaire(tests.id('A'),
  jsonb_build_object((select id::text from v order by id limit 1), (select stock + reserve + 2 from v order by id limit 1),
                     (select id::text from v order by id offset 1 limit 1), (select stock + reserve from v order by id offset 1 limit 1)), 'Fin de mois'),
  '{"ecarts": 1, "pieces": 2, "confirmes": 1, "manquent": []}'::jsonb, 'un écart corrigé (+2), un stock confirmé sans rien écrire');
select is((select stock from public.variantes where id = (select id from v order by id limit 1)), (select stock + 2 from v order by id limit 1),
  'le stock suit le comptage');
select ok((public.gestion_journal_stock(tests.id('A'), 'correction', 1, null, 0) -> 'lignes' -> 0 ->> 'commentaire') like 'Fin de mois%',
  'le journal garde l''inventaire et sa note');
select throws_ok(format($$ select public.gestion_inventaire(%L, '{"%s": "-3"}'::jsonb) $$, tests.id('A'), (select id from v order by id limit 1)),
  '23514', null, 'une quantité négative est refusée');

select * from finish();
rollback;
