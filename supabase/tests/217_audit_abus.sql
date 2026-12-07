-- =====================================================================
-- 217 · Audit de sécurité du 07/12 : les abus de la vitrine et du regard
--       (…_audit_abus) — le passage d'une commande, la limite par
--       visiteur, les plafonds de quantité, la lettre, le jeton de regard
-- =====================================================================
begin;
\ir outils.psql

select plan(58);

-- ---------------------------------------------------------------------
-- Outils du fichier
-- ---------------------------------------------------------------------
create function tests.panier(p_variante uuid, p_quantite integer) returns jsonb
language sql as $$ select jsonb_build_array(jsonb_build_object('variante_id', p_variante, 'quantite', p_quantite)) $$;

create function tests.contact(p_telephone text) returns jsonb
language sql as $$ select jsonb_build_object('nom', 'Amel Ben Salah', 'telephone', p_telephone, 'accepte_conditions', true) $$;

create function tests.adresse() returns jsonb
language sql as $$ select jsonb_build_object('ligne1', '12 rue de Marseille', 'ville', 'Tunis', 'gouvernorat', 'tunis') $$;

-- Le total que la vitrine a affiché (le devis de la base).
create function tests.total(p_lignes jsonb) returns bigint
language sql as $$ select (public.devis_commande(tests.id('A'), p_lignes, 'tunis') ->> 'total_millimes')::bigint $$;

-- Une commande dans A, comme la route la passe (le passage remis par le serveur).
create function tests.passer(p_cle text, p_lignes jsonb, p_telephone text, p_passage text) returns jsonb
language sql as $$
  select public.passer_commande(tests.id('A'), p_cle, p_lignes, tests.contact(p_telephone), tests.adresse(),
                                tests.total(p_lignes), null, null, p_passage)
$$;

-- L'indice (HINT) d'un refus, ou NULL si la requête passe (ses effets sont toujours annulés).
create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end;
$$;

-- L'appel par l'API : PostgREST pose request.headers (vide : un appel du serveur de base, les tests).
create function tests.api(p_oui boolean) returns void
language sql as $$ select set_config('request.headers', case when p_oui then '{"x-forwarded-for": "198.51.100.7"}' else '' end, true) $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- A prend les invités, sans limite de commandes en attente par numéro (on compte ici autre chose).
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'compte.obligatoire', 'false'),
  (tests.id('A'), 'commande.max_en_attente', '0');
-- Des vis au détail (par 20 au moins, comme la quincaillerie de démonstration), et des forets.
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('vis'), tests.id('A'), tests.id('cat_a'), 'vis-bois', 'Vis à bois', true),
  (tests.nouvel_id('forets'), tests.id('A'), tests.id('cat_a'), 'forets', 'Forets métal', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, quantite_min) values
  (tests.nouvel_id('v_vis'), tests.id('A'), tests.id('vis'), 'VBF-4X40', '{}', 150, 3000, 20),
  (tests.nouvel_id('v_foret'), tests.id('A'), tests.id('forets'), 'FC-4', '{}', 4500, 3000, 1);

-- ---------------------------------------------------------------------
-- Les réglages ajoutés
-- ---------------------------------------------------------------------
select results_eq($$ select cle, type_valeur, defaut, public from plateforme.reglages_catalogue
                      where cle in ('commande.max_par_visiteur', 'commande.max_par_article', 'commande.max_pieces') order by cle $$,
  $$ values ('commande.max_par_article'::text, 'entier'::text, '999'::jsonb, false),
            ('commande.max_par_visiteur', 'entier', '10', false),
            ('commande.max_pieces', 'entier', '2000', false) $$,
  'trois réglages de la boutique : 999 pièces par article, 2 000 par commande, 10 commandes par heure et par visiteur');

-- ---------------------------------------------------------------------
-- 1. Le passage : par l'API, rien ne part sans lui
-- ---------------------------------------------------------------------
select is(private.appel_api(), false, 'un appel du serveur de base (tests, outils) n''est pas un appel de l''API');
select tests.api(true);
select is(private.appel_api(), true, 'request.headers posé (PostgREST) : un appel de l''API');

select tests.anonyme();
select is(tests.indice(format($$ select public.passer_commande(%L, 'essai-217-sans-passage', %L, %L, %L, %s) $$,
    tests.id('A'), tests.panier(tests.id('v_foret'), 1), tests.contact('20 217 001'), tests.adresse(), tests.total(tests.panier(tests.id('v_foret'), 1)))),
  'passage', 'l''attaque du 07/12 : passer_commande appelée en direct par l''API, sans passage, est refusée');
