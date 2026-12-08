-- =====================================================================
-- 231 · IndexNow : ce que la tâche de l'heure annonce, et ce qu'elle garde
--       (…_indexnow : public.indexnow_dues, indexnow_pages, indexnow_noter ;
--       la file et ce qui est dû dans la console)
-- =====================================================================
begin;
\ir outils.psql

select plan(30);

create function pg_temp.dues() returns text language sql as $$
  select coalesce(string_agg(x ->> 'hote', ' ' order by o), '') from jsonb_array_elements(public.indexnow_dues()) with ordinality as d(x, o)
$$;
create function pg_temp.notees(p_boutique text) returns text language sql as $$
  select coalesce(string_agg(distinct f.chemin, ' ' order by f.chemin), '')
    from plateforme.indexnow_pages f where f.boutique_id = tests.id(p_boutique)
$$;
create function pg_temp.tache(p_cle text) returns int language sql as $$
  select (x ->> p_cle)::int from jsonb_array_elements(public.console_taches(tests.id('admin_plateforme')) -> 'taches') x where x ->> 'tache' = 'indexnow'
$$;

-- Le jeu d'essai a noté ce qu'il a créé : on repart d'une file connue.
delete from plateforme.indexnow_pages;
insert into plateforme.indexnow_pages (boutique_id, chemin, note_le) values
  (tests.id('A'), '/produit/valise-cabine', now() - interval '3 hours'),
  (tests.id('A'), '/categorie/valises',     now() - interval '2 hours'),
  (tests.id('A'), '/a-propos',              now() - interval '1 hour'),
  (tests.id('B'), '/produit/valise-cabine', now() - interval '5 hours'),
  (tests.id('C'), '/produit/produit-c',     now() - interval '9 hours');

-- ---------------------------------------------------------------------
-- 1. Les boutiques dues : celles qui se référencent, sur leur vrai domaine
-- ---------------------------------------------------------------------
select is(pg_temp.dues(), '', 'des domaines qui n''existent pas sur Internet (.test) : aucune boutique due');

update plateforme.domaines set hote = 'essai-a.tn' where hote = 'essai-a.test';
update plateforme.domaines set hote = 'essai-b.tn' where hote = 'essai-b.test';
insert into plateforme.domaines (hote, boutique_id, type, principal) values ('essai-suspendue.tn', tests.id('C'), 'personnalise', true);
select is(pg_temp.dues(), 'essai-b.tn essai-a.tn', 'sur un vrai domaine : dues, celle qui attend depuis le plus longtemps d''abord ; pas une boutique suspendue');
select is((select x from jsonb_array_elements(public.indexnow_dues()) x where x ->> 'hote' = 'essai-a.tn'),
  jsonb_build_object('boutique', tests.id('A'), 'hote', 'essai-a.tn', 'demonstration', false, 'pages', 3),
  'chacune : son identifiant, son domaine principal (pas le second), et combien d''adresses attendent');
select is(jsonb_array_length(public.indexnow_dues(1)), 1, 'la limite est tenue');

update plateforme.boutiques set demonstration = true where id = tests.id('B');
select is(pg_temp.dues(), 'essai-a.tn', 'une boutique de démonstration ne se référence jamais : jamais due');
update plateforme.boutiques set demonstration = false where id = tests.id('B');

update plateforme.domaines set hote = 'essai-b.exemple.workers.dev' where hote = 'essai-b.tn';
select is(pg_temp.dues(), 'essai-a.tn', 'sur workers.dev (l''aperçu en ligne) : jamais');
update plateforme.domaines set hote = 'essai-b.localhost' where hote = 'essai-b.exemple.workers.dev';
select is(pg_temp.dues(), 'essai-a.tn', 'sur un nom local (.localhost) : jamais (le poste d''un développeur ne prévient personne)');
update plateforme.domaines set hote = 'essai-b.tn', statut_certificat = 'erreur' where hote = 'essai-b.localhost';
select is(pg_temp.dues(), 'essai-a.tn', 'un domaine au certificat en erreur (sa page ne s''ouvre pas) : pas maintenant');
update plateforme.domaines set statut_certificat = 'actif' where hote = 'essai-b.tn';
update plateforme.domaines set principal = false where hote = 'essai-b.tn';
select is(pg_temp.dues(), 'essai-a.tn', 'sans domaine principal : pas maintenant');
update plateforme.domaines set principal = true where hote = 'essai-b.tn';

-- ---------------------------------------------------------------------
-- 2. Les adresses d'une boutique : les plus anciennes d'abord, 10 000 au plus
-- ---------------------------------------------------------------------
select is(public.indexnow_pages(tests.id('A')) -> 'chemins', '["/produit/valise-cabine", "/categorie/valises", "/a-propos"]'::jsonb,
  'les adresses notées, les plus anciennes d''abord');
