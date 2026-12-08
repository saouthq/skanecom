-- =====================================================================
-- 239 · La rédaction en lot (…_redaction_claude) : les données d'une fiche
--       telles que le modèle les reçoit, les fiches à compléter, les
--       propositions gardées le temps de la relecture, la décision.
-- =====================================================================
begin;
\ir outils.psql

select plan(31);

-- Une fiche riche : marque, description, fiche technique (un nombre, un texte), deux déclinaisons en vente.
reset role;
insert into public.attributs (boutique_id, cle, label_fr, type, unite, position) values
  (tests.id('A'), 'poids', 'Poids', 'nombre', 'kg', 1),
  (tests.id('A'), 'matiere', 'Matière', 'texte', null, 2),
  (tests.id('A'), 'volume', 'Volume', 'nombre', 'L', 3);
update public.produits set marque = 'Delsey', description_fr = '  Coque rigide, fermeture à code.  ',
       caracteristiques = '{"poids": "3.2", "matiere": "Polycarbonate"}'
 where id = tests.id('produit_a');
insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, actif, position) values
  (tests.id('A'), tests.id('produit_a'), 'VAL-55-BLEU', '{"couleur": "Bleu nuit"}', 209000, 2, true, 5);
-- Une deuxième et une troisième fiche en vente, sans rien.
insert into public.produits (id, boutique_id, slug, nom_fr, publie, position) values
  (tests.nouvel_id('produit_a2'), tests.id('A'), 'sac-a-dos', 'Sac à dos', true, 2),
  (tests.nouvel_id('produit_a3'), tests.id('A'), 'trousse', 'Trousse', true, 3);
insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.id('A'), tests.id('produit_a2'), 'SAC-1', '{}', 79000, 4, true),
  (tests.id('A'), tests.id('produit_a3'), 'TRO-1', '{}', 0, 4, true);

-- ---------------------------------------------------------------------
-- Les données d'une fiche
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
create temp table f as select public.gestion_redaction_fiches(tests.id('A'), array[tests.id('produit_a')]) -> 0 as j;
select is((select j ->> 'nom' from f), 'Valise cabine', 'le nom');
select is((select j ->> 'marque' from f), 'Delsey', 'la marque');
select is((select j ->> 'rayon' from f), 'Valises', 'le rayon (son chemin)');
select is((select j ->> 'description' from f), 'Coque rigide, fermeture à code.', 'la description, sans ses espaces autour');
select is((select j -> 'caracteristiques' from f),
  '[{"libelle": "Poids", "valeur": "3,2", "unite": "kg"}, {"libelle": "Matière", "valeur": "Polycarbonate", "unite": null}]'::jsonb,
  'la fiche technique remplie, un nombre à la française, avec son unité ; une caractéristique non remplie (Volume) n''y est pas');
select is((select j -> 'declinaisons' from f), '[{"axe": "Couleur", "valeurs": ["Noir", "Bleu nuit"]}]'::jsonb,
  'les déclinaisons en vente seulement (« Or », hors vente, n''y est pas), dans l''ordre de la fiche');
select is((select j -> 'prix' from f), '{"min": 189000, "max": 209000}'::jsonb, 'les prix des déclinaisons en vente');
select is(public.gestion_redaction_fiches(tests.id('A'), array[tests.id('produit_a3')]) #> '{0,prix}', 'null'::jsonb,
  'sans prix (zéro) : pas de prix');
select is(public.gestion_redaction_fiches(tests.id('A'), array[tests.id('produit_a2'), tests.id('produit_a')]) #>> '{0,nom}', 'Sac à dos',
  'l''ordre demandé est gardé');
select is(public.gestion_redaction_fiches(tests.id('A'), array[tests.id('produit_b')]), '[]'::jsonb,
  'la fiche d''une autre boutique : rien');
select throws_like(format($$ select public.gestion_redaction_fiches(%L, (select array_agg(gen_random_uuid()) from generate_series(1, 26))) $$, tests.id('A')),
  'Vingt-cinq fiches à la fois au plus', 'vingt-cinq fiches au plus');
select tests.connecte('lecture_a');
select throws_ok(format($$ select public.gestion_redaction_fiches(%L, array[%L]::uuid[]) $$, tests.id('A'), tests.id('produit_a')), '42501', null,
  'un lecteur ne les demande pas (il ne propose rien)');

-- ---------------------------------------------------------------------
-- Les fiches à compléter
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_redaction_candidats(tests.id('A'), 20),
  jsonb_build_object('total', 3, 'ids', jsonb_build_array(tests.id('produit_a'), tests.id('produit_a2'), tests.id('produit_a3'))),
  'les fiches en vente sans description pour Google, dans l''ordre du catalogue (le brouillon n''y est pas)');
select is(public.gestion_redaction_candidats(tests.id('A'), 1) -> 'ids', jsonb_build_array(tests.id('produit_a')),
  'la limite est tenue, le total reste celui de la boutique');
