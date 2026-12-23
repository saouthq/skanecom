-- =====================================================================
-- 290 · Un cahier recopié s'importe sans référence, le même fichier ne double rien ;
--       un libraire range ses auteurs ; une mise à jour montre les anciennes valeurs
-- =====================================================================
begin;
\ir outils.psql

select plan(42);

create function pg_temp.l(p_ligne integer, p_nom text, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('ligne', p_ligne, 'reference', '', 'produit', p_nom,
           'produit_slug', trim(both '-' from lower(regexp_replace(public.sans_accents(p_nom), '[^A-Za-z0-9]+', '-', 'g')))) || p_extra
$$;
create function pg_temp.verifie(p_lignes jsonb, p_options jsonb default '{}', p_axes jsonb default '[]') returns uuid language plpgsql as $$
declare v_id uuid;
begin
  v_id := public.gestion_import_deposer(tests.id('A'), 'cahier.csv', '[["Article"]]', 0);
  perform public.gestion_import_verifier(tests.id('A'), v_id, 0, '[]', p_axes, p_lignes, p_options);
  perform set_config('tests.imp', v_id::text, true);
  return v_id;
end $$;
create function pg_temp.imp() returns uuid language sql as $$ select current_setting('tests.imp')::uuid $$;
create function pg_temp.r() returns jsonb language sql as $$ select public.gestion_import(tests.id('A'), pg_temp.imp()) -> 'rapport' $$;
create function pg_temp.applique(p_options jsonb default '{}') returns jsonb language sql as $$ select public.gestion_import_appliquer(tests.id('A'), pg_temp.imp(), p_options) $$;
create function pg_temp.dit(p_ligne integer, p_ou text, p_motif text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(pg_temp.r() -> p_ou) e, jsonb_array_elements_text(e -> 'motifs') m where (e ->> 'ligne')::integer = p_ligne and m like p_motif)
$$;
create function pg_temp.valeurs(p_ref text) returns jsonb language sql as $$
  select e -> 'valeurs' from jsonb_array_elements(pg_temp.r() #> '{changements,lignes}') e where e ->> 'reference' = p_ref
$$;
grant execute on all functions in schema pg_temp to authenticated;
create function tests.refs(p_nom text) returns text language sql stable security definer set search_path = '' as $$
  select string_agg(v.sku, ' ' order by v.sku) from public.variantes v join public.produits p on p.id = v.produit_id where v.boutique_id = tests.id('A') and p.nom_fr = p_nom $$;
create function tests.var(p_sku text) returns public.variantes language sql stable security definer set search_path = '' as $$
  select v from public.variantes v where v.boutique_id = tests.id('A') and v.sku = p_sku $$;
create function tests.combien() returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.variantes v where v.boutique_id = tests.id('A') $$;

select tests.connecte('proprio_a');

-- ---------------------------------------------------------------------
-- Le cahier de Nadia : ni référence, ni code-barres
-- ---------------------------------------------------------------------
create function pg_temp.cahier(p_prix integer default 35000) returns jsonb language sql as $$
  select jsonb_build_array(
    pg_temp.l(2, 'Foulard soie motifs', jsonb_build_object('reference_proposee', 'FOULARD-SOIE-MOTIFS-ROU', 'options', '{"couleur": "Rouge"}'::jsonb, 'prix_millimes', p_prix, 'stock', 4)),
    pg_temp.l(3, 'Foulard soie motifs', jsonb_build_object('reference_proposee', 'FOULARD-SOIE-MOTIFS-BLE', 'options', '{"couleur": "Bleu"}'::jsonb, 'prix_millimes', p_prix, 'stock', 3)),
    pg_temp.l(4, 'Foulard  soie motifs', jsonb_build_object('reference_proposee', 'FOULARD-SOIE-MOTIFS-BLE', 'options', '{"couleur": "bleu"}'::jsonb, 'prix_millimes', 36000)),
    pg_temp.l(5, 'Ceinture cuir', '{"reference_proposee": "CEINTURE-CUIR-80", "options": {"taille": "80"}, "prix_millimes": 42000, "stock": 2}'),
    pg_temp.l(6, 'Ceinture cuir', '{"reference_proposee": "CEINTURE-CUIR-80", "options": {"taille": "80 cm"}, "prix_millimes": 42000, "stock": 2}'),
    pg_temp.l(7, 'Bonnet laine', '{"reference_proposee": "BONNET-LAINE"}'));
$$;
grant execute on function pg_temp.cahier(integer) to authenticated;
create temp table avant as select tests.combien() as n;
grant select on avant to authenticated;
select pg_temp.verifie(pg_temp.cahier(), '{}', '[{"cle": "taille", "label": "Taille", "position": 0}, {"cle": "couleur", "label": "Couleur", "position": 1}]');
select is(pg_temp.r() ->> 'bonnes', '4', 'le cahier passe sans référence');
select is(pg_temp.r() ->> 'references_donnees', '4', 'quatre références données, et on le dit');
select ok(pg_temp.dit(4, 'refus', 'Le même article que la ligne 3 : %'), 'le même article deux fois, à la casse et aux espaces près : la première ligne compte');
select ok(pg_temp.dit(7, 'refus', 'Prix de vente manquant'), 'sans prix, un nouvel article reste refusé');
select is(pg_temp.applique() ->> 'produits_nouveaux', '2', 'deux articles');
select is(tests.refs('Foulard soie motifs'), 'FOULARD-SOIE-MOTIFS-BLE FOULARD-SOIE-MOTIFS-ROU', 'les références proposées sont gardées');
select is(tests.refs('Ceinture cuir'), 'CEINTURE-CUIR-80 CEINTURE-CUIR-80-2', 'la même référence deux fois : la seconde reçoit un numéro');
select is((select count(*)::integer from (select tests.combien() - n as neuves from avant) x where neuves = 4), 1, 'quatre versions de plus');

-- Le même fichier, redéposé
select pg_temp.verifie(pg_temp.cahier());
select is(pg_temp.r() ->> 'variantes_nouvelles', '0', 'redéposé : rien de nouveau');
select is(pg_temp.r() #>> '{changements,total}', '0', 'et rien ne change');
select is(pg_temp.r() #>> '{changements,pareils}', '4', 'quatre articles déjà à jour');
select pg_temp.applique();
select is((select tests.combien() - n from avant), 4::bigint, 'appliqué : toujours quatre versions, aucun doublon');

-- Corrigé : le prix change, la couleur s'écrit autrement
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'FOULARD SOIE MOTIFS', '{"reference_proposee": "FOULARD-SOIE-MOTIFS-ROU", "options": {"couleur": "ROUGE"}, "prix_millimes": 39000}'),
  pg_temp.l(3, 'Foulard soie motifs', '{"reference_proposee": "FOULARD-SOIE-MOTIFS", "prix_millimes": 39000}'),
  pg_temp.l(4, 'Foulard soie motifs', '{"reference_proposee": "FOULARD-SOIE-MOTIFS-VER", "options": {"couleur": "Vert"}, "prix_millimes": 39000}')));
select is(pg_temp.valeurs('FOULARD-SOIE-MOTIFS-ROU'), '{"prix": [35000, 39000]}'::jsonb, 'l''ancien prix et le nouveau ; « ROUGE » n''est pas un changement');
select ok(pg_temp.dit(3, 'refus', 'Au catalogue, cet article existe en plusieurs versions (« couleur »)%'), 'sans sa couleur, on demande laquelle');
select pg_temp.applique();
select is((tests.var('FOULARD-SOIE-MOTIFS-ROU')).options, '{"couleur": "Rouge"}'::jsonb, 'la couleur garde l''écriture du catalogue');
select is((tests.var('FOULARD-SOIE-MOTIFS-VER')).produit_id, (tests.var('FOULARD-SOIE-MOTIFS-ROU')).produit_id, 'une couleur de plus rejoint son article');

-- Deux articles du même nom au catalogue : on demande lequel
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'Vis inox', '{"reference": "VIS-1", "prix_millimes": 1000}'), pg_temp.l(3, 'Vis inox', '{"reference": "VIS-2", "prix_millimes": 2000}')));
select pg_temp.applique();
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'Vis inox', '{"reference_proposee": "VIS-INOX", "prix_millimes": 3000}')));
select ok(pg_temp.dit(2, 'refus', 'Le catalogue a 2 articles de ce nom (références « VIS-1 », « VIS-2 »)%'), 'deux articles de ce nom : la référence est demandée');

