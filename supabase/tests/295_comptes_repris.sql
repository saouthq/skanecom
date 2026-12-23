-- =====================================================================
-- 295 · Les comptes : une double authentification réinitialisée sans ouvrir
--       la porte à un voleur (N061), où joindre SkanEcom (N062), une adresse
--       de connexion qui change avec l'accord des deux boîtes (N063)
-- =====================================================================
begin;
\ir outils.psql

select plan(55);

select tests.cree_utilisateur('support_plateforme');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support_plateforme'), 'support');
select tests.cree_utilisateur('associee');
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('associee'), 'proprietaire');
update auth.users set email_confirmed_at = now() where id = tests.id('associee');

create function tests.connecte_aal(p_nom text, p_aal text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', tests.id(p_nom), 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2' then json_build_array(json_build_object('method', 'password'), json_build_object('method', 'totp')) else json_build_array(json_build_object('method', 'password')) end)::text, true);
end;
$$;
grant execute on function tests.connecte_aal(text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Réinitialiser (N061)
-- ---------------------------------------------------------------------
create function tests.telephone(p_nom text) returns void language sql as $$
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), tests.id(p_nom), 'totp', 'verified', now(), now());
  insert into auth.sessions (id, user_id) values (gen_random_uuid(), tests.id(p_nom));
$$;
select tests.telephone('proprio_a');
select tests.telephone('prepa_a');
insert into plateforme.codes_secours (user_id, empreinte) values (tests.id('proprio_a'), 'une-empreinte');
update auth.users set encrypted_password = '$2a$10$abcdefghijklmnopqrstuuJ8Xw8t3nJ0m0q7o8n8m8l8k8j8i8h8g' where id = tests.id('proprio_a');

select tests.service();
select throws_ok(format($$ select public.console_reinitialiser_double_auth(%L, %L, %L) $$, tests.id('admin_plateforme'), tests.id('proprio_a'), tests.id('A')),
  '23514', null, 'sans dire qu''on a rappelé la personne, la base refuse');
select throws_ok(format($$ select public.console_reinitialiser_double_auth(%L, %L, %L, true) $$, tests.id('support_plateforme'), tests.id('proprio_a'), tests.id('A')),
  '42501', null, 'le support ne le fait pas');
select throws_ok(format($$ select public.console_reinitialiser_double_auth(%L, %L, %L, true) $$, tests.id('admin_plateforme'), tests.id('proprio_a'), tests.id('B')),
  '23514', null, 'ni depuis une boutique où la personne n''est pas');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = tests.id('proprio_a')), 1, 'refusé : l''application est toujours là');

select tests.service();
create temp table rendu as select public.console_reinitialiser_double_auth(tests.id('admin_plateforme'), tests.id('proprio_a'), tests.id('A'), true) as r;
select is((select r ->> 'email' from rendu), 'proprio_a@tests.skanecom.local', 'rend l''adresse où envoyer le lien');
select is((select r -> 'prevenir' from rendu), '["associee@tests.skanecom.local"]'::jsonb, 'et l''autre propriétaire de sa boutique, à prévenir');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = tests.id('proprio_a')), 0, 'l''application perdue est oubliée');
select is((select count(*)::int from auth.sessions where user_id = tests.id('proprio_a')), 0, 'ses appareils sont déconnectés');
select is((select count(*)::int from plateforme.codes_secours where user_id = tests.id('proprio_a')), 0, 'ses anciens codes de secours ne valent plus');
select isnt((select encrypted_password from auth.users where id = tests.id('proprio_a')), '$2a$10$abcdefghijklmnopqrstuuJ8Xw8t3nJ0m0q7o8n8m8l8k8j8i8h8g'::varchar, 'son mot de passe d''hier non plus');
select matches((select encrypted_password::text from auth.users where id = tests.id('proprio_a')), '^\$2a\$10\$[./A-Za-z0-9]{53}$', 'remplacé par une empreinte bien formée, que rien n''ouvre');
select ok(private.mot_de_passe_mort() <> private.mot_de_passe_mort(), 'tirée au hasard à chaque fois');
select is((select boutique_id from plateforme.journal_audit where action = 'administrateur.double_auth' order by id desc limit 1), tests.id('A'), 'le journal de SA boutique le dit');
select is((select count(*)::int from auth.mfa_factors where user_id = tests.id('prepa_a')), 1, 'personne d''autre n''est touché');

