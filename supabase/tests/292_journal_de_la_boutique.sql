-- =====================================================================
-- 292 · Le journal de la boutique : sans limite, page par page, et ce que SkanEcom y a touché
-- =====================================================================
begin;
\ir outils.psql

select plan(30);

create function pg_temp.j(p_vue text default 'reglages', p_cles text[] default null, p_genres text[] default null, p_avant bigint default null, p_limite integer default 30)
returns jsonb language sql as $$ select public.gestion_journal(tests.id('A'), p_vue, p_cles, p_genres, p_avant, p_limite) $$;
create function pg_temp.actions(p jsonb) returns text language sql as $$ select string_agg(l ->> 'action', ' ' order by o) from jsonb_array_elements(p -> 'lignes') with ordinality x(l, o) $$;
grant execute on all functions in schema pg_temp to authenticated;
create function tests.adresse(p_nom text) returns text language sql stable security definer set search_path = '' as $$ select lower(u.email::text) from auth.users u where u.id = tests.id(p_nom) $$;
grant execute on function tests.adresse(text) to authenticated;

-- ---------------------------------------------------------------------
-- Vingt changements plus tard, les premiers se lisent encore
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.raison_sociale": "Chez Nadia", "legal.adresse": "14 rue de l''Olivier"}');
select public.gestion_enregistrer_reglages(tests.id('A'), jsonb_build_object('commande.max_pieces', 100 + g)) from generate_series(1, 20) g;
select is(jsonb_array_length(pg_temp.j('reglages', '{legal.raison_sociale,legal.email}') -> 'lignes'), 1, 'la page des informations légales retrouve son changement');
select is(pg_temp.j('reglages', '{legal.raison_sociale}') #>> '{lignes,0,apres,legal.raison_sociale}', 'Chez Nadia', 'avec ce qui a changé');
select is(jsonb_array_length(pg_temp.j('reglages', '{legal.email}') -> 'lignes'), 0, 'une clé jamais touchée : rien');
select is(jsonb_array_length(pg_temp.j('reglages', null, null, null, 15) -> 'lignes'), 15, 'quinze à la fois');
select is(jsonb_array_length(pg_temp.j('reglages', null, null, (pg_temp.j('reglages', null, null, null, 15) ->> 'suite')::bigint, 15) -> 'lignes'), 6, 'la suite se lit');
select is(pg_temp.j('reglages', null, null, (pg_temp.j('reglages', null, null, null, 15) ->> 'suite')::bigint, 15) ->> 'suite', null, 'et elle finit');
select is(pg_temp.j('reglages') #>> '{lignes,0,qui}', 'membre', 'signé d''un membre');
select is(pg_temp.j('reglages') #>> '{lignes,0,auteur}', tests.adresse('proprio_a'), 'de son adresse (l''écran y met son nom)');
select public.gestion_enregistrer_zone(tests.id('A'), null, 'Sahel', 7000, null, null, true) is not null as zone_creee \gset
select is(pg_temp.actions(pg_temp.j('reglages', '{livraison.mode_frais}', '{reglages.zone}')), 'reglages.zone', 'une page porte aussi ses gestes : les zones de la livraison');

-- ---------------------------------------------------------------------
-- SkanEcom agit depuis sa console, puis par un accès ouvert
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.journal_audit (acteur, boutique_id, action, cible) values
  (tests.id('admin_plateforme'), tests.id('A'), 'boutique.formule', 'pro'),
  (tests.id('admin_plateforme'), tests.id('A'), 'note.ajouter', 'Client difficile'),
  (tests.id('admin_plateforme'), tests.id('A'), 'module.activer', 'promotions'),
  (null, tests.id('A'), 'soldes.terminer', 'x');
select tests.connecte('proprio_a');
select is(pg_temp.actions(pg_temp.j('skanecom')), 'module.activer boutique.formule', 'ce que SkanEcom a fait, sans ses notes internes');
select is(pg_temp.j('skanecom') #>> '{lignes,0,qui}', 'skanecom', 'signé SkanEcom');
select is(pg_temp.j('skanecom') #>> '{lignes,0,auteur}', null, 'jamais de l''adresse de son employé');
select is(pg_temp.j('tout') #>> '{lignes,0,qui}', 'systeme', '« tout » : une tâche de fond n''est signée de personne');
select ok(pg_temp.actions(pg_temp.j('tout', null, null, null, 100)) like 'soldes.terminer module.activer boutique.formule reglages.zone reglages.modifier%', '« tout » mêle l''équipe, SkanEcom et les tâches de fond');
select ok(pg_temp.actions(pg_temp.j('tout', null, null, null, 100)) not like '%note.%', 'jamais une note interne');
select is(public.gestion_noms_equipe(tests.id('A')) ->> tests.adresse('admin_plateforme'), 'SkanEcom', 'les autres historiques signent aussi « SkanEcom »');

-- Un accès de l'assistance, en modification
reset role;
create function tests.connecte_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', tests.id('admin_plateforme'), 'role', 'authenticated', 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', 'password'), json_build_object('method', 'totp')))::text, true);
end $$;
create function tests.derniere(p_genre text) returns plateforme.journal_audit language sql stable security definer set search_path = '' as $$
  select j from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = p_genre order by j.id desc limit 1 $$;
create function tests.combien(p_genre text) returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action like p_genre $$;
grant execute on function tests.connecte_admin(), tests.derniere(text), tests.combien(text) to authenticated, service_role;
select tests.service();
select isnt(public.console_ouvrir_support(tests.id('admin_plateforme'), tests.id('A'), 'admin', 'Corriger le prix à sa demande', 60), null, 'l''assistance ouvre un accès');

-- L'équipe change un prix : rien de plus au journal
reset role; select tests.connecte('proprio_a');
select public.gestion_enregistrer_variante(tests.id('A'), tests.id('variante_a'), 180000, null, 2, true, 1);
select is(tests.combien('support.article'), 0::bigint, 'l''équipe garde ses historiques habituels');
-- SkanEcom change le même : c'est noté, avant et après
reset role; select tests.connecte_admin();
select public.gestion_enregistrer_variante(tests.id('A'), tests.id('variante_a'), 175000, null, 2, true, 1);
select is((tests.derniere('support.article')).apres ->> 'prix_millimes', '175000', 'SkanEcom change un prix pendant son accès : noté');
select is((tests.derniere('support.article')).avant ->> 'prix_millimes', '180000', 'avec l''ancien');
select ok((tests.derniere('support.article')).cible like (select nom_fr from public.produits where id = tests.id('produit_a')) || '%', 'et le nom de l''article');
-- (le réglage de la transaction : un vrai appel suivant en ouvre une autre)
select set_config('skanecom.support_vu', '', true);
select is(tests.combien('support.article'), 1::bigint, 'une ligne par geste, même si l''article et sa version bougent ensemble');
update public.produits set updated_at = now() where false;
select public.gestion_enregistrer_reglages(tests.id('A'), '{"legal.echanges": "Échange sous 7 jours"}');
reset role; select tests.connecte('proprio_a');
select is(pg_temp.j('skanecom', null, null, null, 1) #>> '{lignes,0,apres,legal.echanges}', 'Échange sous 7 jours', 'la phrase d''échange changée par SkanEcom');
select is(pg_temp.j('reglages', '{legal.echanges}') #>> '{lignes,0,qui}', 'skanecom', 'se lit aussi sur la page légale, signée SkanEcom');
select ok(pg_temp.actions(pg_temp.j('skanecom')) like 'reglages.modifier support.article support.ouvert%', 'et tout son passage est au journal de la boutique');
-- Beaucoup d'un coup : une ligne, un nombre
reset role; select tests.connecte_admin(); select set_config('skanecom.support_vu', '', true);
reset role;
select set_config('request.jwt.claims', json_build_object('sub', tests.id('admin_plateforme'), 'role', 'authenticated')::text, true);
update public.variantes set prix_millimes = prix_millimes + 1000 where boutique_id = tests.id('A');
select is((tests.derniere('support.article')).apres, jsonb_build_object('geste', 'modifie', 'nombre', (select count(*) from public.variantes where boutique_id = tests.id('A'))), 'plusieurs articles d''un geste : leur nombre');
select is((tests.derniere('support.article')).cible, null, 'sans en nommer un');

-- ---------------------------------------------------------------------
-- Qui lit quoi
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_journal(tests.id('A')) $$, '42501', null, 'le patron d''une autre boutique ne lit rien');
reset role; select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_journal(tests.id('A')) $$, 'l''équipe lit les réglages');
select throws_ok($$ select public.gestion_journal(tests.id('A'), 'tout') $$, '42501', null, 'mais pas tout : le journal entier est à la direction');

select * from finish();
rollback;
