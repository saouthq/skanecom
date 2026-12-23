-- =====================================================================
-- 243 · Les conseils dans la recherche de la vitrine (…_recherche_conseils) :
--       les mots utiles d'une question, accents, pluriels, début de mot et
--       fautes compris ; ni hors ligne, ni d'une autre boutique
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

insert into public.conseils (boutique_id, slug, titre_fr, chapo_fr, corps_fr, couverture, publie, publie_le) values
  (tests.id('A'), 'choisir-sa-valise', 'Comment choisir sa valise cabine', 'Le format, le poids, la coque : trois chiffres à lire.', E'## Le poids\nDe 2,8 à 4,9 kg. Le polypropylène résiste mieux.', 'a.webp', true, now() - interval '3 days'),
  (tests.id('A'), 'entretenir-le-cuir', 'Entretenir un sac en cuir', 'Une crème, un chiffon, deux fois par an.', E'Gardez votre valise de cuir loin du soleil. Une éraflure se rattrape.', null, true, now() - interval '1 day'),
  (tests.id('A'), 'voyager-leger', 'Voyager léger', 'Une semaine dans une valise.', 'Roulez les vêtements.', null, true, now() - interval '2 days'),
  (tests.id('A'), 'en-preparation', 'Choisir sa valise de soute', '', 'Bientôt.', null, false, null),
  (tests.id('B'), 'valise-chez-b', 'Une valise chez les voisins', '', 'Une valise.', null, true, now());

create function tests.trouve(p_q text, p_boutique text default 'A', p_limite integer default 12) returns text
language sql as $$ select string_agg(x.c ->> 'slug', ' ' order by x.rang) from jsonb_array_elements(public.chercher_conseils(tests.id(p_boutique), p_q, p_limite)) with ordinality x(c, rang) $$;
grant execute on all functions in schema tests to anon, authenticated;

-- ---------------------------------------------------------------------
-- Les mots utiles d'une question
-- ---------------------------------------------------------------------
select is((select string_agg(mot, ' ') from private.mots_de_question('Comment choisir ma valise à roulettes ?')), 'choisir valise roulettes', 'les mots utiles, dans l''ordre : ni « comment », ni « ma », ni « à »');
select is((select count(*)::int from private.mots_de_question('Comment faire ? Quel est le meilleur ?')), 0, 'une question sans mot utile : aucun');
select is((select count(*)::int from private.mots_de_question('valise VALISE Valisé')), 1, 'un mot répété compte une fois');
select is((select count(*)::int from private.mots_de_question(repeat('ab', 1) || ' cd ef gh ij kl mn op qr st uv wx yz ba dc')), 12, 'douze mots au plus');
select is((select count(*)::int from private.mots_de_question(null)), 0, 'rien à chercher : aucun mot');

-- ---------------------------------------------------------------------
-- Ce qui est trouvé, et dans quel ordre
-- ---------------------------------------------------------------------
select tests.anonyme();
select is(tests.trouve('comment choisir une valise cabine'), 'choisir-sa-valise', 'la question posée en entier : le conseil qui y répond, pas ceux qui disent « valise » en passant');
select is(tests.trouve('valise'), 'choisir-sa-valise voyager-leger entretenir-le-cuir', 'un mot : dans le titre d''abord, puis dans le chapô, puis dans le texte');
select is(tests.trouve('VALISES'), tests.trouve('valise'), 'au pluriel, en capitales : pareil');
select is(tests.trouve('polypropylene'), 'choisir-sa-valise', 'sans accent : le mot accentué du texte');
select is(tests.trouve('éraflures'), 'entretenir-le-cuir', 'avec accent, au pluriel');
select is(tests.trouve('entret'), 'entretenir-le-cuir', 'le début d''un mot (pendant la frappe)');
select is(tests.trouve('valize'), 'choisir-sa-valise', 'une faute de frappe : rattrapée sur le titre');
select is(tests.trouve('valise rouge pas chère'), 'choisir-sa-valise voyager-leger', 'un mot sur deux, dans le titre ou le chapô : montré ; perdu dans un texte : non');
select is(tests.trouve('robe rouge valise'), null, 'un mot sur trois : non');
select is(tests.trouve('soleil'), 'entretenir-le-cuir', 'tous les mots dans le texte : montré');
select is(tests.trouve('comment'), null, 'un mot de question seul : rien (sinon tous les « Comment… »)');
select is(tests.trouve('valise', 'A', 1), 'choisir-sa-valise', 'une limite');
select is(tests.trouve('valise', 'A', 0), 'choisir-sa-valise', 'une limite absurde : un au moins');
select is(tests.trouve(''), null, 'rien de tapé : rien');
select is(tests.trouve(null), null, 'rien du tout : rien');
select is(tests.trouve('''; drop table conseils; -- & | ! :*'), null, 'des signes de requête : pris pour ce qu''ils sont');
select ok(public.chercher_conseils(tests.id('A'), 'cabine') -> 0 = public.conseils_publics(tests.id('A')) -> 2, 'la carte est celle de la liste');

-- ---------------------------------------------------------------------
-- Ce qui ne se montre pas
-- ---------------------------------------------------------------------
select is(tests.trouve('soute'), null, 'un conseil hors ligne ne se trouve pas');
select is(tests.trouve('valise', 'B'), 'valise-chez-b', 'chaque boutique a les siens');
reset role;
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('B');
select tests.anonyme();
select is(tests.trouve('valise', 'B'), null, 'une boutique fermée ne répond plus');
reset role;
update public.conseils set titre_fr = 'Bien choisir son bagage', corps_fr = 'Rien d''autre.', chapo_fr = '' where slug = 'choisir-sa-valise' and boutique_id = tests.id('A');
select tests.anonyme();
select is(tests.trouve('bagage'), 'choisir-sa-valise', 'un conseil réécrit se trouve par ses nouveaux mots');
select is(tests.trouve('polypropylene'), null, 'plus par les anciens');

select * from finish();
rollback;
