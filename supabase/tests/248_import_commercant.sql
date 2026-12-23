-- =====================================================================
-- 248 · Le commerçant importe son fichier : les bonnes lignes passent, les autres se
--       corrigent, et l'import s'annule tant que rien n'a bougé
-- =====================================================================
begin;
\ir outils.psql

select plan(66);

insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'stock.lieux', 'true'), (tests.id('A'), 'catalogue.tva_defaut', '"19"');
insert into public.lieux_stock (id, boutique_id, nom, position, sert_les_commandes, recoit_les_arrivages) values
  (tests.nouvel_id('sfax'), tests.id('A'), 'Magasin Sfax', 0, true, true),
  (tests.nouvel_id('gabes'), tests.id('A'), 'Magasin Gabès', 1, false, false);
insert into public.stock_lieux (boutique_id, lieu_id, variante_id, quantite)
select v.boutique_id, tests.id('sfax'), v.id, v.stock from public.variantes v where v.boutique_id = tests.id('A') and v.stock > 0;

-- Une ligne de caisse : la référence, et ce que porte p_extra.
create function pg_temp.l(p_ligne integer, p_ref text, p_nom text default '', p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('ligne', p_ligne, 'reference', p_ref, 'produit', p_nom,
           'produit_slug', trim(both '-' from lower(regexp_replace(public.sans_accents(p_nom), '[^A-Za-z0-9]+', '-', 'g')))) || p_extra
$$;
create function pg_temp.verifie(p_lignes jsonb, p_options jsonb default '{}', p_axes jsonb default '[]', p_tableau jsonb default '[["Référence"]]') returns uuid language plpgsql as $$
declare v_id uuid;
begin
  v_id := public.gestion_import_deposer(tests.id('A'), 'export-caisse.csv', p_tableau, 0);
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
grant execute on all functions in schema pg_temp to authenticated;
create function tests.var(p_sku text) returns public.variantes language sql stable security definer set search_path = '' as $$
  select v from public.variantes v where v.boutique_id = tests.id('A') and v.sku = p_sku $$;
create function tests.prod(p_sku text) returns public.produits language sql stable security definer set search_path = '' as $$
  select p from public.produits p join public.variantes v on v.produit_id = p.id where v.boutique_id = tests.id('A') and v.sku = p_sku $$;
create function tests.ici(p_sku text, p_lieu text) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select s.quantite from public.stock_lieux s where s.variante_id = (tests.var(p_sku)).id and s.lieu_id = tests.id(p_lieu)), 0) $$;
create function tests.cout(p_sku text) returns bigint language sql stable security definer set search_path = '' as $$
  select c.prix_achat_millimes from public.couts_variantes c where c.variante_id = (tests.var(p_sku)).id $$;

-- ---------------------------------------------------------------------
-- Les portes
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_import_deposer(tests.id('A'), 'x.csv', '[["a"]]', 0) $$, '42501', null, 'la préparation n''importe pas');
select throws_ok($$ select public.gestion_imports(tests.id('A')) $$, '42501', null, 'ni ne lit les imports (des prix d''achat y passent)');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_import_deposer(tests.id('A'), 'x.csv', '[["a"]]', 0) $$, '42501', null, 'ni le patron d''une autre boutique');
reset role; select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_import_deposer(tests.id('A'), 'vide.csv', '[]', 0) $$, '23514', null, 'un fichier vide se refuse');
select throws_ok($$ select public.gestion_import_deposer(tests.id('A'), 'gros.csv', (select jsonb_agg('["a"]'::jsonb) from generate_series(1, 5031)), 0) $$,
  '23514', 'Plus de 5 000 lignes : découpez le fichier en plusieurs', 'au-delà de cinq mille lignes, c''est dit');

