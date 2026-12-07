-- =====================================================================
-- 183 · L'assistance : les tickets entre une boutique et SkanEcom
--       (ouvrir, répondre, note interne, états, qui voit quoi, journal),
--       et le nom que chacun se donne à la place de son adresse.
-- =====================================================================
begin;
\ir outils.psql

select plan(49);

delete from plateforme.tickets;
-- Les adresses des comptes d'essai, lues une fois (les rôles connectés ne lisent pas auth.users).
create temp table adr on commit drop as
  select n as nom, (select lower(u.email::text) from auth.users u where u.id = tests.id(n)) as email
    from unnest(array['prepa_a', 'confirm_a', 'proprio_b']) n;
grant select on adr to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Le nom d'un membre
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select is(public.mon_profil() ->> 'nom', null, 'au départ, personne n''a dit son nom');
select throws_like($$ select public.mon_profil_enregistrer('X') $$, 'Votre nom%', 'un nom d''une lettre est refusé');
select throws_like($$ select public.mon_profil_enregistrer('moi@exemple.tn') $$, 'Votre nom%', 'une adresse n''est pas un nom');
select is(public.mon_profil_enregistrer('  Karim   Ben Salah ') ->> 'nom', 'Karim Ben Salah', 'le nom est rangé');
select is(public.gestion_noms_equipe(tests.id('A')) ->> (select email from adr where nom = 'prepa_a'),
  'Karim Ben Salah', 'l''équipe lit son nom par son adresse');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_noms_equipe(tests.id('A')) $$, null, null, 'pas l''équipe d''une autre boutique');

-- ---------------------------------------------------------------------
-- La boutique ouvre un ticket
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_like($$ select public.gestion_ouvrir_ticket(tests.id('A'), 'Le', 'probleme', 'Le scanner ne lit plus rien depuis ce matin') $$,
  'Dites en quelques mots%', 'un sujet de deux lettres est refusé');
select throws_like($$ select public.gestion_ouvrir_ticket(tests.id('A'), 'Le scanner', 'probleme', 'Bof') $$,
  'Décrivez ce qui se passe%', 'un message de trois lettres est refusé');
select throws_like($$ select public.gestion_ouvrir_ticket(tests.id('A'), 'Ma facture', 'abonnement', 'Je veux changer de formule ce mois-ci') $$,
  'L''abonnement se discute%', 'l''abonnement n''est pas l''affaire de la préparation');
select throws_like($$ select public.gestion_ouvrir_ticket(tests.id('A'), 'Le scanner', 'probleme', 'Le scanner ne lit plus rien', false, null, 'b/assistance/c-00000000000000000000000000000000.jpg') $$,
  'Capture refusée%', 'une capture hors du dossier de la boutique est refusée');
create temp table tk on commit drop as
  select public.gestion_ouvrir_ticket(tests.id('A'), '  Le scanner   ne lit plus ', 'probleme',
    E'  Depuis ce matin, le scanner de la réception ne lit plus rien.\n\n\n\n\nLe téléphone vibre mais rien ne s''affiche.  ', true, '/gestion/a/produits/reception') as r;
grant select on tk to service_role;
select is((select r ->> 'bloquant' from tk), 'true', 'la préparation ouvre un ticket, marqué bloquant');
select ok((select not (r ? 'prevenir') from tk),
  'il ne rend plus les adresses de l''équipe SkanEcom : le serveur les lit avec sa clé (migration …_audit_donnees)');
select is((select r ->> 'auteur' from tk), 'Karim Ben Salah', 'et qui l''a écrit, par son nom');
reset role;
select is((select array[t.sujet, t.etat, t.dernier_cote, t.page] from plateforme.tickets t where t.numero = (select (r ->> 'numero')::int from tk)),
  array['Le scanner ne lit plus', 'ouvert', 'boutique', '/gestion/a/produits/reception'], 'le sujet rangé, l''état ouvert, la page d''où il vient');
select is((select m.texte from plateforme.ticket_messages m join plateforme.tickets t on t.id = m.ticket_id where t.numero = (select (r ->> 'numero')::int from tk)),
  E'Depuis ce matin, le scanner de la réception ne lit plus rien.\n\nLe téléphone vibre mais rien ne s''affiche.', 'le message sans ses lignes vides en trop');
select ok(exists (select 1 from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action = 'ticket.ouvrir'), 'le journal garde l''ouverture');

