-- =====================================================================
-- 168 · Les cartes du catalogue : la marque au-dessus du nom, un seul fond
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

select is((select defaut from plateforme.reglages_catalogue where cle = 'catalogue.marque_carte'), 'false'::jsonb,
  'la marque sur les cartes : éteinte par défaut');
select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,catalogue.marque_carte}', 'false'::jsonb,
  'la vitrine lit le réglage');

reset role;
select lives_ok(format($$ update public.themes set style = '{"fonds": "fondus", "coins": "arrondis"}' where boutique_id = %L $$, tests.id('A')),
  '« fondus » est admis, avec les autres réglages du style');
select throws_ok(format($$ update public.themes set style = '{"fonds": "noirs"}' where boutique_id = %L $$, tests.id('A')),
  '23514', null, 'un fond hors liste : refusé');
update public.themes set style = '{}' where boutique_id = tests.id('A');
select is((select style ? 'fonds' from public.themes where boutique_id = tests.id('A')), false, 'sans réglage, chaque photo garde son fond');

select * from finish();
rollback;
