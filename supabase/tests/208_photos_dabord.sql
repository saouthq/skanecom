-- =====================================================================
-- 208 · La vitrine montre d'abord ce qui est photographié (…_photos_dabord)
-- =====================================================================
begin;
\ir outils.psql

select plan(3);

-- Deux produits neufs en vente dans A : le plus récent sans photo, l'autre avec.
insert into public.produits (id, boutique_id, slug, nom_fr, publie, created_at)
values (tests.nouvel_id('avec_photo'), tests.id('A'), 'avec-photo', 'Avec photo', true, now() - interval '1 day'),
       (tests.nouvel_id('sans_photo'), tests.id('A'), 'sans-photo', 'Sans photo', true, now());
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock, actif)
values (tests.id('A'), tests.id('avec_photo'), 'AVEC-PHOTO-1', 10000, 5, true),
       (tests.id('A'), tests.id('sans_photo'), 'SANS-PHOTO-1', 10000, 5, true);
insert into public.produit_images (boutique_id, produit_id, chemin, position)
values (tests.id('A'), tests.id('avec_photo'), 'essai-a/avec-photo.webp', 0);

select tests.anonyme();
create temp table ordre on commit drop as
  select x ->> 'slug' as slug, row_number() over () as n
    from jsonb_array_elements(public.liste_produits(tests.id('A'), '{}'::jsonb, 'nouveautes', 1, 50) -> 'produits') x;
select ok((select n from ordre where slug = 'sans-photo') < (select n from ordre where slug = 'avec-photo'),
  'nouveautés : l''ordre des dates, comme avant (la plus récente d''abord, photo ou non)');
truncate ordre;
insert into ordre select x ->> 'slug', row_number() over () from jsonb_array_elements(public.liste_produits(tests.id('A'), '{}'::jsonb, 'selection', 1, 50) -> 'produits') x;
select ok((select n from ordre where slug = 'avec-photo') < (select n from ordre where slug = 'sans-photo'), 'la sélection : la pièce photographiée passe avant la plus récente sans photo');
truncate ordre;
insert into ordre select x ->> 'slug', row_number() over () from jsonb_array_elements(public.liste_produits(tests.id('A'), '{}'::jsonb, 'nom', 1, 50) -> 'produits') x;
select ok((select n from ordre where slug = 'avec-photo') < (select n from ordre where slug = 'sans-photo'), 'par nom : l''ordre alphabétique, comme avant (A avant S)');

select * from finish();
rollback;