-- ---------------------------------------------------------------------
-- Le fichier de la caisse, avec ses défauts
-- ---------------------------------------------------------------------
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'ART1007', 'Vis bois 4x40', '{"prix_millimes": 45000, "prix_achat_millimes": 33281, "stock": 60, "code_barres": "6191234100712", "tva": 19, "rayon": [{"slug": "visserie", "nom": "Visserie"}]}'),
  pg_temp.l(3, 'ART1021', 'Vis placo', '{"prix_millimes": 3500, "prix_achat_millimes": 3200, "stock": 60, "code_barres": "6194000", "rayon": [{"slug": "visserie", "nom": "Visserie"}]}'),
  pg_temp.l(4, 'ART1035', 'Boulon M8x40', '{"prix_millimes": 12500, "stock": 5}'),
  pg_temp.l(5, 'ART1077', 'Disjoncteur 16A', '{"prix_millimes": 412750, "prix_achat_millimes": 307926, "stock": 2, "code_barres": "6194000", "tva": 7}'),
  pg_temp.l(6, 'ART1084', 'Disjoncteur 32A', '{"prix_achat_millimes": 5820, "stock": 60}'),
  pg_temp.l(7, 'ART1035', 'Boulon M8x40', '{"prix_millimes": 12500, "stock": 5}'),
  pg_temp.l(8, 'ART1245', 'Robinet d''arrêt 1/2', '{"prix_millimes": 1289000, "prix_achat_millimes": 8169, "stock": 25}'),
  pg_temp.l(9, '', 'Article divers', '{"prix_millimes": 5000, "erreurs": ["Référence manquante"]}'),
  pg_temp.l(10, 'ART9999', '', '{"prix_millimes": 5000}'),
  pg_temp.l(11, 'ART1400', 'Gaine 25 mm', '{"prix_ht_millimes": 10000, "stock": 3, "alertes": ["Stock négatif"]}')
), '{}', '[]', '[["CODE ART","DESIGNATION"],["ART1007","Vis bois"],["","","","5,000"]]');
select is((public.gestion_import(tests.id('A'), pg_temp.imp()) ->> 'statut'), 'pret', 'vérifié : prêt à importer');
select is((pg_temp.r() ->> 'bonnes')::int, 6, 'six lignes bonnes');
select is((pg_temp.r() ->> 'refusees')::int, 4, 'quatre refusées');
select ok(pg_temp.dit(6, 'refus', 'Prix de vente manquant'), 'sans prix de vente, un nouvel article ne se vend pas');
select ok(pg_temp.dit(7, 'refus', 'La même ligne que la 4, répétée%'), 'la ligne en double est nommée');
select ok(pg_temp.dit(9, 'refus', 'Référence manquante') and pg_temp.dit(10, 'refus', 'Référence inconnue au catalogue%'), 'sans référence, ou une référence inconnue sans nom');
select ok(pg_temp.dit(3, 'alertes', 'Code-barres « 6194000 » sur 2 lignes%') and pg_temp.dit(5, 'alertes', 'Code-barres « 6194000 » sur 2 lignes%'),
  'un code-barres tronqué partagé par deux articles est laissé de côté, pour les deux');
select ok(pg_temp.dit(3, 'alertes', 'Vendu 3,500 TTC (2,941 HT), sous son prix d''achat (3,200 HT)'), 'vendu sous son prix d''achat hors taxe : à regarder');
select ok(pg_temp.dit(8, 'alertes', '%fait 133 fois le prix d''achat%'), 'une virgule oubliée se voit');
select ok(pg_temp.dit(11, 'alertes', 'Stock négatif'), 'ce que l''application a vu en lisant la ligne est repris');
select is(pg_temp.r() -> 'rayons_nouveaux', '["Visserie"]'::jsonb, 'le rayon à créer est annoncé');
select is((tests.var('ART1007')).id, null, 'vérifier n''écrit rien au catalogue');
select is(public.gestion_import_refus(tests.id('A'), pg_temp.imp()) -> 'lignes' -> 2 -> 'cellules' ->> 3, null, 'les lignes refusées se rendent telles quelles');

-- Importer : en brouillon par défaut, dans le lieu choisi.
select is((pg_temp.applique(jsonb_build_object('lieu', tests.id('gabes'), 'suivre_achats', true)) ->> 'bonnes')::int, 6, 'les six bonnes lignes passent, malgré les quatre autres');
select is((select count(*)::int from public.produits p where p.boutique_id = tests.id('A') and not p.publie and p.slug in ('vis-bois-4x40', 'gaine-25-mm')), 2, 'en brouillon tant qu''on n''a pas dit « en vitrine »');
select is(tests.ici('ART1007', 'gabes') || '/' || tests.ici('ART1007', 'sfax'), '60/0', 'le stock est rangé dans le lieu choisi');
select is((tests.var('ART1400')).prix_millimes, 11900::bigint, 'un prix hors taxe devient le TTC affiché, au taux de la boutique');
select is((tests.prod('ART1077')).tva::int, 7, 'le taux de l''article est le sien');
select is(tests.cout('ART1077'), 307926::bigint, 'le prix d''achat est à sa place, jamais une déclinaison');
select is((tests.var('ART1077')).options, '{}'::jsonb, 'aucune déclinaison inventée');
select is(((public.gestion_achats_etat(tests.id('A'))) ->> 'actif')::boolean, true, 'le suivi des achats s''allume, puisque c''est demandé');
select is((pg_temp.applique() ->> 'deja')::boolean, true, 'envoyé deux fois, l''import ne passe qu''une fois');
reset role;
select is((select count(*)::int from public.stock_mouvements m join public.variantes v on v.id = m.variante_id where v.boutique_id = tests.id('A') and v.sku = 'ART1007'), 1, 'un seul mouvement de stock');
select is((select m.commentaire from public.stock_mouvements m join public.variantes v on v.id = m.variante_id where v.boutique_id = tests.id('A') and v.sku = 'ART1007'), 'Import export-caisse.csv', 'au nom du fichier');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'catalogue.importer'), 1, 'et une ligne au journal');
select tests.connecte('proprio_a');

