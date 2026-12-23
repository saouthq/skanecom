-- =====================================================================
-- 312 · Le client écrit ou corrige, la boutique le voit ; la consigne au
--       livreur (…_ecrire_a_la_boutique ; alpha, nadia N078, N088)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.dit(p_genre text, p_mot text) returns text language sql as $$
  select coalesce(r ->> 'raison', 'ok') from (select public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), jsonb_build_object('genre', p_genre, 'message', p_mot)) as r) x $$;
create function pg_temp.lue(p_cle text) returns jsonb language sql as $$
  select c -> p_cle from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num() $$;
create function pg_temp.signe() returns text language sql as $$ select public.gestion_signes(tests.id('A'), array[pg_temp.num()]) #>> array[pg_temp.num(), '0'] $$;
create function pg_temp.appel() returns text language sql as $$
  select c ->> 'dernier_appel' from jsonb_array_elements(public.gestion_liste_commandes(tests.id('A'), 'toutes') -> 'commandes') c where c ->> 'numero' = pg_temp.num() $$;
create function pg_temp.id(p_genre text) returns uuid language sql security definer as $$
  select id from public.commande_demandes where commande_id = tests.id('commande_a') and genre = p_genre order by cree_le desc limit 1 $$;
create function pg_temp.consigne() returns text language sql security definer as $$ select consigne_livreur from public.commandes where id = tests.id('commande_a') $$;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

-- ---------------------------------------------------------------------
-- Écrire dès le premier jour
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.lue('peut_dire'), '["message"]'::jsonb, 'reçue à l''instant : il peut déjà écrire');
select is(pg_temp.dit('message', '   '), 'mot', 'pas un message vide');
select is(pg_temp.dit('message', 'Appelez avant de venir, je descends.'), 'ok', 'son message part');
select is(pg_temp.dit('message', 'Je suis malvoyante.'), 'ok', 'elle ajoute un mot');
select is(pg_temp.lue('demandes') #>> '{0,message}', E'Appelez avant de venir, je descends.\nJe suis malvoyante.', 'les deux se lisent ensemble');
select is(jsonb_array_length(pg_temp.lue('demandes')), 1, 'en un seul message');
select is(pg_temp.dit('message', repeat('a', 500)) || pg_temp.dit('message', repeat('b', 500)) || pg_temp.dit('message', repeat('c', 500)) || pg_temp.dit('message', repeat('d', 500)), 'okokoklong', 'jusqu''à deux mille caractères');
select tests.connecte('client_b');
select is(pg_temp.dit('message', 'Coucou'), 'anonyme', 'jamais sur la commande d''un autre');
reset role;
update public.commande_demandes set message = E'Appelez avant de venir, je descends.\nJe suis malvoyante.' where id = pg_temp.id('message');
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_demande'), 1, 'l''équipe reçoit un e-mail');

select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) #>> '{message,numero}', pg_temp.num(), '« Aujourd''hui » le montre');
select is(pg_temp.signe(), 'demande_message', 'la liste aussi');

