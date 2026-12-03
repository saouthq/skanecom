-- =====================================================================
-- 187 · Turnstile : l'annonce d'une adresse e-mail garde si le visiteur a été vérifié
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

select tests.service();
select public.vitrine_annoncer_courriel(tests.id('A'), ' Cliente@Exemple.TN ', true);
select is((select count(*)::int from plateforme.courriel_annonces where empreinte ~ '^[0-9a-f]{64}$'), 1, 'la base ne garde qu''une empreinte');
select is(public.console_annonce_du_courriel('cliente@exemple.tn') ->> 'verifiee', 'true', 'annoncée après la vérification : le crochet le lit, sans tenir compte de la casse');
select is(public.console_annonce_du_courriel('cliente@exemple.tn'), null, 'l''annonce ne sert qu''une fois');
select public.vitrine_annoncer_courriel(tests.id('A'), 'autre@exemple.tn');
select is(public.console_annonce_du_courriel('autre@exemple.tn') ->> 'verifiee', 'false', 'annoncée sans vérification : non vérifiée');
-- Une seconde annonce de la même adresse remplace la première.
select public.vitrine_annoncer_courriel(tests.id('A'), 'deux@exemple.tn', true);
select public.vitrine_annoncer_courriel(tests.id('B'), 'deux@exemple.tn', false);
select is(public.console_annonce_du_courriel('deux@exemple.tn'), jsonb_build_object('boutique', tests.id('B'), 'verifiee', false), 'la dernière annonce compte');
-- Une annonce de plus d'un quart d'heure ne vaut plus rien.
select public.vitrine_annoncer_courriel(tests.id('A'), 'vieille@exemple.tn', true);
update plateforme.courriel_annonces set le = now() - interval '16 minutes';
select is(public.console_annonce_du_courriel('vieille@exemple.tn'), null, 'passé un quart d''heure, l''annonce ne compte plus');
-- Ce qui n'est pas une adresse n'est pas gardé.
select public.vitrine_annoncer_courriel(tests.id('A'), 'pas une adresse', true);
select is((select count(*)::int from plateforme.courriel_annonces where le > now() - interval '1 minute'), 0, 'ce qui n''est pas une adresse n''est pas gardé');
select tests.anonyme();
select throws_ok($$ select public.vitrine_annoncer_courriel(tests.id('A'), 'robot@exemple.tn', true) $$, '42501', null, 'un visiteur n''annonce rien lui-même');
select throws_ok($$ select public.console_annonce_du_courriel('robot@exemple.tn') $$, '42501', null, 'ni ne lit une annonce');

select * from finish();
rollback;