select is(public.indexnow_pages(tests.id('A'), 2) -> 'chemins', '["/produit/valise-cabine", "/categorie/valises"]'::jsonb, 'la limite est tenue');
insert into plateforme.indexnow_pages (boutique_id, chemin, note_le) values (tests.id('A'), '/a-propos', now() - interval '4 hours');
select is(public.indexnow_pages(tests.id('A')) -> 'chemins', '["/a-propos", "/produit/valise-cabine", "/categorie/valises"]'::jsonb,
  'une adresse notée deux fois (deux transactions au même instant) : lue une fois, à sa première date');
select is((select x ->> 'pages' from jsonb_array_elements(public.indexnow_dues()) x where x ->> 'hote' = 'essai-a.tn'), '3', 'et comptée une fois');
delete from plateforme.indexnow_pages where boutique_id = tests.id('A') and chemin = '/a-propos' and note_le < now() - interval '3 hours';
select is((public.indexnow_pages(tests.id('A')) ->> 'lu_le')::timestamptz, now(), 'avec l''instant de la lecture');
select is(public.indexnow_pages(gen_random_uuid()) -> 'chemins', '[]'::jsonb, 'une boutique sans adresse notée : une liste vide');

-- ---------------------------------------------------------------------
-- 3. Le résultat : réussi, les adresses envoyées partent ; échoué, tout reste
-- ---------------------------------------------------------------------
-- Une adresse notée une seconde fois, après la lecture (deux transactions au même instant) : elle repartira.
insert into plateforme.indexnow_pages (boutique_id, chemin, note_le) values (tests.id('A'), '/categorie/valises', now() + interval '1 second');
select lives_ok(format($$ select public.indexnow_noter(%L, array['/produit/valise-cabine', '/categorie/valises'], now(), false, 'essai-a.tn : clé refusée') $$, tests.id('A')),
  'un échec se note');
select is(pg_temp.notees('A'), '/a-propos /categorie/valises /produit/valise-cabine', 'échoué : toutes les adresses restent pour le tour suivant');
select is((select (echecs, erreur, annonce_le) from plateforme.indexnow_annonces where boutique_id = tests.id('A')),
  (1, 'essai-a.tn : clé refusée'::text, null::timestamptz), 'l''échec compté, sa raison gardée ; pas d''annonce réussie encore');
select public.indexnow_noter(tests.id('A'), array['/produit/valise-cabine'], now(), false, repeat('x', 400));
select is((select (echecs, char_length(erreur)) from plateforme.indexnow_annonces where boutique_id = tests.id('A')), (2, 300),
  'un second échec : deux de suite ; la raison tient en 300 caractères');

select public.indexnow_noter(tests.id('A'), array['/produit/valise-cabine', '/categorie/valises'], now(), true, null);
select is(pg_temp.notees('A'), '/a-propos /categorie/valises',
  'réussi : les adresses envoyées quittent la file ; ni celle qu''on n''a pas envoyée, ni celle notée depuis la lecture');
select is((select (annonce_le, pages, echecs, erreur) from plateforme.indexnow_annonces where boutique_id = tests.id('A')),
  (now(), 2, 0, null::text), 'la date de la dernière annonce de la boutique est gardée, avec son nombre d''adresses ; les échecs effacés');
select is(pg_temp.notees('B'), '/produit/valise-cabine', 'les autres boutiques n''y perdent rien');
select lives_ok($$ select public.indexnow_noter(gen_random_uuid(), array['/x'], now(), true, null) $$,
  'une boutique supprimée entre-temps : rien à noter, aucune erreur');

-- ---------------------------------------------------------------------
-- 4. La console : en file, dues ; le tour noté
-- ---------------------------------------------------------------------
update plateforme.domaines set hote = 'essai-a.localhost' where hote = 'essai-a.tn';
select is(pg_temp.tache('en_file'), 4, 'en file : toutes les adresses notées, même d''une boutique pas encore sur son domaine (elles partiront)');
select is(pg_temp.tache('dus'), 1, 'dues : celles des boutiques qui se référencent maintenant');
update plateforme.boutiques set demonstration = true where id = tests.id('C');
select is(pg_temp.tache('en_file'), 3, 'une boutique devenue démonstration ne compte plus');
select public.taches_noter('indexnow', 'heure', now(), true, 2, 0, null);
select is((select restants from plateforme.taches_tours where tache = 'indexnow' order by debut desc limit 1), 3,
  'le tour noté garde ce qui restait en file');

-- ---------------------------------------------------------------------
-- 5. Les droits : la tâche de l'heure seule (clé service_role)
-- ---------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.indexnow_dues(integer)', 'execute')
          and has_function_privilege('service_role', 'public.indexnow_pages(uuid, integer)', 'execute')
          and has_function_privilege('service_role', 'public.indexnow_noter(uuid, text[], timestamptz, boolean, text)', 'execute'),
  'le serveur lit les boutiques dues, leurs adresses, et note le résultat');
select ok(not has_function_privilege('anon', 'public.indexnow_dues(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.indexnow_pages(uuid, integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.indexnow_noter(uuid, text[], timestamptz, boolean, text)', 'execute'),
  'ni un visiteur ni un membre d''une boutique');
select tests.connecte('proprio_a');
select throws_ok($$ select public.indexnow_dues() $$, '42501', null, 'un propriétaire ne lit pas la file');

select * from finish();
rollback;
