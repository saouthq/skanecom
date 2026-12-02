-- =====================================================================
-- 165 · La photo d'un rayon : celle d'un de ses produits, à défaut de la sienne
-- =====================================================================
begin;
\ir outils.psql

select plan(4);

-- Un rayon de A et son sous-rayon, sans photo ; un produit en vitrine dans le sous-rayon, avec deux photos.
insert into public.categories (id, boutique_id, slug, nom_fr) values ('00000000-0000-4000-9165-000000000001', tests.id('A'), 'rayon-165', 'Rayon 165');
insert into public.categories (id, boutique_id, slug, nom_fr, parent_id) values ('00000000-0000-4000-9165-000000000002', tests.id('A'), 'sous-rayon-165', 'Sous-rayon 165', '00000000-0000-4000-9165-000000000001');
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values ('00000000-0000-4000-9165-0000000000a1', tests.id('A'), '00000000-0000-4000-9165-000000000002', 'produit-165', 'Produit 165', true);
insert into public.produit_images (boutique_id, produit_id, chemin, position) values
  (tests.id('A'), '00000000-0000-4000-9165-0000000000a1', 'essai-a/produits/165-deux.webp', 1),
  (tests.id('A'), '00000000-0000-4000-9165-0000000000a1', 'essai-a/produits/165-une.webp', 0);

create function pg_temp.image_de(p_slug text) returns text language sql as $$
  select c ->> 'image_chemin' from jsonb_array_elements((select public.boutique_publique(b.slug) from plateforme.boutiques b where b.id = tests.id('A')) -> 'categories') c where c ->> 'slug' = p_slug
$$;

select is(pg_temp.image_de('sous-rayon-165'), 'essai-a/produits/165-une.webp', 'un rayon sans photo prend la première photo de son produit en vitrine');
select is(pg_temp.image_de('rayon-165'), 'essai-a/produits/165-une.webp', 'un rayon prend aussi celle d''un produit de ses sous-rayons');

update public.categories set image_chemin = 'essai-a/rayons/la-mienne.webp' where id = '00000000-0000-4000-9165-000000000001';
select is(pg_temp.image_de('rayon-165'), 'essai-a/rayons/la-mienne.webp', 'la photo posée par le commerçant garde la main');

update public.produits set publie = false where id = '00000000-0000-4000-9165-0000000000a1';
select is(pg_temp.image_de('sous-rayon-165'), null, 'un produit hors vitrine ne prête pas sa photo');

select * from finish();
rollback;
