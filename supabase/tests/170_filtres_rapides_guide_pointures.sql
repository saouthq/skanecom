-- =====================================================================
-- 170 · Le filtre rapide des listes, le guide des pointures
-- =====================================================================
begin;
\ir outils.psql

select plan(6);

select is((select defaut from plateforme.reglages_catalogue where cle = 'catalogue.filtres_rapides'), 'false'::jsonb,
  'le filtre rapide : éteint par défaut');
select is((select defaut from plateforme.reglages_catalogue where cle = 'catalogue.guide_pointures'), 'false'::jsonb,
  'le guide des pointures : éteint par défaut');
select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,catalogue.filtres_rapides}', 'false'::jsonb,
  'la vitrine lit le filtre rapide');
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,catalogue.guide_pointures}', 'false'::jsonb,
  'la vitrine lit le guide des pointures');

reset role;
select lives_ok(format($$ update public.themes set style = '{"galerie": "vedette", "fonds": "fondus"}' where boutique_id = %L $$, tests.id('A')),
  'la galerie « vedette » est admise, avec les autres réglages du style');
select throws_ok(format($$ update public.themes set style = '{"galerie": "carrousel"}' where boutique_id = %L $$, tests.id('A')),
  '23514', null, 'une galerie hors liste : refusée');

select * from finish();
rollback;
