-- =====================================================================
-- 249 · Le catalogue complet en tableur (relu par l'import sans rien changer), la saisie
--       en série, et le prix pro de toute une liste
-- =====================================================================
begin;
\ir outils.psql

select plan(39);

insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'stock.lieux', 'true'), (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'achats.suivi', 'true');
insert into public.lieux_stock (id, boutique_id, nom, position, sert_les_commandes, recoit_les_arrivages) values
  (tests.nouvel_id('sfax'), tests.id('A'), 'Magasin Sfax', 0, true, true),
  (tests.nouvel_id('gabes'), tests.id('A'), 'Magasin Gabès', 1, false, false);
insert into public.stock_lieux (boutique_id, lieu_id, variante_id, quantite)
select v.boutique_id, tests.id('sfax'), v.id, v.stock from public.variantes v where v.boutique_id = tests.id('A') and v.stock > 0;
insert into public.categories (id, boutique_id, slug, nom_fr) values (tests.nouvel_id('outillage'), tests.id('A'), 'outillage-249', 'Outillage 249');
insert into public.categories (id, boutique_id, slug, nom_fr, parent_id) values (tests.nouvel_id('perceuses'), tests.id('A'), 'perceuses-249', 'Perceuses 249', tests.id('outillage'));
insert into public.produits (id, boutique_id, slug, nom_fr, description_fr, marque, publie, categorie_id, tva) values
  (tests.nouvel_id('perceuse'), tests.id('A'), 'perceuse-249', 'Perceuse 249', 'Mandrin 13 mm', 'Bosch', true, tests.id('perceuses'), 7),
  (tests.nouvel_id('gants'), tests.id('A'), 'gants-249', 'Gants 249', null, null, true, tests.id('outillage'), null);
insert into public.produit_options (boutique_id, produit_id, cle, label_fr) values (tests.id('A'), tests.id('gants'), 'taille', 'Taille');
select set_config('skanecom.lieu', tests.id('sfax')::text, true);
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, prix_barre_millimes, stock, options, code_barres, poids_grammes) values
  (tests.id('A'), tests.id('perceuse'), 'P249', 189000, 220000, 5, '{}', '6191234500016', 2600),
  (tests.id('A'), tests.id('gants'), 'G249-9', 7900, null, 12, '{"taille": "9"}', null, null),
  (tests.id('A'), tests.id('gants'), 'G249-10', 7900, null, 0, '{"taille": "10"}', null, null);
select set_config('skanecom.lieu', '', true);
create function tests.v249(p_sku text) returns public.variantes language sql stable security definer set search_path = '' as $$
  select v from public.variantes v where v.boutique_id = tests.id('A') and v.sku = p_sku $$;
create function tests.pro249(p_sku text) returns bigint language sql stable security definer set search_path = '' as $$
  select pp.prix_millimes from public.prix_pro pp where pp.variante_id = (tests.v249(p_sku)).id $$;
create function tests.achat249(p_sku text) returns bigint language sql stable security definer set search_path = '' as $$
  select c.prix_achat_millimes from public.couts_variantes c where c.variante_id = (tests.v249(p_sku)).id $$;
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), (tests.v249('P249')).id, 175000);
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), (tests.v249('P249')).id, 128500);

-- Une ligne de la grille : l'avant lu à l'écran, et ce qui change.
create function pg_temp.g(p_sku text, p_avant jsonb, p_change jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', (tests.v249(p_sku)).id, 'avant', p_avant) || p_change $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------
-- L'export
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_export_catalogue(tests.id('A')) $$, '42501', null, 'la préparation n''emporte pas le catalogue (les prix d''achat y sont)');
select throws_ok($$ select public.gestion_grille(tests.id('A')) $$, '42501', null, 'ni n''ouvre la grille');
select throws_ok($$ select public.gestion_enregistrer_grille(tests.id('A'), '[{}]') $$, '42501', null, 'ni n''y enregistre');
select throws_ok($$ select public.gestion_prix_pro_en_serie(tests.id('A'), null, null, null, 8, 'aucun') $$, '42501', null, 'ni ne pose les prix pro');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_export_catalogue(tests.id('A')) $$, '42501', null, 'ni le patron d''une autre boutique');
reset role; select tests.connecte('proprio_a');
select set_config('tests.export', public.gestion_export_catalogue(tests.id('A'))::text, true);
create function pg_temp.e(p_sku text) returns jsonb language sql as $$
  select x from jsonb_array_elements(current_setting('tests.export')::jsonb -> 'lignes') x where x ->> 'reference' = p_sku $$;
