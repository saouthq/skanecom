-- =====================================================================
-- 355 · Un client se retrouve par le numéro écrit dans sa commande (alpha,
--       Nadia N097 ; …_client_par_son_numero_de_commande). Client A a un
--       compte au 20 000 001 ; sa commande est corrigée au 56 973 743.
-- =====================================================================
begin;
\ir outils.psql

select plan(17);
create function tests.liste(p_q text) returns jsonb language sql stable as $$ select public.gestion_liste_clients(tests.id('A'), 'tous', p_q) $$;
create function tests.fiche(p_cle text) returns jsonb language sql stable as $$ select public.gestion_client(tests.id('A'), p_cle) $$;
create function tests.numero() returns text language sql stable security definer as $$ select numero from public.commandes where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a') order by created_at desc limit 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select is(tests.fiche(tests.id('fiche_client_a')::text) -> 'telephone_commande', 'null'::jsonb, 'même numéro partout : rien de plus à dire');
select is((tests.liste('56973743') ->> 'total')::int, 0, 'ce numéro-là, personne');
select is(tests.fiche('56973743'), null, 'ni aucune fiche');

select is((public.gestion_modifier_contact(tests.id('A'), tests.numero(), '{"nom": "Client A", "telephone": "56 973 743"}') ->> 'ok')::boolean, true, 'le numéro est corrigé sur la commande');
select is(tests.fiche(tests.id('fiche_client_a')::text) ->> 'telephone', '+21620000001', 'son compte garde celui avec lequel il se connecte');
select is(tests.fiche(tests.id('fiche_client_a')::text) #>> '{telephone_commande,telephone}', '+21656973743', 'la fiche montre celui de sa dernière commande');
select is(tests.fiche(tests.id('fiche_client_a')::text) #>> '{telephone_commande,numero}', tests.numero(), 'et dit laquelle');

select is((tests.liste('56 973 743') ->> 'total')::int, 1, 'cherché, espaces compris : trouvé');
select is(tests.liste('56973743') #>> '{clients,0,id}', tests.id('fiche_client_a')::text, 'c''est bien lui');
select is(tests.liste('56973743') #>> '{clients,0,autre_telephone}', '+21656973743', 'et la ligne dit par quel numéro');
select is((tests.liste('973') ->> 'total')::int, 1, 'par quelques chiffres aussi');
select is(tests.liste('20000001') #>> '{clients,0,id}', tests.id('fiche_client_a')::text, 'par son numéro de compte, comme avant');
select is(tests.liste('20000001') #> '{clients,0,autre_telephone}', 'null'::jsonb, 'sans rien de plus à dire');
select is((tests.liste(null) ->> 'total')::int, 3, 'sans recherche : tout le monde, une seule fois');
select is(tests.fiche('56973743') ->> 'id', tests.id('fiche_client_a')::text, 'et sa fiche s''ouvre par ce numéro');
select is(public.gestion_chercher_client(tests.id('A'), '56 973 743') #>> '{0,id}', tests.id('fiche_client_a')::text, 'en faisant un devis aussi');

-- L'autre boutique n'en voit rien.
reset role; select tests.connecte('proprio_b');
select is((public.gestion_liste_clients(tests.id('B'), 'tous', '56973743') ->> 'total')::int, 0, 'une autre boutique n''en voit rien');
reset role;
select * from finish();
rollback;
