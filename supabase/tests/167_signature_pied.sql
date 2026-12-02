-- =====================================================================
-- 167 · La signature du pied de page : le nom en très grand, au choix
-- =====================================================================
begin;
\ir outils.psql

select plan(5);

create function tests.avec(p_reglages jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('code', 'editorial', 'couleurs', '{}'::jsonb, 'polices', '{}'::jsonb, 'style', '{}'::jsonb, 'reglages', p_reglages)
$$;
grant execute on all functions in schema tests to anon, authenticated;

select is((select defaut from plateforme.reglages_catalogue where cle = 'vitrine.signature_pied'), 'false'::jsonb,
  'le nom en grand au pied de page : éteint par défaut');

select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,vitrine.signature_pied}', 'false'::jsonb,
  'la vitrine lit le réglage (éteint)');

reset role; select tests.connecte('proprio_a');
select throws_ok(format($$ select public.gestion_brouillon_apparence(%L, tests.avec('{"vitrine.signature_pied": "oui"}'), null) $$, tests.id('A')),
  '23514', null, 'un oui écrit en texte : refusé (le type du catalogue)');
select is(public.gestion_brouillon_apparence(tests.id('A'), tests.avec('{"vitrine.signature_pied": true}'), null) -> 'version',
  '1'::jsonb, 'l''éditeur l''inscrit dans un brouillon');
select public.gestion_publier_apparence(tests.id('A'), tests.avec('{"vitrine.signature_pied": true}'), 1);

reset role; select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,vitrine.signature_pied}', 'true'::jsonb,
  'publié : la vitrine le lit allumé');

select * from finish();
rollback;
