-- =====================================================================
-- 256 · « Stock bas » veut dire quelque chose (…_stock_bas_raisonnable),
--       et le regard de chacun sur la vitrine (…_regard_de_chacun)
-- =====================================================================
begin;
\ir outils.psql

select plan(28);

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values
  ('00000000-0000-4000-8000-0000002560a1', tests.id('A'), 'jupe-256', 'Jupe', true);
insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  values (tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'taille', 'Taille', 0);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, position) values
  ('00000000-0000-4000-8000-0000002560b1', tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'J256-S', '{"taille":"S"}', 69000, 0),
  ('00000000-0000-4000-8000-0000002560b2', tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'J256-M', '{"taille":"M"}', 69000, 1),
  ('00000000-0000-4000-8000-0000002560b3', tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'J256-L', '{"taille":"L"}', 69000, 2),
  ('00000000-0000-4000-8000-0000002560b4', tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'J256-XL', '{"taille":"XL"}', 69000, 3);

create function tests.seuils() returns text language sql security definer set search_path = '' as $$
  select string_agg(v.stock || '/' || v.seuil_alerte_stock || case when v.stock_faible then ' bas' else '' end, ', ' order by v.position)
    from public.variantes v where v.produit_id = '00000000-0000-4000-8000-0000002560a1'
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Une version neuve, son premier stock
-- ---------------------------------------------------------------------
select is(tests.seuils(), '0/2, 0/2, 0/2, 0/2', 'une version neuve prend le seuil de sa boutique : 2 par défaut');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_variante(tests.id('A'), '00000000-0000-4000-8000-0000002560b4', 69000, null, 5, true) $$, 'le XL réglé à la main : alerte à 5');
select tests.connecte('prepa_a');
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000002560b1', 'reception', 2);
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000002560b2', 'inventaire', 1);
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000002560b3', 'reception', 4);
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000002560b4', 'reception', 3);
select is(tests.seuils(), '2/1, 1/0, 4/2, 3/5 bas',
  'un stock de départ de 2 ou de 1 ne s''alerte pas de sa propre entrée ; 4 garde le seuil ; un seuil réglé à la main reste le sien');
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000002560b1', 'casse', 1);
select is(tests.seuils(), '1/1 bas, 1/0, 4/2, 3/5 bas', 'une pièce de moins : l''alerte parle');
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000002560b3', 'casse', 3);
select public.gestion_mouvement_stock(tests.id('A'), '00000000-0000-4000-8000-0000002560b3', 'reception', 1);
select is(tests.seuils(), '1/1 bas, 1/0, 2/2 bas, 3/5 bas', 'seul le tout premier stock compte : ensuite, le seuil ne bouge plus tout seul');

-- ---------------------------------------------------------------------
-- Le réglage de la boutique
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"stock.seuil_alerte": 3}') $$, 'stock.seuil_alerte à 3 : le propriétaire le règle');
select is(tests.seuils(), '1/1 bas, 1/0, 2/3 bas, 3/5 bas', 'stock.seuil_alerte à 3 : celles qui avaient gardé 2 suivent, pas les autres');
reset role;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, position)
  values ('00000000-0000-4000-8000-0000002560b5', tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'J256-XS', '{"taille":"XS"}', 69000, 4);
select is((select seuil_alerte_stock from public.variantes where sku = 'J256-XS'), 3, 'une version neuve prend 3');
select is((select v.seuil_alerte_stock from public.variantes v where v.id = tests.id('variante_b')), 2, 'la boutique voisine garde 2, le défaut');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"stock.seuil_alerte": 0}') $$, 'stock.seuil_alerte à 0');
select is(tests.seuils(), '1/1 bas, 1/0, 2/0, 3/5 bas, 0/0', 'stock.seuil_alerte à 0 : seulement quand il n''y en a plus');
select throws_like($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"stock.seuil_alerte": 5000}') $$, '%de 0 à 1 000 pièces%', 'une alerte à 5 000 pièces est une faute de frappe');
select throws_like($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"stock.seuil_alerte": -1}') $$, '%hors limites%', 'ni négative');
reset role;
delete from public.reglages where boutique_id = tests.id('A') and cle = 'stock.seuil_alerte';
select is(tests.seuils(), '1/1 bas, 1/2 bas, 2/2 bas, 3/5 bas, 0/2', 'le réglage retiré : retour au défaut');

