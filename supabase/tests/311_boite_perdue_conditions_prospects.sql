-- =====================================================================
-- 311 · Boîte e-mail perdue ; conditions annoncées et relisibles ;
--       du prospect à sa démonstration (alpha, console N076, N079, N086, N089)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

-- ---------------------------------------------------------------------
-- La boîte perdue
-- ---------------------------------------------------------------------

create function pg_temp.h(p_c text) returns text language sql immutable as $$ select repeat(p_c, 64) $$;
create function pg_temp.demande(p_acteur uuid, p_qui uuid, p_nouvelle text, p_rappelee boolean) returns jsonb language sql as $$
  select public.console_adresse_demander(p_acteur, p_qui, tests.id('A'), p_nouvelle, p_rappelee, encode(sha256(random()::text::bytea), 'hex'), encode(sha256(random()::text::bytea), 'hex')) $$;

select tests.cree_utilisateur('support_plateforme');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support_plateforme'), 'support');
update plateforme.contacts_boutiques set email = null where boutique_id = tests.id('A');

select throws_ok($$ select pg_temp.demande(tests.id('support_plateforme'), tests.id('proprio_a'), 'neuve@exemple.tn', true) $$, '42501', null, 'le support ne le fait pas');
select throws_ok($$ select pg_temp.demande(tests.id('admin_plateforme'), tests.id('proprio_a'), 'neuve@exemple.tn', false) $$, '23514', null, 'pas sans avoir rappelé la personne');
select throws_ok($$ select pg_temp.demande(tests.id('admin_plateforme'), tests.id('proprio_b'), 'neuve@exemple.tn', true) $$, '23514', null, 'ni pour quelqu''un d''une autre boutique');
select throws_like(format($$ select pg_temp.demande(tests.id('admin_plateforme'), tests.id('proprio_a'), %L, true) $$, (select email from auth.users where id = tests.id('proprio_b'))),
  '%ouvre déjà un autre compte%', 'une adresse déjà prise est dite à l''administrateur');
select is((select count(*)::int from plateforme.changements_adresse where user_id = tests.id('proprio_a')), 0, 'un refus ne laisse aucune demande');
select is(public.console_adresse_demander(tests.id('admin_plateforme'), tests.id('proprio_a'), tests.id('A'), 'neuve@exemple.tn', true, pg_temp.h('a'), pg_temp.h('b')) ->> 'nouvelle',
  'neuve@exemple.tn', 'après l''avoir rappelée, la demande part');
select is((select (ancienne_le is not null)::text || ' ' || (nouvelle_le is null)::text || ' ' || (autorise_par = tests.id('admin_plateforme'))::text
             from plateforme.changements_adresse where user_id = tests.id('proprio_a')), 'true true true', 'l''ancienne boîte est donnée d''accord par l''administrateur, la nouvelle doit confirmer');
select ok(exists (select 1 from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'compte.adresse_autorisee' and cible = 'neuve@exemple.tn'), 'tracé dans la boutique');
select is(public.compte_adresse_confirmer(pg_temp.h('b')) ->> 'complet', 'true', 'la nouvelle boîte confirme : le changement est complet');

-- ---------------------------------------------------------------------
-- Les conditions de service
-- ---------------------------------------------------------------------

delete from plateforme.conditions_annoncees;
alter table plateforme.conditions_service disable trigger user;
delete from plateforme.conditions_acceptations;
delete from plateforme.conditions_service;
insert into plateforme.conditions_service (version, titre, texte, publie_le) values (1, 'Conditions, un', repeat('Premier texte. ', 20), now() + interval '1 second');
alter table plateforme.conditions_service enable trigger user;
update plateforme.boutiques set demonstration = false, statut = 'active' where id in (tests.id('A'), tests.id('B'));
update plateforme.boutiques set demonstration = true where id not in (tests.id('A'), tests.id('B'));

create temp table c1 as select public.conditions_a_annoncer() as j;
select is((select jsonb_agg(x ->> 'slug' order by x ->> 'slug') from c1, jsonb_array_elements(j) x), '["essai-a", "essai-b"]'::jsonb, 'chaque boutique cliente est à prévenir');
select ok((select jsonb_array_length(x -> 'courriels') > 0 from c1, jsonb_array_elements(j) x where x ->> 'slug' = 'essai-a'), 'avec l''adresse de ses propriétaires');
select is(public.conditions_a_annoncer(), '[]'::jsonb, 'une seule fois');
select public.conditions_non_annoncees(tests.id('A'), 1);
select is(jsonb_array_length(public.conditions_a_annoncer()), 1, 'un envoi raté la rend');