-- Le voleur a le mot de passe (le nouveau même) : sans une nouvelle application, la base ne lui ouvre rien.
select tests.connecte_aal('proprio_a', 'aal1');
select is(public.double_auth_exigee_pour_moi(), true, 'une nouvelle application est exigée, sans qu''aucun réglage le demande');
select throws_ok(format($$ select public.gestion_equipe(%L) $$, tests.id('A')), '42501', null, 'avec le seul mot de passe, le backoffice reste fermé');
reset role; select tests.connecte_aal('multi', 'aal1');
select is(public.double_auth_exigee_pour_moi(), false, 'les autres entrent comme avant');
-- La nouvelle application donne son premier code : l'exigence tombe.
reset role; select tests.telephone('proprio_a');
select tests.connecte_aal('proprio_a', 'aal1');
select throws_ok($$ select public.compte_double_auth_reussie() $$, '42501', null, 'un simple mot de passe ne lève pas l''exigence');
reset role; select ok(private.double_auth_a_refaire(tests.id('proprio_a')), 'elle tient toujours');
select tests.connecte_aal('proprio_a', 'aal2');
select lives_ok($$ select public.compte_double_auth_reussie() $$, 'son premier code est passé');
select lives_ok(format($$ select public.gestion_equipe(%L) $$, tests.id('A')), 'le backoffice s''ouvre');
reset role;
select ok(not private.double_auth_a_refaire(tests.id('proprio_a')), 'l''exigence est levée');
select is((select count(*)::int from plateforme.journal_audit where action = 'compte.double_auth_refaite' and acteur = tests.id('proprio_a')), 1, 'et le journal le dit');

-- Quel que soit le rôle : la préparation aussi.
select tests.service();
select lives_ok(format($$ select public.console_reinitialiser_double_auth(%L, %L, %L, true) $$, tests.id('admin_plateforme'), tests.id('prepa_a'), tests.id('A')), 'une préparatrice aussi a pu perdre son téléphone');
reset role; select tests.connecte_aal('prepa_a', 'aal1');
select throws_ok(format($$ select public.gestion_liste_commandes(%L) $$, tests.id('A')), '42501', null, 'elle n''entre pas sans sa nouvelle application');
reset role;

-- ---------------------------------------------------------------------
-- 2. Joindre SkanEcom (N062)
-- ---------------------------------------------------------------------
delete from plateforme.reglages_plateforme where cle in ('contact.telephone', 'contact.whatsapp', 'courriels.reponse_a');
select tests.service();
select is(public.contact_skanecom(), '{"email": null, "telephone": null, "whatsapp": null}'::jsonb, 'rien de réglé : rien à montrer');
select throws_ok(format($$ select public.console_regler_contact(%L, '71 000 000', '') $$, tests.id('support_plateforme')), '42501', null, 'le support ne règle pas le contact');
select throws_ok(format($$ select public.console_regler_contact(%L, '71 abc', '') $$, tests.id('admin_plateforme')), '23514', null, 'un numéro illisible est refusé');
select is(public.console_regler_contact(tests.id('admin_plateforme'), '71 000 000', '20 000 000'), true, 'un super-administrateur le règle');
select is(public.contact_skanecom() ->> 'telephone', '+21671000000', 'le numéro est rangé en entier');
select is(public.console_regler_contact(tests.id('admin_plateforme'), '+216 71 000 000', '20000000'), false, 'le même, écrit autrement : rien n''a changé');
select is(public.console_regler_contact(tests.id('admin_plateforme'), '71000000', ''), true, 'le WhatsApp retiré');
select is(public.contact_skanecom() -> 'whatsapp', 'null'::jsonb, 'il ne se montre plus');
reset role;
select is((select count(*)::int from plateforme.journal_audit where action = 'plateforme.contact' and acteur = tests.id('admin_plateforme')), 2, 'deux gestes au journal');
select tests.anonyme();
select throws_ok($$ select public.contact_skanecom() $$, '42501', null, 'un visiteur ne l''interroge pas en direct');
reset role;

-- ---------------------------------------------------------------------
-- 3. L'adresse de connexion (N063)
-- ---------------------------------------------------------------------
insert into plateforme.contacts_boutiques (boutique_id, nom, email) values (tests.id('B'), 'Le client', 'proprio_b@tests.skanecom.local');
create function tests.e(p text) returns text language sql immutable as $$ select repeat(p, 64) $$;
grant execute on function tests.e(text) to service_role, authenticated;