-- ---------------------------------------------------------------------
-- La liste d'un libraire
-- ---------------------------------------------------------------------
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'Contes du soir', '{"reference_proposee": "9789973190097", "code_barres": "9789973190097", "prix_millimes": 16000, "caracteristiques": {"auteur": "Collectif"}}'),
  pg_temp.l(3, 'Contes du soir', '{"reference_proposee": "9789973190103", "code_barres": "9789973190103", "prix_millimes": 16000, "caracteristiques": {"auteur": "R. Belhaj"}}'),
  pg_temp.l(4, 'Contes du soir', '{"reference_proposee": "9789973190103", "code_barres": "9789973190103", "prix_millimes": 17000}')),
  '{"caracteristiques": [{"cle": "auteur", "label": "Auteur", "unite": null, "type": "texte"}, {"cle": "tome", "label": "Tome", "type": "nombre"}]}');
select is(pg_temp.r() -> 'caracteristiques_nouvelles', '["Auteur"]'::jsonb, 'l''auteur sera une nouvelle caractéristique ; une que rien ne renseigne, non');
select is(pg_temp.r() #>> '{caracteristiques,0,label}', 'Auteur', 'et l''aperçu la montre');
select ok(pg_temp.dit(4, 'refus', 'Le même code-barres que la ligne 3%'), 'le même ISBN deux fois : la première ligne compte');
select ok(pg_temp.dit(3, 'alertes', 'Même nom que la ligne 2 : deux articles séparés%'), 'deux livres du même titre, deux ISBN : deux articles');
select pg_temp.applique();
select is(tests.refs('Contes du soir'), '9789973190097 9789973190103', 'l''ISBN sert de référence');
select is((tests.var('9789973190097')).code_barres, '9789973190097', 'et de code-barres');
select is((select count(*)::integer from public.attributs a where a.boutique_id = tests.id('A') and a.cle in ('auteur', 'tome')), 1, 'la caractéristique est créée, elle seule');
select set_config('tests.livres', pg_temp.imp()::text, true);

-- Redéposé avec un autre titre : l'ISBN fait foi ; un article créé avec l'ISBN pour seule référence le retrouve aussi
reset role;
update public.variantes set code_barres = null where boutique_id = tests.id('A') and sku = '9789973190103';
select tests.connecte('proprio_a');
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'Contes du soir, édition reliée', '{"reference_proposee": "9789973190097", "code_barres": "9789973190097", "prix_millimes": 21000}'),
  pg_temp.l(3, 'Contes', '{"reference_proposee": "9789973190103", "code_barres": "9789973190103", "prix_millimes": 16000}')));
