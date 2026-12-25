-- =====================================================================
-- 465 · Le commerçant qui n'appelle pas ses clients (alpha, console N121 ;
--       …_rappel_au_commercant)
-- =====================================================================
begin;
\ir outils.psql

select plan(59);

create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.commande(p_nom text, p_le timestamptz, p_montant integer default 43000) returns void language plpgsql security definer as $$
begin
  -- Passée par un client : personne de l'équipe n'y est encore.
  perform set_config('request.jwt.claims', '', true);
  insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('c_' || p_nom), tests.id('A'), 'Moncef Ayari', '+2162' || lpad((abs(hashtext(p_nom)) % 10000000)::text, 7, '0'));
  insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at)
    values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('c_' || p_nom), 'recue', 'Moncef Ayari', '+21620318745', '27 rue Ibn El Jazzar', 'Tunis', 'tunis', p_montant - 8000, 8000, p_montant, p_le);
end $$;
create function pg_temp.avant(p_quand text, p_jours integer) returns text language sql security definer as $$
  select to_char(private.jours_ouvres_avant(tests.id('A'), p_quand::timestamptz, p_jours) at time zone 'Africa/Tunis', 'DY DD/MM HH24:MI') $$;
create function pg_temp.passe(p_quand timestamptz) returns integer language sql security definer as $$ select public.commandes_attente_rappeler(p_quand) $$;
create function pg_temp.rappel() returns jsonb language sql security definer as $$ select private.rappel_commandes(tests.id('A')) $$;
create function pg_temp.files() returns text language sql security definer as $$
  select (select count(*) from public.courriels_equipe where boutique_id = tests.id('A') and genre = 'attente') || '/' || (select count(*) from plateforme.notifications where boutique_id = tests.id('A') and genre = 'attente') $$;
create function pg_temp.partis() returns jsonb language sql security definer as $$ select public.courriels_equipe_file(tests.id('A'), 50) $$;
-- Un mercredi passé, à dix heures : la boutique travaille, quel que soit le jour où ce fichier se joue.
create function pg_temp.mercredi(p_plus text default '0') returns timestamptz language sql as $$
  select ((date_trunc('week', now() - interval '8 days') + interval '2 days 10 hours')::timestamp + p_plus::interval) at time zone 'Africa/Tunis' $$;

update public.commandes set statut = 'annulee' where boutique_id = tests.id('A') and statut in ('a_arbitrer', 'recue');
delete from public.courriels_equipe where boutique_id = tests.id('A');
delete from public.reglages where boutique_id = tests.id('A') and cle like 'livraison.jours%';

-- ---------------------------------------------------------------------
-- 1. Les jours ouvrés, à l'envers
-- ---------------------------------------------------------------------
select is(pg_temp.avant('2027-01-20 10:00+01', 2), 'MON 18/01 10:00', 'mercredi, deux jours ouvrés avant : lundi à la même heure');
select is(pg_temp.avant('2027-01-19 10:00+01', 2), 'FRI 15/01 10:00', 'mardi : vendredi, le week-end ne compte pas');
select is(pg_temp.avant('2027-01-18 10:00+01', 1), 'FRI 15/01 10:00', 'lundi, un jour : vendredi');
select is(pg_temp.avant('2027-01-04 10:00+01', 1), 'THU 31/12 10:00', 'le 1er janvier est férié');
select pg_temp.regle('livraison.jours_feries', 'false');
select is(pg_temp.avant('2027-01-04 10:00+01', 1), 'FRI 01/01 10:00', 'sauf pour qui travaille les jours fériés');
select pg_temp.regle('livraison.jours_fermes', '"2027-01-18/2027-01-19 Inventaire"');
select is(pg_temp.avant('2027-01-20 10:00+01', 1), 'FRI 15/01 10:00', 'fermée lundi et mardi : vendredi');
select ok(not private.jour_ouvre(tests.id('A'), '2027-01-19') and private.jour_ouvre(tests.id('A'), '2027-01-20') and not private.jour_ouvre(tests.id('A'), '2027-01-23'),
  'un jour fermé, un jour travaillé, un samedi');
delete from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.jours_fermes';

