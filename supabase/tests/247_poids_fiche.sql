-- =====================================================================
-- 247 · Le poids se saisit sur la fiche, et le catalogue montre qui n'en a pas
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

select tests.connecte('proprio_a');
select is((public.gestion_liste_produits(tests.id('A'), 'sans_poids') ->> 'total')::int, 2, 'sans poids : les deux articles de la boutique');
select is((public.gestion_liste_produits(tests.id('A'), 'tous') -> 'compteurs' ->> 'sans_poids')::int, 2, 'et leur compte');
select is(public.gestion_enregistrer_poids(tests.id('A'), array[tests.id('variante_a')], 25000), 1, 'un sac de 25 kg');
reset role;
select is((select poids_grammes from public.variantes where id = tests.id('variante_a')), 25000, 'son poids est écrit');
select tests.connecte('proprio_a');
select is((public.gestion_liste_produits(tests.id('A'), 'sans_poids') ->> 'total')::int, 1, 'il quitte la liste (sa déclinaison hors vente ne compte pas)');
select is(public.gestion_enregistrer_poids(tests.id('A'), array[tests.id('variante_a'), tests.id('variante_a_brouillon')], null), 2, 'plusieurs d''un coup, et vide le retire');
select throws_ok($$ select public.gestion_enregistrer_poids(tests.id('A'), array[tests.id('variante_a')], 1000001) $$, '23514', null, 'plus d''une tonne : refusé');
select throws_ok($$ select public.gestion_enregistrer_poids(tests.id('A'), array[tests.id('variante_a')], -1) $$, '23514', null, 'un poids négatif aussi');
select throws_ok($$ select public.gestion_enregistrer_poids(tests.id('A'), array[tests.id('variante_b')], 100) $$, 'P0002', null, 'une déclinaison d''une autre boutique est introuvable');
reset role; select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_enregistrer_poids(tests.id('A'), array[tests.id('variante_a')], 100) $$, '42501', null, 'la préparation ne change pas la fiche');
reset role;

-- Le supplément au poids en tient compte tout de suite.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.supplement_poids', 'true');
insert into public.tranches_poids (boutique_id, jusqu_a_grammes, supplement_millimes) values (tests.id('A'), 5000, 0), (tests.id('A'), null, 8000);
select tests.connecte('proprio_a');
select public.gestion_enregistrer_poids(tests.id('A'), array[tests.id('variante_a')], 25000);
reset role;
select is((private.chiffre_commande(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 'tunis', false) ->> 'supplement_poids_millimes')::int,
  8000, 'saisi sur la fiche, il compte aussitôt dans la livraison');

select * from finish();
rollback;
