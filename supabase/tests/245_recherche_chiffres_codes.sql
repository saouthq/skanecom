-- =====================================================================
-- 245 · La recherche entend les chiffres, les débuts de mot et les
--       codes-barres (…_recherche_chiffres_codes)
-- =====================================================================
begin;
\ir outils.psql

select plan(21);

-- ---------------------------------------------------------------------
-- Les mots qu'un nom porte
-- ---------------------------------------------------------------------
select is(public.mots_portes('disjoncteur 16a courbe c', 'disjoncteur 16'), 1::real, 'un nombre collé à son unité compte');
select is(public.mots_portes('disjoncteur 32a courbe c', 'disjoncteur 16'), 0.5::real, 'un autre calibre : la moitié');
select is(public.mots_portes('disjoncteur 16a', 'disj 16'), 0.85::real, 'un début de mot compte un peu moins qu''un mot entier');
select is(public.mots_portes('cable 3g2,5', 'cable 2.5'), 1::real, 'virgule ou point : le même nombre');
select is(public.mots_portes('cable 3g1,5', 'cable 2,5'), 0.5::real, '1,5 n''est pas 2,5');
select is(public.mots_portes('meuleuse 125 mm', 'meuleuse 12'), 0.5::real, 'ni 12 dans 125');
select is(public.mots_portes('vis 4x40', '40'), 1::real, 'ni besoin d''espace autour');
select is(public.mots_portes('boite', 'bo'), 0::real, 'deux lettres : pas un début de mot');
select is(public.mots_portes('perceuse (18v) [neuve]', '(18v)'), 1::real, 'des signes de motif : pris tels quels, sans erreur');
select is(public.mots_portes(null, 'x'), 0::real, 'rien : rien');

-- ---------------------------------------------------------------------
-- Dans la recherche de la vitrine
-- ---------------------------------------------------------------------
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values
  ('00000000-0000-4000-8000-0000002450a1', tests.id('A'), 'disj-32', 'Disjoncteur 32A courbe C', true),
  ('00000000-0000-4000-8000-0000002450a2', tests.id('A'), 'disj-16', 'Disjoncteur 16A courbe C', true),
  ('00000000-0000-4000-8000-0000002450a3', tests.id('A'), 'mallette', 'Mallette rigide 245', true);
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock, code_barres) values
  (tests.id('A'), '00000000-0000-4000-8000-0000002450a1', 'D32-245', 10000, 5, null),
  (tests.id('A'), '00000000-0000-4000-8000-0000002450a2', 'D16-245', 10000, 5, '6191234107712'),
  (tests.id('A'), '00000000-0000-4000-8000-0000002450a3', 'MAL-245', 10000, 5, null);
create function tests.cherche(p_q text, p_plus jsonb default '{}') returns text
language sql as $$
  select string_agg(x.p ->> 'slug', ' ' order by x.rang)
    from jsonb_array_elements(public.liste_produits(tests.id('A'), jsonb_build_object('q', p_q) || p_plus, 'pertinence') -> 'produits') with ordinality x(p, rang)
   where x.p ->> 'slug' in ('disj-32', 'disj-16', 'mallette')
$$;
grant execute on all functions in schema tests to anon, authenticated;
select tests.anonyme();
select is(tests.cherche('disj 16'), 'disj-16', '« disj 16 » : le 16A, pas le 32A');
select is(tests.cherche('disjoncteur 32'), 'disj-32 disj-16', 'et l''inverse');
select is(tests.cherche('6191234107712'), 'disj-16', 'un code-barres tapé ou scanné');
select is(tests.cherche('619 1234 107712'), 'disj-16', 'espaces compris');
select is(tests.cherche('619123410771'), null, 'incomplet : rien');
select is(tests.cherche('malette'), 'mallette', 'une lettre oubliée se rattrape déjà');
select is(tests.cherche('mellette'), null, 'une faute plus forte : rien d''abord');
select is(tests.cherche('mellette', '{"approche": true}'), 'mallette', 'l''approche, demandée quand rien n''a répondu, la rattrape');
select is(tests.cherche('mal', '{"approche": true}') is distinct from 'tout', true, 'un mot court ne s''approche pas');

-- « soldes » (…_recherche_soldes) : seulement ce qui a un prix barré.
reset role;
update public.variantes set prix_barre_millimes = 14000 where boutique_id = tests.id('A') and sku = 'MAL-245';
create function tests.en_promo(p_plus jsonb default '{}') returns text language sql as $$
  select string_agg(x ->> 'slug', ' ') from jsonb_array_elements(public.liste_produits(tests.id('A'), '{"promo": true}' || p_plus, 'nom', 1, 100) -> 'produits') x
   where x ->> 'slug' in ('disj-32', 'disj-16', 'mallette') $$;
grant execute on all functions in schema tests to anon, authenticated;
select tests.anonyme();
select is(tests.en_promo(), 'mallette', 'en promotion : la seule au prix barré');
select is(tests.en_promo('{"prix_max": 9000}'), null, 'et les autres filtres s''y ajoutent');

select * from finish();
rollback;
