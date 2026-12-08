-- =====================================================================
-- 234 · Le titre et la description « pour Google » des rayons et des
--       pages (…_referencement_rayons_pages) ; les rayons sans description
--       signalés dans « Vos fiches, vues par Google »
-- =====================================================================
begin;
\ir outils.psql

select plan(32);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice');
end;
$$;
create function tests.page(p_titre text, p_meta jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object('titre_fr', p_titre, 'corps_fr', 'Notre histoire commence à Sfax.', 'genre', 'texte', 'publie', true, 'dans_pied', true) || p_meta
$$;
create function tests.apparence() returns jsonb
language sql as $$ select jsonb_build_object('code', 'editorial', 'couleurs', '{}'::jsonb, 'polices', '{}'::jsonb, 'style', '{}'::jsonb) $$;
grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------
-- Les rayons
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select is(tests.indice(format($$ select public.gestion_enregistrer_referencement_rayon(%L, %L, 'Valises cabine', null) $$, tests.id('A'), tests.id('cat_a'))),
  'role', 'la lecture n''écrit pas ce qu''un rayon dit à Google');

reset role; select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_enregistrer_referencement_rayon(%L, %L, %L, null) $$, tests.id('A'), tests.id('cat_a'), repeat('x', 71))),
  'seo_titre', 'un titre pour Google de 71 caractères : refusé (70 au plus)');
select is(tests.indice(format($$ select public.gestion_enregistrer_referencement_rayon(%L, %L, null, %L) $$, tests.id('A'), tests.id('cat_a'), repeat('x', 201))),
  'seo_description', 'une description pour Google de 201 caractères : refusée (200 au plus)');
select is(tests.indice(format($$ select public.gestion_enregistrer_referencement_rayon(%L, %L, 'Valises', null) $$, tests.id('A'), tests.id('cat_b'))),
  'rayon', 'le rayon d''une autre boutique : introuvable');
select lives_ok(format($$ select public.gestion_enregistrer_referencement_rayon(%L, %L, '  Valises   cabine et soute ', '  Rigides ou souples,  de 55 à 82 cm. ') $$, tests.id('A'), tests.id('cat_a')),
  'le propriétaire écrit le titre et la description pour Google d''un rayon');
select is((select meta_titre_fr || '|' || meta_description_fr from public.categories where id = tests.id('cat_a')),
  'Valises cabine et soute|Rigides ou souples, de 55 à 82 cm.', 'les espaces sont resserrés');
select is((select (x ->> 'meta_titre') || '|' || (x ->> 'meta_description') from jsonb_array_elements(public.gestion_rayons(tests.id('A'))) x where x ->> 'slug' = 'valises'),
  'Valises cabine et soute|Rigides ou souples, de 55 à 82 cm.', 'l''écran des rayons les relit');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'rayon.referencement'), 1,
  'le geste est au journal (rayon.referencement)');
select tests.connecte('proprio_a');
select public.gestion_enregistrer_referencement_rayon(tests.id('A'), tests.id('cat_a'), 'Valises cabine et soute', 'Rigides ou souples, de 55 à 82 cm.');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'rayon.referencement'), 1,
  'rien de changé : rien de plus au journal');

select tests.anonyme();
select is((select (c ->> 'meta_titre_fr') || '|' || (c ->> 'meta_description_fr') from jsonb_array_elements(public.boutique_publique('essai-a') -> 'categories') c
            where c ->> 'slug' = 'valises'),
  'Valises cabine et soute|Rigides ou souples, de 55 à 82 cm.', 'la vitrine les lit dans le cadre de la boutique');

reset role; select tests.connecte('proprio_a');
select public.gestion_enregistrer_referencement_rayon(tests.id('A'), tests.id('cat_a'), '', '   ');
reset role; select tests.anonyme();
select is((select coalesce(c ->> 'meta_titre_fr', '') || coalesce(c ->> 'meta_description_fr', '') from jsonb_array_elements(public.boutique_publique('essai-a') -> 'categories') c
            where c ->> 'slug' = 'valises'),
  '', 'vidés : plus rien (la vitrine compose elle-même)');

