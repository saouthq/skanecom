-- =====================================================================
-- 163 · Le référencement, boutique par boutique : présentation, pages de
--       marque au-dessus du seuil, invitation à donner son avis
-- =====================================================================
begin;
\ir outils.psql

select plan(13);

-- La présentation dans Google : bornée.
select lives_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.titre', '"Essai A — bagages en Tunisie"') $$, tests.id('A')),
  'un titre pour Google est gardé');
select throws_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.titre', %L) $$, tests.id('B'), to_jsonb(repeat('x', 71))::text),
  '23514', null, 'un titre de plus de 70 caractères : non');
select throws_ok(format($$ insert into public.reglages (boutique_id, cle, valeur) values (%L, 'seo.description', %L) $$, tests.id('B'), to_jsonb(repeat('x', 201))::text),
  '23514', null, 'une description de plus de 200 caractères : non');
select is((select defaut #>> '{}' from plateforme.reglages_catalogue where cle = 'seo.pages_filtres'), 'auto', 'les pages par critère : automatiques par défaut');
select is((select defaut::text from plateforme.reglages_catalogue where cle = 'avis.invitation'), 'false', 'l''invitation aux avis : coupée par défaut');

-- Les pages de marque : six produits d'une marque, deux d'une autre, dans un rayon.
insert into public.categories (id, boutique_id, slug, nom_fr) values (tests.nouvel_id('rayon_seo'), tests.id('A'), 'rayon-seo', 'Rayon SEO');
insert into public.produits (boutique_id, categorie_id, slug, nom_fr, marque, publie)
  select tests.id('A'), tests.id('rayon_seo'), 'seo-' || n, 'Produit SEO ' || n, case when n <= 6 then 'Alpha' else 'Bêta' end, true
    from generate_series(1, 8) n;
-- (Les autres produits de la boutique d'essai n'ont pas de marque : ils ne comptent pas.)
update public.produits set marque = null where boutique_id = tests.id('A') and slug not like 'seo-%';

select tests.anonyme();
select results_eq($$ select rayon, marque, produits from public.vitrine_plan_marques(tests.id('A')) order by rayon nulls first $$,
  $$ values (null::text, 'Alpha'::text, 6), ('rayon-seo', 'Alpha', 6) $$,
  'la marque assez fournie a sa page (catalogue et rayon) ; celle de deux produits, non');
select is((select count(*) from public.vitrine_plan_marques(tests.id('A'), 2)), 4::bigint, 'le seuil se règle : à deux, les deux marques');
select is((select count(*) from public.vitrine_plan_marques(tests.id('B'))), 0::bigint, 'rien pour une autre boutique');
reset role;

-- Une seule marque : aucune page de marque (le filtre n'existe pas sur la vitrine).
update public.produits set marque = 'Alpha' where boutique_id = tests.id('A') and slug like 'seo-%';
select tests.anonyme();
select is((select count(*) from public.vitrine_plan_marques(tests.id('A'))), 0::bigint, 'une boutique d''une seule marque n''a pas de page de marque');
reset role;

-- Le réglage coupé : aucune.
update public.produits set marque = 'Bêta' where boutique_id = tests.id('A') and slug in ('seo-7', 'seo-8');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'seo.pages_filtres', '"non"');
select tests.anonyme();
select is((select count(*) from public.vitrine_plan_marques(tests.id('A'))), 0::bigint, 'réglage « non » : aucune page de marque');
select throws_ok($$ select public.avis_invitation(tests.id('A')) $$, '42501', null, 'l''invitation aux avis : pas pour le public');
reset role;

-- L'invitation : le module ET le réglage.
select tests.service();
select is(public.avis_invitation(tests.id('A')), false, 'sans le réglage : pas d''invitation');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'avis') on conflict do nothing;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'avis.invitation', 'true');
select tests.service();
select is(public.avis_invitation(tests.id('A')), true, 'le module avis et le réglage : le message de livraison invite');
reset role;

select * from finish();
rollback;
