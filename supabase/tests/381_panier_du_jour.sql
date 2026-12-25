-- =====================================================================
-- 381 · Le panier au prix du jour (clients N076), et « Commander à
--       nouveau » qui sait son produit et son minimum (clients N073).
-- =====================================================================
begin;
\ir outils.psql

select plan(14);

create function tests.du_jour(p_variantes text[], p_quantite integer default 1) returns jsonb language sql as $$
  select public.panier_du_jour(tests.id('A'), (select jsonb_agg(jsonb_build_object('variante_id', tests.id(v), 'quantite', p_quantite)) from unnest(p_variantes) v))
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

set local skanecom.ecriture_stock = 'on';
update public.variantes set prix_millimes = 145500, stock = 9 where id = tests.id('variante_a');
insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes) values (tests.id('A'), tests.id('produit_a'), 2, 270000);
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('variante_a'), 100000);

select tests.service();
create temp table r as select x from jsonb_array_elements(tests.du_jour(array['variante_a']) -> 'prix') x;
select is((select count(*)::int from r), 1, 'une ligne encore en vente');
select is((select (x ->> 'prix_millimes')::bigint from r), 145500::bigint, 'au prix PUBLIC du jour : jamais le prix pro');
select ok(not (select x::text like '%100000%' from r), 'le prix pro n''est nulle part dans la réponse');
select is((select (x ->> 'produit_id')::uuid from r), tests.id('produit_a'), 'elle dit son produit : le pro connecté peut y lire son prix');
select is((select x -> 'paliers' from r), '[{"quantite": 2, "prix_millimes": 270000}]'::jsonb, 'et ses prix par quantité');
select is(tests.du_jour(array['variante_a'], 40) -> 'manques' -> 0 ->> 'reste', '9', 'avec ce qui manque, comme avant');
select is(tests.du_jour(array['variante_a_inactive']) -> 'prix', '[]'::jsonb, 'une version retirée de la vente : pas de prix');
select throws_ok(format($$ select public.panier_du_jour(%L, '[]') $$, tests.id('A')), '23514', null, 'un panier vide : refusé, comme avant');
reset role; select tests.connecte('client_a');
select throws_ok($$ select tests.du_jour(array['variante_a']) $$, '42501', null, 'un client ne l''appelle pas lui-même');
reset role; select tests.anonyme();
select throws_ok($$ select tests.du_jour(array['variante_a']) $$, '42501', null, 'un visiteur non plus');

-- « Commander à nouveau ».
reset role;
create temp table n as select numero from public.commandes where id = tests.id('commande_a');
grant select on n to authenticated;
update public.produits set publie = true where id = tests.id('produit_a');
select tests.connecte('client_a');
select is((select (l ->> 'produit_id')::uuid from jsonb_array_elements(public.recommander(tests.id('A'), (select numero from n))) l), tests.id('produit_a'), 'la ligne dit son produit');
select is((select (l ->> 'disponible')::boolean from jsonb_array_elements(public.recommander(tests.id('A'), (select numero from n))) l), true, 'neuf en stock : en vente');
reset role;
update public.variantes set quantite_min = 10 where id = tests.id('variante_a');
select tests.connecte('client_a');
select is((select (l ->> 'disponible')::boolean from jsonb_array_elements(public.recommander(tests.id('A'), (select numero from n))) l), false, 'neuf en stock, vendue par dix : la commande la refuserait, on ne la propose pas');
reset role;
update public.variantes set quantite_min = 9 where id = tests.id('variante_a');
select tests.connecte('client_a');
select is((select (l ->> 'disponible')::boolean from jsonb_array_elements(public.recommander(tests.id('A'), (select numero from n))) l), true, 'vendue par neuf : on peut');

select * from finish();
rollback;
