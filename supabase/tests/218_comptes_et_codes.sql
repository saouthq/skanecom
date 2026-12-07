-- =====================================================================
-- 218 · Audit de sécurité du 07/12 : les comptes et les codes
--       (…_comptes_et_codes)
-- =====================================================================
begin;
\ir outils.psql

select plan(76);

-- Une session telle que GoTrue l'écrit : sa méthode (amr) et son niveau (aal).
create function tests.session(p_nom text, p_methodes text[], p_aal text default 'aal1') returns void
language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', tests.id(p_nom), 'role', 'authenticated', 'aal', p_aal,
    'amr', (select coalesce(json_agg(json_build_object('method', m, 'timestamp', 1)), '[]'::json) from unnest(p_methodes) m))::text, true);
end;
$$;
grant execute on function tests.session(text, text[], text) to authenticated, service_role;
create function tests.vues_a() returns bigint language sql as $$
  select count(*) from public.commandes where boutique_id = tests.id('A')
$$;
grant execute on function tests.vues_a() to authenticated;
create function tests.essais(p_nom text) returns bigint language sql as $$
  select count(*) from plateforme.essais_double_auth where user_id = tests.id(p_nom)
$$;
create function tests.crochet(p_nom text, p_valide boolean) returns jsonb language sql as $$
  select public.crochet_essai_double_auth(jsonb_build_object('user_id', tests.id(p_nom), 'factor_id', gen_random_uuid(), 'factor_type', 'totp', 'valid', p_valide))
$$;

-- ---------------------------------------------------------------------
-- A. Le backoffice : une session ouverte par le mot de passe
-- ---------------------------------------------------------------------
reset role; select tests.session('proprio_a', array['password']);
select ok(tests.vues_a() > 0, 'ouverte par le mot de passe : la boutique s''ouvre');
reset role; select tests.session('proprio_a', array['otp']);
select is(tests.vues_a(), 0::bigint, 'ouverte par un code de vitrine (otp) : la base ne montre rien de la boutique');
select throws_ok($$ select public.gestion_equipe(tests.id('A')) $$, '42501', null, 'ni ne laisse lire son équipe');
reset role; select tests.session('proprio_a', array['magiclink']);
select is(tests.vues_a(), 0::bigint, 'ouverte par un lien magique : rien non plus');
reset role; select tests.session('proprio_a', array[]::text[]);
select is(tests.vues_a(), 0::bigint, 'un jeton sans méthode : rien');
-- Une application enregistrée : aal2, et le code de l'application dans le jeton.
reset role;
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), tests.id('proprio_a'), 'totp', 'verified', now(), now());
select tests.session('proprio_a', array['password']);
select is(tests.vues_a(), 0::bigint, 'une application enregistrée, le mot de passe seul (aal1) : rien');
reset role; select tests.session('proprio_a', array['password', 'totp'], 'aal2');
select ok(tests.vues_a() > 0, 'le mot de passe puis le code de l''application (aal2) : la boutique s''ouvre');
reset role; select tests.session('proprio_a', array['otp', 'totp'], 'aal2');
select is(tests.vues_a(), 0::bigint, 'un code de vitrine puis le code de l''application : toujours rien (pas de mot de passe)');
reset role; select tests.session('proprio_a', array['password'], 'aal2');
select is(tests.vues_a(), 0::bigint, 'aal2 sans le code de l''application dans le jeton : rien');
reset role;
delete from auth.mfa_factors where user_id = tests.id('proprio_a');
-- La forme courte de amr (["password"]) est comprise.
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', json_build_object('sub', tests.id('proprio_a'), 'role', 'authenticated', 'amr', json_build_array('password'))::text, true);
select ok(tests.vues_a() > 0, 'la forme courte de amr (["password"]) vaut aussi');

-- L'accès support : la même session.
reset role;
insert into plateforme.acces_support (boutique_id, user_id, role, motif, expire_le)
values (tests.id('A'), tests.id('admin_plateforme'), 'lecture', 'Essai 218', now() + interval '1 hour');
select tests.session('admin_plateforme', array['password']);
select ok(tests.vues_a() > 0, 'l''accès support s''exerce par une session ouverte par le mot de passe');
reset role; select tests.session('admin_plateforme', array['otp']);
select is(tests.vues_a(), 0::bigint, 'jamais par une session de code');