select is(pg_temp.e('P249') - 'photos' - 'lieux' - 'options' - 'caracteristiques' - 'alerte_sous',
  '{"reference": "P249", "produit": "Perceuse 249", "rayon": "Outillage 249 > Perceuses 249", "marque": "Bosch", "en_vitrine": true, "en_vente": true, "prix": 189000, "prix_barre": 220000,
    "prix_pro": 175000, "prix_achat": 128500, "tva": 7, "stock": 5, "code_barres": "6191234500016", "poids_grammes": 2600, "description": "Mandrin 13 mm", "adresse": "perceuse-249"}'::jsonb,
  'tout y est : rayon complet, code-barres, prix pro, prix d''achat, TVA, poids, description');
select is(pg_temp.e('P249') -> 'lieux' ->> tests.id('sfax')::text, '5', 'et le stock de chaque lieu');
select is(current_setting('tests.export')::jsonb -> 'lieux' -> 1 ->> 'nom', 'Magasin Gabès', 'les lieux, dans leur ordre');
select ok(exists (select 1 from jsonb_array_elements(current_setting('tests.export')::jsonb -> 'axes') a where a ->> 'cle' = 'taille'), 'les déclinaisons ont leur nom');
select is(jsonb_array_length(current_setting('tests.export')::jsonb -> 'lignes'), (select count(*)::int from public.variantes where boutique_id = tests.id('A')), 'une ligne par référence');
reset role;
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'export.catalogue'), 1, 'l''export est au journal');

-- Le journal du stock dit le lieu.
select tests.connecte('proprio_a');
select public.gestion_mouvement_stock_lieu(tests.id('A'), (tests.v249('G249-9')).id, tests.id('sfax'), 'casse', 1);
select is((select x ->> 'mouvement' || '/' || (x ->> 'lieu') from jsonb_array_elements(public.gestion_export(tests.id('A'), 'stock')) x where x ->> 'reference' = 'G249-9' and x ->> 'motif' = 'casse'),
  '-1/Magasin Sfax', 'le journal du stock, exporté, dit de quel lieu sort la pièce');
select public.gestion_mouvement_stock_lieu(tests.id('A'), (tests.v249('G249-9')).id, tests.id('sfax'), 'reception', 1);
reset role;

-- Redonné tel quel à l'import, il ne change rien.
select tests.connecte('proprio_a');
create function pg_temp.reimporte(p_change jsonb default '{}') returns jsonb language plpgsql as $$
declare v_id uuid; v_lignes jsonb;
begin
  select jsonb_agg(jsonb_build_object('ligne', n + 1, 'reference', x ->> 'reference', 'produit', x ->> 'produit', 'produit_slug', x ->> 'adresse', 'adresse', x ->> 'adresse',
           'prix_millimes', x -> 'prix', 'prix_barre_millimes', x -> 'prix_barre', 'prix_pro_millimes', x -> 'prix_pro', 'prix_achat_millimes', x -> 'prix_achat', 'tva', x -> 'tva',
           'stock_a_vendre', true, 'stock_lieux', x -> 'lieux', 'seuil', x -> 'alerte_sous', 'poids_grammes', x -> 'poids_grammes', 'publie', x -> 'en_vitrine', 'en_vente', x -> 'en_vente',
           'code_barres', x -> 'code_barres', 'marque', x -> 'marque', 'description', x -> 'description', 'options', x -> 'options')
         || case when x ->> 'reference' = 'P249' then p_change else '{}'::jsonb end) into v_lignes
    from jsonb_array_elements(current_setting('tests.export')::jsonb -> 'lignes') with ordinality e(x, n);
  v_id := public.gestion_import_deposer(tests.id('A'), 'catalogue.csv', '[["Référence"]]', 0);
  perform public.gestion_import_verifier(tests.id('A'), v_id, 0, '[]', '[{"cle":"taille","label":"Taille","position":0}]', v_lignes, '{}');
  return public.gestion_import_appliquer(tests.id('A'), v_id, '{}');
