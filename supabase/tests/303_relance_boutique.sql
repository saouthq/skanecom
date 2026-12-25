-- =====================================================================
-- 303 · La boutique ne répond pas : le client la relance, puis annule
--       (…_relance_boutique)
-- =====================================================================
begin;
\ir outils.psql

select plan(47);

create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.dit() returns text language sql as $$
  select coalesce(r ->> 'raison', case when (r ->> 'deja')::boolean then 'deja' else 'ok' end)
    from (select public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), '{"genre": "relance", "message": "Personne ne m''appelle."}') as r) x $$;
create function pg_temp.annule() returns text language sql as $$
  select coalesce(r ->> 'raison', case when (r ->> 'deja')::boolean then 'deja' else 'ok' end) from (select public.annuler_ma_commande(tests.id('A'), pg_temp.num()) as r) x $$;
create function pg_temp.lue(p_cle text) returns jsonb language sql as $$
  select c -> p_cle from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num() $$;
-- L'état d'une commande, posé tel quel (sans les gestes) : quand elle est arrivée, quand on l'a relancée.
create function pg_temp.vieillit(p_age interval) returns void language sql security definer as $$
  update public.commandes set created_at = now() - p_age where id = tests.id('commande_a') $$;
create function pg_temp.relance_agee(p_age interval) returns void language sql security definer as $$
  update public.commande_demandes set cree_le = now() - p_age where commande_id = tests.id('commande_a') and genre = 'relance' and traitee_le is null $$;
create function pg_temp.ouvertes() returns integer language sql security definer as $$
  select count(*)::integer from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'relance' and traitee_le is null $$;
select pg_temp.regle('commande.courriel_equipe', 'true');
insert into plateforme.appareils (boutique_id, user_id, endpoint, p256dh, auth, nom)
  select tests.id('A'), tests.id('proprio_a'), 'https://fcm.googleapis.com/fcm/send/303', repeat('a', 87), repeat('b', 22), 'Essai';

