-- =====================================================================
-- 413 · Avant de partir : ce que le client a écrit, et l'appel qu'il a
--       demandé (…_avant_de_partir ; alpha, clients N072)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.dit(p_genre text, p_mot text) returns text language sql as $$
  select coalesce(r ->> 'raison', 'ok') from (select public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), jsonb_build_object('genre', p_genre, 'message', p_mot)) as r) x $$;
create function pg_temp.avant() returns jsonb language sql as $$ select public.gestion_avant_de_partir(tests.id('A'), array[pg_temp.num()]) $$;
create function pg_temp.resume() returns text language sql as $$
  select coalesce(string_agg(x ->> 'genre' || ' : ' || (x ->> 'message') || case when x ->> 'appele_le' is not null then ' (appelé)' else '' end
           || case when x ->> 'repondu_le' is not null then ' (répondu)' else '' end || case when (x ->> 'au_livreur')::boolean then ' (au livreur)' else '' end, ' / ' order by n), 'rien')
    from jsonb_array_elements(pg_temp.avant()) with ordinality z(x, n) $$;
create function pg_temp.commande(p jsonb) returns void language plpgsql security definer as $$
begin
  alter table public.commandes disable trigger user;
  update public.commandes c set statut = coalesce(p ->> 'statut', c.statut::text)::public.statut_commande,
         note_client = case when p ? 'note' then p ->> 'note' else c.note_client end,
         consigne_livreur = case when p ? 'consigne' then p ->> 'consigne' else c.consigne_livreur end,
         created_at = coalesce((p ->> 'cree')::timestamptz, c.created_at),
         confirmee_at = case when p ->> 'statut' = 'confirmee' then now() else c.confirmee_at end
   where id = tests.id('commande_a');
  alter table public.commandes enable trigger user;
end; $$;
create function pg_temp.appel(p_canal text, p_resultat text, p_le timestamptz) returns void language sql security definer as $$
  insert into public.confirmations (boutique_id, commande_id, canal, resultat, created_at)
  values (tests.id('A'), tests.id('commande_a'), p_canal::public.canal_confirmation, p_resultat::public.resultat_confirmation, p_le) $$;

-- ---------------------------------------------------------------------
-- Demander un appel : les mots des clients de l'essai
-- ---------------------------------------------------------------------
select results_eq($$ select t from unnest(array['Appelez-moi, ne m''écrivez pas.', 'Vous deviez m’appeler après 17 h', 'Ne sonnez pas, appelez', 'Je veux être rappelée le matin', 'un coup de fil avant', 'RAPPELEZ LE MATIN', 'اتصل بي قبل',
    'Personne n''a appelé.', 'Je vous rappelle demain', 'Je m''appelle Sami', 'Ne m''appelez pas avant 10 h', 'Inutile d''appeler', 'Sans appeler, laissez au gardien', 'C''est un cadeau', '']) with ordinality u(t, n)
    where private.demande_un_appel(t) order by n $$,
  $$ values ('Appelez-moi, ne m''écrivez pas.'), ('Vous deviez m’appeler après 17 h'), ('Ne sonnez pas, appelez'), ('Je veux être rappelée le matin'), ('un coup de fil avant'), ('RAPPELEZ LE MATIN'), ('اتصل بي قبل') $$,
  'ce qui demande un appel, et rien d''autre');

select results_eq($$ select t from unnest(array['Appelle moi avant', 'appele-moi svp', 'J''attends votre appel', 'J''aimerais que vous me rappeliez', 'Un appel avant livraison svp', 'klemni 9bal', 'kalamni', 'pouvez-vous me rappeler ?',
    'J''ai essayé de vous appeler', 'Je vais vous rappeler demain', 'Merci pour votre appel', 'J''ai reçu un appel de vous', 'Je vous appelle moi-même', 'Ne m''appelle pas', 'Ce n''est pas la peine que vous m''appeliez']) with ordinality u(t, n)
    where private.demande_un_appel(t) order by n $$,
  $$ values ('Appelle moi avant'), ('appele-moi svp'), ('J''attends votre appel'), ('J''aimerais que vous me rappeliez'), ('Un appel avant livraison svp'), ('klemni 9bal'), ('kalamni'), ('pouvez-vous me rappeler ?') $$,
  'comme on l''écrit au téléphone ; et quand c''est lui qui appelle, il ne demande rien');