select is(tests.indice($$ select tests.passer('essai-217-faux-passage', tests.panier(tests.id('v_foret'), 1), '20 217 001', 'pas-un-passage') $$),
  'passage', 'un passage inventé est refusé');

reset role; select tests.service();
select public.commande_passage(tests.id('A'), 'ip-1') as p1 \gset
select public.commande_passage(tests.id('B'), 'ip-1') as p_b \gset
select public.commande_passage(tests.id('A'), 'ip-1') as p_vieux \gset
reset role;
select is(length(:'p1'), 64, 'le serveur de la vitrine reçoit un passage (244 bits d''aléa)');
select ok(not exists (select 1 from private.passages_commande p where p.jeton_hash = convert_to(:'p1', 'UTF8')),
  'la base n''en garde que l''empreinte');
select is((select empreinte from private.passages_commande where jeton_hash = sha256(convert_to(:'p1', 'UTF8'))),
  sha256(convert_to(tests.id('A')::text || 'ip-1', 'UTF8')), 'le passage porte l''empreinte du visiteur, propre à la boutique');

select tests.anonyme();
select is(tests.indice(format($$ select tests.passer('essai-217-passage-b', tests.panier(%L, 1), '20 217 001', %L) $$, tests.id('v_foret'), :'p_b')),
  'passage', 'le passage d''une autre boutique ne sert pas');
reset role;
update private.passages_commande set cree_le = now() - interval '11 minutes' where jeton_hash = sha256(convert_to(:'p_vieux', 'UTF8'));
select tests.anonyme();
select is(tests.indice(format($$ select tests.passer('essai-217-passage-vieux', tests.panier(%L, 1), '20 217 001', %L) $$, tests.id('v_foret'), :'p_vieux')),
  'passage', 'un passage de plus de dix minutes ne sert plus');
select is(tests.passer('essai-217-passage-bon-00', tests.panier(tests.id('v_foret'), 1), '20 217 001', :'p1') ->> 'rejouee', 'false',
  'avec son passage, la commande part');
select is(tests.indice(format($$ select tests.passer('essai-217-passage-deux-fois', tests.panier(%L, 1), '20 217 002', %L) $$, tests.id('v_foret'), :'p1')),
  'passage', 'un passage ne sert qu''une fois');

reset role;
select ok(not has_function_privilege('anon', 'public.commande_passage(uuid, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.commande_passage(uuid, text)', 'execute')
          and has_function_privilege('service_role', 'public.commande_passage(uuid, text)', 'execute'),
  'seul le serveur fabrique un passage');
select ok(has_function_privilege('anon', 'public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text)', 'execute')
          and has_function_privilege('authenticated', 'public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text)', 'execute'),
  'la commande se passe toujours avec la session de l''acheteur (son compte), passage en main');
select ok(not has_function_privilege('anon', 'private.appel_api()', 'execute')
          and not has_function_privilege('anon', 'private.exige_visiteur(uuid, text, bytea, integer, text)', 'execute')
          and not has_function_privilege('authenticated', 'private.empreinte_visiteur(uuid, text)', 'execute'),
  'les outils internes restent fermés');

-- ---------------------------------------------------------------------
-- 1. La limite par visiteur (commande.max_par_visiteur)
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.max_par_visiteur', '2');
select tests.service();
-- Trois passages demandés d'avance : la limite se compte à la commande, pas au passage.
select public.commande_passage(tests.id('A'), 'ip-3') as p3a \gset
select public.commande_passage(tests.id('A'), 'ip-3') as p3b \gset
select public.commande_passage(tests.id('A'), 'ip-3') as p3c \gset
select tests.anonyme();
select is(tests.passer('essai-217-visiteur-3-a', tests.panier(tests.id('v_foret'), 1), '20 217 031', :'p3a') ->> 'rejouee', 'false',
  'un visiteur : première commande de l''heure');
select is(tests.passer('essai-217-visiteur-3-b', tests.panier(tests.id('v_foret'), 1), '20 217 032', :'p3b') ->> 'rejouee', 'false',
  'deuxième (la limite de la boutique est à 2)');