select is(pg_temp.r() ->> 'variantes_nouvelles', '0', 'par l''ISBN, rien de nouveau');
select is(pg_temp.valeurs('9789973190097'), '{"prix": [16000, 21000]}'::jsonb, 'son prix monte');

-- L'annulation retire la caractéristique créée, si plus rien ne s'en sert
select is(public.gestion_import_annuler(tests.id('A'), current_setting('tests.livres')::uuid) ->> 'articles_retires', '1', 'l''import des livres s''annule, sauf le code-barres effacé depuis');
select is((select count(*)::integer from public.attributs a where a.boutique_id = tests.id('A') and a.cle = 'auteur'), 1, 'un livre gardé a encore son auteur : la caractéristique reste');

-- ---------------------------------------------------------------------
-- Une mise à jour : l'ancien et le nouveau
-- ---------------------------------------------------------------------
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'Disjoncteur', '{"reference": "ART1", "prix_millimes": 412750, "prix_barre_millimes": 450000, "prix_achat_millimes": 300000, "stock": 2, "poids_grammes": 200}'),
  pg_temp.l(3, 'Interrupteur', '{"reference": "ART2", "prix_millimes": 10000, "stock": 5}'),
  pg_temp.l(4, 'Prise', '{"reference": "ART3", "prix_millimes": 10000}')));
