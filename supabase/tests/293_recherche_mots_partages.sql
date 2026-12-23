-- =====================================================================
-- 293 · « Pull vert », « robe noire », « robbe noire » : les mots cherchés se
--       partagent entre l'article et une version (…_recherche_mots_partages)
-- =====================================================================
begin;
\ir outils.psql

select plan(26);

-- Le motif d'un mot
select ok('pull noir' ~ public.motif_de_mot('noire'), 'le féminin cherché trouve le masculin');
select ok('blanc casse' ~ public.motif_de_mot('blanches'), '« blanches » trouve Blanc');
select ok('manteau long' ~ public.motif_de_mot('longue'), '« longue » trouve long');
select ok('robe longue' ~ public.motif_de_mot('robbe'), 'une lettre doublée passe');
select ok('ballerine vernie' ~ public.motif_de_mot('balerine'), 'une lettre oubliée aussi');
select ok('perceuse' ~ public.motif_de_mot('perc'), 'un début de mot suffit');
select ok('noisette' !~ public.motif_de_mot('noire'), '« noire » ne trouve pas noisette');
select ok('chemin de table' !~ public.motif_de_mot('cheminee'), 'un mot plus long que le nom ne le trouve pas');
select ok('taille 39' !~ public.motif_de_mot('38') and 'disque 230 mm' !~ public.motif_de_mot('23') and '1.5 mm' !~ public.motif_de_mot('5'), 'un nombre reste entier');
select ok('taille xl' !~ public.motif_de_mot('l') and 'taille l' ~ public.motif_de_mot('l'), 'une lettre seule est une taille entière');

insert into public.categories (id, boutique_id, slug, nom_fr) values
  (tests.nouvel_id('r_mailles'), tests.id('A'), 'mailles-293', 'Mailles'), (tests.nouvel_id('r_souliers'), tests.id('A'), 'souliers-293', 'Souliers');
insert into public.attributs (boutique_id, cle, label_fr, type) values (tests.id('A'), 'matiere293', 'Matière', 'texte');
insert into public.produits (id, boutique_id, slug, nom_fr, marque, publie, categorie_id, caracteristiques) values
  (tests.nouvel_id('p_col'), tests.id('A'), 'colv-293', 'Pull en laine col V', null, true, tests.id('r_mailles'), '{}'),
  (tests.nouvel_id('p_rond'), tests.id('A'), 'colrond-293', 'Pull col rond', null, true, tests.id('r_mailles'), '{"matiere293": "Coton"}'),
  (tests.nouvel_id('p_robe'), tests.id('A'), 'robe-293', 'Robe longue satinée', 'Lisière', true, tests.id('r_mailles'), '{}'),
  (tests.nouvel_id('p_derby'), tests.id('A'), 'derby-293', 'Derby cuir', null, true, tests.id('r_souliers'), '{}');
insert into public.produit_options (boutique_id, produit_id, cle, label_fr)
  select tests.id('A'), p, o.cle, o.label from unnest(array[tests.id('p_col'), tests.id('p_rond'), tests.id('p_robe'), tests.id('p_derby')]) p
   cross join (values ('taille', 'Taille'), ('couleur', 'Couleur')) o(cle, label);
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, options, actif) values
  (tests.id('A'), tests.id('p_col'), 'V-1', 89000, '{"taille": "M", "couleur": "Vert olive"}', true),
  (tests.id('A'), tests.id('p_col'), 'V-2', 89000, '{"taille": "L", "couleur": "Écru"}', true),
  (tests.id('A'), tests.id('p_rond'), 'R-1', 69000, '{"taille": "M", "couleur": "Bleu marine"}', true),
  (tests.id('A'), tests.id('p_rond'), 'R-2', 69000, '{"taille": "M", "couleur": "Vert d''eau"}', false),
  (tests.id('A'), tests.id('p_robe'), 'O-1', 149000, '{"taille": "S", "couleur": "Noir"}', true),
  (tests.id('A'), tests.id('p_derby'), 'D-1', 150000, '{"taille": "38", "couleur": "Noir"}', true);

create function tests.cherche(p_q text) returns text language sql as $$
  select string_agg(replace(p ->> 'slug', '-293', ''), ' ' order by p ->> 'slug')
    from jsonb_array_elements(public.liste_produits(tests.id('A'), jsonb_build_object('q', p_q), 'pertinence', 1, 50) -> 'produits') p
   where p ->> 'slug' like '%-293'
$$;
grant execute on all functions in schema tests to anon, authenticated;
select tests.anonyme();
select is(tests.cherche('pull vert'), 'colv', '« pull vert » : le col V en Vert olive, pas le col rond dont la version verte est éteinte');
select is(tests.cherche('pull vert M'), 'colv', 'la couleur et la taille d''une même version');
select is(tests.cherche('pull vert L'), null, 'le L n''existe qu''en écru : rien');
select is(tests.cherche('souliers d''homme noirs'), null, '« d''homme » compte pour homme, que rien ne porte');
select is(tests.cherche('robe noire'), 'robe', '« robe noire » : la boutique écrit Noir');
select is(tests.cherche('robbe noire'), 'robe', 'une lettre de trop n''empêche rien');
select is(tests.cherche('robbe'), 'robe', 'un seul mot, la même lettre de trop');
select is(tests.cherche('robe satinee lisiere noire'), 'robe', 'la marque compte aussi, et les accents ne comptent pas');
select is(tests.cherche('mailles en coton bleu'), 'colrond', 'une caractéristique compte ; « en » ne dit rien');
select is(tests.cherche('souliers noirs 38'), 'derby', 'le rayon, la couleur au pluriel et la pointure');
select is(tests.cherche('souliers noirs 39'), null, 'une pointure voisine ne passe pas');
select is(tests.cherche('souliers rouges'), null, 'une couleur qui n''existe pas : rien');
select is(tests.cherche('jupe noire'), null, 'la couleur seule ne ramène pas tout ce qui est noir');
select is(tests.cherche('derbi cuir'), 'derby', 'une faute au milieu d''un mot juste');

reset role;
select ok(has_function_privilege('anon', 'public.motif_de_mot(text)', 'execute'), 'la vitrine lit la recherche sans compte');
select ok((select not prosecdef from pg_proc where oid = 'public.liste_produits(uuid,jsonb,text,integer,integer)'::regprocedure), 'la recherche reste celle du visiteur, sans droit de plus');

select * from finish();
rollback;