select is(tests.indice(format($$ select tests.passer('essai-217-visiteur-3-c', tests.panier(%L, 1), '20 217 033', %L) $$, tests.id('v_foret'), :'p3c')),
  'essais', 'troisième commande du même visiteur dans l''heure : refusée, même avec des numéros différents');
select throws_like(format($$ select tests.passer('essai-217-visiteur-3-c', tests.panier(%L, 1), '20 217 033', %L) $$, tests.id('v_foret'), :'p3c'),
  'Plusieurs commandes sont déjà parties d''ici dans l''heure%', 'et le message le dit à l''acheteur');
select is(tests.passer('essai-217-visiteur-3-a', tests.panier(tests.id('v_foret'), 1), '20 217 031', :'p3c') ->> 'rejouee', 'true',
  'un renvoi de la même commande (réponse perdue) passe toujours : il ne compte pas');

reset role; select tests.service();
select public.commande_passage(tests.id('A'), 'ip-4') as p4 \gset
select public.commande_passage(tests.id('A'), null) as p_sans_ip \gset
select tests.anonyme();
select is(tests.passer('essai-217-visiteur-4-a', tests.panier(tests.id('v_foret'), 1), '20 217 041', :'p4') ->> 'rejouee', 'false',
  'un autre visiteur n''est pas gêné');
select is(tests.passer('essai-217-sans-adresse-ip', tests.panier(tests.id('v_foret'), 1), '20 217 042', :'p_sans_ip') ->> 'rejouee', 'false',
  'sans adresse connue (aucune empreinte), pas de limite, comme pour le formulaire de contact');
reset role;
select is((select count(*)::int from private.visiteurs_gestes where boutique_id = tests.id('A') and geste = 'commande'
            and empreinte = sha256(convert_to(tests.id('A')::text || 'ip-3', 'UTF8'))), 2,
  'chaque commande passée est comptée pour son visiteur (le refus et le renvoi, non)');
select ok(not exists (select 1 from private.visiteurs_gestes where empreinte = convert_to('ip-3', 'UTF8')),
  'la base ne garde que l''empreinte, jamais l''adresse');

update public.reglages set valeur = '0' where boutique_id = tests.id('A') and cle = 'commande.max_par_visiteur';
select tests.service();
select public.commande_passage(tests.id('A'), 'ip-3') as p3d \gset
select tests.anonyme();
select is(tests.passer('essai-217-visiteur-3-d', tests.panier(tests.id('v_foret'), 1), '20 217 034', :'p3d') ->> 'rejouee', 'false',
  '0 : sans limite');

reset role;
insert into private.visiteurs_gestes (boutique_id, geste, empreinte, le) values (tests.id('A'), 'commande', '\x00', now() - interval '25 hours');
select tests.service();
select public.commande_passage(tests.id('A'), 'ip-5') as p5 \gset
select tests.anonyme();
select is(tests.passer('essai-217-visiteur-5-a', tests.panier(tests.id('v_foret'), 1), '20 217 051', :'p5') ->> 'rejouee', 'false',
  'une commande de plus…');
reset role;
select ok(not exists (select 1 from private.visiteurs_gestes where empreinte = '\x00'),
  '… et ce qui a plus d''un jour s''efface');

-- ---------------------------------------------------------------------
-- 1. Les plafonds de quantité
-- ---------------------------------------------------------------------
select tests.api(false);
select tests.anonyme();
select is(tests.indice(format($$ select tests.passer('essai-217-quincaillerie', tests.panier(%L, 500), '20 217 061', null) $$, tests.id('v_vis'))),
  null, 'par défaut, 500 vis à l''unité passent (le client de la quincaillerie)');
select is(tests.indice(format($$ select tests.passer('essai-217-gros-chantier', %L, '20 217 062', null) $$,
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_vis'), 'quantite', 999), jsonb_build_object('variante_id', tests.id('v_foret'), 'quantite', 999)))),
  null, 'et un gros chantier aussi : 999 vis et 999 forets (1 998 pièces)');
select is(tests.indice(format($$ select tests.passer('essai-217-trop-par-commande', %L, '20 217 063', null) $$,
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_vis'), 'quantite', 999), jsonb_build_object('variante_id', tests.id('v_foret'), 'quantite', 999),
                      jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 3)))),
  'quantite', 'au-delà de 2 000 pièces par commande (défaut) : refusé');
