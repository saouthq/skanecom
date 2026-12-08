-- =====================================================================
-- 235 · Les conseils (…_conseils) : écrits dans l'éditeur de la vitrine,
--       relus dans l'aperçu, publiés avec le reste, servis à /conseils,
--       cités par les fiches et les rayons, retirés sans rien laisser
-- =====================================================================
begin;
\ir outils.psql

select plan(68);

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
-- Un conseil tel que l'éditeur l'écrit ; `p_plus` remplace ce qu'il faut.
create function tests.conseil(p_plus jsonb default '{}') returns jsonb
language sql as $$
  select jsonb_build_object(
    'titre_fr', 'Choisir sa valise cabine', 'chapo_fr', 'Trois chiffres à lire sur la fiche.',
    'corps_fr', E'## Le format\nToutes nos valises cabine font 55 cm de haut.\n\n## Le poids\nDe 2,8 à 4,9 kg.',
    'couverture', 'essai-a/conseils/photo-0123456789ab.webp', 'couverture_alt_fr', 'Trois valises cabine côte à côte',
    'auteur', 'Sami', 'produits', jsonb_build_array(tests.id('produit_a'), tests.id('produit_a_brouillon')),
    'rayons', jsonb_build_array(tests.id('cat_a'), tests.id('cat_a_inactive')),
    'meta_titre_fr', null, 'meta_description_fr', null, 'publie', true) || p_plus
$$;
create function tests.ecrit(p_plus jsonb, p_slug text default 'essai') returns text
language sql as $$
  select tests.indice(format('select public.gestion_brouillon_conseil(%L, %L)', tests.id('A'),
                             jsonb_build_object('slug', p_slug, 'contenu', tests.conseil(p_plus))))
$$;
create function tests.apparence() returns jsonb
language sql as $$ select jsonb_build_object('code', 'editorial', 'couleurs', '{}'::jsonb, 'polices', '{}'::jsonb, 'style', '{}'::jsonb) $$;
create function tests.le_conseil() returns public.conseils
language sql security definer set search_path = '' as $$ select * from public.conseils where slug = 'choisir-sa-valise' $$;
create function tests.jeton() returns uuid
language sql security definer set search_path = '' as $$ select b.jeton from public.themes_brouillons b where b.boutique_id = tests.id('A') $$;
create function tests.version_brouillon() returns integer
language sql security definer set search_path = '' as $$ select b.version from public.themes_brouillons b where b.boutique_id = tests.id('A') $$;
create function tests.version_theme() returns integer
language sql security definer set search_path = '' as $$ select t.version from public.themes t where t.boutique_id = tests.id('A') $$;
grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------
-- Qui écrit, et la forme d'un conseil
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select is(tests.ecrit('{}'), 'role', 'la lecture n''écrit pas de conseil');
reset role; select tests.connecte('proprio_b');
select is(tests.ecrit('{}'), 'role', 'l''équipe d''une autre boutique non plus');