select is(pg_temp.r() #>> '{changements,total}', '0', 'que du nouveau : rien ne change');
select pg_temp.applique();
create function pg_temp.maj(p_ref text, p_extra jsonb, p_ligne integer) returns jsonb language sql as $$ select pg_temp.l(p_ligne, '', p_extra) || jsonb_build_object('reference', p_ref) $$;
grant execute on function pg_temp.maj(text, jsonb, integer) to authenticated;
select pg_temp.verifie(jsonb_build_array(
  pg_temp.maj('ART1', '{"prix_millimes": 460000, "prix_achat_millimes": 310000, "stock": 0, "poids_grammes": 250, "tva": 7}', 2),
  pg_temp.maj('ART2', '{"prix_millimes": 1000, "stock": 5}', 3),
  pg_temp.maj('ART3', '{"prix_millimes": 20000, "options": {"couleur": "Blanc"}}', 4)), '{}', '[{"cle": "couleur", "label": "Couleur", "position": 0}]');
select is(pg_temp.valeurs('ART1'), '{"prix": [412750, 460000], "barre": [450000, null], "achat": [300000, 310000], "tva": [null, 7], "stock": [2, 0], "poids": [200, 250]}'::jsonb,
  'chaque valeur qui change, avant et après ; le prix barré rejoint tombe');
select is(pg_temp.valeurs('ART2'), '{"prix": [10000, 1000]}'::jsonb, 'un stock pareil ne se dit pas');
select is(pg_temp.valeurs('ART3'), '{"prix": [10000, 20000], "versions": [{}, {"couleur": "Blanc"}]}'::jsonb, 'une version qui se précise se dit');
select is(pg_temp.r() #> '{changements,par,prix}', '{"montent": 2, "baissent": 1, "neufs": 0, "tombent": 0}'::jsonb, 'deux prix montent, un baisse');
select is(pg_temp.r() #>> '{changements,forts}', '2', 'deux du simple au double, ou de moitié');
select is(pg_temp.r() #>> '{changements,lignes,0,reference}', 'ART2', 'le plus fort écart d''abord');
select ok(pg_temp.dit(3, 'alertes', 'Prix de vente : 10,000 aujourd''hui, 1,000 dans le fichier.%'), 'et il se signale');
select ok(not pg_temp.dit(2, 'alertes', 'Prix de vente : %'), 'une hausse ordinaire, non');
select ok(not (pg_temp.applique() ? 'changements'), 'le bilan ne garde pas la liste deux fois');
select is((select jsonb_agg(e -> 'valeurs' -> 'prix' order by e ->> 'reference') from jsonb_array_elements(public.gestion_import_annuler(tests.id('A'), pg_temp.imp(), true) -> 'remis_lignes') e),
  '[[460000, 412750], [1000, 10000], [20000, 10000]]'::jsonb, 'l''annulation dit quels prix reviennent');
select is((select e #> '{valeurs,stock}' from jsonb_array_elements(public.gestion_import_annuler(tests.id('A'), pg_temp.imp(), true) -> 'remis_lignes') e where e ->> 'reference' = 'ART1'),
  '[0, 2]'::jsonb, 'et quel stock');
select is((public.gestion_import_annuler(tests.id('A'), pg_temp.imp()) ->> 'remis'), '3', 'puis elle le fait');
select is((tests.var('ART1')).prix_millimes, 412750::bigint, 'le prix d''avant');

select * from finish();
rollback;