-- A accepte la 1, puis la 2 paraît.
insert into plateforme.conditions_acceptations (boutique_id, version, user_id, qui, au_nom_de) values (tests.id('A'), 1, tests.id('proprio_a'), 'Nadia', 'Essai A SARL');
insert into plateforme.conditions_service (version, titre, texte, changements, publie_le) values (2, 'Conditions, deux', repeat('Second texte. ', 20), 'Le délai change.', now() + interval '2 seconds');
create temp table c2 as select public.conditions_a_annoncer() as j;
select is((select x ->> 'changements' from c2, jsonb_array_elements(j) x where x ->> 'slug' = 'essai-a'), 'Le délai change.', 'la version 2 s''annonce avec ce qui change');
select is((select jsonb_object_agg(x ->> 'slug', x -> 'deja_signe') from c2, jsonb_array_elements(j) x), '{"essai-a": true, "essai-b": false}'::jsonb,
  'B n''a jamais rien signé : l''e-mail ne lui parle pas de ce qui change');
select tests.connecte('proprio_a');
select is(public.gestion_conditions_version(tests.id('A'), 1) ->> 'titre', 'Conditions, un', 'la version acceptée reste relisible');
select is(public.gestion_conditions_version(tests.id('A'), 2), null, 'une version pas acceptée ne se lit pas ainsi');
select throws_ok($$ select public.gestion_conditions_version(tests.id('B'), 1) $$, '42501', null, 'ni celle d''une autre boutique');
select throws_ok('select public.conditions_a_annoncer()', '42501', null, 'un commerçant n''annonce rien');
reset role;

-- ---------------------------------------------------------------------
-- Du prospect à sa démonstration
-- ---------------------------------------------------------------------

update plateforme.boutiques set demonstration = true, nom = 'Dar Essai' where id = tests.id('B');
create temp table pr as select public.console_enregistrer_prospect(tests.id('admin_plateforme'), null,
  '{"nom": "Linge de Souad", "telephone": "20123456", "prochaine_action": "Montrer", "prochaine_le": "2027-01-04", "prochaine_a": "14:30", "demo": "essai-b"}') as id;
select is((select (x ->> 'prochaine_a') || ' ' || (x ->> 'demo') from jsonb_array_elements(public.console_prospects(tests.id('admin_plateforme'))) x where x ->> 'id' = (select id::text from pr)),
  '14:30 essai-b', 'l''heure du rendez-vous et la démonstration à montrer');
select throws_ok($$ select public.console_enregistrer_prospect(tests.id('admin_plateforme'), null, '{"nom": "X", "prochaine_a": "14:30"}') $$, '23514', null, 'une heure sans jour est refusée');
select throws_ok($$ select public.console_enregistrer_prospect(tests.id('admin_plateforme'), null, '{"nom": "X", "demo": "essai-a"}') $$, '23514', null, 'une boutique cliente ne se montre pas');
select ok(exists (select 1 from jsonb_array_elements(public.console_demonstrations(tests.id('admin_plateforme'))) x where x ->> 'slug' = 'essai-b'), 'la liste des démonstrations à montrer');

update plateforme.prospects set demo_id = null, etape = 'contacte' where id = (select id from pr);
select public.console_lier_prospect(tests.id('admin_plateforme'), (select id from pr), tests.id('B'));
select is((select etape || ' ' || (demo_id = tests.id('B'))::text || ' ' || (boutique_id is null)::text from plateforme.prospects where id = (select id from pr)),
  'contacte true true', 'une démonstration préparée pour lui ne le gagne pas');
select public.console_lier_prospect(tests.id('admin_plateforme'), (select id from pr), tests.id('A'));
select is((select etape || ' ' || (boutique_id = tests.id('A'))::text from plateforme.prospects where id = (select id from pr)), 'gagne true', 'sa vraie boutique, si');

select ok((public.site_demander('Le Linge', null, '22987654', null, null, null, null, 'Dar Essai', null) ->> 'nouveau')::boolean, 'une demande du site');
select is((select demo_id from plateforme.prospects where telephone = '+21622987654'), tests.id('B'), 'retient le modèle qui lui plaît');

select * from finish();
rollback;