-- ---------------------------------------------------------------------
-- « Vos fiches, vues par Google » : les rayons sans description
-- ---------------------------------------------------------------------
reset role;
insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, actif) values
  (tests.nouvel_id('cat_a_soute'), tests.id('A'), tests.id('cat_a'), 'soute', 'Soute', 'Grandes valises.', true),
  (tests.nouvel_id('cat_a_sacs'), tests.id('A'), null, 'sacs', 'Sacs',
   'Des sacs de voyage à porter au dos ou à la main, pour un week-end comme pour un tour du monde.', true),
  (tests.nouvel_id('cat_a_vide'), tests.id('A'), null, 'vide', 'Vide', null, true);
insert into public.produits (boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.id('A'), tests.id('cat_a_soute'), 'valise-soute', 'Valise soute', true),
  (tests.id('A'), tests.id('cat_a_sacs'), 'sac-weekend', 'Sac week-end', true),
  (tests.id('A'), tests.id('cat_a_inactive'), 'archive', 'Archive', true);
update public.categories set meta_description_fr = 'La soute, de 66 à 82 cm.' where id = tests.id('cat_a_soute');

select tests.connecte('lecture_a');
create temp table lu_rayons as select public.gestion_referencement_rayons(tests.id('A')) as r;
select is((select (r ->> 'total')::int from lu_rayons), 3, 'les rayons en vitrine comptés : ceux qui ont des pièces (un rayon vide, un rayon masqué ne comptent pas)');
select is((select (r ->> 'a_completer')::int from lu_rayons), 2, 'à compléter : sans description ou de moins de 80 caractères');
select is((select jsonb_path_query_array(r -> 'rayons', '$[*].slug') from lu_rayons), '["valises", "soute"]'::jsonb,
  'les plus courts d''abord : « Valises » (aucune description), puis « Soute » (16 caractères)');
select is((select jsonb_path_query_array(r -> 'rayons', '$[*].meta') from lu_rayons), '[false, true]'::jsonb,
  'un rayon qui a sa description pour Google le dit');
select is((select (r #>> '{rayons,0,produits}')::int from lu_rayons), 2, 'les pièces d''un rayon comptent celles de ses sous-rayons');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_referencement_rayons(%L) $$, tests.id('A')), '42501', null,
  'l''équipe d''une autre boutique ne lit pas ces rayons');

-- ---------------------------------------------------------------------
-- Les pages : leur brouillon porte ce qu'elles disent à Google
-- ---------------------------------------------------------------------
reset role;
insert into public.pages_boutique (boutique_id, slug, titre_fr, corps_fr, publie, meta_titre_fr)
values (tests.id('A'), 'a-propos', 'À propos', 'Qui nous sommes.', true, 'Maison de bagages à Tunis');
create temp table la_page as select id from public.pages_boutique where boutique_id = tests.id('A') and slug = 'a-propos';
grant select on la_page to authenticated;
select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_brouillon_page(%L, jsonb_build_object('id', (select id from la_page), 'version', 1, 'contenu', tests.page('À propos', jsonb_build_object('meta_titre_fr', %L)))) $$,
  tests.id('A'), repeat('x', 71))), 'seo_titre', 'une page : un titre pour Google de 71 caractères, refusé');
select is(tests.indice(format($$ select public.gestion_brouillon_page(%L, jsonb_build_object('id', (select id from la_page), 'version', 1, 'contenu', tests.page('À propos', jsonb_build_object('meta_description_fr', %L)))) $$,
  tests.id('A'), repeat('x', 201))), 'seo_description', 'une description pour Google de 201 caractères, refusée');
select is(tests.indice(format($$ select public.gestion_brouillon_page(%L, jsonb_build_object('id', (select id from la_page), 'version', 1, 'contenu', tests.page('À propos', '{"meta_titre_fr": 3}'))) $$,
  tests.id('A'))), 'forme', 'un titre pour Google qui n''est pas un texte : refusé');
select is(tests.indice(format($$ select public.gestion_brouillon_page(%L, jsonb_build_object('id', (select id from la_page), 'version', 1, 'contenu', tests.page('À propos', '{"mots_cles": "valise"}'))) $$,
  tests.id('A'))), 'forme', 'une clé inconnue : refusée');
