-- =====================================================================
-- 286 · Après la commande, le client dit, la boutique répond
--       (…_demandes_client) ; le défaut se compte et se photographie
--       (…_sav_quantite_photos)
-- =====================================================================
begin;
\ir outils.psql

select plan(64);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated, service_role;
create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.dit(p_champs jsonb) returns text language sql as $$
  select coalesce(r ->> 'raison', case when (r ->> 'deja')::boolean then 'deja' else 'ok' end) from (select public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), p_champs) as r) x $$;
create function pg_temp.lue() returns jsonb language sql as $$
  select c from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num() $$;
create function pg_temp.demande(p_genre text) returns uuid language sql security definer as $$
  select id from public.commande_demandes where commande_id = tests.id('commande_a') and genre = p_genre order by cree_le desc, traitee_le nulls first limit 1 $$;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('rouge'), tests.id('A'), tests.id('produit_a'), 'VAL-55-ROUGE', '{"couleur": "Rouge"}', 189000, 2),
  (tests.nouvel_id('vert'), tests.id('A'), tests.id('produit_a'), 'VAL-55-VERT', '{"couleur": "Vert"}', 189000, 0);
insert into tests.ids (nom, id) select 'ligne', id from public.commande_lignes where commande_id = tests.id('commande_a');
select pg_temp.regle('commande.courriel_equipe', 'true');
insert into plateforme.appareils (boutique_id, user_id, endpoint, p256dh, auth, nom)
  select tests.id('A'), tests.id('proprio_a'), 'https://fcm.googleapis.com/fcm/send/286', repeat('a', 87), repeat('b', 22), 'Essai' where private.adresse_push('https://fcm.googleapis.com/fcm/send/286');

