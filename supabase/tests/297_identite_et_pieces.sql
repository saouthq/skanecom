-- =====================================================================
-- 297 · La pièce d'identité d'un commerçant sans matricule (nadia N076), et les
--       fichiers joints à un ticket (console N008)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

select tests.cree_utilisateur('support_plateforme');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support_plateforme'), 'support');

-- 1. La pièce d'identité : le propriétaire seul.
create function tests.donne(p_genre text default 'cin', p_nom text default 'Nadia Gharbi') returns text language sql as $$
  select format('select public.gestion_enregistrer_identite(%L, %L, %L, %L, %L)', tests.id('A'), p_genre, p_nom, 'Y2hpZmZyZWNoaWZmcmVjaGlmZnJl', '678') $$;
grant execute on function tests.donne(text, text) to authenticated, service_role;
select tests.connecte('multi');
select throws_ok(tests.donne(), '42501', null, 'un administrateur de la boutique ne la donne pas');
select throws_ok(format($$ select public.gestion_identite(%L) $$, tests.id('A')), '42501', null, 'ni ne la voit');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_identite(%L) $$, tests.id('A')), '42501', null, 'le propriétaire d''une autre boutique non plus');
select tests.connecte('proprio_a');
select is(public.gestion_identite(tests.id('A')) -> 'piece', 'null'::jsonb, 'rien de donné encore');
select throws_ok(tests.donne('permis'), '23514', null, 'une pièce inconnue est refusée');
select throws_ok(tests.donne('cin', 'N'), '23514', null, 'sans nom aussi');
select lives_ok(tests.donne(), 'la propriétaire donne sa CIN');
select is((public.gestion_identite(tests.id('A')) -> 'piece') - 'donnee_le', '{"genre": "cin", "nom": "Nadia Gharbi", "fin": "678", "lue_le": null}'::jsonb, 'elle n''en relit que la fin');
select throws_ok('select * from plateforme.identites_facturation', '42501', null, 'la table ne se lit pas');
select tests.service();
select is(public.console_identite(tests.id('support_plateforme'), tests.id('A')) - 'donnee_le', '{"genre": "cin", "nom": "Nadia Gharbi", "fin": "678", "lue_le": null}'::jsonb, 'le support sait qu''elle est là');
select throws_ok(format($$ select public.console_lire_identite(%L, %L) $$, tests.id('support_plateforme'), tests.id('A')), '42501', null, 'mais ne la lit pas');
select is(public.console_lire_identite(tests.id('admin_plateforme'), tests.id('A')) ->> 'chiffre', 'Y2hpZmZyZWNoaWZmcmVjaGlmZnJl', 'un super-administrateur reçoit le chiffré');
select throws_ok(format($$ select public.console_lire_identite(%L, %L) $$, tests.id('admin_plateforme'), tests.id('B')), 'P0002', null, 'rien à lire pour une boutique qui n''a rien donné');
select throws_ok(format($$ select public.console_identite(%L, %L) $$, tests.id('proprio_a'), tests.id('A')), '42501', null, 'un commerçant n''est pas la console');
select tests.connecte('proprio_a');
select isnt(public.gestion_identite(tests.id('A')) #>> '{piece,lue_le}', null, 'la propriétaire voit que SkanEcom l''a lue, et quand');
reset role;
select is((select array_agg(action || ' ' || (apres ->> 'genre') order by id) from plateforme.journal_audit where boutique_id = tests.id('A') and action like 'identite.%'),
  '{"identite.donnee cin","identite.lue cin"}'::text[], 'le journal garde qui l''a donnée et qui l''a lue');
select ok(not exists (select 1 from plateforme.journal_audit where boutique_id = tests.id('A') and (coalesce(apres::text, '') || coalesce(cible, '')) ~ '678|Y2hp'), 'jamais le numéro, ni sa fin');
select ok('plateforme.identites_facturation' in (select tableau from private.effacement_tables()), 'elle part avec les données de la boutique');
select tests.connecte('proprio_a');
select is(public.gestion_retirer_identite(tests.id('A')), true, 'elle la retire quand elle veut');
select is(public.gestion_retirer_identite(tests.id('A')), false, '(une seule fois)');
reset role;

-- 2. Un document joint à un ticket.
create function tests.chemin(p_slug text, p_ext text, p_l text default 'f') returns text language sql immutable as $$ select p_slug || '/assistance/' || p_l || '-' || md5(p_slug || p_ext) || '.' || p_ext $$;
grant execute on function tests.chemin(text, text, text) to authenticated, service_role;
select tests.connecte('proprio_a');
select throws_ok(format($$ select public.gestion_ouvrir_ticket(%L, 'Mon catalogue', 'question', 'Voici le fichier du grossiste.', false, null, %L) $$, tests.id('A'), tests.chemin('essai-a', 'csv')), '23514', null, 'un document que le serveur n''a pas vérifié est refusé');
select throws_ok(format($$ select public.ticket_noter_fichier('essai-a', %L, 'x.csv', 10) $$, tests.chemin('essai-a', 'csv')), '42501', null, 'et un navigateur ne le note pas lui-même');
select tests.service();
select throws_ok(format($$ select public.ticket_noter_fichier('essai-a', %L, 'x.csv', 10) $$, tests.chemin('essai-b', 'csv')), '23514', null, 'ni dans le dossier d''une autre boutique');
select throws_ok(format($$ select public.ticket_noter_fichier('essai-a', %L, 'x.html', 10) $$, tests.chemin('essai-a', 'html')), '23514', null, 'ni une page web');
select lives_ok(format($$ select public.ticket_noter_fichier('essai-a', %L, ' Tarif grossiste.csv ', 2048) $$, tests.chemin('essai-a', 'csv')), 'noté par le serveur');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_ouvrir_ticket(%L, 'Pas le mien', 'question', 'Le fichier d''une autre boutique.', false, null, %L) $$, tests.id('B'), tests.chemin('essai-a', 'csv')), '23514', null, 'une autre boutique ne joint pas le document de A');
select tests.connecte('confirm_a');
create temp table t as select (public.gestion_ouvrir_ticket(tests.id('A'), 'Mon catalogue', 'question', 'Voici le fichier du grossiste.', false, null, tests.chemin('essai-a', 'csv')) ->> 'numero')::integer as n;
grant select on t to authenticated, service_role;
create temp table m as select x from t, jsonb_array_elements(public.gestion_ticket(tests.id('A'), n) -> 'messages') x;
grant select on m to authenticated, service_role;
select is((select x -> 'fichier' from m), '{"nom": "Tarif grossiste.csv", "poids": 2048}'::jsonb, 'le fil dit son nom et son poids');
select is((select x -> 'capture' from m), 'null'::jsonb, 'jamais son adresse');
select is((select public.gestion_ticket_fichier(tests.id('A'), n, (select (x ->> 'id')::uuid from m)) ->> 'nom' from t), 'Tarif grossiste.csv', 'qui a ouvert le ticket le prend');
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_ticket_fichier(%L, %s, %L) $$, tests.id('A'), (select n from t), (select x ->> 'id' from m)), '42501', null, 'un collègue qui ne lit pas le ticket, non');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_ticket_fichier(%L, %s, %L) $$, tests.id('B'), (select n from t), (select x ->> 'id' from m)), 'P0002', null, 'une autre boutique, non plus');
select tests.service();
select is(public.console_ticket_fichier(tests.id('support_plateforme'), (select (x ->> 'id')::uuid from m)) ->> 'chemin', tests.chemin('essai-a', 'csv'), 'SkanEcom le prend');
select throws_ok(format($$ select public.console_ticket_fichier(%L, %L) $$, tests.id('proprio_a'), (select x ->> 'id' from m)), '42501', null, 'la console seulement');
select is(public.console_ticket(tests.id('support_plateforme'), (select n from t)) #>> '{messages,0,fichier,nom}', 'Tarif grossiste.csv', 'le fil de la console le dit aussi');
reset role;
select is((select cible from plateforme.journal_audit where action = 'ticket.fichier_pris' order by id desc limit 1), 'Tarif grossiste.csv', 'le journal garde qui l''a pris');
select tests.service();
select is(public.console_effacer_message(tests.id('support_plateforme'), (select (x ->> 'id')::uuid from m)), tests.chemin('essai-a', 'csv'), 'message effacé : son chemin est rendu, pour retirer le fichier');
reset role;
select is((select count(*) from plateforme.ticket_fichiers where boutique_id = tests.id('A')), 0::bigint, 'et le nom du fichier part avec lui');
-- (une capture marche comme avant)
select is(private.ticket_capture(tests.id('A'), tests.chemin('essai-a', 'png', 'c')), tests.chemin('essai-a', 'png', 'c'), 'une capture se joint comme avant');
select is(private.ticket_fichier('essai-a/assistance/c.png'), null, 'et n''est pas un document');

select * from finish();
rollback;