reset role;
update public.produits set meta_description_fr = repeat('Un sac à dos de voyage. ', 4) where id = tests.id('produit_a2');
select tests.connecte('proprio_a');
select is((public.gestion_redaction_candidats(tests.id('A')) ->> 'total')::int, 2, 'une fiche qui a sa description pour Google n''y est plus');

-- ---------------------------------------------------------------------
-- Garder les propositions du lot
-- ---------------------------------------------------------------------
select throws_like(format($$ select public.gestion_redaction_proposer(%L, '[]') $$, tests.id('A')),
  'La rédaction n''est pas ouverte pour votre boutique', 'module coupé : rien n''est gardé');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'redaction');
select tests.connecte('proprio_a');
select is(public.gestion_redaction_proposer(tests.id('A'), jsonb_build_array(
  jsonb_build_object('produit_id', tests.id('produit_a'), 'titre', 'Valise cabine Delsey  | Essai A',
                     'description', 'Valise cabine Delsey en polycarbonate, 3,2 kg.', 'conseil', 'Ajoutez les dimensions.'),
  jsonb_build_object('produit_id', tests.id('produit_a3'), 'titre', 'Trousse | Essai A', 'description', 'Une trousse.'))), 2,
  'deux propositions gardées');
select is(public.gestion_redaction_candidats(tests.id('A')) -> 'ids', '[]'::jsonb, 'une fiche qui attend sa relecture n''est pas reproposée');
select is((public.gestion_redaction_etat(tests.id('A')) ->> 'a_relire')::int, 2, 'l''état dit les propositions à relire');
select is(public.gestion_redaction_proposer(tests.id('A'), jsonb_build_array(
  jsonb_build_object('produit_id', tests.id('produit_a3'), 'titre', 'Trousse de voyage | Essai A', 'description', 'Une trousse de voyage.'))), 1,
  'une nouvelle proposition pour la même fiche…');
select is((select jsonb_agg(x ->> 'titre' order by x ->> 'titre') from jsonb_array_elements(public.gestion_redaction_propositions(tests.id('A'))) x),
  '["Trousse de voyage | Essai A", "Valise cabine Delsey | Essai A"]'::jsonb,
  '… remplace l''ancienne (une seule en attente par fiche) ; les espaces doublés sont réduits');
select is(public.gestion_redaction_propositions(tests.id('A')) #>> '{0,nom}', 'Valise cabine', 'la plus ancienne d''abord, avec le nom de la fiche');
select throws_like(format($$ select public.gestion_redaction_proposer(%L, jsonb_build_array(jsonb_build_object('produit_id', %L, 'titre', repeat('x', 71), 'description', 'd'))) $$, tests.id('A'), tests.id('produit_a')),
  'Proposition hors limites%', 'un titre de plus de 70 caractères est refusé');
select throws_like(format($$ select public.gestion_redaction_proposer(%L, jsonb_build_array(jsonb_build_object('produit_id', %L, 'titre', 't', 'description', '  '))) $$, tests.id('A'), tests.id('produit_a')),
  'Proposition hors limites%', 'une description vide aussi');
select throws_like(format($$ select public.gestion_redaction_proposer(%L, jsonb_build_array(jsonb_build_object('produit_id', %L, 'titre', 't', 'description', 'd'))) $$, tests.id('A'), tests.id('produit_b')),
  'Produit introuvable', 'la fiche d''une autre boutique est refusée');

-- ---------------------------------------------------------------------
-- La décision
-- ---------------------------------------------------------------------
create temp table p as select (x ->> 'id')::bigint as id, x ->> 'titre' as titre from jsonb_array_elements(public.gestion_redaction_propositions(tests.id('A'))) x;
select is(public.gestion_redaction_decider(tests.id('A'), (select id from p where titre like 'Valise%'), 'retouchee'), tests.id('produit_a'),
  'retouchée : la décision est notée, la fiche est rendue');
select throws_like(format($$ select public.gestion_redaction_decider(%L, %s, 'acceptee') $$, tests.id('A'), (select id from p where titre like 'Valise%')),
  'Proposition introuvable, ou déjà décidée', 'une proposition ne se décide qu''une fois');
select throws_like(format($$ select public.gestion_redaction_decider(%L, %s, 'publiee') $$, tests.id('A'), (select id from p where titre like 'Trousse%')),
  'Décision inconnue : publiee', 'une décision inconnue est refusée');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_redaction_decider(%L, %s, 'ecartee') $$, tests.id('A'), (select id from p where titre like 'Trousse%')), '42501', null,
  'une autre boutique ne décide rien');
select tests.connecte('proprio_a');
select is(jsonb_array_length(public.gestion_redaction_propositions(tests.id('A'))), 1, 'il reste une proposition à relire');
-- Sept jours sans relecture : elle n'est plus proposée, et part au prochain lot.
reset role;
update private.redaction_propositions set cree_le = now() - interval '8 days' where decision is null;
select tests.connecte('proprio_a');
select is(public.gestion_redaction_propositions(tests.id('A')), '[]'::jsonb, 'au-delà de sept jours, une proposition n''est plus à relire');

select * from finish();
rollback;