-- Un ticket d'abonnement, par le propriétaire : la préparation ne le voit pas.
select tests.connecte('proprio_a');
create temp table tka on commit drop as
  select public.gestion_ouvrir_ticket(tests.id('A'), 'Changer de formule', 'abonnement', 'Je voudrais passer à la formule au-dessus dès ce mois.', true) as r;
grant select on tka to service_role;
select is((select r ->> 'bloquant' from tka), 'false', '« bloquant » ne vaut que pour un problème');
select is((public.gestion_tickets(tests.id('A')) -> 'compteurs' ->> 'en_cours')::int, 2, 'le propriétaire voit les deux tickets');
select tests.connecte('prepa_a');
select is((public.gestion_tickets(tests.id('A')) -> 'compteurs' ->> 'en_cours')::int, 1, 'la préparation ne voit pas celui de l''abonnement');
select throws_like(format($$ select public.gestion_ticket(tests.id('A'), %s) $$, (select r ->> 'numero' from tka)),
  'Ticket introuvable%', 'ni par son numéro');
select tests.connecte('proprio_b');
select throws_ok(format($$ select public.gestion_ticket(tests.id('A'), %s) $$, (select r ->> 'numero' from tk)), null, null,
  'une autre boutique ne lit pas ce ticket');
select throws_like(format($$ select public.gestion_ticket(tests.id('B'), %s) $$, (select r ->> 'numero' from tk)),
  'Ticket introuvable%', 'pas même en donnant sa propre boutique');

-- ---------------------------------------------------------------------
-- SkanEcom répond
-- ---------------------------------------------------------------------
select tests.service();
select throws_ok(format($$ select public.console_tickets(%L) $$, tests.id('proprio_a')), '42501', null,
  'un propriétaire de boutique n''ouvre pas la file de SkanEcom');
select is(public.console_tickets_etat(tests.id('admin_plateforme')), '{"a_traiter": 2, "bloquants": 1}'::jsonb, 'la console compte ce qui l''attend');
select is((public.console_tickets(tests.id('admin_plateforme')) -> 'tickets' -> 0 ->> 'numero'), (select r ->> 'numero' from tk),
  'le bloquant passe en tête de la file');
select is((public.console_tickets(tests.id('admin_plateforme')) -> 'tickets' -> 0 ->> 'non_lu'), 'true', 'pas encore lu');
select is((public.console_ticket(tests.id('admin_plateforme'), (select (r ->> 'numero')::int from tk)) -> 'boutique' ->> 'autres')::int, 1,
  'le ticket dit combien d''autres la boutique a en cours');
select is((public.console_tickets(tests.id('admin_plateforme')) -> 'tickets' -> 0 ->> 'non_lu'), 'false', 'ouvert : lu');
select lives_ok(format($$ select public.console_etat_ticket(%L, %s, 'pris') $$, tests.id('admin_plateforme'), (select r ->> 'numero' from tk)),
  '« Je m''en occupe »');
select is((public.console_repondre_ticket(tests.id('admin_plateforme'), (select (r ->> 'numero')::int from tk),
  'Le téléphone est sous Android 9 : à vérifier avec lui.', true) ->> 'prevenir'), '[]', 'une note interne ne prévient personne');
create temp table rp on commit drop as
  select public.console_repondre_ticket(tests.id('admin_plateforme'), (select (r ->> 'numero')::int from tk),
    'Bonjour, quel téléphone utilisez-vous, et avec quel navigateur ?') as r;
grant select on rp to service_role;
select is((select r -> 'prevenir' from rp), (select jsonb_build_array(email) from adr where nom = 'prepa_a'),
  'la réponse s''annonce à celui qui a écrit');
select throws_like(format($$ select public.console_repondre_ticket(%L, %s, '   ') $$, tests.id('admin_plateforme'), (select r ->> 'numero' from tk)),
  'Écrivez votre réponse%', 'une réponse vide est refusée');
reset role;
select is((select array[t.etat, t.dernier_cote, (t.premiere_reponse_le is not null)::text, (t.pris_par = tests.id('admin_plateforme'))::text]
             from plateforme.tickets t where t.numero = (select (r ->> 'numero')::int from tk)),
  array['attente', 'skanecom', 'true', 'true'], 'le ticket attend la boutique ; la première réponse est datée, le ticket pris');

