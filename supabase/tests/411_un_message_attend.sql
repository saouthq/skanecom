-- =====================================================================
-- 411 · Un message du client attend sa réponse, ou « c'est vu »
--       (…_un_message_attend_sa_reponse ; alpha, nadia N107)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.dit(p_genre text, p_mot text) returns text language sql as $$
  select coalesce(r ->> 'raison', 'ok') from (select public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), jsonb_build_object('genre', p_genre, 'message', p_mot)) as r) x $$;
create function pg_temp.lue(p_cle text) returns jsonb language sql as $$
  select c -> p_cle from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num() $$;
-- Ce qui attend sur la fiche : le genre et les mots.
create function pg_temp.attend() returns text language sql security definer as $$
  select string_agg(genre || coalesce(' : ' || message, ''), ' / ' order by cree_le, genre) from public.commande_demandes where commande_id = tests.id('commande_a') and traitee_le is null $$;
create function pg_temp.ouverte() returns uuid language sql security definer as $$
  select id from public.commande_demandes where commande_id = tests.id('commande_a') and traitee_le is null $$;
create function pg_temp.vide() returns void language sql security definer as $$
  delete from public.commande_demandes where commande_id = tests.id('commande_a');
  delete from public.confirmations where commande_id = tests.id('commande_a') $$;
create function pg_temp.statut(p text) returns void language sql security definer as $$
  update public.commandes set statut = p::public.statut_commande, confirmee_at = case when p <> 'recue' then now() end, expediee_at = case when p in ('expediee', 'livree') then now() end,
         livree_at = case when p = 'livree' then now() end, cloturee_at = case when p in ('refusee', 'annulee') then now() end,
         refus_origine = case when p = 'refusee' then 'client'::public.origine_refus end
   where id = tests.id('commande_a') $$;

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;

alter table public.commandes disable trigger user;
update public.commandes set created_at = now() - interval '4 days' where id = tests.id('commande_a');
alter table public.commandes enable trigger user;