select ok(public.gestion_brouillon_page(tests.id('A'), jsonb_build_object('id', (select id from la_page), 'version', 1,
  'contenu', tests.page('À propos', '{"meta_titre_fr": " Escale :  bagages à Tunis ", "meta_description_fr": "Une maison de bagages depuis 1998."}'))) ? 'jeton',
  'le brouillon d''une page porte son titre et sa description pour Google');

reset role;
create temp table le_jeton as select jeton from public.themes_brouillons where boutique_id = tests.id('A');
select is(public.apercu_page('essai-a', (select jeton from le_jeton), 'a-propos') ->> 'meta_titre_fr', 'Escale : bagages à Tunis',
  'l''aperçu de la page : son titre pour Google, celui du brouillon, espaces resserrés');
select tests.anonyme();
select is(public.page_publique(tests.id('A'), 'a-propos') ->> 'meta_titre_fr', 'Maison de bagages à Tunis', 'la vitrine lit encore celui en ligne');

reset role; select tests.connecte('proprio_a');
select public.gestion_publier_apparence(tests.id('A'), tests.apparence(), 1);
reset role; select tests.anonyme();
select is((public.page_publique(tests.id('A'), 'a-propos') ->> 'meta_titre_fr') || ' — ' || (public.page_publique(tests.id('A'), 'a-propos') ->> 'meta_description_fr'),
  'Escale : bagages à Tunis — Une maison de bagages depuis 1998.', 'publiés : la vitrine les lit');

-- Un brouillon sans ces clés (écrit avant elles) ne les efface pas.
reset role; select tests.connecte('proprio_a');
select public.gestion_brouillon_page(tests.id('A'), jsonb_build_object('id', (select id from la_page), 'version', 2, 'contenu', tests.page('À propos de nous')));
reset role;
select is(public.apercu_page('essai-a', (select jeton from public.themes_brouillons where boutique_id = tests.id('A')), 'a-propos') ->> 'meta_titre_fr',
  'Escale : bagages à Tunis', 'l''aperçu d''un brouillon sans titre pour Google : celui en ligne');
select tests.connecte('proprio_a');
select public.gestion_publier_apparence(tests.id('A'), tests.apparence(), 2);
reset role;
select is((select titre_fr || ' · ' || meta_titre_fr from public.pages_boutique where id = (select id from la_page)),
  'À propos de nous · Escale : bagages à Tunis', 'publié : le titre change, celui pour Google reste');

-- Vidé dans le brouillon : la page redevient composée.
select tests.connecte('proprio_a');
select public.gestion_brouillon_page(tests.id('A'), jsonb_build_object('id', (select id from la_page), 'version', 3,
  'contenu', tests.page('À propos de nous', '{"meta_titre_fr": "", "meta_description_fr": null}')));
select public.gestion_publier_apparence(tests.id('A'), tests.apparence(), 3);
reset role;
select is((select coalesce(meta_titre_fr, 'rien') || ' · ' || coalesce(meta_description_fr, 'rien') from public.pages_boutique where id = (select id from la_page)),
  'rien · rien', 'vidés dans le brouillon puis publiés : plus rien, la vitrine compose');
select ok((select (x ->> 'meta_titre_fr') is null from jsonb_array_elements(public.gestion_apparence(tests.id('A')) -> 'pages') x where x ->> 'slug' = 'a-propos'),
  'l''éditeur lit ce que chaque page dit à Google');

-- La table elle-même borne les valeurs.
select throws_ok($$ update public.categories set meta_titre_fr = repeat('y', 71) where slug = 'valises' $$, '23514', null,
  'la table refuse un titre pour Google de plus de 70 caractères');
select throws_ok($$ update public.pages_boutique set meta_description_fr = '' where slug = 'a-propos' $$, '23514', null,
  'et une description vide (c''est NULL qui dit « rien »)');

select ok(not has_function_privilege('anon', 'public.gestion_enregistrer_referencement_rayon(uuid, uuid, text, text)', 'execute')
          and not has_function_privilege('anon', 'public.gestion_referencement_rayons(uuid)', 'execute'),
  'le visiteur n''écrit ni ne lit ce que les rayons disent à Google au backoffice');

select * from finish();
rollback;