-- ---------------------------------------------------------------------
-- Deux jours d'abord
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(pg_temp.dit(), 'tot', 'reçue à l''instant : la boutique a le temps d''appeler');
select is(pg_temp.lue('annulable'), 'false'::jsonb, 'et rien ne s''annule tout seul');
select is(pg_temp.annule(), 'reglage', 'l''annuler : non, le réglage est éteint');
reset role;
select pg_temp.vieillit(interval '47 hours');
select tests.connecte('client_a');
select is(pg_temp.lue('peut_dire'), '["message"]'::jsonb, 'quarante-sept heures : pas encore');
reset role;
select pg_temp.vieillit(interval '12 days');
select tests.connecte('client_a');
select is(pg_temp.lue('peut_dire'), '["relance"]'::jsonb, 'douze jours sans un mot : il peut relancer');
select is(pg_temp.lue('annulable_apres_relance'), 'true'::jsonb, 'et on lui dit d''avance qu''il pourra annuler');
select is(pg_temp.dit(), 'ok', 'il relance');
select is(pg_temp.dit(), 'deja', 'deux clics : une relance');
select is(pg_temp.lue('peut_dire'), '["message"]'::jsonb, 'elle ne se propose plus');
select is(pg_temp.lue('demandes') #>> '{0,genre}', 'relance', 'il relit qu''il a relancé');
select is((pg_temp.lue('annulable_des') #>> '{}')::timestamptz, now() + interval '24 hours', 'et quand il pourra annuler');
select is(pg_temp.annule(), 'reglage', 'pas avant');
reset role;

-- ---------------------------------------------------------------------
-- La boutique et la plateforme le voient
-- ---------------------------------------------------------------------
select is((select detail -> 0 ->> 'genre' from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_demande'), 'relance', 'l''équipe reçoit un e-mail');
select is((select count(*)::int from plateforme.notifications n join public.commande_demandes d on d.id = n.cible where n.genre = 'demande' and d.genre = 'relance'), 1, 'et une notification');
select is((private.commandes_en_attente(tests.id('A')) ->> 'relances')::int, 1, 'la console compte le client qui relance');
select is((private.commandes_en_attente(tests.id('B')) ->> 'relances')::int, 0, 'chez elle seulement');
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) #>> '{relance,numero}', pg_temp.num(), '« Aujourd''hui » la montre');
select is(public.gestion_signes(tests.id('A'), array[pg_temp.num()]) #>> array[pg_temp.num(), '0'], 'demande_relance', 'la liste des commandes aussi');
select is(public.gestion_demandes_commande(tests.id('A'), pg_temp.num()) #>> '{0,message}', 'Personne ne m''appelle.', 'et la fiche, avec son mot');

-- ---------------------------------------------------------------------
-- Un appel essayé, une réponse : la relance est servie, le délai repart
-- ---------------------------------------------------------------------
reset role;
insert into public.confirmations (boutique_id, commande_id, canal, resultat, auteur_id) values (tests.id('A'), tests.id('commande_a'), 'appel', 'injoignable', tests.id('proprio_a'));
select is(pg_temp.ouvertes(), 0, 'la boutique a appelé : la relance est servie');
select tests.connecte('client_a');
select isnt(pg_temp.lue('appel_manque'), 'null'::jsonb, 'le client lit qu''elle a essayé de l''appeler');
select is(pg_temp.lue('peut_dire'), '["message"]'::jsonb, 'et le délai repart');
select is(pg_temp.annule(), 'reglage', 'il n''annule plus seul');
reset role;
update public.confirmations set created_at = now() - interval '3 days' where commande_id = tests.id('commande_a');
update public.commande_demandes set cree_le = now() - interval '5 days', traitee_le = now() - interval '3 days' where commande_id = tests.id('commande_a');
select tests.connecte('client_a');
select is(pg_temp.dit(), 'ok', 'trois jours plus tard, il relance de nouveau');
select tests.connecte('proprio_a');
select is(public.gestion_repondre_demande(tests.id('A'), (public.gestion_demandes_commande(tests.id('A'), pg_temp.num()) #>> '{0,id}')::uuid, 'Je vous appelle ce soir.') ->> 'ok', 'true', 'la boutique répond');
select tests.connecte('client_a');
select is(pg_temp.lue('annulable'), 'false'::jsonb, 'une réponse, et il n''annule plus seul');
select is(pg_temp.lue('peut_dire'), '["message"]'::jsonb, 'le délai repart de la réponse');

-- ---------------------------------------------------------------------
-- Un jour sans suite : il annule lui-même
-- ---------------------------------------------------------------------
reset role;
update public.commande_demandes set cree_le = now() - interval '5 days', traitee_le = now() - interval '3 days' where commande_id = tests.id('commande_a');
select tests.connecte('client_a');
select is(pg_temp.dit(), 'ok', 'troisième relance');
reset role;
select pg_temp.relance_agee(interval '25 hours');
select tests.connecte('client_a');
select is(pg_temp.lue('annulable'), 'true'::jsonb, 'un jour après, toujours rien : il peut annuler');
reset role;
update public.commandes set regle_millimes = 1000 where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(pg_temp.lue('annulable'), 'false'::jsonb, 'de l''argent est entré : pas sans la boutique');
select is(pg_temp.lue('annulable_apres_relance'), 'false'::jsonb, 'ce qui ne se promet plus');
select is(pg_temp.annule(), 'payee', 'et la base le refuse');
reset role;
update public.commandes set regle_millimes = 0 where id = tests.id('commande_a');
create temporary table t_stock as select sum(stock)::int as avant from public.variantes where boutique_id = tests.id('A');
select tests.connecte('client_ab');
select is(public.annuler_ma_commande(tests.id('A'), pg_temp.num()) ->> 'raison', 'introuvable', 'un autre client : jamais');
select tests.connecte('client_a');
select is(pg_temp.annule(), 'ok', 'il annule');
select is(pg_temp.annule(), 'deja', 'deux clics : une annulation');
select is(pg_temp.lue('statut') #>> '{}', 'annulee', 'il la lit annulée');
reset role;
select is(pg_temp.ouvertes(), 0, 'la relance est refermée avec elle');
select cmp_ok((select sum(stock)::int from public.variantes where boutique_id = tests.id('A')), '>', (select avant from t_stock), 'le stock est revenu');
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_annulee'), 1, 'l''équipe le sait');

-- ---------------------------------------------------------------------
-- Sans compte, et confirmée sans partir
-- ---------------------------------------------------------------------
insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, created_at)
  select tests.nouvel_id('suivie'), c.boutique_id, tests.id('fiche_invite_a'), 'recue', c.contact_nom, c.contact_telephone, c.livraison_ligne1, c.livraison_ville, c.livraison_gouvernorat, 1000, 1000, now() - interval '4 days'
    from public.commandes c where c.id = tests.id('commande_a');
create function pg_temp.suivie(p text default 'numero') returns text language sql security definer as $$
  select case p when 'numero' then numero when 'telephone' then contact_telephone else statut::text end from public.commandes where id = tests.id('suivie') $$;
select ok(not has_function_privilege('anon', 'public.annuler_suivie(uuid, text, text)', 'execute') and not has_function_privilege('authenticated', 'public.annuler_suivie(uuid, text, text)', 'execute'),
  'annuler sans compte passe par le serveur de la vitrine');
set local role service_role;
select is(public.demander_suivie(tests.id('A'), pg_temp.suivie(), pg_temp.suivie('telephone'), '{"genre": "relance"}') ->> 'ok', 'true', 'sans compte, il relance');
select is(public.annuler_suivie(tests.id('A'), pg_temp.suivie(), pg_temp.suivie('telephone')) ->> 'raison', 'reglage', 'il attend un jour');
reset role;
update public.commande_demandes set cree_le = now() - interval '25 hours' where commande_id = tests.id('suivie');
set local role service_role;
select is(public.annuler_suivie(tests.id('A'), pg_temp.suivie(), '20000000') ->> 'raison', 'introuvable', 'avec le téléphone d''un autre : non');
select is(public.annuler_suivie(tests.id('A'), pg_temp.suivie(), pg_temp.suivie('telephone')) ->> 'demande', 'true', 'puis il le demande : la boutique le rappelle avant d''annuler (N062, test 340)');
reset role;
select is(array[(select count(*)::int from plateforme.notifications where genre = 'annulation' and cible = tests.id('commande_a')),
  (select count(*)::int from plateforme.notifications n join public.commande_demandes d on d.id = n.cible where n.genre = 'demande' and d.commande_id = tests.id('suivie') and d.genre = 'a_annuler')], '{1,1}', 'l''annulation et la demande préviennent l''équipe sur son téléphone');
insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, created_at, confirmee_at)
  select tests.nouvel_id('dort'), c.boutique_id, c.client_id, 'confirmee', c.contact_nom, c.contact_telephone, c.livraison_ligne1, c.livraison_ville, c.livraison_gouvernorat, 1000, 1000, now() - interval '9 days', now() - interval '4 days'
    from public.commandes c where c.id = tests.id('commande_a');
select is((select private.demande_refusee(c, 'relance') from public.commandes c where c.id = tests.id('dort')), null, 'confirmée depuis quatre jours sans partir : il relance aussi');
select is((select private.annulable_des(c) from public.commandes c where c.id = tests.id('dort')), null, 'mais ne l''annule pas seul : elle est peut-être emballée');

select * from finish();
rollback;
