-- =====================================================================
-- 241 · Les conseils annoncés à Bing (…_conseils_indexnow) : un conseil
--       publié, modifié, renommé ou retiré note sa page, la liste
--       /conseils, et les fiches et rayons qu'il cite
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

create function pg_temp.notees(p_boutique text) returns text language sql as $$
  select coalesce(string_agg(distinct f.chemin, ' ' order by f.chemin), '')
    from plateforme.indexnow_pages f where f.boutique_id = tests.id(p_boutique)
$$;
delete from plateforme.indexnow_pages;

-- Un brouillon jamais publié : rien.
insert into public.conseils (id, boutique_id, slug, titre_fr, chapo_fr, corps_fr, produits, rayons, publie)
values ('00000000-0000-4000-8000-000000000241'::uuid, tests.id('A'), 'choisir-sa-valise', 'Choisir sa valise', 'Le bon format.', 'Le corps.',
        array[tests.id('produit_a')], array[tests.id('cat_a')], false);
select is(pg_temp.notees('A'), '', 'un conseil en brouillon, jamais publié : rien n''est noté');

-- Publié : sa page, la liste, la fiche et le rayon qu'il cite.
update public.conseils set publie = true, publie_le = now() where id = '00000000-0000-4000-8000-000000000241'::uuid;
select is(pg_temp.notees('A'), '/categorie/valises /conseils /conseils/choisir-sa-valise /produit/valise-cabine',
  'publié : sa page, la liste des conseils, la fiche et le rayon qu''il cite (ils le montrent)');
delete from plateforme.indexnow_pages;

-- Son texte change : noté de nouveau.
update public.conseils set corps_fr = 'Le corps, relu.' where id = '00000000-0000-4000-8000-000000000241'::uuid;
select ok(pg_temp.notees('A') like '%/conseils/choisir-sa-valise%', 'son texte changé : sa page est notée');
delete from plateforme.indexnow_pages;

-- Un brouillon posé sur un conseil publié, sans toucher la version en ligne : rien.
update public.conseils set brouillon = '{"titre_fr": "Autre titre"}'::jsonb, brouillon_le = now() where id = '00000000-0000-4000-8000-000000000241'::uuid;
select is(pg_temp.notees('A'), '', 'un brouillon qui ne touche pas la version publiée : rien');

-- Renommé : l'ancienne adresse et la nouvelle.
update public.conseils set slug = 'bien-choisir-sa-valise' where id = '00000000-0000-4000-8000-000000000241'::uuid;
select ok(pg_temp.notees('A') like '%/conseils/bien-choisir-sa-valise%' and pg_temp.notees('A') like '%/conseils/choisir-sa-valise %',
  'renommé : la nouvelle adresse et l''ancienne (qui ne répond plus)');
delete from plateforme.indexnow_pages;

-- Retiré de la vitrine : son adresse, la liste, ce qu'il citait.
update public.conseils set publie = false where id = '00000000-0000-4000-8000-000000000241'::uuid;
select is(pg_temp.notees('A'), '/categorie/valises /conseils /conseils/bien-choisir-sa-valise /produit/valise-cabine',
  'retiré : son adresse (qui ne répond plus), la liste, la fiche et le rayon qui le montraient');
delete from plateforme.indexnow_pages;

-- Supprimé publié : de même.
update public.conseils set publie = true where id = '00000000-0000-4000-8000-000000000241'::uuid;
delete from plateforme.indexnow_pages;
delete from public.conseils where id = '00000000-0000-4000-8000-000000000241'::uuid;
select ok(pg_temp.notees('A') like '%/conseils/bien-choisir-sa-valise%', 'supprimé alors qu''il était publié : son adresse est notée');
delete from plateforme.indexnow_pages;

-- Une boutique de démonstration : jamais.
update plateforme.boutiques set demonstration = true where id = tests.id('B');
insert into public.conseils (boutique_id, slug, titre_fr, publie, publie_le) values (tests.id('B'), 'un-conseil', 'Un conseil', true, now());
select is(pg_temp.notees('B'), '', 'une boutique de démonstration : rien n''est noté');

select ok(not has_function_privilege('authenticated', 'private.indexnow_conseil()', 'execute'), 'la fonction du déclencheur n''est ouverte à personne');

select * from finish();
rollback;