select throws_like(format($$ select tests.passer('essai-217-trop-par-commande', %L, '20 217 063', null) $$,
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_vis'), 'quantite', 999), jsonb_build_object('variante_id', tests.id('v_foret'), 'quantite', 999),
                      jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 3))),
  'Au plus 2' || U&'\202F' || '000 pièces par commande en ligne : pour davantage, appelez la boutique', 'le message dit le plafond, à la française');

reset role;
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'commande.max_par_article', '5'),
  (tests.id('A'), 'commande.max_pieces', '30');
select tests.anonyme();
select is(tests.indice(format($$ select tests.passer('essai-217-cinq-forets', tests.panier(%L, 5), '20 217 064', null) $$, tests.id('v_foret'))),
  null, 'une boutique qui plafonne à 5 par article : 5 passent');
select is(tests.indice(format($$ select tests.passer('essai-217-six-forets', tests.panier(%L, 6), '20 217 065', null) $$, tests.id('v_foret'))),
  'quantite', '6 sont refusés');
select throws_like(format($$ select tests.passer('essai-217-six-forets', tests.panier(%L, 6), '20 217 065', null) $$, tests.id('v_foret')),
  'Au plus 5 pièces de « Forets métal » par commande en ligne%', 'le message nomme l''article');
select is(tests.indice(format($$ select tests.passer('essai-217-vingt-vis', tests.panier(%L, 20), '20 217 066', null) $$, tests.id('v_vis'))),
  null, 'le minimum de commande d''un article (20 vis) passe toujours, même au-dessus du plafond');
select is(tests.indice(format($$ select tests.passer('essai-217-vingt-et-une-vis', tests.panier(%L, 21), '20 217 067', null) $$, tests.id('v_vis'))),
  'quantite', 'au-delà de son minimum, le plafond reprend');
select is(tests.indice(format($$ select tests.passer('essai-217-trente-et-une', %L, '20 217 068', null) $$,
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_vis'), 'quantite', 20), jsonb_build_object('variante_id', tests.id('v_foret'), 'quantite', 5),
                      jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 5), jsonb_build_object('variante_id', tests.id('variante_a_inactive'), 'quantite', 1)))),
  'quantite', 'plafond de la commande à 30 : 31 pièces sont refusées');
reset role;
update public.reglages set valeur = '0' where boutique_id = tests.id('A') and cle in ('commande.max_par_article', 'commande.max_pieces');
select tests.anonyme();
select is(tests.indice(format($$ select tests.passer('essai-217-sans-plafond', tests.panier(%L, 999), '20 217 069', null) $$, tests.id('v_foret'))),
  null, '0 : sans plafond (la limite technique d''une ligne reste 999)');

reset role; select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_enregistrer_reglages(%L, '{"commande.max_par_article": 1000}') $$, tests.id('A'))),
  'limite', 'le propriétaire ne dépasse pas 999 pièces par article (la limite technique)');
select is(tests.indice(format($$ select public.gestion_enregistrer_reglages(%L, '{"commande.max_pieces": 49951}') $$, tests.id('A'))),
  'limite', 'ni 49 950 pièces par commande (50 lignes de 999)');
select is(tests.indice(format($$ select public.gestion_enregistrer_reglages(%L, '{"commande.max_par_visiteur": 1001}') $$, tests.id('A'))),
  'limite', 'ni 1 000 commandes par heure et par visiteur');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"commande.max_par_article": 12, "commande.max_pieces": 100, "commande.max_par_visiteur": 20}'),
  3, 'des valeurs raisonnables s''enregistrent');
reset role; select tests.connecte('confirm_a');
select is(tests.indice(format($$ select public.gestion_enregistrer_reglages(%L, '{"commande.max_pieces": 10}') $$, tests.id('A'))),
  'role', 'un confirmateur ne les change pas');

-- ---------------------------------------------------------------------
-- 2. La lettre : cinq inscriptions par heure et par visiteur
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'vitrine.lettre', 'true');
select tests.service();
select is((select count(*)::int from generate_series(1, 5) n
            where public.lettre_inscrire(tests.id('A'), 'victime+' || n || '@exemple.tn', 'J''accepte de recevoir la lettre de A.', '/', 'ip-lettre') ->> 'etat' = 'a_confirmer'),
  5, 'un visiteur inscrit cinq adresses dans l''heure');
select is(tests.indice(format($$ select public.lettre_inscrire(%L, 'victime+6@exemple.tn', 'J''accepte de recevoir la lettre de A.', '/', 'ip-lettre') $$, tests.id('A'))),
  'essais', 'la sixième est refusée : plus de bombardement de boîtes depuis une même connexion');
