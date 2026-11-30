-- =====================================================================
-- 154 · La marque en filtre, l'adresse de la dernière commande, les paniers de démo
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

-- Une seule marque : pas de filtre « Marque ».
update public.produits set marque = 'ROLLER' where id = tests.id('produit_a');
select ok(not (public.liste_produits(tests.id('A')) -> 'facettes' -> 'axes') @> '[{"cle": "marque"}]',
  'une seule marque : pas de filtre');

-- Deux marques dans le rayon : le filtre paraît, et filtre.
update public.produits set marque = 'VOYAGE', publie = true where id = tests.id('produit_a_brouillon');
select ok((public.liste_produits(tests.id('A')) -> 'facettes' -> 'axes') -> 0 @> '{"cle": "marque", "label_fr": "Marque"}',
  'deux marques : « Marque », en tête des filtres');
select is((public.liste_produits(tests.id('A'), '{"options": {"marque": ["VOYAGE"]}}') ->> 'total')::int, 1,
  'marque=VOYAGE : la seule pièce de cette marque');

-- Une caractéristique « marque » de la boutique reste la sienne : pas de doublon.
insert into public.attributs (boutique_id, cle, label_fr, type, filtrable) values (tests.id('A'), 'marque', 'Fabricant', 'texte', true);
select is((select count(*)::int from jsonb_array_elements(public.liste_produits(tests.id('A')) -> 'facettes' -> 'axes') x where x ->> 'cle' = 'marque'), 0,
  'la boutique a sa caractéristique « marque » (sans valeur ici) : le filtre automatique s''efface');

-- Le carnet vide propose l'adresse de la dernière commande livrée à domicile.
delete from public.adresses where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a');
select tests.connecte('client_a');
select is(public.mon_profil(tests.id('A')) -> 'derniere_adresse' ->> 'ligne1', '1 rue de Rome', 'carnet vide : l''adresse de la dernière commande');
reset role;

-- Les paniers d'une boutique de démonstration portent un vrai client ; ceux d'une vraie boutique, jamais touchés.
insert into public.paniers_suivis (boutique_id, telephone, lignes, sous_total_millimes, articles)
values (tests.id('A'), '+21699999999', jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 1000, 1);
select is(private.nommer_paniers_demo(tests.id('A')), 0, 'une vraie boutique : rien n''est changé');
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select is(private.nommer_paniers_demo(tests.id('A')), 1, 'une démonstration : le panier prend le numéro d''un client');

select * from finish();
rollback;
