-- =====================================================================
-- 454 · Depuis quand le client attend (…_depuis_quand_il_attend ; alpha,
--       Mourad N101) : Aujourd'hui date la plus ancienne demande sans réponse.
-- =====================================================================
begin;
\ir outils.psql

select plan(17);
create function tests.attentes() returns jsonb language sql stable as $$ select public.gestion_aujourdhui(tests.id('A')) -> 'attentes' $$;
-- « il y a 21 jours », lu sans dépendre de l'heure du jour.
create function tests.jours(p text) returns integer language sql stable as $$ select extract(day from now() - p::timestamptz)::integer $$;
create function tests.numero() returns text language sql stable security definer as $$ select numero from public.commandes where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a') order by created_at limit 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select is(tests.attentes(), '{"sav": null, "devis": null, "avis": null, "comptes_pro": null}'::jsonb, 'modules absents : rien à dire');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) select tests.id('A'), m from unnest(array['sav', 'devis', 'comptes_pro', 'avis']) m on conflict (boutique_id, module) do update set actif = true;
select tests.connecte('proprio_a');
select is(tests.attentes(), '{"sav": null, "devis": null, "avis": null, "comptes_pro": null}'::jsonb, 'modules ouverts, personne n''attend : rien non plus');
reset role;

-- (une demande ouverte par article : il en faut trois)
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, quantite, prix_unitaire_millimes, total_ligne_millimes)
select l.boutique_id, l.commande_id, l.variante_id, 'Article ' || i, 1, 1000, 1000 from public.commande_lignes l join public.commandes c on c.id = l.commande_id, generate_series(2, 3) i
 where c.boutique_id = tests.id('A') and c.numero = tests.numero();
insert into public.sav_demandes (boutique_id, rang, numero, commande_id, client_id, ligne_id, produit_nom, description, quantite, statut, created_at)
select c.boutique_id, x.rang, 'SAV-454-' || x.rang, c.id, c.client_id, l.id, l.produit_nom, 'Mandrin fendu', 1, x.statut::public.statut_sav, now() - x.il_y_a
  from public.commandes c join (select *, row_number() over (partition by commande_id order by produit_nom, id) as i from public.commande_lignes) l on l.commande_id = c.id
  join (values (1, 'en_cours', interval '40 days'), (2, 'nouvelle', interval '21 days 2 hours'), (3, 'nouvelle', interval '1 day')) x (rang, statut, il_y_a) on x.rang = l.i
 where c.boutique_id = tests.id('A') and c.numero = tests.numero();
insert into public.devis (boutique_id, client_id, numero, rang, statut, created_at) values (tests.id('A'), tests.id('fiche_client_a'), 'D-454', 454, 'demande', now() - interval '6 days 2 hours');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, demande_le) values (tests.id('A'), tests.id('fiche_client_a'), 'demande', 'Société A', now() - interval '9 days 2 hours');

select tests.connecte('proprio_a');
select is(tests.jours(tests.attentes() ->> 'sav'), 21, 'Leïla attend depuis 21 jours : la plus ancienne sans réponse, pas celle déjà prise en charge');
select is((public.gestion_aujourdhui(tests.id('A')) #>> '{modules,sav}')::int, 2, 'et le compte n''a pas bougé');
select is(tests.jours(tests.attentes() ->> 'devis'), 6, 'un devis à chiffrer aussi');
select is(tests.jours(tests.attentes() ->> 'comptes_pro'), 9, 'un compte pro à valider aussi');
select is(tests.attentes() -> 'avis', 'null'::jsonb, 'aucun avis');
select is(public.gestion_liste_sav(tests.id('A'), 'nouvelles') #>> '{demandes,0,numero}', 'SAV-454-2', 'dans le SAV, la plus ancienne reste en tête');

-- Chaque rôle n'a que ce qu'il compte déjà.
reset role; select tests.connecte('prepa_a');
select is(tests.jours(tests.attentes() ->> 'sav'), 21, 'la préparation traite le SAV : elle le voit');
reset role; select tests.connecte('proprio_b');
select throws_ok($$ select tests.attentes() $$, '42501', null, 'une autre boutique : rien');
select is(public.gestion_aujourdhui(tests.id('B')) #> '{attentes,sav}', 'null'::jsonb, 'et la sienne ne montre pas celles-là');

-- ---------------------------------------------------------------------
-- Ce qui suit une commande : un message, une demande d'échange
-- ---------------------------------------------------------------------
reset role;
create function tests.demande(p_genre text, p_il_y_a interval) returns void language sql security definer as $$
  insert into public.commande_demandes (boutique_id, commande_id, genre, message, cree_le) select tests.id('A'), c.id, p_genre, 'Bonjour ?', now() - p_il_y_a from public.commandes c where c.boutique_id = tests.id('A') and c.numero = tests.numero() $$;
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) -> 'message', null, 'aucun message : rien');
reset role;
select tests.demande('message', interval '4 days 2 hours');
select tests.connecte('proprio_a');
select is(tests.jours(public.gestion_suites(tests.id('A')) #>> '{message,depuis}'), 4, 'un message de quatre jours le dit');
select is(public.gestion_suites(tests.id('A')) #>> '{message,numero}', tests.numero(), 'et mène toujours à sa commande');
select is((public.gestion_suites(tests.id('A')) #>> '{message,nombre}')::int, 1, 'le compte est le même');
reset role;
update public.commande_demandes set traitee_le = now() where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) -> 'message', null, 'répondu : plus rien n''attend');
select tests.anonyme();
select throws_ok($$ select tests.attentes() $$, '42501', null, 'un visiteur : rien');
reset role;
select * from finish();
rollback;