-- ---------------------------------------------------------------------
-- B. Les codes par e-mail : annoncés, et cinq par adresse et par heure
-- ---------------------------------------------------------------------
reset role; select tests.service();
select is(public.console_code_courriel('leila@exemple.tn') ->> 'raison', 'annonce', 'une adresse qu''aucune vitrine n''a annoncée : aucun code');
select is(public.console_code_courriel('pas une adresse') ->> 'raison', 'adresse', 'une adresse illisible : aucun code');
select public.vitrine_annoncer_courriel(tests.id('A'), 'Leila@Exemple.tn', false);
select is(public.console_code_courriel('leila@exemple.tn'),
  jsonb_build_object('permis', true, 'boutique', tests.id('A'), 'verifiee', false), 'annoncée par la vitrine de A : le code part, au nom de A');
select is(public.console_code_courriel('leila@exemple.tn') ->> 'raison', 'annonce', 'l''annonce sert une fois');
select public.vitrine_annoncer_courriel(tests.id('A'), 'leila@exemple.tn', true) from generate_series(1, 1);
select is((public.console_code_courriel('leila@exemple.tn') ->> 'verifiee')::boolean, true, 'une annonce vérifiée (anti-robots) le dit');
select public.vitrine_annoncer_courriel(tests.id('A'), 'leila@exemple.tn', false), public.console_code_courriel('leila@exemple.tn') from generate_series(1, 3);
select is((select count(*) from plateforme.codes_courriel), 5::bigint, 'cinq codes comptés pour cette adresse (son empreinte, jamais l''adresse)');
select public.vitrine_annoncer_courriel(tests.id('A'), 'leila@exemple.tn', false);
select is(public.console_code_courriel('leila@exemple.tn') ->> 'raison', 'limite', 'le sixième dans l''heure : refusé');
reset role;
update plateforme.codes_courriel set le = now() - interval '61 minutes';
select tests.service();
select public.vitrine_annoncer_courriel(tests.id('A'), 'leila@exemple.tn', false);
select is((public.console_code_courriel('leila@exemple.tn') ->> 'permis')::boolean, true, 'une heure plus tard : de nouveau permis');
select ok(not exists (select 1 from plateforme.codes_courriel where empreinte like '%leila%'), 'la base ne garde que l''empreinte');
-- Les liens que GoTrue enverrait lui-même : annoncés par qui les demande.
select is(public.console_lien_annonce('admin@skanecom.tn', 'invite'), false, 'une invitation de GoTrue qu''on n''a pas annoncée : rien ne part');
select public.console_annoncer_lien('Admin@SkanEcom.tn', 'invite');
select is(public.console_lien_annonce('admin@skanecom.tn', 'recovery'), false, 'l''annonce vaut pour son type seulement');
select is(public.console_lien_annonce('admin@skanecom.tn', 'invite'), true, 'annoncée : elle part');
select is(public.console_lien_annonce('admin@skanecom.tn', 'invite'), false, 'une fois');
select throws_ok($$ select public.console_annoncer_lien('admin@skanecom.tn', 'magiclink') $$, '23514', null, 'un code de connexion ne s''annonce pas par là');
-- Personne d'autre que le serveur.
reset role; select tests.anonyme();
select throws_ok($$ select public.console_code_courriel('leila@exemple.tn') $$, '42501', null, 'un visiteur ne consomme ni ne compte rien');
select throws_ok($$ select public.console_annoncer_lien('admin@skanecom.tn', 'invite') $$, '42501', null, 'ni n''annonce un lien');
reset role; select tests.connecte('proprio_a');
select throws_ok($$ select public.console_lien_annonce('admin@skanecom.tn', 'invite') $$, '42501', null, 'un membre non plus');

-- ---------------------------------------------------------------------
-- C1. Les liens d'accès : un compte né d'une invitation, jamais connecté
-- ---------------------------------------------------------------------
reset role;
-- Comme GoTrue les crée pour une invitation (generateLink « invite ») : invités, jamais confirmés ni connectés.
select tests.cree_utilisateur('invitee_a'), tests.cree_utilisateur('invitee_b'), tests.cree_utilisateur('recrue'),
       tests.cree_utilisateur('ancien'), tests.cree_utilisateur('vieux');
