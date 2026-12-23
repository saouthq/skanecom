-- =====================================================================
-- 250 · Le stock montré dit vrai, et le panier sait ce qui reste
--       (…_stock_montre)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

update public.variantes set seuil_alerte_stock = 2 where boutique_id = tests.id('A');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, seuil_alerte_stock) values
  (tests.nouvel_id('basse'), tests.id('A'), tests.id('produit_a'), 'VAL-BASSE', '{"couleur": "Gris"}', 189000, 2, 2);

create function tests.montre(p_slug text, p_produit text, p_variante text) returns jsonb
language sql as $$ select public.stock_vitrine(p_slug, array[tests.id(p_produit)]) -> tests.id(p_produit)::text -> tests.id(p_variante)::text $$;
create function tests.panier(p_variante text, p_quantite integer, p_ip text default null) returns jsonb
language sql as $$
  select public.panier_stock(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_variante), 'quantite', p_quantite)), p_ip)
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Ce que la page relit
-- ---------------------------------------------------------------------
select tests.anonyme();
select is(tests.montre('essai-a', 'produit_a', 'basse'), '{"stock": 2, "faible": true}'::jsonb, 'au seuil d''alerte : le stock exact');
select is(tests.montre('essai-a', 'produit_a', 'variante_a'), '{"stock": 999, "faible": false}'::jsonb, 'au-dessus : « assez », sans dire combien');
select is(tests.montre('essai-a', 'produit_a', 'variante_a_inactive'), null, 'une déclinaison retirée n''y est pas');
select is(public.stock_vitrine('essai-a', array[tests.id('produit_a_brouillon')]), '{}'::jsonb, 'un brouillon non plus');
select is(public.stock_vitrine('essai-a', array[tests.id('produit_b')]), '{}'::jsonb, 'ni le produit d''une autre boutique');
select is(public.stock_vitrine('essai-suspendue', array[tests.id('produit_c')]), '{}'::jsonb, 'une boutique suspendue ne dit rien');
select is(public.stock_vitrine('essai-a', null), '{}'::jsonb, 'sans produit : rien');

-- Une vente, une annulation : vu tout de suite.
reset role;
select tests.service();
select public.mouvement_stock(tests.id('A'), tests.id('basse'), -1, 'correction');
reset role;
select tests.anonyme();
select is(tests.montre('essai-a', 'produit_a', 'basse') ->> 'stock', '1', 'une pièce partie : 1, aussitôt');
reset role;
select tests.service();
select public.mouvement_stock(tests.id('A'), tests.id('basse'), 1, 'correction');
reset role;
select tests.anonyme();
select is(tests.montre('essai-a', 'produit_a', 'basse') ->> 'stock', '2', 'rendue : 2');

-- ---------------------------------------------------------------------
-- 2. Ce qui manque au panier
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.panier_stock(uuid, jsonb, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.panier_stock(uuid, jsonb, text)', 'execute'), 'réservée au serveur');
-- L'audit du 07/12 tient : la fonction ouverte à tous ne dit toujours pas le vrai stock.
select is(public.devis_commande(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 99)))
            #>> '{lignes,0,quantite_disponible}', '99', 'devis_commande ne dit pas combien il en reste au-dessus du seuil');
reset role;
select tests.service();
select is(tests.panier('variante_a', 2, 'ip-1'), '[]'::jsonb, 'assez : rien à dire');
select is(tests.panier('variante_a', 99, 'ip-1') -> 0 ->> 'reste', '3', 'trop demandé : il en reste 3 (deux sont réservées par les commandes d''essai)');
select is(tests.panier('variante_a', 99, 'ip-1') -> 0 ->> 'variante_id', tests.id('variante_a')::text, 'la ligne est nommée');
select is(tests.panier('basse', 3, 'ip-1') -> 0 ->> 'reste', '2', 'le stock bas, que tout le monde voit');
select is(tests.panier('variante_a_inactive', 1, 'ip-1') -> 0 ->> 'reste', '0', 'plus en vente : 0');
reset role;
select is((select count(*)::integer from private.visiteurs_gestes where geste = 'stock' and boutique_id = tests.id('A')), 2, 'seuls les stocks cachés au public se comptent (deux fois ici)');

-- Quarante par heure et par visiteur, puis le nombre se tait — le refus, lui, reste dit.
insert into private.visiteurs_gestes (boutique_id, geste, empreinte)
select tests.id('A'), 'stock', private.empreinte_visiteur(tests.id('A'), 'ip-1') from generate_series(1, 38);
select tests.service();
select is(tests.panier('variante_a', 99, 'ip-1'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'reste', null)),
          'au-delà : « moins que demandé », sans dire combien');
select is(tests.panier('basse', 3, 'ip-1') -> 0 ->> 'reste', '2', 'ce que la vitrine montre déjà se dit toujours');
select is(tests.panier('variante_a', 99, 'ip-2') -> 0 ->> 'reste', '3', 'un autre visiteur : son propre compte');
select is(tests.panier('variante_a', 99) -> 0 ->> 'reste', '3', 'sans adresse connue : pas de compte, comme ailleurs');
reset role;
update private.visiteurs_gestes set le = now() - interval '61 minutes' where geste = 'stock';
select tests.service();
select is(tests.panier('variante_a', 99, 'ip-1') -> 0 ->> 'reste', '3', 'une heure plus tard : le nombre revient');

select throws_ok(format($$ select public.panier_stock(%L, '[]') $$, tests.id('A')), '23514', 'Le panier est vide', 'un panier vide est refusé');
select throws_ok(format($$ select public.panier_stock(%L, '[]') $$, tests.id('C')), 'P0002', 'Boutique introuvable', 'une boutique fermée aussi');

select * from finish();
rollback;