-- ---------------------------------------------------------------------
-- Chaque chose à son heure
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.dit('{"genre": "retard"}'), 'etape', 'pas encore partie : elle ne tarde pas');
select is(pg_temp.dit('{"genre": "non_recue"}'), 'etape', 'ni « pas reçue »');
select is(pg_temp.dit('{"genre": "autre"}'), 'genre', 'une demande inconnue : refusée');
select is(pg_temp.lue() -> 'peut_dire', '["message"]'::jsonb, 'et la commande ne propose qu''un message');
reset role;
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(pg_temp.dit('{"genre": "retard"}'), 'tot', 'partie il y a une heure : trop tôt pour relancer');
reset role;
update public.commandes set expediee_at = now() - interval '3 days' where id = tests.id('commande_a');
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), '{"genre": "retard"}') ->> 'raison', 'introuvable', 'la commande d''un autre : non');
select tests.connecte('client_a');
select is(pg_temp.lue() -> 'peut_dire', '["retard"]'::jsonb, 'trois jours après : elle peut être relancée');
select is(pg_temp.dit('{"genre": "retard", "message": "On m''avait dit deux jours."}'), 'ok', 'le client le dit');
select is(pg_temp.dit('{"genre": "retard"}'), 'deja', 'deux clics : une demande');
select is(pg_temp.lue() -> 'peut_dire', '["message"]'::jsonb, 'et ne se propose plus : il peut ajouter un message');
select is(pg_temp.lue() #>> '{demandes,0,message}', 'On m''avait dit deux jours.', 'il relit ce qu''il a dit');
reset role;
select is((select count(*)::int from public.commande_demandes where boutique_id = tests.id('A')), 1, 'une ligne');
select is((select detail -> 0 ->> 'genre' from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_demande'), 'retard', 'l''équipe la reçoit par e-mail');
select is((select count(*)::int from plateforme.notifications where genre = 'demande' and boutique_id = tests.id('A')), 1, 'et sur son téléphone');
select tests.service();
select is((select f -> 'faits' from jsonb_array_elements(public.push_file(tests.id('A'), 5)) f where f ->> 'genre' = 'demande'), jsonb_build_object('numero', pg_temp.num(), 'sujet', 'retard', 'voie', 'compte'), 'la notification dit laquelle et par où elle vient, sans nom ni téléphone');
reset role;

-- ---------------------------------------------------------------------
-- La boutique répond, avec ses mots
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) #>> '{retard,numero}', pg_temp.num(), '« Aujourd''hui » la montre');
select is(public.gestion_signes(tests.id('A'), array[pg_temp.num()]) -> pg_temp.num(), '["demande_retard"]'::jsonb, 'la liste des commandes aussi');
select is(tests.indice($$ select public.gestion_repondre_demande(tests.id('A'), pg_temp.demande('retard'), '  ') $$), 'reponse', 'une réponse vide : non');
reset role; select tests.connecte('prepa_a');
select is(tests.indice($$ select public.gestion_repondre_demande(tests.id('A'), pg_temp.demande('retard'), 'Demain') $$), 'role', 'la préparation ne répond pas au client');
reset role; select tests.connecte('proprio_b');
select is(tests.indice($$ select public.gestion_repondre_demande(tests.id('A'), pg_temp.demande('retard'), 'Demain') $$), 'role', 'ni une autre boutique');
reset role; select tests.connecte('confirm_a');
select is(public.gestion_repondre_demande(tests.id('A'), pg_temp.demande('retard'), 'Il passe demain matin, avec nos excuses.') ->> 'courriel', 'true', 'répondue : elle part aussi par e-mail');
select is(tests.indice($$ select public.gestion_repondre_demande(tests.id('A'), pg_temp.demande('retard'), 'Encore') $$), 'deja', 'une fois');
select is(public.gestion_demandes_commande(tests.id('A'), pg_temp.num()) #>> '{0,auteur}', 'confirm_a@tests.skanecom.local', 'la fiche garde qui a répondu');
reset role;
select is((select detail -> 0 ->> 'reponse' from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'reponse'), 'Il passe demain matin, avec nos excuses.', 'l''e-mail porte la réponse, même e-mails automatiques éteints');
select tests.connecte('client_a');
select is(pg_temp.lue() #>> '{demandes,0,reponse}', 'Il passe demain matin, avec nos excuses.', 'et le client la lit');
select is(pg_temp.dit('{"genre": "retard"}'), 'ok', 'toujours rien : il peut le redire');

-- ---------------------------------------------------------------------
-- Dite livrée, pas reçue ; et sans compte, par le suivi
-- ---------------------------------------------------------------------
reset role;
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(pg_temp.lue() -> 'peut_dire', '["non_recue", "message"]'::jsonb, 'livrée : « je ne l''ai pas reçue », un message, et pas d''échange, le réglage est éteint');
select throws_ok($$ select public.demander_suivie(tests.id('A'), 'X', '20000001', '{}') $$, '42501', null, 'la porte sans compte est réservée au serveur');
reset role; select tests.service();
select is(public.demander_suivie(tests.id('A'), pg_temp.num(), '29999999', '{"genre": "non_recue"}') ->> 'raison', 'introuvable', 'un autre téléphone : introuvable');
select is(public.demander_suivie(tests.id('A'), pg_temp.num(), '20000001', '{"genre": "non_recue", "message": "J''habite à Gabès."}') ->> 'ok', 'true', 'le bon : c''est dit');
reset role; select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) #>> '{non_recue,nombre}', '1', 'la boutique le voit');
select public.gestion_repondre_demande(tests.id('A'), pg_temp.demande('non_recue'), 'Nous appelons le livreur.');
reset role;
update public.commandes set livree_at = now() - interval '31 days' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(pg_temp.dit('{"genre": "non_recue"}'), 'delai', 'un mois après : il appelle la boutique');
reset role;
update public.commandes set livree_at = now() - interval '2 days' where id = tests.id('commande_a');

-- ---------------------------------------------------------------------
-- L'échange demandé en ligne : éteint d'origine, trois jours chez Nadia
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.dit(jsonb_build_object('genre', 'echange', 'ligne_id', tests.id('ligne'), 'variante_id', tests.id('rouge'))), 'reglage', 'éteint : il ne se demande pas');
reset role;
select is(tests.indice($$ select pg_temp.regle('commande.echange_client_jours', '61') $$), 'echange', 'soixante jours au plus');
select pg_temp.regle('commande.echange_client_jours', '3');
select tests.connecte('client_a');
select ok(pg_temp.lue() -> 'peut_dire' ? 'echange', 'allumé : il se propose');
select is(jsonb_path_query_array(pg_temp.lue(), '$.echange_possible.versions.*[*].libelle'), '["Rouge"]'::jsonb, 'avec les autres versions en stock, et elles seules');
select is(pg_temp.dit(jsonb_build_object('genre', 'echange', 'ligne_id', tests.id('ligne'), 'variante_id', tests.id('vert'))), 'version', 'une version épuisée : non');
select is(pg_temp.dit(jsonb_build_object('genre', 'echange', 'ligne_id', tests.id('ligne'))), 'contre', 'contre quoi ? Il faut le dire');
select is(pg_temp.dit(jsonb_build_object('genre', 'echange', 'variante_id', tests.id('rouge'))), 'piece', 'et quelle pièce');
select is(pg_temp.dit(jsonb_build_object('genre', 'echange', 'ligne_id', tests.id('ligne'), 'variante_id', tests.id('rouge'), 'message', 'Le noir se voit trop')), 'ok', 'demandé');
reset role;
select is(tests.stock(tests.id('rouge')), 2, 'une demande ne réserve rien');
select tests.connecte('proprio_a');
select is((select d ->> 'voulue' from jsonb_array_elements(public.gestion_demandes_commande(tests.id('A'), pg_temp.num())) d where d ->> 'genre' = 'echange'), 'Rouge', 'la boutique lit la version voulue');
select public.gestion_echanger(tests.id('A'), pg_temp.num(), 'cle-286-echange-0001', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('ligne'), 'quantite', 1, 'remettre', true)),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('rouge'), 'quantite', 1)), 'avis', null, '{"mode": "envoi", "piece": "livreur"}', '{}', false, 0, 0);
select is((select d ->> 'issue' from jsonb_array_elements(public.gestion_demandes_commande(tests.id('A'), pg_temp.num())) d where d ->> 'genre' = 'echange'), 'acceptee', 'l''échange fait répond à la demande');
select is(public.gestion_suites(tests.id('A')) -> 'echange', null, 'elle n''attend plus');
select tests.connecte('client_a');
select is(jsonb_array_length(pg_temp.lue() -> 'echanges'), 1, 'le client voit que son échange est en route');
select is((select c #>> '{a_rendre,0,nom}' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'echange_de' = pg_temp.num()), 'Valise cabine', 'et la pièce à rendre au livreur');
select is(pg_temp.dit(jsonb_build_object('genre', 'echange', 'ligne_id', tests.id('ligne'), 'variante_id', tests.id('rouge'))), 'revenue', 'sa seule pièce est déjà en échange');
reset role;
select pg_temp.regle('commande.echange_client_jours', '1');
select tests.connecte('client_a');
select is(pg_temp.dit(jsonb_build_object('genre', 'echange', 'ligne_id', tests.id('ligne'), 'message', 'x')), 'delai', 'passé le délai : trop tard en ligne');

-- ---------------------------------------------------------------------
-- La rétractation : l'équipe prévenue, et une réponse (nadia N072)
-- ---------------------------------------------------------------------
select is(public.demander_retractation(tests.id('A'), pg_temp.num(), 'Je ne l''ai jamais reçu.') ->> 'ok', 'true', 'le client se rétracte');
reset role;
select ok((select detail::text from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_demande') like '%"retractation"%', 'l''équipe la reçoit aussi');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_retractation_traitee(tests.id('A'), pg_temp.num(), true, 'Pardon, le livreur s''est trompé. On vous rend tout.') $$, 'la boutique répond en la traitant');
select tests.connecte('client_a');
select is(pg_temp.lue() ->> 'retractation_reponse', 'Pardon, le livreur s''est trompé. On vous rend tout.', 'il lit sa réponse');
reset role;
select is((select detail -> -1 ->> 'genre' from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'reponse'), 'retractation', 'et la reçoit');
select tests.connecte('proprio_a');
select public.gestion_retractation_traitee(tests.id('A'), pg_temp.num(), false);
select tests.connecte('client_a');
select is(pg_temp.lue() ->> 'retractation_reponse', 'Pardon, le livreur s''est trompé. On vous rend tout.', 'rouverte : ce qu''on lui avait répondu reste (bêta, Hajer H037)');

-- ---------------------------------------------------------------------
-- Un défaut : combien, et la photo (clients N050)
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'sav') on conflict do nothing;
update public.commande_lignes set quantite = 5 where id = tests.id('ligne');
create temp table sav (r jsonb); grant all on sav to authenticated;
select tests.connecte('client_a');
select is(tests.indice($$ select public.sav_demander(tests.id('A'), pg_temp.num(), tests.id('ligne'), null, 'Ils ne s''allument pas', 6) $$), 'quantite', 'six pièces abîmées sur cinq : non');
insert into sav select public.sav_demander(tests.id('A'), pg_temp.num(), tests.id('ligne'), null, 'Ils ne s''allument pas', 2);
select is(public.mes_sav(tests.id('A')) #>> '{0,quantite}', '2', 'deux sur cinq');
select is(public.ajouter_photo_sav(tests.id('A'), (select (r ->> 'id')::uuid from sav), 'essai-a/sav/' || (select r ->> 'id' from sav) || '/abcdef123456.jpg') ->> 'nombre', '1', 'avec sa photo');
select is(tests.indice($$ select public.ajouter_photo_sav(tests.id('A'), (select (r ->> 'id')::uuid from sav), 'essai-a/avis/abcdef123456.jpg') $$), 'chemin', 'pas n''importe quel fichier');
select tests.connecte('client_ab');
select is(tests.indice($$ select public.ajouter_photo_sav(tests.id('A'), (select (r ->> 'id')::uuid from sav), 'essai-a/sav/' || (select r ->> 'id' from sav) || '/abcdef123457.jpg') $$), 'sav', 'ni sur la demande d''un autre');
select tests.connecte('proprio_a');
select is((public.gestion_sav(tests.id('A'), (select r ->> 'numero' from sav)) -> 'photos') || jsonb_build_array(public.gestion_sav(tests.id('A'), (select r ->> 'numero' from sav)) -> 'quantite'),
  jsonb_build_array('essai-a/sav/' || (select r ->> 'id' from sav) || '/abcdef123456.jpg', 2), 'la boutique voit la photo et le compte');

reset role;
select ok((select count(*) from public.commande_demandes) > 0, '(il y a des demandes)');
select tests.connecte('proprio_a');
select is((select count(*)::int from public.commande_demandes), 0, 'la table ne se lit que par ses fonctions');
select throws_ok($$ insert into public.commande_demandes (boutique_id, commande_id, genre) values (tests.id('A'), tests.id('commande_a'), 'retard') $$, '42501', null, 'et ne s''écrit pas');
reset role;
select ok(not has_function_privilege('anon', 'public.demander_a_la_boutique(uuid, text, jsonb)', 'execute') and not has_function_privilege('anon', 'public.gestion_repondre_demande(uuid, uuid, text, text)', 'execute'), 'rien n''est ouvert au visiteur');

select * from finish();
rollback;