select results_eq($$ select t from unnest(array['Appelez avant de passer svp', 'La sonnette ne marche pas, appelez en bas de l''immeuble.', 'Le livreur doit m''appeler avant', 'Sonnette en panne. Appelez-moi', 'Appelle moi quand tu arrives', 'Un appel avant la livraison svp',
    'Appelez-moi', 'Appelez-moi le matin', 'C''est un cadeau : appelez-moi. Livrer après la rupture du jeûne', 'Appelez avant d''expédier', 'Appelez-moi avant, et livrez après 17 h', 'Appelez-moi pour la taille. Et appelez avant de passer', 'Bonjour']) with ordinality u(t, n)
    where private.appel_en_livrant(t) order by n $$,
  $$ values ('Appelez avant de passer svp'), ('La sonnette ne marche pas, appelez en bas de l''immeuble.'), ('Le livreur doit m''appeler avant'), ('Sonnette en panne. Appelez-moi'), ('Appelle moi quand tu arrives'), ('Un appel avant la livraison svp') $$,
  'l''appel du livreur, en arrivant : pas celui de la boutique');

-- ---------------------------------------------------------------------
-- Un message que personne n'a lu
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select pg_temp.commande(jsonb_build_object('statut', 'confirmee', 'cree', now() - interval '2 days'));
select tests.connecte('client_a');
select is(pg_temp.dit('message', 'Puis-je ouvrir le paquet avant de payer ? Sinon annulez.'), 'ok', 'il pose sa question');
select tests.connecte('proprio_a');
select pg_temp.commande('{"statut": "recue"}');
select is(pg_temp.resume(), 'rien', 'pas confirmée : rien ne part encore, rien à dire');
select pg_temp.commande('{"statut": "confirmee"}');
select is(pg_temp.resume(), 'message : Puis-je ouvrir le paquet avant de payer ? Sinon annulez.', 'confirmée : l''écran le dit avant qu''elle parte');
select is(pg_temp.avant() #>> '{0,numero}', pg_temp.num(), 'avec son numéro');
select tests.connecte('confirm_a');
select is(pg_temp.resume(), 'message : Puis-je ouvrir le paquet avant de payer ? Sinon annulez.', 'toute l''équipe des commandes le lit');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_repondre_demande(tests.id('A'), (pg_temp.avant() #>> '{0,cle}')::uuid, 'Oui, ouvrez-le devant le livreur.', null) $$, 'on lui répond');
select is(pg_temp.resume(), 'rien', 'répondu : plus rien à dire');
select lives_ok($$ select public.gestion_ecrire_au_client(tests.id('A'), pg_temp.num(), 'Votre colis part demain.') $$, 'la boutique lui écrit la première');
select is(pg_temp.resume(), 'rien', 'ce que la boutique a écrit n''attend personne');

-- ---------------------------------------------------------------------
-- L'appel qu'il a demandé
-- ---------------------------------------------------------------------
select tests.service();
reset role;
delete from public.commande_demandes where commande_id = tests.id('commande_a');
delete from public.confirmations where commande_id = tests.id('commande_a');
delete from public.commande_prevenances where commande_id = tests.id('commande_a');
select tests.connecte('proprio_a');
select pg_temp.commande('{"note": "C''est un cadeau : appelez-moi."}');
select is(pg_temp.resume(), 'appel : C''est un cadeau : appelez-moi.', 'sa note demande un appel : aucun n''est noté');
select pg_temp.appel('whatsapp', 'confirmee', now() - interval '1 day');
select pg_temp.appel('appel', 'injoignable', now() - interval '1 day');
select is(pg_temp.resume(), 'appel : C''est un cadeau : appelez-moi.', 'un WhatsApp, un appel sans réponse : on ne lui a pas parlé');
select pg_temp.appel('appel', 'confirmee', now() - interval '20 hours');
select is(pg_temp.resume(), 'appel : C''est un cadeau : appelez-moi. (appelé)', 'confirmée au téléphone : dit, sans insister');
select pg_temp.commande('{"consigne": "Appeler Karim avant de passer"}');
select is(pg_temp.resume(), 'appel : C''est un cadeau : appelez-moi. (appelé) (au livreur)', 'et ce que le livreur en sait');
select pg_temp.commande('{"note": "Je suis chez moi après 16 h.", "consigne": null}');
select is(pg_temp.resume(), 'rien', 'une note qui ne demande pas d''appel ne dit rien ici');
-- L'appel du livreur : sa note est sur l'étiquette, il n'y a rien à faire avant de partir.
select pg_temp.commande('{"note": "Appelez avant de passer svp"}');
select is(pg_temp.resume(), 'appel : Appelez avant de passer svp (appelé) (au livreur)', 'sa note va au livreur : le bouton n''a pas à dire « quand même »');
select public.gestion_note_livreur(tests.id('A'), pg_temp.num(), false);
select is(pg_temp.resume(), 'appel : Appelez avant de passer svp (appelé)', 'la note ôtée du colis : le livreur ne le sait plus');
select public.gestion_note_livreur(tests.id('A'), pg_temp.num(), true);
select pg_temp.commande('{"consigne": "Livrer au gardien"}');
select is(pg_temp.resume(), 'appel : Appelez avant de passer svp (appelé)', 'une consigne la remplace, sans l''appel : il ne le sait pas non plus');
select pg_temp.commande('{"note": "Je suis chez moi après 16 h.", "consigne": null}');
-- Ses derniers mots : il a écrit depuis, on lui a répondu sans l'appeler.
select tests.connecte('client_a');
select is(pg_temp.dit('message', 'Oui. Appelez-moi après 17 h.'), 'ok', 'il demande un appel après 17 h');
select tests.connecte('proprio_a');
select is(pg_temp.resume(), 'message : Oui. Appelez-moi après 17 h.', 'pas encore lu : c''est un message, une seule fois');
select lives_ok($$ select public.gestion_demande_vue(tests.id('A'), (pg_temp.avant() #>> '{0,cle}')::uuid) $$, 'classé d''un « C''est vu »');
select is(pg_temp.resume(), 'appel : Oui. Appelez-moi après 17 h.', 'lu, mais personne ne l''a appelé : c''est dit');
select lives_ok($$ select public.gestion_ecrire_au_client(tests.id('A'), pg_temp.num(), 'Nous livrons ce soir, après la rupture du jeûne.') $$, 'on lui écrit');
select is(pg_temp.resume(), 'appel : Oui. Appelez-moi après 17 h. (répondu)', 'répondu par écrit, c''est dit aussi');

-- ---------------------------------------------------------------------
-- Rien n'est bloqué, et c'est pour l'équipe de cette boutique
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.dit('message', 'Attendez !'), 'ok', 'il écrit encore');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_expedier(tests.id('A'), pg_temp.num(), 'confirmee') $$, 'la commande part quand même : c''est l''équipe qui décide');
select is(pg_temp.resume(), 'rien', 'partie : ce n''est plus « avant de partir »');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_avant_de_partir(tests.id('A'), array['X']) $$, '42501', null, 'une autre boutique : refusé');
select tests.connecte('proprio_a');
select is(public.gestion_avant_de_partir(tests.id('A'), null), '[]'::jsonb, 'sans numéro : rien');
select ok(not has_function_privilege('anon', 'public.gestion_avant_de_partir(uuid, text[])', 'execute') and not has_function_privilege('authenticated', 'private.demande_un_appel(text)', 'execute'), 'fermé aux passants');

select * from finish();
rollback;