-- Née avec son stock (un import, par une session) : pas d'alerte sur sa propre entrée.
select tests.service();
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, position)
  values ('00000000-0000-4000-8000-0000002560b6', tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'J256-36', '{"taille":"36"}', 69000, 2, 5),
         ('00000000-0000-4000-8000-0000002560b7', tests.id('A'), '00000000-0000-4000-8000-0000002560a1', 'J256-38', '{"taille":"38"}', 69000, 7, 6);
reset role;
select is((select seuil_alerte_stock from public.variantes where sku = 'J256-36'), 1, 'importée avec 2 pièces : l''alerte se pose à 1');
select is((select seuil_alerte_stock from public.variantes where sku = 'J256-38'), 2, 'importée avec 7 : le seuil de la boutique');

-- Le fichier importé par le commerçant suit la même règle ; sa colonne « Alerte sous » l'emporte.
select tests.connecte('proprio_a');
do $$
declare
  v_id uuid := public.gestion_import_deposer(tests.id('A'), 'petites-quantites.csv', '[["Référence"]]', 0);
begin
  perform public.gestion_import_verifier(tests.id('A'), v_id, 0, '[]', '[]', '[
    {"ligne": 2, "reference": "IMP256-2", "produit": "Foulard deux pièces", "produit_slug": "foulard-deux", "prix_millimes": 25000, "stock": 2},
    {"ligne": 3, "reference": "IMP256-9", "produit": "Foulard neuf pièces", "produit_slug": "foulard-neuf", "prix_millimes": 25000, "stock": 9},
    {"ligne": 4, "reference": "IMP256-A", "produit": "Foulard alerte cinq", "produit_slug": "foulard-alerte", "prix_millimes": 25000, "stock": 4, "seuil": 5}]', '{}');
  perform public.gestion_import_appliquer(tests.id('A'), v_id, '{}');
end;
$$;
reset role;
select is((select string_agg(sku || ' ' || seuil_alerte_stock, ', ' order by sku) from public.variantes where sku like 'IMP256-%'),
  'IMP256-2 1, IMP256-9 2, IMP256-A 5', 'importées d''un fichier : pas d''alerte le premier jour, sauf celle que le fichier demande');

-- ---------------------------------------------------------------------
-- Le regard de chacun
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select public.gestion_regard(tests.id('A')) as regard \gset
select is(public.gestion_regard(tests.id('A')), :'regard'::uuid, 'le même jeton tant qu''il a une heure devant lui');
select throws_ok($$ select public.gestion_regard(tests.id('B')) $$, null, null, 'pas de regard sur une autre boutique');
select tests.connecte('prepa_a');
select isnt(public.gestion_regard(tests.id('A')), :'regard'::uuid, 'à chacun le sien');
select tests.anonyme();
select throws_ok($$ select public.gestion_regard(tests.id('A')) $$, '42501', null, 'un visiteur n''en reçoit pas');
select is(public.maintenance_apercu('essai-a', :'regard'::uuid), true, 'la façade le reconnaît');
select is(public.maintenance_apercu('essai-b', :'regard'::uuid), false, 'mais pas pour une autre boutique');
select is(public.maintenance_apercu('essai-a', gen_random_uuid()), false, 'un jeton inventé : la page d''attente');
reset role;
update private.regards_membres set expire_le = now() + interval '30 minutes' where jeton = :'regard'::uuid;
select tests.connecte('lecture_a');
select public.gestion_regard(tests.id('A')) as regard2 \gset
select isnt(:'regard2'::uuid, :'regard'::uuid, 'bientôt fini : un neuf, pour deux heures');
reset role;
update private.regards_membres set expire_le = now() - interval '1 second' where jeton = :'regard2'::uuid;
select is(public.maintenance_apercu('essai-a', :'regard2'::uuid), false, 'passé deux heures, il ne vaut plus rien');
update private.regards_membres set expire_le = now() + interval '1 hour' where jeton = :'regard2'::uuid;
select is(public.maintenance_apercu('essai-a', :'regard2'::uuid), true, 'dans ses deux heures, oui');
update plateforme.membres set actif = false where boutique_id = tests.id('A') and user_id = tests.id('lecture_a');
select is(public.maintenance_apercu('essai-a', :'regard2'::uuid), false, 'l''accès du membre retiré : aussitôt fermé');

select * from finish();
rollback;