update auth.users set invited_at = now(), created_at = now() where id in (tests.id('invitee_a'), tests.id('invitee_b'), tests.id('recrue'));
update auth.users set invited_at = now() - interval '2 days', created_at = now() - interval '2 days' where id = tests.id('vieux');
select tests.service();
select is(public.console_noter_invitation(tests.id('invitee_a'), tests.id('A')), true, 'un compte tout neuf, né de l''invitation de A : noté');
select is(public.console_noter_invitation(tests.id('invitee_a'), tests.id('B')), false, 'la première invitation fait foi');
select is(public.console_noter_invitation(tests.id('ancien'), tests.id('A')), false, 'un compte qui n''a pas été invité (créé autrement) : rien');
select is(public.console_noter_invitation(tests.id('vieux'), tests.id('A')), false, 'un compte invité il y a deux jours : il ne « naît » plus');
select is(public.console_noter_invitation(tests.id('recrue'), null), true, 'une recrue de l''équipe SkanEcom : née d''elle (boutique nulle)');
select is(public.console_noter_invitation(tests.id('invitee_b'), tests.id('B')), true, 'une employée invitée par B');
reset role;
insert into plateforme.membres (boutique_id, user_id, role) values
  (tests.id('A'), tests.id('invitee_a'), 'preparateur'), (tests.id('A'), tests.id('ancien'), 'preparateur'), (tests.id('A'), tests.id('invitee_b'), 'lecture'),
  (tests.id('B'), tests.id('invitee_b'), 'preparateur');
select tests.service();
select lives_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('A'), tests.id('invitee_a')),
  'née de l''invitation de A, jamais connectée : la console peut lui remettre un lien');
select throws_like(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('A'), tests.id('ancien')),
  '%né d''une invitation de cette boutique%', 'un compte qui n''est pas né d''une invitation : aucun lien, et le message dit pourquoi');
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('A'), tests.id('invitee_b')),
  '42501', null, 'née de l''invitation de B : aucun lien depuis A');
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('B'), tests.id('invitee_b')),
  '42501', null, 'ni depuis B, tant qu''elle est aussi dans l''équipe de A');
select lives_ok(format($$ select public.console_lien_permis(%L, null, %L) $$, tests.id('admin_plateforme'), tests.id('recrue')),
  'la recrue de l''équipe SkanEcom : un lien depuis la console');
select throws_ok(format($$ select public.console_lien_permis(%L, null, %L) $$, tests.id('admin_plateforme'), tests.id('invitee_a')),
  '42501', null, 'mais pas pour un compte né d''une boutique');
-- Le backoffice : la même règle.
reset role; select tests.connecte('proprio_a');
select is(public.gestion_lien_membre(tests.id('A'), tests.id('invitee_a')) ->> 'email', 'invitee_a@tests.skanecom.local',
  'le propriétaire de A remet un lien à son employée invitée, pas encore connectée');
select throws_ok(format($$ select public.gestion_lien_membre(%L, %L) $$, tests.id('A'), tests.id('ancien')), '42501', null,
  'pas à un compte qui n''est pas né de son invitation');
select is((select (e ->> 'lien_possible')::boolean from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('invitee_a')::text),
  true, 'l''équipe le dit : lien possible');
-- Connectée une fois : plus aucun lien, de personne.
reset role;
update auth.users set last_sign_in_at = now(), email_confirmed_at = now() where id = tests.id('invitee_a');
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_lien_membre(%L, %L) $$, tests.id('A'), tests.id('invitee_a')), '%déjà connecté%',
  'connectée une fois : plus de lien ; elle passe par « Mot de passe oublié »');
