-- =====================================================================
-- 342 · Un appel manqué s'écrit au client, une note « à rappeler » ne lui
--       retire rien (alpha, clients N063b et N069 ; …_appel_manque_ecrit)
-- =====================================================================
begin;
\ir outils.psql

select plan(33);

create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.regle(p_cle text, p_valeur jsonb) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.note(p_resultat text, p_canal text default 'appel', p_note text default null) returns text language sql as $$
  select public.gestion_appel(tests.id('A'), pg_temp.num(), p_canal, p_resultat, p_note) $$;
create function pg_temp.sms() returns text language sql security definer as $$
  select string_agg(m.canal || ' ' || m.etat, ',') from public.messages_commandes m where m.commande_id = tests.id('commande_a') and m.evenement = 'appel_manque' $$;
create function pg_temp.courriel() returns text language sql security definer as $$
  select string_agg(e.etat, ',') from public.courriels_commandes e where e.commande_id = tests.id('commande_a') and e.evenement = 'appel_manque' $$;
create function pg_temp.vue(p_cle text) returns text language sql security definer as $$ select private.commande_pour_acheteur(tests.id('A'), tests.id('commande_a')) ->> p_cle $$;
create function pg_temp.vide() returns void language sql security definer as $$
  delete from public.confirmations where commande_id = tests.id('commande_a');
  delete from public.messages_commandes where commande_id = tests.id('commande_a');
  delete from public.courriels_commandes where commande_id = tests.id('commande_a'); $$;
select pg_temp.vide();

-- ---------------------------------------------------------------------
-- 1. Rien d'allumé : rien ne part
-- ---------------------------------------------------------------------
select pg_temp.regle('commande.messages_client', '"aucun"');
select pg_temp.regle('commande.courriels_client', 'false');
select tests.connecte('confirm_a');
select is(pg_temp.note('injoignable'), 'recue', 'injoignable : elle attend toujours');
reset role;
select is(pg_temp.sms(), null, 'pas de SMS si la boutique ne les a pas allumés');
select is(pg_temp.courriel(), null, 'ni d''e-mail');

