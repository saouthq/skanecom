-- =====================================================================
-- 469 · Le nom de chaque membre, donné par le propriétaire : il signe partout
--       dans sa boutique ; celui que la personne se donne passe devant
--       (mourad N012)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

-- Rim, employée de A seulement ; Bilel, chez A et chez B.
select tests.cree_utilisateur('rim469'), tests.cree_utilisateur('bilel469');
update auth.users set email = 'rim@khelil-essai.test' where id = tests.id('rim469');
update auth.users set email = 'bilel@khelil-essai.test' where id = tests.id('bilel469');
insert into plateforme.membres (boutique_id, user_id, role) values
  (tests.id('A'), tests.id('rim469'), 'preparateur'),
  (tests.id('A'), tests.id('bilel469'), 'confirmateur'),
  (tests.id('B'), tests.id('bilel469'), 'confirmateur');
update plateforme.boutiques set demonstration = false where id in (tests.id('A'), tests.id('B'));
create function pg_temp.membre(p_boutique text, p_email text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_equipe(tests.id(p_boutique))) x where x ->> 'email' = p_email $$;

select tests.connecte('proprio_a');
select is(public.gestion_noms_equipe(tests.id('A')) ->> 'rim@khelil-essai.test', null, 'avant : pas de nom, son adresse signe');
select is(pg_temp.membre('A', 'rim@khelil-essai.test') ->> 'nom', null, 'l''équipe non plus n''en a pas');
select is(public.gestion_nommer_membre(tests.id('A'), tests.id('rim469'), '  Rim   Trabelsi '), 'Rim Trabelsi', 'son patron la nomme, les espaces en trop partent');
select is(public.gestion_noms_equipe(tests.id('A')) ->> 'rim@khelil-essai.test', 'Rim Trabelsi', 'ses gestes se signent de son nom');
select is(pg_temp.membre('A', 'rim@khelil-essai.test') ->> 'nom', 'Rim Trabelsi', 'l''équipe le montre');
select is(pg_temp.membre('A', 'rim@khelil-essai.test') ->> 'nom_choisi', 'false', 'et dit qu''il vient de la boutique');
select throws_ok($$ select public.gestion_nommer_membre(tests.id('A'), tests.id('rim469'), 'R') $$, '23514', null, 'une lettre ne nomme personne');
select throws_ok($$ select public.gestion_nommer_membre(tests.id('A'), tests.id('rim469'), 'rim@essai.test') $$, '23514', null, 'une adresse non plus');
select throws_ok(format('select public.gestion_nommer_membre(%L, %L, %L)', tests.id('A'), tests.id('proprio_b'), 'Quelqu''un'), 'P0002', null, 'on ne nomme que son équipe');
select throws_ok($$ select public.gestion_nommer_membre(tests.id('B'), tests.id('bilel469'), 'Bilel') $$, '42501', null, 'et que dans sa boutique');
select public.gestion_nommer_membre(tests.id('A'), tests.id('bilel469'), 'Bilel de Gabès');
reset role; select tests.connecte('rim469');
select throws_ok($$ select public.gestion_nommer_membre(tests.id('A'), tests.id('rim469'), 'La patronne') $$, '42501', null, 'une employée ne nomme personne');
select is(public.gestion_noms_equipe(tests.id('A')) ->> 'bilel@khelil-essai.test', 'Bilel de Gabès', 'elle lit les noms de ses collègues');
-- Elle dit elle-même son nom : il passe devant.
select public.mon_profil_enregistrer('Rim T.');
select is(public.gestion_noms_equipe(tests.id('A')) ->> 'rim@khelil-essai.test', 'Rim T.', 'le nom qu''elle se donne passe devant');
reset role; select tests.connecte('proprio_a');
select is(pg_temp.membre('A', 'rim@khelil-essai.test') ->> 'nom_choisi', 'true', 'son patron voit qu''elle l''a choisi');
select public.gestion_nommer_membre(tests.id('A'), tests.id('rim469'), 'Autre');
select is(public.gestion_noms_equipe(tests.id('A')) ->> 'rim@khelil-essai.test', 'Rim T.', 'et ne le remplace pas');

-- Ce qu'écrit A ne se lit pas chez B.
reset role; select tests.connecte('proprio_b');
select is(public.gestion_noms_equipe(tests.id('B')) ->> 'bilel@khelil-essai.test', null, 'chez B, Bilel n''a pas le nom que A lui a donné');
reset role;
select is(private.nom_dans_boutique(tests.id('A'), tests.id('bilel469')), 'Bilel de Gabès', 'le nom qui signe dans A');
select is(private.nom_dans_boutique(tests.id('B'), tests.id('bilel469')), 'bilel@khelil-essai.test', 'et dans B, son adresse');
select is(private.nom_affiche(tests.id('bilel469')), 'bilel@khelil-essai.test', 'hors d''une boutique, deux employeurs : on ne choisit pas');

-- La console, pour un client qui le demande au téléphone.
select tests.service();
select is(public.console_nommer_membre(tests.id('admin_plateforme'), tests.id('B'), tests.id('bilel469'), 'Bilel B.'), 'Bilel B.', 'SkanEcom peut le noter');
select is((select x ->> 'nom' from jsonb_array_elements(public.console_equipe(tests.id('B'))) x where x ->> 'email' = 'bilel@khelil-essai.test'), 'Bilel B.', 'et le relit');
select throws_ok(format('select public.console_nommer_membre(%L, %L, %L, %L)', tests.id('proprio_a'), tests.id('B'), tests.id('bilel469'), 'X Y'), '42501', null, 'un commerçant ne passe pas par là');
select is(public.console_nommer_membre(tests.id('admin_plateforme'), tests.id('B'), tests.id('bilel469'), ' '), null, 'vide : son adresse signe de nouveau');
reset role;
select is((select count(*) from plateforme.journal_audit where action = 'equipe.nommer'), 5::bigint, 'chaque changement est au journal');

select * from finish();
rollback;