select is((select (e ->> 'lien_possible')::boolean from jsonb_array_elements(public.gestion_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('invitee_a')::text),
  false, 'et la liste ne le propose plus');
reset role; select tests.service();
select throws_ok(format($$ select public.console_lien_permis(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('A'), tests.id('invitee_a')),
  '42501', null, 'pas même un super-administrateur');
select throws_ok(format($$ select public.console_tracer_lien(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('A'), tests.id('invitee_a')),
  '42501', null, 'et le traçage le redit');
select is((select (e ->> 'lien_possible')::boolean from jsonb_array_elements(public.console_equipe(tests.id('A'))) e where e ->> 'user_id' = tests.id('invitee_a')::text),
  false, 'l''équipe à la console le dit aussi');
reset role; select tests.connecte('proprio_a');
select throws_ok($$ select public.console_noter_invitation(tests.id('ancien'), tests.id('A')) $$, '42501', null, 'seul le serveur note une naissance');

-- ---------------------------------------------------------------------
-- C2. gestion_compte ne dit rien d'un compte qui n'est pas de l'équipe
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_b');
select is(public.gestion_compte(tests.id('B'), 'personne@nulle-part.test'), '{"membre": false}'::jsonb, 'une adresse inconnue : { membre: false }');
select is(public.gestion_compte(tests.id('B'), 'client_a@tests.skanecom.local'), '{"membre": false}'::jsonb,
  'un compte qui existe ailleurs (un client de A) : exactement la même réponse');
select is(public.gestion_compte(tests.id('B'), 'proprio_a@tests.skanecom.local'), '{"membre": false}'::jsonb, 'le propriétaire d''une autre boutique : de même');
select is(public.gestion_compte(tests.id('B'), 'INVITEE_B@tests.skanecom.local') - 'user_id',
  '{"membre": true, "actif": true, "en_attente": true}'::jsonb, 'un membre de l''équipe : reconnu (casse indifférente)');
select is(public.gestion_compte(tests.id('B'), 'invitee_b@tests.skanecom.local') ->> 'user_id', tests.id('invitee_b')::text, 'avec son identifiant');

-- ---------------------------------------------------------------------
-- C3. Le réglage « invitations.lien_affiche »
-- ---------------------------------------------------------------------
reset role;
delete from plateforme.reglages_plateforme where cle = 'invitations.lien_affiche';
select tests.service();
select is(public.console_lien_affiche(), false, 'par défaut, le lien n''est pas montré à qui invite');
select throws_ok(format($$ select public.console_regler_lien_affiche(%L, true) $$, tests.id('proprio_a')), '42501', null,
  'seul un super-administrateur le règle');
select lives_ok(format($$ select public.console_regler_lien_affiche(%L, true) $$, tests.id('admin_plateforme')), 'un super-administrateur l''allume');
select is(public.console_lien_affiche(), true, 'allumé');
select is((select count(*) from plateforme.journal_audit j where j.action = 'administrateur.lien_affiche'), 1::bigint, 'le geste est au journal');
reset role; select tests.connecte('proprio_a');
select throws_ok($$ select public.console_lien_affiche() $$, '42501', null, 'un membre ne lit pas le réglage par l''API');

-- ---------------------------------------------------------------------
-- D. Le crochet « MFA Verification Attempt »
-- ---------------------------------------------------------------------
reset role;
select ok(has_function_privilege('supabase_auth_admin', 'public.crochet_essai_double_auth(jsonb)', 'execute'), 'GoTrue (supabase_auth_admin) appelle le crochet');
select ok(not has_function_privilege('authenticated', 'public.crochet_essai_double_auth(jsonb)', 'execute')
      and not has_function_privilege('anon', 'public.crochet_essai_double_auth(jsonb)', 'execute'), 'personne d''autre');
-- Des essais faits directement contre GoTrue : notés par le crochet.
select is(tests.crochet('prepa_a', false), '{"decision": "continue"}'::jsonb, 'un code faux, en direct : GoTrue répond lui-même « code faux »');
select tests.crochet('prepa_a', false) from generate_series(1, 4);
select is(tests.essais('prepa_a'), 5::bigint, 'cinq essais directs, cinq notés');
select is(tests.crochet('prepa_a', true) -> 'error' ->> 'http_code', '429', 'au sixième, même un bon code est refusé (429)');
select is(tests.crochet('prepa_a', true) -> 'error' ->> 'message', 'Trop d''essais : réessayez dans 15 minutes.', 'le message dit quand réessayer');
select is(tests.essais('prepa_a'), 5::bigint, 'un essai refusé n''est pas noté en plus');
-- La route note d'avance : la porte est fermée pour elle aussi.
select tests.connecte('prepa_a');
select throws_like($$ select public.compte_essai_double_auth() $$, 'Trop d''essais%', 'la route voit les essais directs : elle refuse aussi');
reset role;
-- Un essai par la route : noté d'avance, reconnu par le crochet, compté une fois.
select tests.connecte('confirm_a');
select public.compte_essai_double_auth();
reset role;
select is(tests.crochet('confirm_a', false), '{"decision": "continue"}'::jsonb, 'la route a noté son essai : le crochet le reconnaît');
select is(tests.essais('confirm_a'), 1::bigint, 'un seul essai compté, pas deux');
select ok((select apparie from plateforme.essais_double_auth where user_id = tests.id('confirm_a')), 'reconnu (apparié)');
select tests.crochet('confirm_a', false);
select is(tests.essais('confirm_a'), 2::bigint, 'un essai direct ensuite : noté à part');
-- Un bon code remet le compte à zéro.
select is(tests.crochet('confirm_a', true), '{"decision": "continue"}'::jsonb, 'un bon code : GoTrue continue');
select is(tests.essais('confirm_a'), 0::bigint, 'et le compte repart à zéro');
-- Un événement illisible ne bloque personne.
select is(public.crochet_essai_double_auth('{"user_id": "pas-un-uuid"}'::jsonb), '{"decision": "continue"}'::jsonb, 'un identifiant illisible : GoTrue décide seul');

select * from finish();
rollback;
