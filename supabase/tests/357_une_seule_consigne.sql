-- =====================================================================
-- 357 · Une seule consigne au livreur, jusque devant la porte
--       (alpha, Nadia N078 et Mourad N075 ; …_une_seule_consigne)
-- =====================================================================
begin;
\ir outils.psql

select plan(17);
create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.consigne() returns text language sql security definer as $$ select consigne_livreur from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.demande(p_genre text, p_mot text) returns uuid language plpgsql security definer as $$
declare v uuid;
begin
  insert into public.commande_demandes (boutique_id, commande_id, genre, message)
    values (tests.id('A'), tests.id('commande_a'), p_genre, p_mot) returning id into v;
  return v;
end $$;

-- Le client a laissé une note en commandant ; la boutique n'a encore rien dit.
update public.commandes set note_client = 'Code porte 2580B', consigne_livreur = null, statut = 'confirmee' where id = tests.id('commande_a');
create temp table demandes as
  select g.genre, pg_temp.demande(g.genre, g.mot) as id
    from (values ('message', 'Appelez avant de venir.'), ('retard', 'Je suis malvoyante, appelez avant de monter.'),
                 ('relance', 'Livrez le matin.')) g(genre, mot);
grant select on demandes to authenticated;
create function pg_temp.d(p_genre text) returns uuid language sql as $$ select id from demandes where genre = p_genre $$;

select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.d('message'), true) $$, 'un message, à dire au livreur');
select is(pg_temp.consigne(), 'Code porte 2580B · Appelez avant de venir.',
  'la première consigne part de la note du client : le bordereau n''imprime plus qu''elle, et le code de la porte y reste');

-- Une relance se recopie aussi, une fois répondue (le départ du colis la classe, plus bas).
select is(public.gestion_repondre_demande(tests.id('A'), pg_temp.d('relance'), 'Entendu.') ->> 'ok', 'true', 'une relance, on y répond');
select public.gestion_demande_vue(tests.id('A'), pg_temp.d('relance'), true);
select is(pg_temp.consigne(), 'Code porte 2580B · Appelez avant de venir. Livrez le matin.', 'et on la dit au livreur');

-- Le colis est parti, et tarde.
reset role;
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.d('retard'), true) $$, '23514', null, 'un retard attend d''abord une réponse');
select throws_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.d('retard')) $$, '23514', null, '« C''est vu » ne lui suffit pas');
select is(public.gestion_repondre_demande(tests.id('A'), pg_temp.d('retard'), 'Il vous appellera.') ->> 'ok', 'true', 'on lui répond');
select lives_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.d('retard'), true) $$, 'puis on le dit au livreur');
select is(pg_temp.consigne(), 'Code porte 2580B · Appelez avant de venir. Livrez le matin. Je suis malvoyante, appelez avant de monter.', 'la consigne suit, même en route');
select lives_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.d('retard'), true) $$, 'deux clics');
select is(pg_temp.consigne(), 'Code porte 2580B · Appelez avant de venir. Livrez le matin. Je suis malvoyante, appelez avant de monter.', 'une seule fois');
select throws_ok($$ select public.gestion_demande_vue(tests.id('A'), pg_temp.d('retard')) $$, '23514', null, 'répondu : « C''est vu » n''a toujours pas de sens');
-- La boutique réécrit : ce qu'elle écrit remplace tout, la note du client comprise.
select public.gestion_consigne(tests.id('A'), pg_temp.num(), 'Livrer le matin, code 2580B.', pg_temp.consigne());
select is(pg_temp.consigne(), 'Livrer le matin, code 2580B.', 'la boutique garde le dernier mot, le colis déjà parti');

-- Une longue note du client et un mot de plus : trop long pour le livreur. Rien ne se perd, et la phrase dit pourquoi.
reset role;
update public.commandes set note_client = rpad('Deuxième étage, porte gauche. ', 290, 'x'), consigne_livreur = null where id = tests.id('commande_a');
create temp table longue as select pg_temp.demande('message', 'Sonnez deux fois.') as id;
grant select on longue to authenticated;
select tests.connecte('proprio_a');
select throws_ok($$ select public.gestion_demande_vue(tests.id('A'), (select id from longue), true) $$, '23514',
  'Le livreur lit 300 caractères au plus, la note du client comprise. Écrivez-lui plus court, sous l''adresse de livraison', 'trop long, note comprise : refusé, et on sait pourquoi');
select is(pg_temp.consigne(), null, 'le livreur lit toujours la note du client');
select is((select d ->> 'traitee_le' from jsonb_array_elements(public.gestion_demandes_commande(tests.id('A'), pg_temp.num())) d where d ->> 'id' = (select id::text from longue)), null, 'et le message attend toujours');
select lives_ok($$ select public.gestion_consigne(tests.id('A'), pg_temp.num(), 'Deuxième gauche, sonnez deux fois.', '') $$, 'écrite plus court : enregistrée');

select * from finish();
rollback;