-- La boutique lit : pas la note interne, et SkanEcom sans nom.
select tests.connecte('prepa_a');
select is((public.gestion_tickets_etat(tests.id('A')) ->> 'a_lire')::int, 1, 'le menu de la boutique annonce une réponse à lire');
create temp table fil on commit drop as select public.gestion_ticket(tests.id('A'), (select (r ->> 'numero')::int from tk)) as r;
select is((select jsonb_agg(coalesce(m ->> 'evenement', m ->> 'cote')) from fil, jsonb_array_elements(r -> 'messages') m),
  '["boutique", "pris", "skanecom"]'::jsonb, 'le fil : son message, « pris en charge », la réponse ; pas la note interne');
select is((select m ->> 'auteur' from fil, jsonb_array_elements(r -> 'messages') m where m ->> 'cote' = 'skanecom' and m ->> 'evenement' is null),
  null, 'la boutique ne lit pas qui, chez SkanEcom, a répondu');
select is((public.gestion_tickets_etat(tests.id('A')) ->> 'a_lire')::int, 0, 'lu : plus rien à lire');

-- Elle répond : le ticket repart chez SkanEcom. Puis elle le clôt, puis le rouvre en écrivant.
select tests.connecte('confirm_a');
select is((public.gestion_repondre_ticket(tests.id('A'), (select (r ->> 'numero')::int from tk), 'Un Samsung A12, avec Chrome.') ->> 'rouvert'), 'false',
  'un autre membre de l''équipe répond');
reset role;
select is((select t.etat from plateforme.tickets t where t.numero = (select (r ->> 'numero')::int from tk)), 'en_cours', 'le ticket repart chez SkanEcom');
select tests.service();
select is((public.console_repondre_ticket(tests.id('admin_plateforme'), (select (r ->> 'numero')::int from tk), 'Corrigé : rechargez la page.', false, 'resolu')
  -> 'prevenir'), (select jsonb_agg(email order by email) from adr where nom in ('prepa_a', 'confirm_a')),
  'résolu en répondant : les deux qui ont écrit sont prévenus');
select tests.connecte('prepa_a');
select is((public.gestion_tickets(tests.id('A'), 'resolus') -> 'tickets' -> 0 ->> 'etat'), 'resolu', 'il passe parmi les résolus');
select is((public.gestion_repondre_ticket(tests.id('A'), (select (r ->> 'numero')::int from tk), 'Ça recommence ce soir.') ->> 'rouvert'), 'true',
  'écrire sur un ticket résolu le rouvre');
select lives_ok(format($$ select public.gestion_resoudre_ticket(tests.id('A'), %s) $$, (select r ->> 'numero' from tk)), '« C''est réglé » : la boutique le clôt');
reset role;
select is((select array_agg(m.evenement order by m.cree_le) from plateforme.ticket_messages m join plateforme.tickets t on t.id = m.ticket_id
            where t.numero = (select (r ->> 'numero')::int from tk) and m.evenement is not null),
  array['pris', 'resolu', 'rouvert', 'resolu'], 'le fil garde chaque étape, dans l''ordre');
select is((select count(*)::int from plateforme.journal_audit j where j.boutique_id = tests.id('A') and j.action like 'ticket.%'), 10,
  'et le journal chaque geste (2 ouvertures, 1 prise, 1 note, 4 réponses, 1 clôture, 1 réouverture)');

-- ---------------------------------------------------------------------
-- SkanEcom ouvre un ticket pour une boutique ; l'accès support n'écrit pas à sa place
-- ---------------------------------------------------------------------
select tests.service();
create temp table tks on commit drop as
  select public.console_ouvrir_ticket(tests.id('admin_plateforme'), (select slug from plateforme.boutiques where id = tests.id('B')),
    'Appel du gérant : photos floues', 'probleme', 'Il a appelé à 10 h : ses photos sortent floues sur la vitrine.') as r;
grant select on tks to service_role;
select is((select r -> 'prevenir' from tks), (select jsonb_build_array(email) from adr where nom = 'proprio_b'),
  'ouvert par SkanEcom : la direction de la boutique est prévenue');
select tests.connecte('proprio_b');
select is((public.gestion_tickets(tests.id('B')) -> 'tickets' -> 0 ->> 'etat'), 'en_cours', 'la boutique le voit, déjà pris en charge');
select is((public.gestion_tickets_etat(tests.id('B')) ->> 'a_lire')::int, 1, 'et son menu l''annonce');
select is((public.gestion_coquille(tests.id('B')) -> 'gestion_tickets_etat' ->> 'en_cours')::int, 1, 'la coquille du backoffice lit l''état de l''assistance');

select * from finish();
rollback;
