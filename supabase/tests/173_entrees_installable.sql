-- =====================================================================
-- 173 · La section « entrées » de l'accueil ; la vitrine installable
-- =====================================================================
begin;
\ir outils.psql

select plan(6);

select is((select defaut from plateforme.reglages_catalogue where cle = 'vitrine.installable'), 'false'::jsonb,
  'la vitrine installable : éteinte par défaut');
select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,vitrine.installable}', 'false'::jsonb,
  'la vitrine lit le réglage');
reset role;

select lives_ok(format($$ update public.themes set sections = '[{"type": "entrees", "diapos": [
  {"image": {"chemin": "essai-a/accueil/a.webp"}, "textes": {"titre_fr": "Au bureau"}, "lien": "/categorie/escarpins"},
  {"image": {"chemin": "essai-a/accueil/b.webp"}, "textes": {"titre_fr": "Le soir"}, "lien": "/categorie/sandales"}]}]' where boutique_id = %L $$,
  tests.id('A')), 'deux entrées, chacune sa photo, son titre, son lien');
select throws_ok(format($$ update public.themes set sections = '[{"type": "entrees", "diapos": [
  {"image": {"chemin": "essai-a/accueil/a.webp"}, "lien": "/categorie/escarpins"}]}]' where boutique_id = %L $$,
  tests.id('A')), '23514', null, 'une seule entrée : refusée');
select throws_ok(format($$ update public.themes set sections = jsonb_build_array(jsonb_build_object('type', 'entrees', 'diapos',
  (select jsonb_agg('{"lien": "/catalogue"}'::jsonb) from generate_series(1, 5)))) where boutique_id = %L $$,
  tests.id('A')), '23514', null, 'cinq entrées : refusées');
select throws_ok(format($$ update public.themes set sections = '[{"type": "entrees", "diapos": [
  {"lien": "https://ailleurs.example/x"}, {"lien": "/catalogue"}]}]' where boutique_id = %L $$,
  tests.id('A')), '23514', null, 'une entrée qui sort de la boutique : refusée');

select * from finish();
rollback;
