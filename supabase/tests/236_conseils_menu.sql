-- =====================================================================
-- 236 · « Conseils » au menu de la vitrine (réglage vitrine.conseils_menu,
--       …_conseils) : éteint par défaut, réglé dans l'éditeur de la
--       vitrine, en ligne à « Publier »
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

create function tests.avec(p_reglages jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('code', 'editorial', 'couleurs', '{}'::jsonb, 'polices', '{}'::jsonb, 'style', '{}'::jsonb, 'reglages', p_reglages)
$$;
create function tests.jeton() returns uuid
language sql security definer set search_path = '' as $$ select b.jeton from public.themes_brouillons b where b.boutique_id = tests.id('A') $$;
grant execute on all functions in schema tests to anon, authenticated;

select is((select defaut from plateforme.reglages_catalogue where cle = 'vitrine.conseils_menu'), 'false'::jsonb,
  'vitrine.conseils_menu : éteint par défaut (les conseils au pied de page seulement)');
select ok('vitrine.conseils_menu' = any (private.reglages_editeur()), 'l''éditeur de la vitrine le règle');

select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,vitrine.conseils_menu}', 'false'::jsonb,
  'vitrine.conseils_menu éteint : la vitrine le lit éteint');

reset role; select tests.connecte('proprio_a');
select throws_ok(format($$ select public.gestion_brouillon_apparence(%L, tests.avec('{"vitrine.conseils_menu": "oui"}'), null) $$, tests.id('A')),
  '23514', null, 'un oui écrit en texte : refusé (le type du catalogue)');
select is(public.gestion_brouillon_apparence(tests.id('A'), tests.avec('{"vitrine.conseils_menu": true}'), null) -> 'version',
  '1'::jsonb, 'l''éditeur l''inscrit dans un brouillon');

reset role; select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,vitrine.conseils_menu}', 'false'::jsonb,
  'tant que ce n''est pas publié, la vitrine le lit éteint');
select is(public.apercu_apparence('essai-a', tests.jeton()) #> '{reglages,vitrine.conseils_menu}',
  'true'::jsonb, 'l''aperçu du brouillon le montre allumé');

reset role; select tests.connecte('proprio_a');
select public.gestion_publier_apparence(tests.id('A'), tests.avec('{"vitrine.conseils_menu": true}'), 1);
reset role; select tests.anonyme();
select is(public.boutique_publique('essai-a') #> '{configuration,reglages,vitrine.conseils_menu}', 'true'::jsonb,
  'vitrine.conseils_menu allumé et publié : la vitrine le lit allumé');
select ok(not has_function_privilege('anon', 'public.gestion_apparence(uuid)', 'execute'), 'le visiteur ne lit pas les réglages de l''éditeur');

select * from finish();
rollback;
