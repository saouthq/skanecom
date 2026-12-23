-- =====================================================================
-- 261 · « Chaussure 38 » : les mots cherchés se partagent entre le nom, la
--       marque, le rayon et une déclinaison (…_recherche_rayon_taille)
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

select is(public.mots_portes('valise cabine', 'valises cabines'), 0.7::real, 'un pluriel cherché trouve un nom au singulier');
select is(public.mots_portes('tapis', 'tapi'), 0.7::real, 'un singulier inventé reste un début de mot');
select is(public.mots_portes('bas', 'ba'), 0::real, 'deux lettres : toujours rien');

insert into public.categories (id, boutique_id, slug, nom_fr) values
  (tests.nouvel_id('r_chaussures'), tests.id('A'), 'chaussures-261', 'Chaussures'),
  (tests.nouvel_id('r_vestes'), tests.id('A'), 'vestes-261', 'Vestes');
insert into public.categories (id, boutique_id, slug, nom_fr, parent_id) values
  (tests.nouvel_id('r_ville'), tests.id('A'), 'ville-261', 'De ville', tests.id('r_chaussures'));
insert into public.produits (id, boutique_id, slug, nom_fr, publie, categorie_id) values
  (tests.nouvel_id('p_derby'), tests.id('A'), 'derby-261', 'Derby cuir', true, tests.id('r_ville')),
  (tests.nouvel_id('p_basket'), tests.id('A'), 'basket-261', 'Basket toile', true, tests.id('r_chaussures')),
  (tests.nouvel_id('p_blazer'), tests.id('A'), 'blazer-261', 'Blazer cintré', true, tests.id('r_vestes'));
insert into public.produit_options (boutique_id, produit_id, cle, label_fr) values
  (tests.id('A'), tests.id('p_derby'), 'taille', 'Taille'), (tests.id('A'), tests.id('p_basket'), 'taille', 'Taille'), (tests.id('A'), tests.id('p_blazer'), 'taille', 'Taille');
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, options) values
  (tests.id('A'), tests.id('p_derby'), 'D-38', 150000, '{"taille": "38"}'), (tests.id('A'), tests.id('p_derby'), 'D-40', 150000, '{"taille": "40"}'),
  (tests.id('A'), tests.id('p_basket'), 'K-40', 90000, '{"taille": "40"}'), (tests.id('A'), tests.id('p_blazer'), 'Z-38', 190000, '{"taille": "38"}');

create function tests.cherche(p_q text) returns text language sql as $$
  select string_agg(replace(p ->> 'slug', '-261', ''), ' ' order by p ->> 'slug')
    from jsonb_array_elements(public.liste_produits(tests.id('A'), jsonb_build_object('q', p_q), 'pertinence', 1, 50) -> 'produits') p
$$;
grant execute on all functions in schema tests to anon, authenticated;
select tests.anonyme();
select is(tests.cherche('chaussure 38'), 'derby', '« chaussure 38 » : le derby en 38, ni la basket (40), ni le blazer (38)');
select is(tests.cherche('chaussures 40'), 'basket derby', 'au pluriel, en 40 : les deux');
select is(tests.cherche('derby 38'), 'derby', 'le nom et la pointure');
select is(tests.cherche('chaussures de ville'), 'derby', 'le rayon et celui du dessus, ensemble');
select is(tests.cherche('chaussure 45'), null, 'une pointure qui n''existe pas : rien');
select is(tests.cherche('veste 38'), 'blazer', 'la veste, elle, est un blazer');
reset role;
update public.categories set actif = false where id = tests.id('r_chaussures');
select tests.anonyme();
select is(tests.cherche('chaussure 38'), null, 'un rayon éteint ne répond plus');

reset role;
select ok((select 'jit=off' = any (rolconfig) from pg_roles where rolname = 'authenticator'), 'l''API ne compile pas ses requêtes à la volée (3,6 s sur 3,9 pour un catalogue de 3 000 articles)');

select * from finish();
rollback;