reset role; select tests.connecte('proprio_a');
select is(tests.ecrit('{}', 'Choisir sa valise'), 'slug', 'une adresse illisible : refusée');
select is(tests.ecrit('{"titre_fr": "V"}'), 'titre', 'un titre d''une lettre : refusé');
select is(tests.ecrit(jsonb_build_object('chapo_fr', repeat('x', 321))), 'chapo', 'un chapô de plus de 320 caractères : refusé');
select is(tests.ecrit(jsonb_build_object('corps_fr', repeat('x', 40001))), 'corps', 'un texte de plus de 40 000 caractères : refusé');
select is(tests.ecrit('{"auteur": "S"}'), 'auteur', 'un auteur d''une lettre : refusé');
select is(tests.ecrit(jsonb_build_object('meta_titre_fr', repeat('x', 71))), 'seo_titre', 'un titre pour Google de 71 caractères : refusé');
select is(tests.ecrit(jsonb_build_object('meta_description_fr', repeat('x', 201))), 'seo_description', 'une description pour Google de 201 caractères : refusée');
select is(tests.ecrit(jsonb_build_object('couverture_alt_fr', repeat('x', 201))), 'couverture', 'une description d''image de 201 caractères : refusée');
select is(tests.ecrit('{"couverture": "essai-b/conseils/photo-0123456789ab.webp"}'), 'couverture', 'une image d''une autre boutique : refusée');
select is(tests.ecrit(jsonb_build_object('produits', jsonb_build_array(tests.id('produit_b')))), 'produits', 'un produit d''une autre boutique : refusé');
select is(tests.ecrit(jsonb_build_object('produits', jsonb_build_array(tests.id('produit_a'), tests.id('produit_a')))), 'produits', 'le même produit deux fois : refusé');
select is(tests.ecrit(jsonb_build_object('produits', (select jsonb_agg(gen_random_uuid()) from generate_series(1, 13)))), 'produits', 'treize produits liés : refusé (douze au plus)');
select is(tests.ecrit(jsonb_build_object('rayons', jsonb_build_array(tests.id('cat_b')))), 'rayons', 'un rayon d''une autre boutique : refusé');
select is(tests.ecrit(jsonb_build_object('rayons', (select jsonb_agg(gen_random_uuid()) from generate_series(1, 7)))), 'rayons', 'sept rayons liés : refusé (six au plus)');
select is(tests.ecrit('{"produits": ["valise-cabine"]}'), 'forme', 'un produit donné par son adresse : refusé (son identifiant est attendu)');
select is(tests.ecrit('{"auteur": 7}'), 'forme', 'un auteur qui n''est pas un texte : refusé');
select is(tests.ecrit('{"etoiles": 5}'), 'forme', 'une clé inconnue : refusée');
select is(tests.indice(format('select public.gestion_brouillon_conseil(%L, %L)', tests.id('A'), jsonb_build_object('slug', 'essai', 'contenu', tests.conseil() - 'chapo_fr'))),
  'forme', 'un conseil sans chapô (même vide) : refusé');
select is(tests.indice(format('select public.gestion_brouillon_conseil(%L, %L)', tests.id('A'), '{"slug": "essai"}')),
  'forme', 'un conseil neuf sans contenu : refusé');

-- ---------------------------------------------------------------------
-- Créer un conseil : hors ligne, son brouillon dedans
-- ---------------------------------------------------------------------
select ok(public.gestion_brouillon_conseil(tests.id('A'), jsonb_build_object('slug', 'choisir-sa-valise', 'contenu', tests.conseil())) ? 'jeton',
  'un conseil neuf, créé ; l''aperçu a son jeton');
select is((select (c).publie from (select tests.le_conseil() c) x), false, 'hors ligne tant que ce n''est pas publié');
select is(((select tests.le_conseil()).publie_le), null, 'sans date de publication tant qu''il n''est pas en ligne');
select is(tests.ecrit('{}', 'choisir-sa-valise'), 'slug', 'la même adresse pour un autre conseil : refusée');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'conseil.creer'), 1, 'la création est au journal');

