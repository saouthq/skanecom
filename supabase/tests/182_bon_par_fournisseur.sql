-- =====================================================================
-- 182 · D'où vient chaque déclinaison : son fournisseur (dernier arrivage), sinon sa marque
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

update public.produits set marque = 'Maison A' where id = tests.id('produit_a');

-- Sans suivi des achats : la marque seule.
select tests.connecte('prepa_a');
select is(public.gestion_origine_variantes(tests.id('A')) -> tests.id('variante_a')::text, '{"marque": "Maison A"}'::jsonb,
  'sans suivi des achats : la marque, pas de fournisseur');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_origine_variantes(tests.id('A')) $$, null, null, 'refusé à l''équipe d''une autre boutique');

-- Le suivi allumé, un arrivage chez un fournisseur : c'est lui.
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
create temp table fo on commit drop as
  select public.gestion_enregistrer_fournisseur(tests.id('A'), null, 'Grossiste de Sfax', null, null, null) as id;
create temp table ar on commit drop as
  select (public.gestion_enregistrer_arrivage(tests.id('A'), null, 'Camion de Sfax', current_date + 3,
            jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', '2'))) ->> 'id')::uuid as id;
select public.gestion_arrivage_achats(tests.id('A'), (select id from ar), (select id from fo), '[]'::jsonb);
select is(public.gestion_origine_variantes(tests.id('A')) -> tests.id('variante_a')::text ->> 'fournisseur', 'Grossiste de Sfax',
  'le fournisseur de son dernier arrivage');
select is(public.gestion_origine_variantes(tests.id('A')) -> tests.id('variante_a')::text ->> 'marque', 'Maison A', 'la marque reste dite');
select ok(not (public.gestion_origine_variantes(tests.id('A')) ? tests.id('variante_a_inactive')::text), 'une déclinaison hors vente n''y figure pas');

select * from finish();
