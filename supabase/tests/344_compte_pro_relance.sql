-- =====================================================================
-- 344 · Compléter ou relancer une demande de compte pro prévient la boutique,
--       une fois par 48 heures (alpha, clients N033 ; …_compte_pro_relance)
-- =====================================================================
begin;
\ir outils.psql

select plan(25);

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.appareils (boutique_id, user_id, endpoint, p256dh, auth) values (tests.id('A'), tests.id('proprio_a'), 'https://fcm.googleapis.com/fcm/send/344', repeat('p', 87), repeat('a', 22));

create function tests.demande(p_message text default null) returns text language sql as $$
  select public.demander_compte_pro(tests.id('A'), 'Belhadj Plomberie', null, 'Plombier', p_message) ->> 'statut' $$;
create function tests.relance() returns text language plpgsql as $$
declare v_indice text;
begin
  return public.relancer_compte_pro(tests.id('A')) ->> 'statut';
exception when check_violation then get stacked diagnostics v_indice = pg_exception_hint; return 'refus:' || v_indice; end $$;
create function tests.mien(p_cle text) returns text language sql as $$ select public.mon_compte_pro(tests.id('A')) ->> p_cle $$;
create function tests.courriels() returns integer language sql security definer as $$ select count(*)::int from public.courriels_equipe where boutique_id = tests.id('A') and genre = 'compte_pro' $$;
create function tests.alertes() returns integer language sql security definer as $$ select count(*)::int from plateforme.notifications where boutique_id = tests.id('A') and genre = 'compte_pro' $$;
-- Le temps passe : la demande, et l'e-mail parti.
create function tests.passe(p_duree interval) returns void language sql security definer as $$
  update public.comptes_pro set demande_le = demande_le - p_duree, prevenue_le = prevenue_le - p_duree where boutique_id = tests.id('A');
  update public.courriels_equipe set etat = 'fait', fait_le = now() where boutique_id = tests.id('A'); $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('client_a');
select is(tests.relance(), 'refus:deja', 'aucune demande : rien à relancer');
select is(tests.demande(), 'demande', 'Karim demande un compte');
select is(tests.courriels() || ' ' || tests.alertes(), '1 1', 'la boutique est prévenue : un e-mail, une notification');
select is(tests.mien('relancable'), 'false', 'il ne peut pas encore relancer');
select is(tests.relance(), 'refus:tot', 'la base non plus ne le laisse pas');
select tests.passe('47 hours');
select is(tests.demande('Je travaille à Sfax'), 'demande', 'le lendemain, il complète');
select is(tests.courriels() || ' ' || tests.alertes(), '1 1', 'pas un message de plus : elle vient d''être prévenue');
select tests.passe('2 hours');
select is(tests.mien('relancable'), 'true', 'deux jours après, il peut relancer');
select is(tests.relance(), 'demande', 'il relance');
select is(tests.courriels() || ' ' || tests.alertes(), '2 2', 'un e-mail et une notification de plus');
select is(tests.relance(), 'refus:tot', 'une fois par 48 heures');
select is(tests.mien('relancable'), 'false', 'le bouton se retire');
select isnt(tests.mien('relance_le'), null, 'et il relit quand il a relancé');
reset role;
select tests.service();
select isnt(public.courriels_equipe_file(tests.id('A'), 10) #>> '{0,demande,attend_depuis}', null, 'l''e-mail dit depuis quand il attend');
reset role;
select tests.connecte('proprio_a');
select isnt(public.gestion_comptes_pro(tests.id('A')) #>> '{comptes,0,relance_le}', null, 'la liste de la boutique dit qu''il a relancé');
select isnt(public.gestion_compte_pro(tests.id('A'), tests.id('fiche_client_a')) #>> '{compte,relance_le}', null, 'et sa fiche aussi');
select tests.passe('49 hours');
select tests.connecte('client_a');
select tests.demande('Matricule en cours');
select is(tests.courriels() || ' ' || tests.alertes(), '3 3', 'compléter, deux jours plus tard, la prévient aussi');

-- Répondue : plus rien à relancer ; redemandée : le téléphone aussi.
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_decider_compte_pro(%L, %L, 'refuse', 'Papiers') $$, tests.id('A'), tests.id('fiche_client_a')), 'la boutique refuse');
select is(tests.courriels() || ' ' || tests.alertes(), '3 3', 'son geste ne la prévient pas elle-même');
select tests.passe('5 days');
select tests.connecte('client_a');
select is(tests.relance(), 'refus:deja', 'une demande refusée ne se relance pas');
select is(tests.mien('relancable'), 'false', 'le bouton n''y est pas');
select is(tests.demande(), 'demande', 'il redemande');
select is(tests.courriels() || ' ' || tests.alertes(), '4 4', 'la boutique est prévenue, sur son téléphone aussi');
select tests.connecte('client_ab');
select is(tests.relance(), 'refus:deja', 'un autre client ne relance pas à sa place');
reset role;
select ok(not has_function_privilege('anon', 'public.relancer_compte_pro(uuid)', 'execute'), 'il faut être connecté');

select * from finish();
rollback;
