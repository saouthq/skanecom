-- =====================================================================
-- 171 · Un compte sur toutes les démonstrations ; l'adresse de chaque vitrine
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

select tests.cree_utilisateur('toutes');
select tests.cree_utilisateur('simple');
update auth.users set raw_app_meta_data = '{"provider": "email", "toutes_demos": true}' where id = tests.id('toutes');
select private.rattacher_aux_demonstrations(null, tests.id('toutes'));

select is(
  (select count(*)::int from plateforme.membres m where m.user_id = tests.id('toutes') and m.role = 'proprietaire' and m.actif),
  (select count(*)::int from plateforme.boutiques where demonstration),
  'le compte marqué est propriétaire de chaque démonstration');
select is(
  (select count(*)::int from plateforme.membres m join plateforme.boutiques b on b.id = m.boutique_id
    where m.user_id = tests.id('toutes') and not b.demonstration),
  0, 'et d''aucune vraie boutique');
select is((select count(*)::int from plateforme.membres where user_id = tests.id('simple')), 0,
  'un compte non marqué n''est rattaché à rien');

insert into plateforme.boutiques (id, slug, nom, statut, demonstration)
  values (tests.nouvel_id('demo-neuve'), 'demo-neuve-171', 'Démo neuve', 'en_preparation', true);
select ok(exists (select 1 from plateforme.membres where boutique_id = tests.id('demo-neuve') and user_id = tests.id('toutes') and role = 'proprietaire'),
  'une démonstration créée : le compte marqué en est propriétaire aussitôt');

insert into plateforme.boutiques (id, slug, nom, statut, demonstration)
  values (tests.nouvel_id('vraie'), 'vraie-171', 'Vraie', 'en_preparation', false);
select ok(not exists (select 1 from plateforme.membres where boutique_id = tests.id('vraie')),
  'une vraie boutique créée : personne n''y est ajouté');
update plateforme.boutiques set demonstration = true where id = tests.id('vraie');
select ok(exists (select 1 from plateforme.membres where boutique_id = tests.id('vraie') and user_id = tests.id('toutes')),
  'devenue démonstration : le compte marqué y entre');

insert into plateforme.domaines (hote, boutique_id, principal) values ('demo-neuve-171.essai.test', tests.id('demo-neuve'), true);
select tests.connecte('toutes');
select ok(exists (select 1 from public.mes_vitrines() where hote = 'demo-neuve-171.essai.test'),
  'mes_vitrines : l''adresse principale d''une boutique dont on est membre');
select tests.connecte('simple');
select is((select count(*)::int from public.mes_vitrines()), 0, 'et rien pour qui n''est membre de rien');

select * from finish();
rollback;