select tests.connecte('proprio_b');
select throws_ok(format($$ select public.compte_adresse_demander(%L, 'nouvelle@exemple.tn', tests.e('a'), tests.e('b')) $$, tests.id('proprio_b')), '42501', null,
  'personne ne demande en direct : l''application vérifie d''abord le mot de passe');
reset role; select tests.service();
select throws_ok(format($$ select public.compte_adresse_demander(%L, 'pas une adresse', tests.e('a'), tests.e('b')) $$, tests.id('proprio_b')), '22023', null, 'une adresse illisible est refusée');
select throws_ok(format($$ select public.compte_adresse_demander(%L, 'Proprio_B@tests.skanecom.local', tests.e('a'), tests.e('b')) $$, tests.id('proprio_b')), '23514', null, 'la sienne aussi');
select is(public.compte_adresse_demander(tests.id('proprio_b'), 'Nouvelle@Exemple.tn', tests.e('a'), tests.e('b')) -> 'prise', 'false'::jsonb, 'demandée');
select is(public.compte_adresse_confirmer(tests.e('b')) -> 'complet', 'false'::jsonb, 'la nouvelle confirme : cela ne suffit pas');
select throws_ok(format($$ select public.compte_adresse_terminer((select id from plateforme.changements_adresse where user_id = %L)) $$, tests.id('proprio_b')), '23514', null,
  'et l''application ne peut pas le déclarer fait');
select is(public.compte_adresse_en_cours(tests.id('proprio_b')) ->> 'ancienne_ok', 'false', '« Mon compte » dit laquelle manque');
select is(public.compte_adresse_confirmer(tests.e('a')) -> 'complet', 'true'::jsonb, 'l''ancienne confirme : les deux y sont');
reset role;
update auth.users set email = 'nouvelle@exemple.tn' where id = tests.id('proprio_b');
select tests.service();
select lives_ok(format($$ select public.compte_adresse_terminer((select id from plateforme.changements_adresse where user_id = %L)) $$, tests.id('proprio_b')), 'terminée');
reset role;
select is((select email from plateforme.contacts_boutiques where boutique_id = tests.id('B')), 'nouvelle@exemple.tn', 'la fiche du client suit');
select is((select apres ->> 'email' from plateforme.journal_audit where action = 'compte.adresse' and boutique_id = tests.id('B')), 'nouvelle@exemple.tn', 'le journal de sa boutique dit avant et après');
select tests.service();
select throws_ok($$ select public.compte_adresse_confirmer(tests.e('a')) $$, '23514', null, 'le lien ne sert plus');
-- Une adresse déjà prise : demandée comme une autre, elle n'aboutira jamais.
select is(public.compte_adresse_demander(tests.id('multi'), 'nouvelle@exemple.tn', tests.e('c'), tests.e('d')) -> 'prise', 'true'::jsonb, 'une adresse qui a déjà un compte');
select is(public.compte_adresse_confirmer(tests.e('c')) -> 'complet', 'false'::jsonb, 'l''ancienne confirme, rien ne se fait');
select throws_ok($$ select public.compte_adresse_confirmer(tests.e('d')) $$, '23514', null, 'l''autre lien n''existe pour personne');
-- Une nouvelle demande annule la précédente ; cinq par jour.
select lives_ok(format($$ select public.compte_adresse_demander(%L, 'encore@exemple.tn', tests.e('1'), tests.e('2')) $$, tests.id('multi')), 'une autre demande');
select is(public.compte_adresse_lien(tests.e('c')) ->> 'etat', 'annule', 'annule la première');
reset role; update plateforme.changements_adresse set expire_le = now() - interval '1 minute' where empreinte_ancienne = tests.e('1');
select tests.service();
select is(public.compte_adresse_lien(tests.e('1')) ->> 'etat', 'perime', 'passé 24 heures, le lien est périmé');
select throws_ok($$ select public.compte_adresse_confirmer(tests.e('1')) $$, '23514', null, 'et ne confirme plus rien');
do $$ begin
  for i in 3..5 loop perform public.compte_adresse_demander(tests.id('multi'), 'x' || i || '@exemple.tn', tests.e(i::text), tests.e((i + 3)::text)); end loop;
end $$;
select throws_ok(format($$ select public.compte_adresse_demander(%L, 'y@exemple.tn', tests.e('9'), tests.e('0')) $$, tests.id('multi')), '23514', null, 'cinq demandes par jour, pas une de plus');

select * from finish();
rollback;
