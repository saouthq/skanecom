-- =====================================================================
-- 214 · Audit de sécurité du 07/12 : la console ne remet jamais de lien d'accès
--       pour un compte qui sert ailleurs (…_lien_console_securise)
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

-- Un administrateur « support » de la plateforme, et un second super-administrateur (la victime).
select tests.cree_utilisateur('support214');
select tests.cree_utilisateur('super214');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support214'), 'support'), (tests.id('super214'), 'super_admin');
-- Une employée qui n'appartient qu'à la boutique A.
select tests.cree_utilisateur('employee214');
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('employee214'), 'preparateur');
-- Née d'une invitation de A, jamais connectée (…_comptes_et_codes : sinon, aucun lien).
insert into plateforme.comptes_invites (user_id, boutique_id) values (tests.id('employee214'), tests.id('A'));

select tests.service();

-- L'attaque du 07/12 : le support ajoute un super-administrateur à une boutique, puis demande son lien.
select throws_like(format($$ select public.console_ajouter_membre(%L, %L, %L, 'lecture') $$, tests.id('support214'), tests.id('A'), tests.id('super214')),
  '%équipe SkanEcom%', 'le support n''ajoute pas un membre de l''équipe SkanEcom à une boutique');
reset role;
-- Même s'il y était (ajouté par un super-administrateur), aucun lien pour lui.
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('super214'), 'lecture');
select tests.service();
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('support214'), tests.id('A'), tests.id('super214')),
  '42501', null, 'pas de lien pour un compte de l''équipe SkanEcom, même membre de la boutique');
select throws_ok(format($$ select public.console_tracer_lien(%L, %L, %L) $$, tests.id('support214'), tests.id('A'), tests.id('super214')),
  '42501', null, 'et le traçage le refuse aussi (défense en profondeur)');
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('A'), tests.id('super214')),
  '42501', null, 'pas même pour un super-administrateur : le compte appartient à son titulaire');

-- Un client d'une boutique (sa fiche client) ajouté à l'équipe d'une autre : aucun lien.
reset role;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('B'), tests.id('client_a'), 'lecture');
select tests.service();
select throws_like(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('support214'), tests.id('B'), tests.id('client_a')),
  'Aucun lien ne se fabrique pour ce compte%', 'un compte client : aucun lien, et le message dit pourquoi');
-- Le membre d'une autre boutique, de même.
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('B'), tests.id('multi')),
  '42501', null, 'un membre de deux boutiques : aucun lien depuis l''une d''elles');

-- Le cas normal reste permis : un compte né d'une invitation de cette boutique, qui n'appartient qu'à elle.
select lives_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('support214'), tests.id('A'), tests.id('employee214')),
  'une employée de la seule boutique A : le support peut lui remettre un lien');
select lives_ok(format($$ select public.console_tracer_lien(%L, %L, %L) $$, tests.id('support214'), tests.id('A'), tests.id('employee214')),
  'et le lien est tracé');
select lives_ok(format($$ select public.console_ajouter_membre(%L, %L, %L, 'confirmateur') $$, tests.id('support214'), tests.id('B'), tests.id('inconnu')),
  'le support ajoute toujours un compte ordinaire à un rôle de travail');

-- Personne d'autre que le serveur de la console.
reset role; select tests.connecte('proprio_a');
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('A'), tests.id('employee214')),
  '42501', null, 'un propriétaire n''appelle pas la fonction de la console');
reset role; select tests.service();
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('proprio_a'), tests.id('A'), tests.id('employee214')),
  '42501', null, 'un acteur qui n''est pas administrateur de la plateforme est refusé');

select * from finish();
rollback;
