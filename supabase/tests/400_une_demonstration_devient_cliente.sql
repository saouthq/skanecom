-- =====================================================================
-- 400 · Une démonstration devient cliente, se remplit et se vide (console N109, N113)
-- =====================================================================
begin;
\ir outils.psql
-- (comme l'application, …_sans_compilation : sinon ce test attend trente secondes)
set local jit = off;

select plan(35);

select tests.cree_utilisateur('admin400');
insert into plateforme.administrateurs (user_id, role) values (tests.id('admin400'), 'super_admin');
select tests.cree_utilisateur('aide400');
insert into plateforme.administrateurs (user_id, role) values (tests.id('aide400'), 'support');

-- Dar Zitouna, démonstration ouverte au public, avec une vie inventée, montrée à un prospect.
insert into plateforme.boutiques (id, slug, nom, statut, demonstration) values (tests.nouvel_id('dz'), 'demo-dar-zitouna', 'Dar Zitouna', 'active', true);
insert into plateforme.domaines (hote, boutique_id, type, principal) values ('demo-dar-zitouna.exemple.tn', tests.id('dz'), 'sous_domaine', true);
insert into public.themes (boutique_id, code, version) values (tests.id('dz'), 'editorial', 1) on conflict do nothing;
select public.console_remplir_demonstration(tests.id('admin400'), tests.id('dz'), (select id from plateforme.boutiques where slug = 'dar-alia'));
select public.console_simuler_activite(tests.id('admin400'), tests.id('dz'), 30);
insert into plateforme.prospects (id, nom, contact_nom, telephone, email, metier, etape, demo_id)
  values (tests.nouvel_id('faouzi'), 'Dar Zitouna (Mahdia)', 'Faouzi', '+21620111222', 'faouzi@exemple.tn', 'alimentation', 'demo', tests.id('dz'));

select is(public.console_avant_cliente(tests.id('admin400'), tests.id('dz')) #>> '{prospects,0,nom}', 'Dar Zitouna (Mahdia)', 'avant le geste : le prospect à qui on la montre');
select ok((public.console_avant_cliente(tests.id('admin400'), tests.id('dz')) ->> 'commandes')::int > 5, 'et les commandes inventées qu''elle porte');
create temporary table stock400 as select sum(stock) as avant from public.variantes where boutique_id = tests.id('dz');

-- Portes.
select throws_ok(format($$ select public.console_devient_cliente(%L, %L) $$, tests.id('aide400'), tests.id('dz')), '42501', null, 'le support ne le fait pas');
select throws_ok(format($$ select public.console_vider_demonstration(%L, %L, 'tout') $$, tests.id('aide400'), tests.id('dz')), '42501', null, 'ni ne vide');
select is(has_function_privilege('authenticated', 'public.console_devient_cliente(uuid, uuid, jsonb)', 'execute'), false, 'aucun commerçant ne l''appelle');

-- Une adresse déjà prise : rien ne bouge.
insert into plateforme.domaines (hote, boutique_id, type, principal) values ('dar-zitouna.exemple.tn', tests.id('B'), 'sous_domaine', false);
select throws_ok(format($$ select public.console_devient_cliente(%L, %L, '{"hote": "dar-zitouna.exemple.tn"}') $$, tests.id('admin400'), tests.id('dz')),
  '23505', null, 'une adresse prise est refusée');
select is((select demonstration from plateforme.boutiques where id = tests.id('dz')), true, 'et elle reste une démonstration');
delete from plateforme.domaines where hote = 'dar-zitouna.exemple.tn';

-- Le geste.
create temporary table fait400 as
  select public.console_devient_cliente(tests.id('admin400'), tests.id('dz'), '{"hote": "dar-zitouna.exemple.tn", "vider": true}') as r;
select results_eq($$ select demonstration, statut::text, ouverte_le from plateforme.boutiques where id = tests.id('dz') $$,
  $$ values (false, 'en_preparation', null::timestamptz) $$, 'cliente, et en préparation : sa vitrine est fermée au public');
select is((select r ->> 'avant' from fait400), 'active', 'le compte rendu dit qu''elle était ouverte');
select results_eq($$ select etape, boutique_id, demo_id from plateforme.prospects where id = tests.id('faouzi') $$,
  $$ values ('gagne', tests.id('dz'), null::uuid) $$, 'son prospect est gagné, relié à sa boutique');
select results_eq($$ select nom, telephone, email from plateforme.contacts_boutiques where boutique_id = tests.id('dz') $$,
  $$ values ('Faouzi', '+21620111222', 'faouzi@exemple.tn') $$, 'la personne à appeler vient de sa fiche de prospect');
select results_eq($$ select hote, principal from plateforme.domaines where boutique_id = tests.id('dz') order by hote $$,
  $$ values ('dar-zitouna.exemple.tn', true), ('demo-dar-zitouna.exemple.tn', false) $$, 'son adresse sans « demo- » est la principale, l''ancienne y mène');
select is((select count(*)::int from public.commandes where boutique_id = tests.id('dz')) + (select count(*)::int from public.clients where boutique_id = tests.id('dz'))
        + (select count(*)::int from public.avis where boutique_id = tests.id('dz')) + (select count(*)::int from public.vitrine_visites where boutique_id = tests.id('dz')), 0,
  'ses commandes, ses clients, ses avis et ses visites inventés sont partis');
select ok((select count(*) from public.produits where boutique_id = tests.id('dz')) > 0, 'son catalogue reste');
select is((select sum(stock) from public.variantes where boutique_id = tests.id('dz')), (select avant from stock400), 'et son stock n''a pas bougé');
select ok(exists (select 1 from plateforme.journal_audit where boutique_id = tests.id('dz') and action = 'boutique.statut' and cible = 'en_preparation'),
  'le journal dit qu''elle est repassée en préparation');
select ok(exists (select 1 from plateforme.journal_audit where boutique_id = tests.id('dz') and action = 'prospect.gagne'), 'et que son prospect est gagné');

-- Le contrôle de toute ouverture s'applique : personne à joindre, ni propriétaire, ni mentions, ni conditions.
select is((select e ->> 'fait' from jsonb_array_elements(public.console_mise_en_place(tests.id('dz')) -> 'etapes') e where e ->> 'cle' = 'equipe'), 'false', 'sans propriétaire : dit avant d''ouvrir');
select is((select e ->> 'fait' from jsonb_array_elements(public.console_mise_en_place(tests.id('dz')) -> 'etapes') e where e ->> 'cle' = 'legal'), 'false', 'sans mentions légales : dit aussi');
select is(public.console_devient_cliente(tests.id('admin400'), tests.id('dz')) ->> 'deja', 'true', 'un second clic ne fait rien');
select throws_ok(format($$ select public.console_vider_demonstration(%L, %L, 'tout') $$, tests.id('admin400'), tests.id('dz')), '23514', null, 'devenue cliente, elle ne se vide plus');
select throws_ok(format($$ select public.console_vider_demonstration(%L, %L, 'tout') $$, tests.id('admin400'), tests.id('A')), '23514', null, 'une boutique cliente ne se vide jamais');
select ok((select count(*) from public.commandes where boutique_id = tests.id('A')) + (select count(*) from public.produits where boutique_id = tests.id('A')) > 0, 'elle garde tout');

-- L'ancien geste (« démonstration : non ») prend le même chemin.
insert into plateforme.boutiques (id, slug, nom, statut, demonstration) values (tests.nouvel_id('d2'), 'demo-deux', 'Deux', 'active', true);
insert into plateforme.maintenances (boutique_id, message) values (tests.id('d2'), 'Ouverture prochaine : la boutique se prépare.');
insert into plateforme.fermetures_prevues (boutique_id, le, prevenir) values (tests.id('d2'), private.jour_tunis() + 3, false);
insert into plateforme.prospects (nom, etape, demo_id) values ('Premier', 'demo', tests.id('d2')), ('Second', 'offre', tests.id('d2'));
select public.console_marquer_demonstration(tests.id('admin400'), tests.id('d2'), false);
select is((select statut::text from plateforme.boutiques where id = tests.id('d2')), 'en_preparation', 'l''ancien geste ne laisse pas ouverte non plus');
select is((select count(*)::int from plateforme.maintenances where boutique_id = tests.id('d2')), 0, 'sa page d''attente ne survit pas à l''ouverture d''après');
select is((select count(*)::int from plateforme.fermetures_prevues where boutique_id = tests.id('d2')), 0, 'ni la fermeture prévue de la démonstration : la vraie boutique ne ferme pas toute seule');
select is((select count(*)::int from plateforme.prospects where demo_id = tests.id('d2') and etape in ('demo', 'offre')), 2, 'deux prospects : on ne devine pas lequel a acheté');

-- Remplir : le métier de chacune est dit, et le bon passe devant.
insert into plateforme.boutiques (id, slug, nom, statut, demonstration) values (tests.nouvel_id('epi'), 'demo-epicerie', 'Épicerie', 'en_preparation', true);
insert into public.themes (boutique_id, code, version) values (tests.id('epi'), 'editorial', 1) on conflict do nothing;
select public.console_appliquer_metier(tests.id('admin400'), tests.id('epi'), 'alimentation');
select is((select count(*)::int from public.console_sources_demonstration(tests.id('epi')) where meme_metier), 0, 'aucune démonstration d''épicerie : la base le dit');
select is((select metier from public.console_sources_demonstration(tests.id('epi')) where slug = 'dewalt-tunisie'), 'Outillage et quincaillerie', 'DEWALT est de l''outillage, et cela se lit');

-- Remplie par erreur avec l'outillage : elle ne passe pas pour une épicerie auprès d'une autre.
select public.console_remplir_demonstration(tests.id('admin400'), tests.id('epi'), (select id from plateforme.boutiques where slug = 'dewalt-tunisie'));
insert into plateforme.boutiques (id, slug, nom, statut, demonstration) values (tests.nouvel_id('epi2'), 'demo-epicerie-2', 'Épicerie 2', 'en_preparation', true);
insert into public.themes (boutique_id, code, version) values (tests.id('epi2'), 'editorial', 1) on conflict do nothing;
select public.console_appliquer_metier(tests.id('admin400'), tests.id('epi2'), 'alimentation');
select results_eq($$ select meme_metier, rayons_communs from public.console_sources_demonstration(tests.id('epi2')) where slug = 'demo-epicerie' $$,
  $$ values (false, 0) $$, 'ses rayons d''épicerie sont vides : elle n''est pas « du même métier »');

-- Et se vide, pour recommencer.
select is((public.console_vider_demonstration(tests.id('admin400'), tests.id('epi'), 'tout') ->> 'produits')::int,
  (select count(*)::int from public.produits p join plateforme.boutiques b on b.id = p.boutique_id where b.slug = 'dewalt-tunisie'), 'vidée : tous les articles posés par erreur');
select is((select count(*)::int from public.produits where boutique_id = tests.id('epi')) + (select count(*)::int from public.categories where boutique_id = tests.id('epi')), 0, 'plus un article, plus un rayon');
select is((select sections from public.themes where boutique_id = tests.id('epi')), null, 'son accueil ne parle plus d''outillage');
select lives_ok(format($$ select public.console_appliquer_metier(%L, %L, 'alimentation') $$, tests.id('admin400'), tests.id('epi')), 'le préréglage de son métier se repose');
select lives_ok(format($$ select public.console_remplir_demonstration(%L, %L, (select id from plateforme.boutiques where slug = 'dar-alia')) $$, tests.id('admin400'), tests.id('epi')), 'et elle se remplit de nouveau');

select * from finish();
rollback;
