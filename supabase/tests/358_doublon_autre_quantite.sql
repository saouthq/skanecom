-- =====================================================================
-- 358 · « Commandée deux fois ? », même à une autre quantité, dans l'heure
--       (alpha, Nadia N102 ; …_doublon_autre_quantite, …_page_de_commande)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);
create temp table jumelle as select gen_random_uuid() as id;
grant select on jumelle to public;
create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.autre() returns jsonb language sql as $$
  select o from jsonb_array_elements(public.gestion_commande(tests.id('A'), pg_temp.num()) -> 'autres') o where o ->> 'numero' = 'JUM-2027-00001' $$;
create function pg_temp.signes() returns jsonb language sql as $$ select coalesce(public.gestion_signes(tests.id('A'), array[pg_temp.num()]) -> pg_temp.num(), '[]'::jsonb) $$;
create function pg_temp.il_y_a(p_delai interval) returns void language sql security definer as $$
  update public.commandes set created_at = (select created_at from public.commandes where id = tests.id('commande_a')) - p_delai where id = (select id from jumelle) $$;

-- La même cliente, treize secondes plus tôt, une paire de moins.
alter table public.commandes disable trigger user;
alter table public.commande_lignes disable trigger user;
update public.commandes set statut = 'recue' where id = tests.id('commande_a');
do $$
declare c public.commandes; l public.commande_lignes;
begin
  select * into c from public.commandes where id = tests.id('commande_a');
  c.id := (select id from jumelle); c.numero := 'JUM-2027-00001'; c.cle_idempotence := null; c.created_at := c.created_at - interval '13 seconds';
  insert into public.commandes select c.*;
  for l in select * from public.commande_lignes where commande_id = tests.id('commande_a') loop
    l.id := gen_random_uuid(); l.commande_id := c.id;
    insert into public.commande_lignes select l.*;
  end loop;
end $$;

select tests.connecte('proprio_a');
select is(pg_temp.autre() ->> 'doublon', 'true', 'les mêmes articles : un doublon');
select is(pg_temp.autre() ->> 'autre_quantite', 'false', 'et la même quantité');
reset role;
update public.commande_lignes set quantite = quantite + 1 where commande_id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(pg_temp.autre() ->> 'doublon', 'true', 'treize secondes d''écart, une paire de plus : un doublon aussi');
select is(pg_temp.autre() ->> 'autre_quantite', 'true', 'et la fiche sait dire que la quantité change');
select ok(pg_temp.signes() ? 'doublon', 'la liste le signale');
select pg_temp.il_y_a('59 minutes');
select is(pg_temp.autre() ->> 'doublon', 'true', '59 minutes : encore');
select pg_temp.il_y_a('61 minutes');
select is(pg_temp.autre() ->> 'doublon', 'false', 'plus d''une heure : une pièce de plus est une vraie commande');
select ok(not pg_temp.signes() ? 'doublon', 'et la liste ne dit rien');
reset role;
update public.commande_lignes set quantite = quantite + 1 where commande_id = (select id from jumelle);
select tests.connecte('proprio_a');
select is(pg_temp.autre() ->> 'doublon', 'true', 'la même quantité, elle, compte un jour entier');
reset role;
select pg_temp.il_y_a('13 seconds');
update public.commande_lignes set variante_id = null where commande_id = (select id from jumelle);
select tests.connecte('proprio_a');
select is(pg_temp.autre() ->> 'doublon', 'false', 'un autre article, à treize secondes : deux commandes');
reset role;

select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('articles_de', 'doublon_de')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0, 'la comparaison reste privée');
select is((select string_agg(cle, ', ') from plateforme.reglages_catalogue where description_fr ~* '\mtunnel\M'), null, 'aucun réglage ne parle de « tunnel » à un commerçant');

select * from finish();
rollback;