-- ---------------------------------------------------------------------
-- La consigne au livreur
-- ---------------------------------------------------------------------
select tests.connecte('lecture_a');
select throws_ok($$ select public.gestion_consigne(tests.id('A'), pg_temp.num(), 'x') $$, '42501', null, 'la lecture seule n''écrit pas au livreur');
select throws_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.id('message')) $$, '42501', null, 'ni ne marque un message lu');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.id('message')) $$, '42501', null, 'ni la boutique d''à côté');
select throws_ok($$ select public.gestion_demande_vue(tests.id('B'), pg_temp.id('message')) $$, 'P0002', null, 'même depuis chez elle');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_consigne(tests.id('A'), pg_temp.num(), '  Sonner   deux fois. ') $$, 'la boutique écrit une consigne');
select is(pg_temp.consigne(), 'Sonner deux fois.', 'gardée sans ses espaces');
select lives_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.id('message'), true) $$, '« C''est vu », et à dire au livreur');
select is(pg_temp.consigne(), 'Sonner deux fois. Appelez avant de venir, je descends. Je suis malvoyante.', 'le message suit la consigne');
select lives_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.id('message'), true) $$, 'deux clics');
select is(pg_temp.consigne(), 'Sonner deux fois. Appelez avant de venir, je descends. Je suis malvoyante.', 'une seule fois');
select is(public.gestion_suites(tests.id('A')) -> 'message', null, '« Aujourd''hui » ne le montre plus');
select is(public.gestion_commande(tests.id('A'), pg_temp.num()) ->> 'consigne_livreur', pg_temp.consigne(), 'la fiche la montre');
select throws_ok($$ select public.gestion_consigne(tests.id('A'), pg_temp.num(), repeat('a', 301)) $$, '23514', null, 'pas un roman');
select throws_ok($$ select public.gestion_consigne(tests.id('A'), pg_temp.num(), 'Autre chose', 'ce que j''avais lu') $$, '23514', null, 'changée par un collègue : on ne l''écrase pas');
reset role;
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
select tests.connecte('prepa_a');
select is(public.gestion_bordereaux(tests.id('A'), null, 'a_preparer') #>> '{commandes,0,consigne}', pg_temp.consigne(), 'et le bordereau l''imprime');
reset role;
update public.commandes set statut = 'recue' where id = tests.id('commande_a');

-- ---------------------------------------------------------------------
-- Corrigée après trois appels manqués
-- ---------------------------------------------------------------------
update public.commande_demandes set cree_le = now() - interval '5 hours' where commande_id = tests.id('commande_a');
insert into public.confirmations (boutique_id, commande_id, canal, resultat, auteur_id, created_at)
  select tests.id('A'), tests.id('commande_a'), 'appel', 'injoignable', tests.id('proprio_a'), now() - n * interval '1 hour' from generate_series(1, 3) n;
select tests.connecte('proprio_a');
select is(pg_temp.appel(), 'injoignable', 'trois appels, injoignable');
select isnt(public.gestion_prochain_appel(tests.id('A')) ->> 'numero', pg_temp.num(), 'une autre passe devant');
select tests.connecte('client_a');
select is(public.corriger_ma_commande(tests.id('A'), pg_temp.num(), '{"nom": "Leïla Mansour"}'::jsonb, false,
  (select (c ->> 'total_millimes')::bigint from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num())) ->> 'enregistree', 'true', 'elle corrige son nom');
select is(jsonb_array_length(pg_temp.lue('demandes')), 1, 'sa correction ne lui est pas redite comme une demande');
select tests.connecte('proprio_a');
select is(pg_temp.appel(), 'manifeste', 'elle n''est plus « injoignable »');
select is(pg_temp.signe(), 'demande_correction', 'la liste dit qu''elle a corrigé');
select is(public.gestion_suites(tests.id('A')) #>> '{correction,numero}', pg_temp.num(), 'Aujourd''hui aussi');
select is(public.gestion_prochain_appel(tests.id('A')) ->> 'numero', pg_temp.num(), 'et elle repasse devant dans les appels');
reset role;
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_demande'), 1, 'un seul e-mail à l''équipe, celui de la correction');
select ok(exists (select 1 from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_corrigee'), 'qui est bien parti');
select tests.connecte('proprio_a');
select is(public.gestion_repondre_demande(tests.id('A'), pg_temp.id('correction'), 'Merci, c''est noté.') ->> 'ok', 'true', 'la boutique peut lui répondre');
select tests.connecte('client_a');
select ok(pg_temp.lue('demandes') @> '[{"genre": "correction", "reponse": "Merci, c''est noté."}]'::jsonb, 'et elle lit la réponse');

-- Un geste de l'équipe la sert.
reset role;
insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (tests.id('A'), tests.id('commande_a'), 'correction', 'x'), (tests.id('A'), tests.id('commande_a'), 'message', 'y');
insert into public.confirmations (boutique_id, commande_id, canal, resultat, auteur_id) values (tests.id('A'), tests.id('commande_a'), 'appel', 'injoignable', tests.id('proprio_a'));
select is((select string_agg(genre, ',') from public.commande_demandes where commande_id = tests.id('commande_a') and traitee_le is null), 'message', 'un appel manqué sert la correction, pas le message');
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('commande_a') and traitee_le is null), 0, 'confirmée : on s''est parlé');
insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (tests.id('A'), tests.id('commande_a'), 'message', 'z');
update public.commandes set statut = 'expediee', expediee_at = now() where id = tests.id('commande_a');
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('commande_a') and traitee_le is null), 1, 'partie : un message reste à lire');
select tests.connecte('client_a');
select is(pg_temp.lue('peut_dire'), '["message"]'::jsonb, 'partie d''hier : un message, pas encore un retard');
reset role;
update public.commandes set expediee_at = now() - interval '3 days' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(pg_temp.lue('peut_dire'), '["retard"]'::jsonb, 'trois jours après : son bouton à lui');
reset role;
update public.commandes set statut = 'livree', livree_at = now() where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_consigne(tests.id('A'), pg_temp.num(), 'Trop tard') $$, '23514', null, 'livrée : plus de livreur à prévenir');
select lives_ok($$ select public.gestion_consigne(tests.id('A'), pg_temp.num(), '') $$, 'l''effacer se peut toujours');

select * from finish();
rollback;