select tests.connecte('lecture_a');
create temp table lu as select public.gestion_conseils(tests.id('A')) as g;
select is((select jsonb_array_length(g -> 'conseils') from lu), 1, 'l''éditeur le liste (toute l''équipe le lit)');
select is((select g #>> '{conseils,0,brouillon,auteur}' from lu), 'Sami', 'avec son brouillon');
select ok((select g -> 'produits' @> jsonb_build_array(jsonb_build_object('slug', 'brouillon', 'publie', false)) from lu),
  'les produits à lier : ceux en vitrine, et un produit hors vitrine déjà lié (pour le nommer)');
select ok((select g -> 'rayons' @> jsonb_build_array(jsonb_build_object('slug', 'archives', 'actif', false)) from lu), 'les rayons à lier, masqués compris');
select ok((select not (g -> 'produits' @> jsonb_build_array(jsonb_build_object('slug', 'valise-cabine', 'nom', 'Valise cabine B'))) from lu),
  'jamais les produits d''une autre boutique');

-- ---------------------------------------------------------------------
-- L'aperçu, avant « Publier »
-- ---------------------------------------------------------------------
reset role; select tests.anonyme();
select is(public.apercu_conseil('essai-a', tests.jeton(), 'choisir-sa-valise') ->> 'titre_fr', 'Choisir sa valise cabine',
  'l''aperçu d''un conseil : son brouillon, même hors ligne');
select is(public.apercu_conseil('essai-a', tests.jeton(), 'choisir-sa-valise') -> 'produits', '["valise-cabine"]'::jsonb,
  'ses produits liés : ceux en vitrine seulement');
select is(jsonb_path_query_array(public.apercu_conseil('essai-a', tests.jeton(), 'choisir-sa-valise') -> 'rayons', '$[*].slug'), '["valises"]'::jsonb,
  'ses rayons liés : les actifs seulement');
select is(public.apercu_conseil('essai-a', gen_random_uuid(), 'choisir-sa-valise'), null, 'un jeton faux : rien');
select is(jsonb_path_query_array(public.apercu_conseils('essai-a', tests.jeton()), '$[*].slug'), '["choisir-sa-valise"]'::jsonb,
  'la liste de l''aperçu le montre (en ligne à la publication)');
select is(public.apercu_conseils('essai-a', gen_random_uuid()), '[]'::jsonb, 'la liste, avec un jeton faux : vide');
select is((public.apercu_apparence('essai-a', tests.jeton()) ->> 'conseils')::int, 1, 'l''aperçu de la vitrine compte un conseil (le menu, le pied)');
select is(public.conseil_publique(tests.id('A'), 'choisir-sa-valise'), null, 'la vitrine, elle, ne le sert pas encore');
select is(public.conseils_publics(tests.id('A')), '[]'::jsonb, 'ni ne le liste');
select is((public.boutique_publique('essai-a') ->> 'conseils')::int, 0, 'son cadre n''en compte aucun');

-- ---------------------------------------------------------------------
-- Publier
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
select is(public.gestion_publier_apparence(tests.id('A'), tests.apparence(), tests.version_theme()) -> 'conseils',
  '[{"slug": "choisir-sa-valise", "publie": true}]'::jsonb, 'publier met le conseil en ligne, et le dit');
reset role;
select ok((select publie and publie_le is not null and brouillon is null and auteur = 'Sami' and cardinality(produits) = 2
             from public.conseils where slug = 'choisir-sa-valise'),
  'en ligne : publié, daté de ce jour, son brouillon vidé, ses champs écrits');
select is((select jsonb_path_query_array(apres -> 'conseils', '$[*].slug') from plateforme.journal_audit
            where boutique_id = tests.id('A') and action = 'apparence.publier' order by id desc limit 1),
  '["choisir-sa-valise"]'::jsonb, 'la publication le note au journal');

select tests.anonyme();
create temp table vu as select public.conseil_publique(tests.id('A'), 'choisir-sa-valise') as c;
select is((select c ->> 'chapo_fr' from vu), 'Trois chiffres à lire sur la fiche.', 'la vitrine le sert, à son adresse');
select ok((select (c ->> 'publie_le') is not null and (c ->> 'modifie_le') is not null from vu), 'avec sa date de publication et de mise à jour');
select is((select c -> 'produits' from vu), '["valise-cabine"]'::jsonb, 'et ses produits liés en vitrine, dans l''ordre');
select is(public.conseil_publique(tests.id('B'), 'choisir-sa-valise'), null, 'à l''adresse d''une autre boutique : rien');
select is((public.conseils_publics(tests.id('A')) #>> '{0,mots}')::int, 20, 'la liste : sa carte, et le nombre de mots (le temps de lecture)');
select is(jsonb_array_length(public.conseils_publics(tests.id('A'), 'valise-cabine')), 1, 'la fiche qu''il cite le retrouve');
select is(public.conseils_publics(tests.id('A'), 'une-autre-fiche'), '[]'::jsonb, 'une fiche qu''il ne cite pas, non');
select is(jsonb_array_length(public.conseils_publics(tests.id('A'), null, 'valises')), 1, 'le rayon qu''il cite le retrouve');
select is(public.conseils_publics(tests.id('A'), null, 'sacs'), '[]'::jsonb, 'un autre rayon, non');
select is((public.boutique_publique('essai-a') ->> 'conseils')::int, 1, 'le cadre de la boutique compte un conseil');
select is((select count(*)::int from public.conseils), 0, 'le visiteur ne lit pas la table elle-même');

-- ---------------------------------------------------------------------
-- Les dates : « mis à jour » suit le contenu, pas le reste
-- ---------------------------------------------------------------------
reset role;
update public.conseils set publie_le = now() - interval '10 days', contenu_le = now() - interval '10 days' where slug = 'choisir-sa-valise';
select tests.connecte('proprio_a');
select public.gestion_brouillon_conseil(tests.id('A'), jsonb_build_object('id', (tests.le_conseil()).id, 'version', (tests.le_conseil()).version,
  'contenu', tests.conseil('{"meta_titre_fr": "Valise cabine : comment choisir"}')));
select public.gestion_publier_apparence(tests.id('A'), tests.apparence(), tests.version_theme());
reset role;
select ok((select contenu_le < now() - interval '9 days' and meta_titre_fr = 'Valise cabine : comment choisir' from public.conseils where slug = 'choisir-sa-valise'),
  'un titre pour Google changé : le conseil n''est pas « mis à jour » pour autant');
select tests.connecte('proprio_a');
select is(tests.indice(format('select public.gestion_brouillon_conseil(%L, %L)', tests.id('A'),
  jsonb_build_object('id', (tests.le_conseil()).id, 'version', 1, 'contenu', tests.conseil()))), 'version', 'un conseil changé entre-temps : refusé');
select public.gestion_brouillon_conseil(tests.id('A'), jsonb_build_object('id', (tests.le_conseil()).id, 'version', (tests.le_conseil()).version,
  'contenu', tests.conseil('{"chapo_fr": "Trois chiffres, et un conseil.", "couverture": "essai-a/conseils/photo-bbbbbbbbbbbb.webp"}')));
select is(public.gestion_publier_apparence(tests.id('A'), tests.apparence(), tests.version_theme()) -> 'orphelins',
  '["essai-a/conseils/photo-0123456789ab.webp"]'::jsonb, 'une couverture remplacée : rendue à la route, qui la retire du dépôt');
reset role;
select ok((select contenu_le > now() - interval '1 minute' and publie_le < now() - interval '9 days' from public.conseils where slug = 'choisir-sa-valise'),
  'le chapô changé : « mis à jour » aujourd''hui, la date de publication ne bouge pas');

-- ---------------------------------------------------------------------
-- Abandonner, retirer
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_brouillon_conseil(tests.id('A'), jsonb_build_object('id', (tests.le_conseil()).id, 'version', (tests.le_conseil()).version,
  'contenu', tests.conseil('{"couverture": "essai-a/conseils/photo-cccccccccccc.webp"}')));
select is(public.gestion_brouillon_apparence(tests.id('A'), null, tests.version_brouillon()) -> 'orphelins',
  '["essai-a/conseils/photo-cccccccccccc.webp"]'::jsonb, 'le brouillon de la vitrine abandonné : la couverture que lui seul employait est rendue');
reset role;
select ok((select brouillon is null and couverture = 'essai-a/conseils/photo-bbbbbbbbbbbb.webp' from public.conseils where slug = 'choisir-sa-valise'),
  'le brouillon du conseil part avec lui ; le conseil en ligne reste');

select tests.connecte('lecture_a');
select is(tests.indice(format('select public.gestion_retirer_conseil(%L, %L)', tests.id('A'), (tests.le_conseil()).id)), 'role', 'la lecture ne retire pas un conseil');
reset role; select tests.connecte('proprio_a');
select is(tests.indice(format('select public.gestion_retirer_conseil(%L, %L)', tests.id('A'), gen_random_uuid())), 'conseil', 'un conseil inconnu : introuvable');
select is(public.gestion_retirer_conseil(tests.id('A'), (tests.le_conseil()).id) -> 'orphelins', '["essai-a/conseils/photo-bbbbbbbbbbbb.webp"]'::jsonb,
  'retiré : aussitôt, sa couverture rendue');
reset role;
select is((select count(*)::int from public.conseils where boutique_id = tests.id('A')), 0, 'il n''est plus en base');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'conseil.retirer'), 1, 'le retrait est au journal');

-- ---------------------------------------------------------------------
-- L'adresse /conseils est à la vitrine ; une boutique suspendue ne sert rien
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_brouillon_page(%L, '{"slug": "conseils", "contenu": {"titre_fr": "Conseils", "corps_fr": "", "genre": "texte", "publie": true, "dans_pied": true}}') $$, tests.id('A'))),
  'slug', 'une page ne prend plus l''adresse /conseils');
reset role;
insert into public.conseils (boutique_id, slug, titre_fr, publie) values (tests.id('C'), 'suspendu', 'Un conseil suspendu', true);
select tests.anonyme();
select ok(public.conseil_publique(tests.id('C'), 'suspendu') is null and public.conseils_publics(tests.id('C')) = '[]'::jsonb,
  'une boutique suspendue ne sert ni ne liste ses conseils');

select * from finish();
rollback;