end $$;
select set_config('tests.bilan', pg_temp.reimporte()::text, true);
select is((current_setting('tests.bilan')::jsonb ->> 'refusees') || '/' || (current_setting('tests.bilan')::jsonb ->> 'changees') || '/' || (current_setting('tests.bilan')::jsonb ->> 'stocks_ajustes')
          || '/' || (current_setting('tests.bilan')::jsonb ->> 'variantes_nouvelles'), '0/0/0/0', 'exporté puis redonné : aucun refus, aucun changement');
select is(pg_temp.reimporte('{"prix_millimes": 199000}') ->> 'changees', '1', 'une cellule corrigée ne change qu''elle');

-- ---------------------------------------------------------------------
-- La grille
-- ---------------------------------------------------------------------
select is(public.gestion_grille(tests.id('A'), '249') -> 'manques', '{"tous": 3, "pro": 2, "achat": 2, "poids": 2, "tva": 2}'::jsonb, 'elle dit combien d''articles n''ont pas de prix pro, d''achat, de poids, de TVA');
select is((public.gestion_grille(tests.id('A'), '249', null, null, 'pro') ->> 'total')::int, 2, 'et ne montre qu''eux si on veut');
select is((public.gestion_grille(tests.id('A'), null, 'outillage-249') ->> 'total')::int, 3, 'un rayon compte ses sous-rayons');
select is((public.gestion_grille(tests.id('A'), null, null, 'BOSCH') -> 'lignes' -> 0) - 'id' - 'produit_id',
  '{"produit": "Perceuse 249", "publie": true, "declinaison": null, "sku": "P249", "prix": 199000, "barre": 220000, "pro": 175000, "achat": 128500, "poids": 2600, "tva": 7, "actif": true}'::jsonb, 'chaque ligne porte ses valeurs');
select throws_ok($$ select public.gestion_grille(tests.id('A'), null, null, null, 'photo') $$, '23514', null, 'un choix inconnu est refusé');

select is(public.gestion_enregistrer_grille(tests.id('A'), jsonb_build_array(
    pg_temp.g('G249-9', '{"prix": 7900, "pro": null, "achat": null, "poids": null, "tva": null}', '{"prix": 8500, "pro": 7900, "achat": 4570, "poids": 80, "tva": 19}'),
    pg_temp.g('G249-10', '{"pro": null}', '{"pro": 7000}'))) ->> 'changes', '2', 'deux lignes saisies à la file, un envoi');
select is((tests.v249('G249-9')).prix_millimes || '/' || tests.pro249('G249-9') || '/' || tests.achat249('G249-9') || '/' || (tests.v249('G249-9')).poids_grammes, '8500/7900/4570/80', 'prix, prix pro, prix d''achat, poids');
reset role;
select is((select p.tva::int from public.produits p where p.id = tests.id('gants')), 19, 'et la TVA de l''article');
select is((select p.prix_min_millimes from public.produits p where p.id = tests.id('gants')), 7900::bigint, 'le prix « à partir de » suit');
select ok((select j.apres::text not like '%4570%' and j.apres::text like '%8500%' from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'catalogue.saisie_serie'),
  'au journal, avec l''avant et l''après, sans les prix d''achat');
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_enregistrer_grille(tests.id('A'), jsonb_build_array(pg_temp.g('P249', '{"prix": 199000}', '{"prix": 170000}'), pg_temp.g('G249-9', '{"pro": 7900}', '{"pro": 7800}'))) $$,
  '23514', '« P249 » : le prix pro (175,000) doit être sous le prix de vente (170,000)', 'un prix pro au-dessus du prix public : refusé, et dit');
