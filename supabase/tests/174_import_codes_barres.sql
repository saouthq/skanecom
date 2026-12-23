-- =====================================================================
-- 174 · L'import de catalogue lit les codes-barres
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

reset role; select tests.service();
select set_config('tests.boutique', public.console_creer_boutique(tests.id('admin_plateforme'), 'essai-import-codes', 'Essai import codes', 'essai-import-codes.test')::text, true);

create function pg_temp.b() returns uuid language sql as $$ select current_setting('tests.boutique')::uuid $$;
create function pg_temp.l(p_ligne integer, p_produit text, p_ref text, p_code text, p_options jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object('ligne', p_ligne, 'produit', p_produit,
           'produit_slug', lower(regexp_replace(p_produit, '[^A-Za-z0-9]+', '-', 'g')),
           'reference', p_ref, 'code_barres', p_code, 'prix_millimes', 189000, 'prix_barre_millimes', null, 'stock', 3, 'rayon', '[]'::jsonb,
           'marque', null, 'description', null, 'poids_grammes', null, 'publie', null, 'options', p_options, 'erreurs', '[]'::jsonb)
$$;
create function pg_temp.axes() returns jsonb language sql as $$ select '[{"cle": "taille", "label": "Taille", "position": 0}]'::jsonb $$;
create function pg_temp.rapport(p_id uuid) returns jsonb language sql as $$ select public.console_import(tests.id('admin_plateforme'), p_id) -> 'rapport' $$;
-- Le moteur d'aujourd'hui (134220) : déposer, puis vérifier ; les options d'un import d'avant (en vitrine, la
-- fiche reprise du fichier).
create function pg_temp.prepare(p_fichier text, p_axes jsonb, p_lignes jsonb) returns uuid language plpgsql as $$
declare
  v_id uuid := public.console_import_deposer(tests.id('admin_plateforme'), pg_temp.b(), p_fichier, '[["Référence"]]', 0);
begin
  perform public.console_import_verifier(tests.id('admin_plateforme'), v_id, 0, '[]', p_axes, p_lignes, '{"etat": "vitrine", "fiches": "remplacer"}');
  return v_id;
end;
$$;
create function pg_temp.dit(p_id uuid, p_ligne integer, p_ou text, p_motif text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(pg_temp.rapport(p_id) -> p_ou) e, jsonb_array_elements_text(e -> 'motifs') m
                 where (e ->> 'ligne')::integer = p_ligne and m like p_motif)
$$;

-- ---------------------------------------------------------------------
-- Un premier fichier : deux tailles, chacune son code ; une troisième sans code
-- ---------------------------------------------------------------------
select set_config('tests.i1', pg_temp.prepare('codes.xlsx', pg_temp.axes(),
  jsonb_build_array(
    pg_temp.l(2, 'Valise rigide', 'VR-55', '6191234500016', '{"taille": "Cabine"}'),
    pg_temp.l(3, 'Valise rigide', 'VR-65', '6191234500023', '{"taille": "Moyenne"}'),
    pg_temp.l(4, 'Valise rigide', 'VR-75', null,            '{"taille": "Grande"}')
  ))::text, true);
select is((pg_temp.rapport(current_setting('tests.i1')::uuid) ->> 'refusees')::integer, 0, 'des codes lisibles et distincts : aucune erreur');
select is((pg_temp.rapport(current_setting('tests.i1')::uuid) ->> 'codes_barres')::integer, 2, 'le rapport compte les articles qui reçoivent un code');
select lives_ok($$ select public.console_import_appliquer(tests.id('admin_plateforme'), current_setting('tests.i1')::uuid, '{}') $$, 'l''import s''applique');
select is((select jsonb_object_agg(v.sku, v.code_barres) from public.variantes v where v.boutique_id = pg_temp.b()),
  '{"VR-55": "6191234500016", "VR-65": "6191234500023", "VR-75": null}'::jsonb,
  'chaque variante porte le code de sa ligne ; sans code au fichier, rien');
select is((select v.sku from public.variantes v where v.boutique_id = pg_temp.b() and v.code_barres = '6191234500023'), 'VR-65',
  'un code lu retrouve sa déclinaison (douchette, caméra)');

-- ---------------------------------------------------------------------
-- Un deuxième fichier : les erreurs, chacune à sa ligne
-- ---------------------------------------------------------------------
select set_config('tests.i2', pg_temp.prepare('erreurs.xlsx', pg_temp.axes(),
  jsonb_build_array(
    pg_temp.l(2, 'Sac de voyage', 'SAC-1', '6191234500016', '{"taille": "S"}'),
    pg_temp.l(3, 'Sac de voyage', 'SAC-2', '6191234500030', '{"taille": "M"}'),
    pg_temp.l(4, 'Sac de voyage', 'SAC-3', '6191234500030', '{"taille": "L"}'),
    pg_temp.l(5, 'Sac de voyage', 'SAC-4', 'ab',            '{"taille": "XL"}')
  ))::text, true);
select ok(pg_temp.dit(current_setting('tests.i2')::uuid, 2, 'alertes', 'Le code-barres « 6191234500016 » est déjà celui de la référence « VR-55 »%'),
  'un code déjà pris par une autre référence de la boutique est laissé de côté, la référence nommée');
select ok(pg_temp.dit(current_setting('tests.i2')::uuid, 4, 'alertes', 'Code-barres « 6191234500030 » sur 2 lignes : laissé de côté%')
          and pg_temp.dit(current_setting('tests.i2')::uuid, 5, 'alertes', 'Code-barres illisible : « ab »%'),
  'un code en double dans le fichier et un code illisible sont signalés, avec leur ligne');

-- ---------------------------------------------------------------------
-- Réimporter : un nouveau code remplace l'ancien, une cellule vide ne retire rien
-- ---------------------------------------------------------------------
select set_config('tests.i3', pg_temp.prepare('suite.xlsx', pg_temp.axes(),
  jsonb_build_array(
    pg_temp.l(2, 'Valise rigide', 'VR-55', '6191234500016', '{"taille": "Cabine"}'),
    pg_temp.l(3, 'Valise rigide', 'VR-65', null,            '{"taille": "Moyenne"}'),
    pg_temp.l(4, 'Valise rigide', 'VR-75', '6191234500047', '{"taille": "Grande"}')
  ))::text, true);
select is((pg_temp.rapport(current_setting('tests.i3')::uuid) ->> 'refusees')::integer, 0,
  'reprendre son propre code n''est pas une erreur');
select public.console_import_appliquer(tests.id('admin_plateforme'), current_setting('tests.i3')::uuid, '{}');
select is((select jsonb_object_agg(v.sku, v.code_barres) from public.variantes v where v.boutique_id = pg_temp.b()),
  '{"VR-55": "6191234500016", "VR-65": "6191234500023", "VR-75": "6191234500047"}'::jsonb,
  'la cellule vide garde le code en place, la nouvelle le pose');

select * from finish();
rollback;