-- ---------------------------------------------------------------------
-- 2. Allumés : un SMS et un e-mail, une fois par jour
-- ---------------------------------------------------------------------
select pg_temp.vide();
select pg_temp.regle('commande.messages_client', '"sms"');
select pg_temp.regle('commande.courriels_client', 'true');
select pg_temp.regle('contact.telephone', '"+21671234567"');
select tests.connecte('confirm_a');
select pg_temp.note('injoignable');
reset role;
select is(pg_temp.sms(), 'sms a_envoyer', 'l''appel manqué met un SMS en file');
select is(pg_temp.courriel(), 'a_envoyer', 'et un e-mail');
set local role service_role;
create temporary table f as select x from jsonb_array_elements(public.messages_commandes_file(tests.id('A'), 50)) x where x ->> 'evenement' = 'appel_manque';
create temporary table g as select x from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x where x ->> 'evenement' = 'appel_manque';
select is((select x #>> '{boutique,telephone}' from f), '+21671234567', 'le SMS sait où rappeler la boutique');
select is((select x ->> 'a' from f), '+21620000001', 'il part au numéro de la commande');
select is((select x #>> '{boutique,telephone}' from g), '+21671234567', 'l''e-mail aussi');
select public.messages_commandes_noter((select (x ->> 'id')::bigint from f), true, null);
select public.courriels_commandes_noter((select (x ->> 'id')::bigint from g), true, null);
reset role;
select tests.connecte('confirm_a');
select pg_temp.note('injoignable');
select pg_temp.note('injoignable');
reset role;
select is(pg_temp.sms(), 'sms fait', 'deux autres essais dans la journée : pas un SMS de plus');
select is(pg_temp.courriel(), 'fait', 'ni un e-mail');
update public.messages_commandes set cree_le = now() - interval '1 day' where commande_id = tests.id('commande_a');
update public.courriels_commandes set cree_le = now() - interval '1 day' where commande_id = tests.id('commande_a');
select tests.connecte('confirm_a');
select pg_temp.note('injoignable');
reset role;
select is(pg_temp.sms(), 'sms a_envoyer', 'le lendemain, un nouvel essai se redit');
select is(pg_temp.courriel(), 'a_envoyer', 'par e-mail aussi');
select tests.connecte('confirm_a');
select pg_temp.note('injoignable');
reset role;
select is((select essais from public.messages_commandes where commande_id = tests.id('commande_a') and evenement = 'appel_manque'), 0, 'une seule ligne par commande, encore à envoyer');

-- Un message sans réponse n'est pas un appel manqué.
select pg_temp.vide();
select tests.connecte('confirm_a');
select pg_temp.note('injoignable', 'whatsapp');
select pg_temp.note('rappeler', 'appel', 'L''appeler ce soir après 17 h');
reset role;
select is(pg_temp.sms(), null, 'sans réponse sur WhatsApp, ou à rappeler : la boutique n''a pas appelé en vain');

-- Joint avant l'envoi : « nous n'avons pas pu vous joindre » serait faux.
select tests.connecte('confirm_a');
select pg_temp.note('injoignable');
reset role;
select is(pg_temp.sms(), 'sms a_envoyer', 'un essai manqué');
savepoint avant_joint;
select tests.connecte('confirm_a');
select is(pg_temp.note('confirmee'), 'confirmee', 'puis il répond, et confirme');
reset role;
select is(pg_temp.sms(), null, 'le SMS qui attendait ne part plus');
select is(pg_temp.courriel(), null, 'l''e-mail non plus');
select is((select count(*)::int from public.messages_commandes where commande_id = tests.id('commande_a') and evenement = 'confirmee'), 1, 'celui qui dit « confirmée », si');
rollback to avant_joint;

-- WhatsApp : le canal de la boutique.
select pg_temp.vide();
select pg_temp.regle('commande.messages_client', '"whatsapp"');
select tests.connecte('confirm_a');
select pg_temp.note('injoignable');
reset role;
select is(pg_temp.sms(), 'whatsapp a_envoyer', 'par WhatsApp si c''est ce qu''elle a réglé');

-- ---------------------------------------------------------------------
-- 3. « À rappeler » : une note de l'équipe, pas un signe au client (N069)
-- ---------------------------------------------------------------------
select pg_temp.vide();
alter table public.commandes disable trigger user;
update public.commandes set created_at = now() - interval '14 days' where id = tests.id('commande_a');
alter table public.commandes enable trigger user;
select ok(pg_temp.vue('peut_dire')::jsonb ? 'relance', 'quatorze jours sans nouvelles : il peut relancer');
select is(pg_temp.vue('appel_prevu'), null, 'et rien n''est prévu');
select tests.connecte('confirm_a');
select pg_temp.note('rappeler', 'appel', 'L''appeler ce soir après 17 h');
reset role;
select ok(pg_temp.vue('peut_dire')::jsonb ? 'relance', 'la note « à rappeler » ne lui retire pas la relance');
select is((select private.dernier_signe(c) from public.commandes c where c.id = tests.id('commande_a')), (select created_at from public.commandes where id = tests.id('commande_a')), 'elle n''est pas un signe : il n''a rien reçu');
select isnt(pg_temp.vue('appel_prevu'), null, 'il lit que la boutique a noté de le rappeler');
select ok(private.commande_pour_acheteur(tests.id('A'), tests.id('commande_a'))::text !~ '17 h', 'jamais le texte de la note');
select tests.connecte('client_a');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), '{"genre":"relance"}') ->> 'ok', 'true', 'il relance');
reset role;
select tests.connecte('confirm_a');
select pg_temp.note('rappeler', 'appel', 'demain matin');
reset role;
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'relance' and traitee_le is null), 1, 'une note de plus ne sert pas sa relance');
select isnt(pg_temp.vue('annulable_des'), null, 'son chemin vers l''annulation reste ouvert');
-- Vraiment appelé : la relance est servie, et le délai repart.
select tests.connecte('confirm_a');
select pg_temp.note('injoignable');
select pg_temp.note('rappeler', 'appel', 'Il préfère ce soir');
reset role;
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'relance' and traitee_le is null), 0, 'un vrai appel la sert');
select ok(not pg_temp.vue('peut_dire')::jsonb ? 'relance', 'et le délai repart');
select isnt(pg_temp.vue('appel_manque'), null, 'la note d''après ne cache pas l''appel manqué');
set local role anon;
select isnt(public.suivre_commande(tests.id('A'), pg_temp.num(), '20 000 001') ->> 'appel_prevu', null, 'le suivi sans compte le dit aussi');
reset role;

select * from finish();
rollback;
