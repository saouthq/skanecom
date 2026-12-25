-- =====================================================================
-- 378 · Le commerçant dépose ses photos d'un coup, et les retire d'un geste
--       (console, N104)
-- =====================================================================
begin;
\ir outils.psql

select plan(18);

select tests.nouvel_id('lot_1'), tests.nouvel_id('lot_2'), tests.nouvel_id('lot_3');
create function pg_temp.ajoute(p_boutique text, p_lot text, p_produit text) returns uuid language sql as $$
  select public.gestion_ajouter_photo_du_lot(tests.id(p_boutique), tests.id(p_lot), tests.id(p_produit), null,
    case p_boutique when 'A' then 'essai-a' else 'essai-b' end || '/produits/' || tests.id(p_produit) || '/' || p_lot || '.webp', 'Une photo')
$$;

select tests.connecte('proprio_a');
select is(jsonb_array_length(public.gestion_references(tests.id('A'))), 2, 'le propriétaire lit son catalogue à rapprocher');
select lives_ok($$ select pg_temp.ajoute('A', 'lot_1', 'produit_a_brouillon') $$, 'une photo part vers un article');
select lives_ok($$ select pg_temp.ajoute('A', 'lot_1', 'produit_a') $$, 'et une autre, dans le même envoi');
select results_eq($$ select l ->> 'qui', (l ->> 'photos')::int, (l ->> 'produits')::int from jsonb_array_elements(public.gestion_lots_photos(tests.id('A'))) l $$,
  $$ values ('proprio_a@tests.skanecom.local'::text, 2, 2) $$, 'l''envoi compté : qui, deux photos, deux articles');

-- Chacun chez soi.
select throws_ok($$ select public.gestion_references(tests.id('B')) $$, '42501', null, 'pas le catalogue d''une autre boutique');
select throws_ok($$ select public.gestion_lots_photos(tests.id('B')) $$, '42501', null, 'ni ses envois');
select throws_ok($$ select pg_temp.ajoute('B', 'lot_2', 'produit_b') $$, '42501', null, 'ni une photo chez elle');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_retirer_lot_photos(tests.id('A'), tests.id('lot_1')) $$, '42501', null, 'personne d''autre ne retire cet envoi');
select throws_like($$ select pg_temp.ajoute('B', 'lot_1', 'produit_b') $$, '%lot de photos est clos%', 'l''envoi d''une boutique ne sert pas à une autre');
reset role; select tests.connecte('prepa_a');
select throws_ok($$ select pg_temp.ajoute('A', 'lot_1', 'produit_a') $$, '42501', null, 'la préparation ne dépose pas de photos en lot');
select throws_ok($$ select public.gestion_retirer_lot_photos(tests.id('A'), tests.id('lot_1')) $$, '42501', null, 'ni n''en retire');

reset role; select tests.connecte('proprio_a');
select results_eq($$ select (r ->> 'retirees')::int, (r ->> 'produits')::int, jsonb_array_length(r -> 'orphelins') from public.gestion_retirer_lot_photos(tests.id('A'), tests.id('lot_1')) r $$,
  $$ values (2, 2, 2) $$, 'retirer l''envoi : ses photos, et les fichiers à effacer');
reset role;
select is((select count(*) from public.produit_images where boutique_id = tests.id('A') and produit_id = tests.id('produit_a')), 1::bigint, 'la photo d''avant reste');
select results_eq($$ select action, acteur from plateforme.journal_audit where cible = tests.id('lot_1')::text order by id $$,
  $$ values ('catalogue.photos'::text, tests.id('proprio_a')), ('catalogue.photos_retirees'::text, tests.id('proprio_a')) $$, 'l''envoi et son retrait au journal, au nom du propriétaire');
select ok(not has_function_privilege('authenticated', 'private.lot_photos_ajouter(uuid, uuid, uuid, uuid, uuid, text, text)', 'execute')
      and not has_function_privilege('service_role', 'private.lot_photos_retirer(uuid, uuid, uuid)', 'execute'), 'le moteur commun ne s''appelle pas du dehors');

-- SkanEcom range aussi des photos, à la demande : la boutique lit « SkanEcom », jamais l'adresse de la personne qui l'a fait.
select tests.service();
select lives_ok($$ select public.console_ajouter_photo(tests.id('admin_plateforme'), tests.id('A'), tests.id('lot_3'), tests.id('produit_a'), null,
  'essai-a/produits/' || tests.id('produit_a') || '/lot_3.webp', null) $$, 'la console range une photo pour la boutique');
select public.console_retirer_lot_photos(tests.id('admin_plateforme'), tests.id('A'), tests.id('lot_3'));
reset role; select tests.connecte('proprio_a');
select results_eq($$ select l ->> 'qui', l ->> 'retire_par' from jsonb_array_elements(public.gestion_lots_photos(tests.id('A'))) l order by l ->> 'qui' = 'SkanEcom' $$,
  $$ values ('proprio_a@tests.skanecom.local'::text, 'proprio_a@tests.skanecom.local'::text), ('SkanEcom', 'SkanEcom') $$, 'la boutique voit « SkanEcom », pour l''envoi et pour le retrait');
reset role; select tests.service();
select ok(exists (select 1 from jsonb_array_elements(public.console_lots_photos(tests.id('A'))) l where l ->> 'qui' like 'admin%'), 'la console, elle, sait qui');
reset role;

select * from finish();
rollback;