select is(tests.pro249('G249-9'), 7900::bigint, 'et rien n''est enregistré à moitié');
select throws_ok($$ select public.gestion_enregistrer_grille(tests.id('A'), jsonb_build_array(pg_temp.g('P249', '{"prix": 189000}', '{"prix": 210000}'))) $$,
  '23514', '« P249 » : changé par quelqu''un d''autre entre-temps, rechargez la page', 'le prix changé par un autre ne se fait pas écraser');
select is(public.gestion_enregistrer_grille(tests.id('A'), jsonb_build_array(pg_temp.g('P249', '{"prix": 199000}', '{"prix": 230000}'))) ->> 'barres_tombes', '1', 'un prix qui rejoint le prix barré le fait tomber');
select is((tests.v249('P249')).prix_barre_millimes, null, '(il n''est plus là)');
select is(public.gestion_enregistrer_grille(tests.id('A'), jsonb_build_array(pg_temp.g('G249-9', '{"pro": 7900, "achat": 4570, "poids": 80}', '{"pro": null, "achat": null, "poids": null}'))) ->> 'changes', '1', 'une case vidée');
select ok(tests.pro249('G249-9') is null and tests.achat249('G249-9') is null and (tests.v249('G249-9')).poids_grammes is null, 'retire la valeur');
select throws_ok($$ select public.gestion_enregistrer_grille(tests.id('A'), jsonb_build_array(pg_temp.g('G249-9', '{}', '{"tva": 7}'), pg_temp.g('G249-10', '{}', '{"tva": 13}'))) $$,
  '23514', 'La TVA est la même pour toutes les déclinaisons d''un article', 'une seule TVA par article');
select throws_ok($$ select public.gestion_enregistrer_grille(tests.id('A'), '[]') $$, '23514', 'Rien n''a changé', 'rien de saisi : c''est dit');

-- ---------------------------------------------------------------------
-- Le prix pro de toute une liste
-- ---------------------------------------------------------------------
select is((public.gestion_prix_pro_en_serie(tests.id('A'), null, 'outillage-249', null, 8, 'aucun') - 'lignes' - 'serie_id'),
  '{"declinaisons": 1, "produits": 1, "laisses": 0, "sous_achat": 0, "sans_pro": 1, "applique": false}'::jsonb, 'l''aperçu : le seul article sans prix pro');
select is(tests.pro249('G249-9'), null, '… et rien ne change');
select set_config('tests.serie', public.gestion_prix_pro_en_serie(tests.id('A'), null, 'outillage-249', null, 10, 'aucun', false, true) ->> 'serie_id', true);
select is(tests.pro249('P249') || '/' || tests.pro249('G249-9') || '/' || tests.pro249('G249-10'), '207000/7650/7110', 'dix pour cent sous le prix public, pour tout le rayon');
select throws_ok($$ select public.gestion_prix_pro_en_serie(tests.id('A'), null, null, null, 95, 'aucun') $$, '23514', null, 'une remise de 95 % est refusée');
select public.gestion_enregistrer_prix_pro(tests.id('A'), (tests.v249('G249-10')).id, 7200);
select is(public.gestion_annuler_prix_serie(tests.id('A'), current_setting('tests.serie')::uuid), '{"rendus": 0, "pro_rendus": 2, "laisses": 1}'::jsonb, 'annulé dans la journée ; celui retouché depuis reste');
select is(tests.pro249('P249') || '/' || coalesce(tests.pro249('G249-9')::text, 'aucun') || '/' || tests.pro249('G249-10'), '175000/aucun/7200', 'l''ancien prix pro revient, et celui qui n''en avait pas n''en a plus');

select * from finish();
rollback;
