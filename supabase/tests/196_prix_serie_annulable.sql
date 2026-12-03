-- =====================================================================
-- 196 · Prix en série annulable (24 h) et prix pro au choix
--       (migration …_prix_serie_annulable, revue de Luna, doc. 3, C1 C2).
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end;
$$;
grant execute on function tests.indice(text) to anon, authenticated, service_role;

update public.produits set marque = 'ROLLER' where id = tests.id('produit_a');
update public.variantes set prix_millimes = 100000, prix_barre_millimes = 120000 where id = tests.id('variante_a');
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('variante_a'), 90000)
  on conflict (boutique_id, variante_id) do update set prix_millimes = excluded.prix_millimes;

-- L'aperçu compte les prix pro, et ne les bouge pas sans la case.
select tests.connecte('proprio_a');
select is((public.gestion_prix_en_serie(tests.id('A'), 'roller', null, null, null, 10, 'aucun') ->> 'avec_prix_pro')::int >= 1, true,
  'l''aperçu compte les déclinaisons qui ont un prix pro');
create temp table s1 as select public.gestion_prix_en_serie(tests.id('A'), 'roller', null, null, null, 10, 'aucun', true) as j;
reset role;
select is((select prix_millimes from public.prix_pro where variante_id = tests.id('variante_a')), 90000::bigint,
  'sans « aussi les prix pro » : le prix pro ne bouge pas');
select is((select prix_millimes from public.variantes where id = tests.id('variante_a')), 110000::bigint, '+10 % appliqué');

-- Annuler : le prix d'avant revient, prix barré compris.
select tests.connecte('proprio_a');
select is((public.gestion_annuler_prix_serie(tests.id('A'), ((select j from s1) ->> 'serie_id')::uuid) ->> 'laisses')::int, 0,
  'annulée : rien de laissé');
reset role;
select is((select prix_millimes || '/' || prix_barre_millimes from public.variantes where id = tests.id('variante_a')), '100000/120000',
  'le prix et le prix barré d''avant sont revenus');
select is((select motif from public.prix_historique where variante_id = tests.id('variante_a') order by created_at desc limit 1),
  'Annulé : En série : +10 %', 'l''historique dit l''annulation');
select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_annuler_prix_serie(%L, %L) $$, tests.id('A'), (select j from s1) ->> 'serie_id')),
  'annulee', 'une série ne s''annule qu''une fois');

-- Avec les prix pro ; puis un prix retouché à la main entre-temps.
create temp table s2 as select public.gestion_prix_en_serie(tests.id('A'), 'roller', null, null, null, 10, 'aucun', true, true) as j;
reset role;
select is((select prix_millimes from public.prix_pro where variante_id = tests.id('variante_a')), 99000::bigint,
  'avec la case : le prix pro suit (+10 %)');
update public.variantes set prix_millimes = 115000 where id = tests.id('variante_a');
select tests.connecte('proprio_a');
select is((public.gestion_annuler_prix_serie(tests.id('A'), ((select j from s2) ->> 'serie_id')::uuid) ->> 'laisses')::int >= 1, true,
  'un prix retouché depuis n''est pas écrasé : l''annulation le compte');
reset role;
select is((select prix_millimes from public.variantes where id = tests.id('variante_a')), 115000::bigint, 'le prix retouché reste');

-- Au-delà de 24 heures : non.
update public.prix_series set created_at = now() - interval '25 hours', annulee_le = null where id = ((select j from s2) ->> 'serie_id')::uuid;
select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_annuler_prix_serie(%L, %L) $$, tests.id('A'), (select j from s2) ->> 'serie_id')),
  'delai', 'au-delà de 24 heures : on corrige les fiches');
reset role;

select * from finish();
rollback;