-- ---------------------------------------------------------------------
-- Un fichier qui ne porte qu'une colonne met à jour ce qui existe
-- ---------------------------------------------------------------------
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'art1007', '', '{"poids_grammes": 1200}'), pg_temp.l(3, 'ART1021', '', '{"poids_grammes": 800}'), pg_temp.l(4, 'INCONNU', '', '{"poids_grammes": 5}')));
select is((pg_temp.r() ->> 'variantes_modifiees')::int || '/' || (pg_temp.r() ->> 'refusees')::int, '2/1', 'référence et poids seuls : deux articles visés (la casse ne compte pas), une référence inconnue refusée');
select is((pg_temp.applique() ->> 'changees')::int, 2, 'deux changés');
select is((tests.var('ART1007')).poids_grammes || '/' || (tests.var('ART1007')).prix_millimes, '1200/45000', 'le poids est posé, le prix ne bouge pas');

-- La fiche écrite par la boutique ne redevient pas celle de la caisse.
reset role;
update public.produits set nom_fr = 'Vis à bois tête fraisée 4 × 40', description_fr = 'Acier zingué.' where id = (tests.prod('ART1007')).id;
select tests.connecte('proprio_a');
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'ART1007', 'Vis bois 4x40', '{"prix_millimes": 46000, "marque": "Index", "description": "VIS"}')));
select is(pg_temp.r() ->> 'a_regarder', '0', 'un nom retouché n''est pas une alerte');
select pg_temp.applique();
select is((tests.prod('ART1007')).nom_fr || ' ' || (tests.prod('ART1007')).description_fr || ' ' || (tests.prod('ART1007')).marque, 'Vis à bois tête fraisée 4 × 40 Acier zingué. Index',
  'le nom et la description restent, la marque vide se complète');
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'ART1007', 'Vis bois 4x40')), '{"fiches": "remplacer"}');
select pg_temp.applique();
select is((tests.prod('ART1007')).nom_fr, 'Vis bois 4x40', 'sauf si l''on demande de reprendre la fiche du fichier');

-- Le stock compté dans un lieu : l'autre ne bouge pas, les pièces promises ne se revendent pas.
reset role;
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut)
values (tests.nouvel_id('cmd'), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue', 'Tunis', 'tunis', 'recue');
select set_config('skanecom.lieu', tests.id('gabes')::text, true);
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
values (tests.id('A'), tests.id('cmd'), (tests.var('ART1035')).id, 'Boulon', 12500, 2, 25000);
select set_config('skanecom.lieu', '', true);
select tests.connecte('proprio_a');
select is(tests.ici('ART1035', 'gabes'), 3, '(cinq boulons à Gabès, deux vendus en ligne)');
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'ART1035', '', '{"stock": 5}'), pg_temp.l(3, 'ART1007', '', '{"stock": 8}')));
select pg_temp.applique(jsonb_build_object('lieu', tests.id('gabes')));
select is(tests.ici('ART1035', 'gabes'), 3, 'la caisse compte encore les deux pièces promises : elles ne se revendent pas');
select is(tests.ici('ART1007', 'gabes'), 8, 'l''autre article prend le stock du fichier');
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'ART1007', '', jsonb_build_object('stock_lieux', jsonb_build_object(tests.id('sfax')::text, 4, tests.id('gabes')::text, 6)))));
select pg_temp.applique();
select is(tests.ici('ART1007', 'sfax') || '/' || tests.ici('ART1007', 'gabes') || '/' || tests.stock((tests.var('ART1007')).id), '4/6/10', 'une colonne par lieu : chacun le sien');