-- ---------------------------------------------------------------------
-- « Injoignable » : l'appel est fait, les mots attendent
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.dit('relance', 'Je veux toujours le gilet. Rappelez le matin.'), 'ok', 'elle relance, avec un mot');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_appel(tests.id('A'), pg_temp.num(), 'appel', 'injoignable', null) $$, 'la boutique l''appelle : injoignable');
select is(pg_temp.attend(), 'message : Je veux toujours le gilet. Rappelez le matin.', 'ses mots attendent toujours une réponse');
select is(public.gestion_demandes_commande(tests.id('A'), pg_temp.num()) #>> '{0,traitee_le}', null, 'la fiche garde la case pour lui répondre');
select is(public.gestion_suites(tests.id('A')) #>> '{message,numero}', pg_temp.num(), '« Aujourd''hui » la montre');
select is(public.gestion_signes(tests.id('A'), array[pg_temp.num()]) #>> array[pg_temp.num(), '0'], 'demande_message', 'la liste aussi');
reset role;
select is((private.commandes_en_attente(tests.id('A')) ->> 'relances')::int, 0, 'la boutique a appelé : ce n''est plus une relance sans suite');
select tests.connecte('client_a');
select is(pg_temp.lue('annulable_des'), 'null'::jsonb, 'et la cliente n''annule pas seule le lendemain d''un appel');
select isnt(pg_temp.lue('appel_manque'), 'null'::jsonb, 'elle lit qu''on l''a appelée');
select is(pg_temp.dit('message', 'Je suis là jusqu''à midi.'), 'ok', 'elle peut encore écrire');
select is(pg_temp.lue('demandes') #>> '{0,message}', E'Je veux toujours le gilet. Rappelez le matin.\nJe suis là jusqu''à midi.', 'à la suite');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_appel(tests.id('A'), pg_temp.num(), 'appel', 'injoignable', null) $$, 'un second appel manqué');
select isnt(pg_temp.ouverte(), null, 'ne la ferme pas plus');
select is(public.gestion_repondre_demande(tests.id('A'), pg_temp.ouverte(), 'Je vous garde le gilet et je vous appelle demain à 10 h.') ->> 'ok', 'true', 'la réponse, elle, la ferme');
select is(pg_temp.attend(), null, 'plus rien n''attend');
select tests.connecte('client_a');
select is(pg_temp.lue('demandes') #>> '{0,reponse}', 'Je vous garde le gilet et je vous appelle demain à 10 h.', 'et elle la lit');

-- ---------------------------------------------------------------------
-- Relancée d'un geste, sans un mot : l'appel suffit, comme avant
-- ---------------------------------------------------------------------
reset role;
select pg_temp.vide();
insert into public.commande_demandes (boutique_id, commande_id, genre) values (tests.id('A'), tests.id('commande_a'), 'relance');
insert into public.confirmations (boutique_id, commande_id, canal, resultat, auteur_id) values (tests.id('A'), tests.id('commande_a'), 'appel', 'injoignable', tests.id('proprio_a'));
select is(pg_temp.attend(), null, 'sans mot à lire, rien ne reste');

-- ---------------------------------------------------------------------
-- Une relance ET un message : les mots se suivent, rien ne se perd
-- ---------------------------------------------------------------------
select pg_temp.vide();
insert into public.commande_demandes (boutique_id, commande_id, genre, message, cree_le) values
  (tests.id('A'), tests.id('commande_a'), 'message', 'Sonnez au 2.', now() - interval '2 hours'),
  (tests.id('A'), tests.id('commande_a'), 'relance', 'Toujours rien ?', now() - interval '1 hour');
insert into public.confirmations (boutique_id, commande_id, canal, resultat, auteur_id) values (tests.id('A'), tests.id('commande_a'), 'appel', 'injoignable', tests.id('proprio_a'));
select is(pg_temp.attend(), E'message : Sonnez au 2.\nToujours rien ?', 'dans l''ordre où il les a écrits');
select is((select message from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'relance'), 'Toujours rien ?', 'la relance reste dans l''historique');

-- ---------------------------------------------------------------------
-- Confirmer, expédier, livrer, refuser, annuler : aucun n'est une réponse
-- ---------------------------------------------------------------------
select tests.service();
reset role;
create function pg_temp.apres(p_statut text) returns text language plpgsql security definer as $$
begin
  perform pg_temp.vide();
  perform pg_temp.statut('recue');
  insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (tests.id('A'), tests.id('commande_a'), 'message', 'Après 17 h, s''il vous plaît.');
  perform pg_temp.statut(p_statut);
  return pg_temp.attend();
end $$;
select is(pg_temp.apres(s), 'message : Après 17 h, s''il vous plaît.', s || ' : le message reste à lire')
  from unnest('{confirmee,expediee,livree,refusee,annulee}'::text[]) s;
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.ouverte()) $$, '« C''est vu, sans répondre » le ferme');
select is(pg_temp.attend(), null, 'et rien d''autre n''était à faire');

-- Une relance avec un mot, sur une commande que la boutique confirme.
reset role;
select pg_temp.vide();
select pg_temp.statut('recue');
insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (tests.id('A'), tests.id('commande_a'), 'relance', 'Je pars samedi.');
select pg_temp.statut('confirmee');
select is(pg_temp.attend(), 'message : Je pars samedi.', 'confirmée : « je pars samedi » reste à lire');

-- ---------------------------------------------------------------------
-- Il annule lui-même : il n'attend plus rien
-- ---------------------------------------------------------------------
select pg_temp.vide();
select pg_temp.statut('recue');
insert into public.commande_demandes (boutique_id, commande_id, genre, message, cree_le) values
  (tests.id('A'), tests.id('commande_a'), 'relance', 'Personne ne m''appelle.', now() - interval '30 hours'), (tests.id('A'), tests.id('commande_a'), 'message', 'Et alors ?', now());
select tests.connecte('client_a');
select is(public.annuler_ma_commande(tests.id('A'), pg_temp.num()) ->> 'ok', 'true', 'un jour sans réponse : il annule');
select is(pg_temp.attend(), null, 'ses mots se ferment avec sa commande');

-- ---------------------------------------------------------------------
-- La boutique écrit la première (…_ecrire_la_premiere)
-- ---------------------------------------------------------------------
reset role;
select pg_temp.vide();
delete from public.courriels_commandes where commande_id = tests.id('commande_a');
select pg_temp.statut('expediee');
create function pg_temp.ecrit(p_texte text) returns jsonb language sql as $$ select public.gestion_ecrire_au_client(tests.id('A'), pg_temp.num(), p_texte) $$;
select ok(not has_function_privilege('anon', 'public.gestion_ecrire_au_client(uuid, text, text)', 'execute'), 'pas sans se connecter');
select tests.connecte('lecture_a');
select is(tests.indice($$ select pg_temp.ecrit('Bonjour') $$), 'role', 'la lecture seule n''écrit pas aux clients');
select tests.connecte('proprio_b');
select is(tests.indice($$ select pg_temp.ecrit('Bonjour') $$), 'role', 'ni la boutique d''à côté');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.ecrit('   ') $$), 'reponse', 'pas un message vide');
select is(tests.indice($$ select pg_temp.ecrit(repeat('a', 1001)) $$), 'reponse', 'ni trop long');
select is(pg_temp.ecrit('Avez-vous reçu le colis ?') ->> 'courriel', 'true', 'elle écrit : il a une adresse, l''e-mail part');
select is(pg_temp.ecrit(' Avez-vous reçu le colis ? ') ->> 'deja', 'true', 'deux clics : un seul message');
select is(public.gestion_demandes_commande(tests.id('A'), pg_temp.num()) #>> '{0,genre}', 'boutique', 'la fiche le garde');
select is(jsonb_array_length(public.gestion_demandes_commande(tests.id('A'), pg_temp.num())), 1, 'une fois');
select is(public.gestion_suites(tests.id('A')) ? 'boutique', false, '« Aujourd''hui » n''a rien à traiter pour autant');
reset role;
select is((select detail from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'reponse'),
  '[{"genre": "boutique", "message": null, "reponse": "Avez-vous reçu le colis ?"}]'::jsonb, 'l''e-mail porte ses mots');
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_demande'), 0, 'l''équipe n''est pas prévenue de ce qu''elle vient d''écrire');
select tests.connecte('client_a');
select is(pg_temp.lue('demandes') #>> '{0,reponse}', 'Avez-vous reçu le colis ?', 'le client le lit sur sa commande');
select ok(pg_temp.lue('peut_dire') ? 'message', 'et peut lui répondre');
select tests.connecte('client_b');
select is((select count(*)::int from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c::text ~ 'Avez-vous reçu'), 0, 'un autre client, jamais');
reset role;
select is(private.vue_du_suivi(tests.id('A'), tests.id('commande_a')) #>> '{demandes,0,reponse}', null, 'au suivi sans compte, pas les mots');
-- Ni compte ni adresse : il ne le lirait nulle part.
update public.commandes set client_id = tests.id('fiche_invite_a'), contact_email = null where id = tests.id('commande_a');
update public.clients set email = null where id = tests.id('fiche_invite_a');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.ecrit('Bonjour') $$), 'adresse', 'ni compte ni adresse e-mail : appelez-le');

select * from finish();
rollback;
