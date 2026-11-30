-- =====================================================================
-- 146 · La section « partenaires » (une rangée de logos)
-- =====================================================================
begin;
\ir outils.psql

select plan(7);

-- Trois logos : leur nom (lu par les lecteurs d'écran), un lien interne pour l'un.
select lives_ok(format($$ update public.themes set sections = %L::jsonb where boutique_id = %L $$,
  '[{"type": "partenaires", "textes": {"titre_fr": "Nos partenaires", "chapo_fr": "Ils nous font confiance."}, "diapos": [
     {"image": {"chemin": "essai-a/accueil/photo-0123456789ab.webp"}, "textes": {"nom_fr": "Atelier Lin"}, "lien": "/categorie/valises"},
     {"image": {"chemin": "essai-a/accueil/photo-ba9876543210.webp"}, "textes": {"nom_fr": "Tissage"}},
     {"image": {"chemin": "essai-a/accueil/photo-aaaaaaaaaaaa.webp"}, "textes": {"nom_fr": "Cuirs du Sud"}}
   ]}]', tests.id('A')),
  'des partenaires : trois logos de la boutique, un lien interne');
select is(jsonb_array_length(public.boutique_publique('essai-a') #> '{theme,sections,0,diapos}'), 3, 'la vitrine lit les trois logos');

-- Douze au plus (cinq pour les bannières) : une vraie rangée de partenaires.
select lives_ok(format($$ update public.themes set sections = %L::jsonb where boutique_id = %L $$,
  (select jsonb_build_array(jsonb_build_object('type', 'partenaires', 'diapos',
     jsonb_agg(jsonb_build_object('image', jsonb_build_object('chemin', 'essai-a/accueil/logo-' || i || '.webp')))))
     from generate_series(1, 12) i)::text, tests.id('A')),
  'douze logos : accepté');
select throws_ok(format($$ update public.themes set sections = %L::jsonb where boutique_id = %L $$,
  (select jsonb_build_array(jsonb_build_object('type', 'partenaires', 'diapos',
     jsonb_agg(jsonb_build_object('image', jsonb_build_object('chemin', 'essai-a/accueil/logo-' || i || '.webp')))))
     from generate_series(1, 13) i)::text, tests.id('A')),
  '23514', null, 'treize logos : refusé (douze au plus)');
select throws_ok(format($$ update public.themes set sections = %L::jsonb where boutique_id = %L $$,
  '[{"type": "partenaires", "diapos": [{"image": {"chemin": "essai-b/accueil/logo.webp"}}]}]', tests.id('A')),
  '23514', null, 'le logo d''une autre boutique : refusé');
select throws_ok(format($$ update public.themes set sections = %L::jsonb where boutique_id = %L $$,
  '[{"type": "partenaires", "diapos": [{"image": {"chemin": "essai-a/accueil/logo.webp"}, "lien": "https://ailleurs.example"}]}]', tests.id('A')),
  '23514', null, 'un lien vers une autre origine : refusé');

-- Les logos sont des photos employées : le dépôt ne les retire pas.
select is(
  (select array_agg(c order by c) from private.photos_sections(
    '[{"type": "partenaires", "diapos": [{"image": {"chemin": "essai-a/accueil/l1.webp"}}, {"image": {"chemin": "essai-a/accueil/l2.webp"}}]}]'::jsonb) c),
  array['essai-a/accueil/l1.webp', 'essai-a/accueil/l2.webp'],
  'les logos des partenaires sont des photos employées');

select * from finish();
rollback;