-- Un rayon inconnu ne se crée pas si on ne veut pas ; en vitrine si on le dit ; des déclinaisons choisies.
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'GANT-9', 'Gants', '{"prix_millimes": 7900, "options": {"taille": "9"}, "rayon": [{"slug": "securite", "nom": "Sécurité"}]}'),
  pg_temp.l(3, 'GANT-10', 'Gants', '{"prix_millimes": 7900, "options": {"taille": "10"}, "rayon": [{"slug": "securite", "nom": "Sécurité"}]}'),
  pg_temp.l(4, 'GANT-11', 'Gants', '{"prix_millimes": 7900}')), '{}', '[{"cle": "taille", "label": "Taille", "position": 0}]');
select ok(pg_temp.dit(4, 'refus', 'Les variantes d''un même produit renseignent les mêmes colonnes%'), 'une taille oubliée est refusée');
select pg_temp.applique('{"etat": "vitrine", "rayons": "ignorer"}');
select is((tests.prod('GANT-9')).publie::text || ' ' || coalesce((tests.prod('GANT-9')).categorie_id::text, 'sans rayon'), 'true sans rayon', 'en vitrine, et sans créer le rayon');
select is((tests.var('GANT-9')).produit_id, (tests.var('GANT-10')).produit_id, 'deux tailles, un seul produit');
select throws_ok($$ select pg_temp.applique(jsonb_build_object('lieu', gen_random_uuid())) from (select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'GANT-9', '', '{"stock": 1}')))) x $$,
  'P0002', null, 'un lieu qui n''est pas à la boutique est refusé');
select throws_ok($$ select pg_temp.applique() from (select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'NOUVEAU', '', '{"stock": 1}')))) x $$,
  '23514', null, 'rien de bon dans le fichier : rien ne s''importe, et c''est dit');

-- Une colonne par magasin, comptée par la caisse : les pièces promises n'y sont pas à revendre non plus.
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'ART1035', '', jsonb_build_object('stock_lieux', jsonb_build_object(tests.id('gabes')::text, 5)))));
select pg_temp.applique();
select is(tests.ici('ART1035', 'gabes'), 3, 'compté par lieu, une pièce promise reste promise');
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'ART1035', '', jsonb_build_object('stock_a_vendre', true, 'stock_lieux', jsonb_build_object(tests.id('gabes')::text, 5)))));
select pg_temp.applique();
select is(tests.ici('ART1035', 'gabes'), 5, 'un export dit ce qui reste à vendre : pris tel quel');

-- Deux références sous le même nom, rien qui les distingue : deux articles, et on le dit.
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'VB-1', 'Vis à bois 3x16', '{"prix_millimes": 19700}'), pg_temp.l(3, 'VB-2', 'Vis à bois 3x16', '{"prix_millimes": 21500}'),
  pg_temp.l(4, 'VB 2', 'Vis à bois 3x16', '{"prix_millimes": 22500}'), pg_temp.l(5, 'BOU-2', 'Boulon M8x40', '{"prix_millimes": 9000}'),
  pg_temp.l(6, 'VB-9', 'Vis seule', '{"prix_millimes": 1000, "prix_achat_millimes": 2000}')));
select is((pg_temp.r() ->> 'refusees')::int || '/' || (pg_temp.r() ->> 'produits_nouveaux'), '0/5', 'le même nom ne refuse rien : cinq articles');
select ok(pg_temp.dit(3, 'alertes', 'Même nom que la ligne 2 : deux articles séparés%') and pg_temp.dit(5, 'alertes', 'Même nom que la référence « ART1035 » du catalogue%'), 'et c''est à regarder');
select is(pg_temp.r() -> 'alertes' -> 0 ->> 'ligne', '5', 'les signalements les plus rares viennent d''abord');
select pg_temp.applique();
select is((select count(distinct (tests.prod(r)).slug)::int from unnest('{VB-1,VB-2,VB 2,BOU-2,ART1035}'::text[]) r), 5, 'chacun sa fiche, chacun son adresse');
select pg_temp.verifie(jsonb_build_array(pg_temp.l(2, 'VB-2', 'Vis à bois 3x16', '{"prix_millimes": 23000}')));
select is((pg_temp.r() ->> 'variantes_modifiees') || '/' || (pg_temp.r() ->> 'a_regarder'), '1/0', 'le même fichier redonné met à jour le bon');