select throws_like(format($$ select public.lettre_inscrire(%L, 'victime+6@exemple.tn', 'J''accepte de recevoir la lettre de A.', '/', 'ip-lettre') $$, tests.id('A')),
  'Plusieurs inscriptions sont déjà parties d''ici%', 'avec un message lisible');
select is(public.lettre_inscrire(tests.id('A'), 'leila@exemple.tn', 'J''accepte de recevoir la lettre de A.', '/', 'ip-autre') ->> 'etat', 'a_confirmer',
  'une autre connexion s''inscrit');
select is(public.lettre_inscrire(tests.id('A'), 'sami@exemple.tn', 'J''accepte de recevoir la lettre de A.', '/', 'ip-lettre-b') ->> 'etat', 'a_confirmer',
  'la limite est par visiteur et par boutique');
select ok(not has_function_privilege('anon', 'public.lettre_inscrire(uuid, text, text, text, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.lettre_inscrire(uuid, text, text, text, text)', 'execute')
          and has_function_privilege('service_role', 'public.lettre_inscrire(uuid, text, text, text, text)', 'execute'),
  'l''inscription reste réservée au serveur (Turnstile et empreinte y passent)');

-- ---------------------------------------------------------------------
-- 4. Le regard de l'équipe
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
select public.gestion_jeton_regard(tests.id('A')) as regard1 \gset
reset role; select tests.connecte('multi');
select is(public.gestion_jeton_regard(tests.id('A')), :'regard1'::uuid, 'l''administrateur reçoit le même jeton que le propriétaire');
reset role; select tests.connecte('lecture_a');
select is(tests.indice(format($$ select public.gestion_jeton_regard(%L) $$, tests.id('A'))), 'role',
  'un membre en lecture seule n''obtient plus le jeton');
reset role; select tests.connecte('prepa_a');
select is(tests.indice(format($$ select public.gestion_jeton_regard(%L) $$, tests.id('A'))), 'role',
  'ni un préparateur, ni un confirmateur');

-- Un rôle de travail qui change sans perdre d'accès : le jeton reste.
reset role;
update plateforme.membres set role = 'preparateur' where boutique_id = tests.id('A') and user_id = tests.id('confirm_a');
select tests.connecte('proprio_a');
select is(public.gestion_jeton_regard(tests.id('A')), :'regard1'::uuid, 'un confirmateur devenu préparateur : le jeton ne change pas');

-- Un membre quitte l'équipe : le jeton tombe.
reset role;
delete from plateforme.membres where boutique_id = tests.id('A') and user_id = tests.id('lecture_a');
select tests.anonyme();
select is(public.maintenance_apercu('essai-a', :'regard1'::uuid), false, 'un membre retiré de l''équipe : l''ancien jeton n''ouvre plus la vitrine');
reset role; select tests.connecte('proprio_a');
select public.gestion_jeton_regard(tests.id('A')) as regard2 \gset
select isnt(:'regard2'::uuid, :'regard1'::uuid, 'le propriétaire en reçoit un neuf');

-- Un membre perd son accès (désactivé), ou n'est plus administrateur.
reset role;
update plateforme.membres set actif = false where boutique_id = tests.id('A') and user_id = tests.id('prepa_a');
select tests.anonyme();
select is(public.maintenance_apercu('essai-a', :'regard2'::uuid), false, 'un accès retiré : le jeton est renouvelé');
reset role; select tests.connecte('proprio_a');
select public.gestion_jeton_regard(tests.id('A')) as regard3 \gset
reset role;
update plateforme.membres set role = 'lecture' where boutique_id = tests.id('A') and user_id = tests.id('multi');
select tests.anonyme();
select is(public.maintenance_apercu('essai-a', :'regard3'::uuid), false, 'un administrateur devenu lecture seule : renouvelé aussi');

-- L'équipe d'une autre boutique ne touche pas au jeton de A.
reset role; select tests.connecte('proprio_a');
select public.gestion_jeton_regard(tests.id('A')) as regard4 \gset
reset role;
delete from plateforme.membres where boutique_id = tests.id('B') and user_id = tests.id('multi');
select tests.anonyme();
select is(public.maintenance_apercu('essai-a', :'regard4'::uuid), true, 'un départ dans B laisse le jeton de A');

select * from finish();
rollback;
