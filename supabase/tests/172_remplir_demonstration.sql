-- =====================================================================
-- 172 · Remplir une démonstration avec le catalogue d'une autre
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

select tests.cree_utilisateur('admin172');
insert into plateforme.administrateurs (user_id, role) values (tests.id('admin172'), 'super_admin');
update plateforme.boutiques set demonstration = true where slug = 'dar-alia';
insert into plateforme.boutiques (id, slug, nom, statut, demonstration)
  values (tests.nouvel_id('cible172'), 'cible-172', 'Cible', 'en_preparation', true);
insert into plateforme.boutiques (id, slug, nom, statut, demonstration)
  values (tests.nouvel_id('cliente172'), 'cliente-172', 'Cliente', 'en_preparation', false);
insert into public.themes (boutique_id, code, version) values (tests.id('cible172'), 'editorial', 1) on conflict do nothing;

select lives_ok(format($$ select public.console_remplir_demonstration(%L, %L, (select id from plateforme.boutiques where slug = 'dar-alia')) $$,
  tests.id('admin172'), tests.id('cible172')), 'la démonstration vide se remplit');
select is((select count(*)::int from public.produits where boutique_id = tests.id('cible172')),
          (select count(*)::int from public.produits p join plateforme.boutiques b on b.id = p.boutique_id where b.slug = 'dar-alia'),
  'tous les articles de la source');
select is((select count(*)::int from public.variantes where boutique_id = tests.id('cible172')),
          (select count(*)::int from public.variantes v join plateforme.boutiques b on b.id = v.boutique_id where b.slug = 'dar-alia'),
  'toutes leurs déclinaisons');
select ok((select count(*) from public.produit_images where boutique_id = tests.id('cible172') and chemin like 'dar-alia/%') > 0,
  'leurs photos, prises chez la source');
select is((select count(*)::int from public.produits where boutique_id = tests.id('cible172') and marque = 'Dar Alia'), 0,
  'la marque maison de la source devient celle de la cible');
select ok(not exists (select 1 from public.produits where boutique_id = tests.id('cible172') and categorie_id is null
                      and exists (select 1 from public.produits s join plateforme.boutiques b on b.id = s.boutique_id
                                   where b.slug = 'dar-alia' and s.categorie_id is not null)),
  'chaque article dans son rayon');
select throws_ok(format($$ select public.console_remplir_demonstration(%L, %L, (select id from plateforme.boutiques where slug = 'dar-alia')) $$,
  tests.id('admin172'), tests.id('cible172')), 'P0001', null, 'une démonstration déjà remplie ne se remplit pas deux fois');
select throws_ok(format($$ select public.console_remplir_demonstration(%L, %L, (select id from plateforme.boutiques where slug = 'dar-alia')) $$,
  tests.id('admin172'), tests.id('cliente172')), 'P0001', null, 'une boutique cliente ne se remplit pas');
select throws_ok(format($$ insert into public.produit_images (boutique_id, produit_id, chemin)
  select %L, p.id, 'dar-alia/produits/x.webp' from public.produits p limit 0 $$, tests.id('cliente172')) || '; select private.valide_chemin(' || quote_literal(tests.id('cliente172')) || ', ''dar-alia/produits/x.webp'')',
  '23514', null, 'une boutique cliente ne montre jamais les photos d''une autre');
select throws_ok(format($$ select public.console_remplir_demonstration(%L, %L, (select id from plateforme.boutiques where slug = 'dar-alia')) $$,
  tests.id('cible172'), tests.id('cible172')), '42501', null, 'réservé aux administrateurs de la plateforme');

-- Un nom à guillemet et à barre oblique : l'accueil copié reste du JSON valide, au nom de la cible.
insert into plateforme.boutiques (id, slug, nom, statut, demonstration)
  values (tests.nouvel_id('guillemet172'), 'guillemet-172', 'L"atelier \ 172', 'en_preparation', true);
insert into public.themes (boutique_id, code, version) values (tests.id('guillemet172'), 'editorial', 1) on conflict do nothing;
select lives_ok(format($$ select public.console_remplir_demonstration(%L, %L, (select id from plateforme.boutiques where slug = 'dar-alia')) $$,
  tests.id('admin172'), tests.id('guillemet172')), 'un nom avec un guillemet : l''accueil copié reste valide');

select * from finish();
rollback;