-- ---------------------------------------------------------------------
-- Annuler, tant que rien n'a bougé
-- ---------------------------------------------------------------------
select pg_temp.verifie(jsonb_build_array(
  pg_temp.l(2, 'NEUF-1', 'Pinceau plat', '{"prix_millimes": 5000, "stock": 10, "rayon": [{"slug": "peinture", "nom": "Peinture"}]}'),
  pg_temp.l(3, 'NEUF-2', 'Rouleau', '{"prix_millimes": 7900, "stock": 4, "rayon": [{"slug": "peinture", "nom": "Peinture"}]}'),
  pg_temp.l(4, 'ART1007', '', '{"prix_millimes": 50000, "prix_achat_millimes": 40000, "stock": 20}'),
  pg_temp.l(5, 'ART1021', '', '{"prix_millimes": 4000, "poids_grammes": 900}')));
select pg_temp.applique(jsonb_build_object('lieu', tests.id('gabes')));
select set_config('tests.a_annuler', current_setting('tests.imp'), true);
select is((tests.var('ART1007')).prix_millimes || '/' || tests.ici('ART1007', 'gabes'), '50000/20', '(appliqué)');
-- Depuis : un prix changé à la main, un article neuf dont le stock a bougé.
select public.gestion_enregistrer_variante(tests.id('A'), (tests.var('ART1021')).id, 4500, null, 2, true);
select public.gestion_mouvement_stock_lieu(tests.id('A'), (tests.var('NEUF-2')).id, tests.id('gabes'), 'casse', 1);
select is((public.gestion_import_annuler(tests.id('A'), pg_temp.imp(), true) ->> 'gardes_total')::int, 2, 'l''annulation dit d''abord ce qui ne partira pas');
select is((tests.var('NEUF-1')).sku, 'NEUF-1', '… sans rien défaire');
select set_config('tests.bilan', public.gestion_import_annuler(tests.id('A'), pg_temp.imp())::text, true);
select is((tests.var('NEUF-1')).sku, null, 'l''article créé, resté tel quel, repart');
select is((tests.var('NEUF-2')).sku, 'NEUF-2', 'celui dont le stock a bougé reste');
select ok(exists (select 1 from jsonb_array_elements(current_setting('tests.bilan')::jsonb -> 'gardes') g where g ->> 'reference' = 'NEUF-2' and g ->> 'motif' = 'son stock a bougé depuis')
          and exists (select 1 from jsonb_array_elements(current_setting('tests.bilan')::jsonb -> 'gardes') g where g ->> 'reference' = 'ART1021' and g ->> 'motif' = 'changé depuis : prix'), 'et la réponse dit lesquels, et pourquoi');
select is((tests.var('ART1007')).prix_millimes || '/' || tests.cout('ART1007') || '/' || tests.ici('ART1007', 'gabes') || '/' || tests.ici('ART1007', 'sfax'), '46000/33281/6/4', 'le prix, le prix d''achat et le stock d''avant sont revenus, au bon endroit');
select is((tests.var('ART1021')).prix_millimes || '/' || (tests.var('ART1021')).poids_grammes, '4500/800', 'le prix changé à la main reste, le poids de l''import repart');
select throws_ok($$ select public.gestion_import_annuler(tests.id('A'), pg_temp.imp()) $$, '23514', 'Cet import est déjà annulé', 'une seule fois');
reset role;
select is((select count(*)::int from public.categories where boutique_id = tests.id('A') and slug = 'peinture'), 1, 'le rayon encore habité reste');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'catalogue.import_annule'), 1, 'l''annulation est au journal (l''essai, non)');
select is_empty($$ select v.sku from public.variantes v where v.boutique_id = tests.id('A') and v.stock <> coalesce((select sum(s.quantite) from public.stock_lieux s where s.variante_id = v.id), 0) $$,
  'le stock est toujours la somme des lieux');
select is_empty($$ select v.sku from public.variantes v join plateforme.import_traces t on t.objet_id = v.id
                    where v.boutique_id = tests.id('A') and v.sku like 'NEUF%' and v.stock <> coalesce((select sum(m.delta) from public.stock_mouvements m where m.variante_id = v.id), 0) $$,
  'et celle de son journal');
select tests.connecte('proprio_a');
select is((select i ->> 'statut' from jsonb_array_elements(public.gestion_imports(tests.id('A'))) i where i ->> 'id' = current_setting('tests.a_annuler')), 'annule', 'la liste des imports le dit');
reset role;

select * from finish();
rollback;
