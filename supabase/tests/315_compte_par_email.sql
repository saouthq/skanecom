-- =====================================================================
-- 315 · Connecté par e-mail, ses commandes sont à un numéro
--       (…_compte_par_email ; bêta, Hajer H027)
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

-- Le compte de Hajer : ouvert par SMS (client_a), son e-mail dans « Mes informations ».
update auth.users set email = null, phone = '21698204517', phone_confirmed_at = now() where id = tests.id('client_a');
update public.clients set email = ' Hajer@Exemple.tn', telephone = '+21698204517' where id = tests.id('fiche_client_a');
-- Le même e-mail, prouvé par le code, sur l'ordinateur : un autre compte.
update auth.users set email = 'hajer@exemple.tn', email_confirmed_at = now(), phone = null, phone_confirmed_at = null where id = tests.id('inconnu');

select tests.connecte('inconnu');
select is(public.mes_commandes(tests.id('A')), '[]'::jsonb, 'par e-mail : aucune commande');
select is(public.commandes_autre_numero(tests.id('A')), '17', 'ses commandes sont au numéro qui finit par 17');
select is(public.commandes_autre_numero(tests.id('C')), null, 'dans cette boutique seulement');
reset role;

-- L'adresse portée par la commande suffit (donnée sur la page de fin).
update public.clients set email = null where id = tests.id('fiche_client_a');
update public.commandes set contact_email = 'hajer@exemple.tn' where id = tests.id('commande_a');
select tests.connecte('inconnu');
select is(public.commandes_autre_numero(tests.id('A')), '17', 'l''adresse donnée sur la commande suffit');
reset role;

-- Passée sans compte : le numéro de la commande, que le SMS rattachera.
update public.clients set user_id = null, telephone = '+21620000045' where id = tests.id('fiche_client_a');
select tests.connecte('inconnu');
select is(public.commandes_autre_numero(tests.id('A')), '45', 'commandée sans compte : son numéro');
reset role;
update public.clients set telephone = '+21671000045' where id = tests.id('fiche_client_a');
select tests.connecte('inconnu');
select is(public.commandes_autre_numero(tests.id('A')), null, 'une ligne fixe ne reçoit pas de SMS : rien à proposer');
reset role;

-- Ce qui ne dit rien.
update public.clients set user_id = tests.id('client_a'), telephone = '+21698204517' where id = tests.id('fiche_client_a');
update auth.users set email_confirmed_at = null where id = tests.id('inconnu');
select tests.connecte('inconnu');
select is(public.commandes_autre_numero(tests.id('A')), null, 'une adresse pas prouvée : rien');
reset role;
update auth.users set email_confirmed_at = now(), email = 'autre@exemple.tn' where id = tests.id('inconnu');
select tests.connecte('inconnu');
select is(public.commandes_autre_numero(tests.id('A')), null, 'une autre adresse : rien');
reset role;
update auth.users set email = 'hajer@exemple.tn' where id = tests.id('inconnu');
update auth.users set phone = null, phone_confirmed_at = null, email = 'client-a@exemple.tn' where id = tests.id('client_a');
select tests.connecte('inconnu');
select is(public.commandes_autre_numero(tests.id('A')), null, 'un compte sans téléphone prouvé : pas de SMS à proposer');
reset role;
select tests.connecte('client_a');
select is(public.commandes_autre_numero(tests.id('A')), null, 'ses commandes sont dans son compte : rien à dire');
reset role;
select ok(not has_function_privilege('anon', 'public.commandes_autre_numero(uuid)', 'execute'), 'un visiteur ne la demande pas');

select * from finish();
rollback;
