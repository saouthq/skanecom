-- =====================================================================
-- 252 · Le client connecté par SMS reste joignable, et se retrouve
--       (…_rester_joignable)
-- =====================================================================
begin;
\ir outils.psql

select plan(22);

update auth.users set email = null, phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
update public.commandes set jeton_suivi_hash = sha256(convert_to(repeat('a', 64), 'UTF8')) where id = tests.id('commande_a');
create table tests.nums as select nom, (select c.numero from public.commandes c where c.id = i.id) as numero from tests.ids i where nom like 'commande_%';
grant select on tests.nums to anon, authenticated, service_role;
create function tests.num(p text) returns text language sql stable as $$ select numero from tests.nums where nom = p $$;
create function tests.confirmation() returns jsonb language sql as $$
  select public.commande_suivie(tests.id('A'), tests.num('commande_a'), repeat('a', 64)) -> 'confirmation' $$;
create function tests.donne(p_email text, p_jeton text default repeat('a', 64)) returns jsonb language sql as $$
  select public.commande_donner_email(tests.id('A'), tests.num('commande_a'), p_jeton, p_email) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Ce que la page de fin sait
-- ---------------------------------------------------------------------
select tests.anonyme();
select is(tests.confirmation(), '{"courriel": "non", "message": "aucun"}'::jsonb, 'une boutique qui n''envoie rien : la page ne promet rien');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true');
select tests.anonyme();
select is(tests.confirmation() ->> 'courriel', 'a_donner', 'des e-mails, mais aucune adresse (connecté par SMS)');
reset role;
update public.clients set email = 'amira@exemple.tn' where id = tests.id('fiche_client_a');
select tests.anonyme();
select is(tests.confirmation() ->> 'courriel', 'connue', 'une adresse dans « Mes informations » suffit');
reset role;
update public.clients set email = null where id = tests.id('fiche_client_a');

-- ---------------------------------------------------------------------
-- 2. Il en donne une
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.commande_donner_email(uuid, text, text, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.commande_donner_email(uuid, text, text, text)', 'execute'), 'par le serveur seul');
-- La file avait déjà renoncé, faute d'adresse.
insert into public.courriels_commandes (boutique_id, commande_id, evenement, etat, fait_le) values (tests.id('A'), tests.id('commande_a'), 'recue', 'sans_adresse', now())
on conflict (commande_id, evenement) do update set etat = 'sans_adresse', fait_le = now();
select tests.service();
select is(tests.donne('amira') ->> 'raison', 'email', 'une adresse illisible');
select is(tests.donne('amira@exemple.tn', repeat('b', 64)) ->> 'raison', 'introuvable', 'un autre jeton : introuvable');
select is(tests.donne('  Amira@Exemple.tn '), '{"ok": true}'::jsonb, 'son adresse, donnée sur la page de fin');
reset role;
select is((select contact_email from public.commandes where id = tests.id('commande_a')), 'amira@exemple.tn', 'la commande la garde, en minuscules');
select is((select email from public.clients where id = tests.id('fiche_client_a')), 'amira@exemple.tn', 'son compte aussi : la prochaine partira toute seule');
select is((select etat from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'recue'), 'a_envoyer', 'la confirmation, laissée faute d''adresse, va partir');
select tests.service();
select is((select e -> 'a' ->> 0 from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'))) e where e ->> 'evenement' = 'recue' and e #>> '{commande,numero}' = tests.num('commande_a')),
          'amira@exemple.tn', 'et la file la lui envoie');
select is(tests.donne('autre@exemple.tn') ->> 'raison', 'deja', 'une seule fois : la page n''écrit pas à la place des autres');
select is(tests.confirmation() ->> 'courriel', 'connue', 'la page dit qu''elle part');
reset role;
-- Une fiche sans compte (commandée en invité) ne reçoit pas l'adresse : un numéro ne prouve pas une personne.
update public.commandes set contact_email = null where id = tests.id('commande_a');
update public.clients set email = null, user_id = null where id = tests.id('fiche_client_a');
select tests.service();
select is(tests.donne('invite@exemple.tn') ->> 'ok', 'true', 'commandée sans compte : la commande la prend');
reset role;
select is((select email from public.clients where id = tests.id('fiche_client_a')), null, 'la fiche du numéro, non');
update public.clients set user_id = tests.id('client_a') where id = tests.id('fiche_client_a');

-- ---------------------------------------------------------------------
-- 3. Une commande dans l'autre compte
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(public.commandes_autre_compte(tests.id('A')), false, 'ses commandes sont dans son compte : rien à dire');
reset role;
-- Leïla : commandé avec son e-mail (client_ab), au numéro qu'elle prouve maintenant par SMS.
update auth.users set email = null, phone = '21620000002', phone_confirmed_at = now() where id = tests.id('inconnu');
select tests.connecte('inconnu');
select is(public.commandes_autre_compte(tests.id('A')), true, 'une commande à ce numéro, dans un compte ouvert par e-mail');
select is(public.commandes_autre_compte(tests.id('C')), false, 'dans cette boutique seulement');
reset role;
update auth.users set phone_confirmed_at = null where id = tests.id('inconnu');
select tests.connecte('inconnu');
select is(public.commandes_autre_compte(tests.id('A')), false, 'un numéro pas prouvé : rien');
reset role;
-- L'autre sens : un compte e-mail qui déclare le numéro de quelqu'un n'apprend rien.
update auth.users set phone = null, email = 'curieux@exemple.tn' where id = tests.id('inconnu');
insert into public.clients (boutique_id, user_id, nom, telephone) values (tests.id('A'), tests.id('inconnu'), 'Curieux', '+21620000001');
select tests.connecte('inconnu');
select is(public.commandes_autre_compte(tests.id('A')), false, 'un numéro seulement déclaré par un compte e-mail : rien');
reset role;
select ok(not has_function_privilege('anon', 'public.commandes_autre_compte(uuid)', 'execute'), 'un visiteur ne la demande pas');
select is((select contact_telephone from public.commandes where id = tests.id('commande_ab_a')), '+21620000002', '(le jeu d''essai porte bien ce numéro)');

select * from finish();
rollback;