-- ---------------------------------------------------------------------
-- 2. Éteint d'office pour une boutique qui existe, allumé pour une neuve
-- ---------------------------------------------------------------------
select is((select type_valeur || ' ' || (defaut #>> '{}') || ' ' || public || ' ' || (choix_possibles #>> '{}') from plateforme.reglages_catalogue where cle = 'commande.rappel_equipe_jours'),
  'choix jamais false ["jamais", "1", "2", "3"]', 'jamais, 1, 2 ou 3 jours ; éteint ; la vitrine n''en sait rien');
select pg_temp.commande('vieille', now() - interval '12 days');
select is(pg_temp.rappel(), null, 'éteint : aucun rappel');
select is(pg_temp.passe(pg_temp.mercredi()), 0, 'éteint : la tâche passe son chemin');
select tests.service();
select lives_ok($$ select public.console_creer_boutique(tests.id('admin_plateforme'), 'toute-neuve', 'Toute Neuve', 'toute-neuve.tn') $$, 'une boutique neuve');
reset role;
select is((select r.valeur #>> '{}' from public.reglages r join plateforme.boutiques b on b.id = r.boutique_id where b.slug = 'toute-neuve' and r.cle = 'commande.rappel_equipe_jours'), '2', 'elle se rappelle à deux jours');
select throws_ok($$ select pg_temp.regle('commande.rappel_equipe_jours', '"7"') $$, '23514', null, 'sept jours : refusé');

-- ---------------------------------------------------------------------
-- 3. Proposé dans « Aujourd'hui »
-- ---------------------------------------------------------------------
select pg_temp.commande('hier', now() - interval '20 minutes', 60000);
select tests.connecte('proprio_a');
select is(public.gestion_aujourdhui(tests.id('A')) #>> '{rappel,nombre}', '1', 'éteint, une commande attend : proposé au propriétaire');
reset role; select tests.connecte('confirm_a');
select is(public.gestion_aujourdhui(tests.id('A')) -> 'rappel', 'null'::jsonb, 'pas à qui ne peut pas l''allumer');
reset role;
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_rappel_choisir(tests.id('A'), '2') $$, '42501', null, 'ni l''allumer');
reset role; select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_rappel_choisir(tests.id('A'), 'jamais') $$, '« Non merci »');
select is(public.gestion_aujourdhui(tests.id('A')) -> 'rappel', 'null'::jsonb, 'on ne redemande pas');
select public.gestion_rappel_choisir(tests.id('A'), '2');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"commande.rappel_equipe_jours": "jamais"}'), 1, 'éteint depuis les réglages');
select is(public.gestion_aujourdhui(tests.id('A')) -> 'rappel', 'null'::jsonb, 'c''est un choix aussi : on ne redemande pas');
reset role;
select is((select string_agg(coalesce(apres ->> 'commande.rappel_equipe_jours', '?'), ',' order by id) from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'reglages.modifier'), '2,jamais', 'le journal dit les deux changements, pas le refus');
delete from public.reglages where boutique_id = tests.id('A') and cle = 'commande.rappel_equipe_jours';
update public.commandes set created_at = now() - interval '20 minutes' where id = tests.id('vieille');
select tests.connecte('proprio_a');
select is(public.gestion_aujourdhui(tests.id('A')) -> 'rappel', 'null'::jsonb, 'deux commandes de tout à l''heure : rien à proposer');
reset role;
update public.commandes set created_at = now() - interval '12 days' where id = tests.id('vieille');

-- ---------------------------------------------------------------------
-- 4. Le rappel : combien, pour combien, depuis quand
-- ---------------------------------------------------------------------
select pg_temp.regle('commande.rappel_equipe_jours', '"2"');
select pg_temp.commande('vieille2', now() - interval '9 days', 100000);
select is(pg_temp.rappel() - 'depuis', '{"nombre": 2, "montant_millimes": 143000, "autres": 1, "jours": 2}'::jsonb, 'deux attendent depuis plus de deux jours, une est récente');
select is((pg_temp.rappel() ->> 'depuis')::timestamptz, now() - interval '12 days', 'la plus ancienne');
update public.commandes set created_at = private.jours_ouvres_avant(tests.id('A'), now(), 2) + interval '1 hour' where id = tests.id('hier');
select pg_temp.regle('commande.rappel_equipe_jours', '"1"');
select is((pg_temp.rappel() ->> 'nombre')::int, 3, 'réglé à un jour : la commande d''avant-hier est du rappel');
select pg_temp.regle('commande.rappel_equipe_jours', '"3"');
select is((pg_temp.rappel() ->> 'nombre')::int, 2, 'réglé à trois jours : la commande d''avant-hier n''en est pas encore');
select pg_temp.regle('commande.rappel_equipe_jours', '"2"');
select is((select count(*) from plateforme.appareils where boutique_id = tests.id('A')), 0::bigint, 'aucun téléphone abonné');
select is(pg_temp.passe(pg_temp.mercredi('-90 minutes')), 0, 'à 8 h 30 : trop tôt');
select is(pg_temp.passe(pg_temp.mercredi('8 hours')), 0, 'à 18 h : trop tard');
select is(pg_temp.passe(pg_temp.mercredi('3 days')), 0, 'un samedi : jamais');
select is(pg_temp.files(), '0/0', 'rien en file');
update public.commandes set created_at = now() - interval '40 days' where id in (tests.id('vieille'), tests.id('vieille2'));
select is(pg_temp.passe(pg_temp.mercredi()), 1, 'mercredi, 10 h : une boutique rappelée');
select is(pg_temp.files(), '1/0', 'un e-mail, sans téléphone abonné');
select is(pg_temp.passe(pg_temp.mercredi('1 hour')), 0, 'à 11 h : une fois par jour');
select is(pg_temp.files(), '1/0', 'toujours un seul');

-- L'e-mail se compte au moment de partir, et va à ceux qui décident.
create temp table file as select pg_temp.partis() as j;
select is((select j #>> '{0,genre}' || ' ' || (j #>> '{0,demande,nombre}') || ' ' || (j #>> '{0,demande,montant_millimes}') from file), 'attente 2 143000', 'la file donne le compte et la somme');
select is((select j #> '{0,a}' from file), (select jsonb_agg(distinct u.email order by u.email) from plateforme.membres m join auth.users u on u.id = m.user_id where m.boutique_id = tests.id('A') and m.actif and m.role in ('proprietaire', 'admin')), 'au propriétaire et aux administrateurs');
select public.courriels_equipe_noter((select (j #>> '{0,id}')::bigint from file), true);

-- Le lendemain, tant que rien n'est fait ; traité avant l'envoi, rien ne part.
insert into plateforme.appareils (boutique_id, user_id, endpoint, p256dh, auth) values
  (tests.id('A'), tests.id('proprio_a'), 'https://fcm.googleapis.com/fcm/send/essai-1', repeat('a', 87), repeat('b', 22)),
  (tests.id('A'), tests.id('confirm_a'), 'https://fcm.googleapis.com/fcm/send/essai-2', repeat('c', 87), repeat('d', 22)),
  (tests.id('A'), tests.id('prepa_a'), 'https://fcm.googleapis.com/fcm/send/essai-3', repeat('e', 87), repeat('f', 22));
select is(pg_temp.passe(pg_temp.mercredi('1 day')), 1, 'jeudi : un nouveau rappel');
select is(pg_temp.files(), '2/1', 'l''e-mail, et le téléphone');
-- (une notification de plus d'une heure ne part plus : celle de ce jeudi passé se joue maintenant)
update plateforme.notifications set cree_le = now() where boutique_id = tests.id('A') and genre = 'attente';
create temp table pousse as select public.push_file(tests.id('A'), 20) as j;
select is((select jsonb_array_length(x -> 'appareils') || ' ' || (x #>> '{faits,nombre}') from pousse, jsonb_array_elements(j) x where x ->> 'genre' = 'attente'), '2 2', 'au propriétaire et à qui confirme, pas à la préparation');
insert into public.confirmations (boutique_id, commande_id, canal, resultat, auteur_id) values
  (tests.id('A'), tests.id('vieille'), 'appel', 'injoignable', tests.id('confirm_a')), (tests.id('A'), tests.id('vieille2'), 'appel', 'injoignable', tests.id('confirm_a'));
select is(pg_temp.rappel(), null, 'appelées, même sans réponse : l''équipe s''en occupe');
select is(pg_temp.partis(), '[]'::jsonb, 'l''e-mail de jeudi n''a plus rien à dire : il ne part pas');
select is((select string_agg(etat, ',' order by id) from public.courriels_equipe where boutique_id = tests.id('A') and genre = 'attente'), 'fait,sans_objet', 'et la file le retient');
delete from public.confirmations where boutique_id = tests.id('A') and commande_id in (tests.id('vieille'), tests.id('vieille2'));

-- ---------------------------------------------------------------------
-- 5. Jamais une démonstration, ni une boutique suspendue, fermée ou en préparation
-- ---------------------------------------------------------------------
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select is(pg_temp.passe(pg_temp.mercredi('7 days')), 0, 'une démonstration : jamais');
update plateforme.boutiques set demonstration = false, statut = 'suspendue' where id = tests.id('A');
select is(pg_temp.passe(pg_temp.mercredi('7 days')), 0, 'suspendue : jamais');
update plateforme.boutiques set statut = 'fermee' where id = tests.id('A');
select is(pg_temp.passe(pg_temp.mercredi('7 days')), 0, 'fermée : jamais');
update plateforme.boutiques set statut = 'en_preparation' where id = tests.id('A');
select is(pg_temp.passe(pg_temp.mercredi('7 days')), 0, 'pas encore ouverte : jamais');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select pg_temp.regle('livraison.jours_fermes', to_jsonb(to_char(pg_temp.mercredi('7 days'), 'YYYY-MM-DD') || '/' || to_char(pg_temp.mercredi('8 days'), 'YYYY-MM-DD') || ' Congés')::text);
select is(pg_temp.passe(pg_temp.mercredi('7 days')), 0, 'un jour fermé : pas de rappel');
select is(pg_temp.passe(pg_temp.mercredi('9 days')), 1, 'à la reprise : le rappel');
delete from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.jours_fermes';

-- ---------------------------------------------------------------------
-- 6. La console, dès le deuxième jour ouvré
-- ---------------------------------------------------------------------
alter table public.commande_evenements disable trigger user;
delete from public.commande_evenements where boutique_id = tests.id('A');
delete from public.confirmations where boutique_id = tests.id('A');
select ok((private.commandes_en_attente(tests.id('A')) ->> 'limite_muette')::timestamptz between now() - interval '4 days' and now() - interval '2 days', 'deux jours ouvrés, trois jours au plus tard');
select is(private.commandes_en_attente(tests.id('A')) ->> 'a_confirmer_millimes', '203000', 'ce que valent les commandes à confirmer');
select is(private.commandes_en_attente(tests.id('A')) #>> '{equipe,rappel}', '2', 'la console sait si la boutique se rappelle ses commandes');
select ok((private.commandes_en_attente(tests.id('A')) #>> '{equipe,rappele_le}') is not null, 'et quand le dernier rappel est parti');
insert into plateforme.surveillance_passages (debut, declencheur) values (now(), 'heure');
create function pg_temp.alerte() returns text language sql as $$
  select string_agg(detail, '|') from plateforme.surveillance_releves where genre = 'commandes' and boutique_id = tests.id('A') $$;
update public.commandes set created_at = private.limite_muette(tests.id('A')) + interval '1 minute' where boutique_id = tests.id('A') and statut = 'recue';
select private.surveillance_commandes((select max(id) from plateforme.surveillance_passages));
select is(pg_temp.alerte(), null, 'une minute avant les deux jours ouvrés : pas d''alerte');
update public.commandes set created_at = private.limite_muette(tests.id('A')) - interval '1 minute' where id = tests.id('vieille');
select private.surveillance_commandes((select max(id) from plateforme.surveillance_passages));
select ok(pg_temp.alerte() like '3 à confirmer%', 'une minute après : la surveillance l''écrit');
select ok(pg_temp.alerte() like '%Rappel envoyé à la boutique le %', 'et dit que la boutique a été rappelée');

-- ---------------------------------------------------------------------
-- 7. Les droits, et la date d'arrivée qui compte toujours pareil
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.commandes_attente_rappeler(timestamptz)', 'execute') and not has_function_privilege('anon', 'public.commandes_attente_rappeler(timestamptz)', 'execute'), 'la tâche n''est qu''au serveur');
select ok(not has_function_privilege('authenticated', 'private.rappel_commandes(uuid, timestamptz)', 'execute') and not has_function_privilege('service_role', 'private.commandes_oubliees(uuid, timestamptz)', 'execute'), 'le reste, à la base');
select ok(not exists (select 1 from pg_proc where proname in ('arrivee_prevue', 'jours_ouvres_avant', 'jour_ouvre') and prosrc ~ '03-20'), 'la date d''arrivée annoncée et le rappel lisent les mêmes jours fermés');

select * from finish();
rollback;
