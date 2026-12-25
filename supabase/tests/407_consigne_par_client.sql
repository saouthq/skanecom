-- =====================================================================
-- 407 · Deux boutiques d'un même client SkanFact : la consigne, le PDF et la
--       relance d'une facture valent pour les deux ; une échéance repoussée
--       s'annonce à sa nouvelle date ; une démonstration devenue cliente
--       n'attend pas Google depuis sa vie de démonstration
--       (relecture de console N108, N109, N115 et mourad N066)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

create function tests.facture(p_numero text, p_date date, p_echeance date, p_net text) returns jsonb language sql as $$
  select jsonb_build_object('id', 'id-' || p_numero, 'numero', p_numero, 'datePiece', p_date, 'echeance', p_echeance, 'devise', 'TND', 'netAPayer', p_net, 'reste', p_net, 'ecran', '/v10/?f=' || p_numero) $$;
create function pg_temp.admin() returns uuid language sql as $$ select tests.id('admin_plateforme') $$;
create temporary table j407 as select private.jour_tunis() as auj;
grant select on j407 to authenticated, service_role;

delete from plateforme.facturation_liens;
delete from plateforme.factures_annoncees;
update plateforme.boutiques set statut = 'active', demonstration = false where id in (tests.id('A'), tests.id('B'));
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale, lie_le)
  select tests.id(x), '00000000-0000-4000-9000-0000000000a1', 'Khelil Matériaux', now() - interval '60 days' from unnest('{A,B}'::text[]) x;
create function pg_temp.lire(p_boutique text, p_quand interval) returns void language plpgsql as $$
declare v_auj date := (select auj from j407);
begin
  perform public.console_garder_situation(tests.id(p_boutique), '00000000-0000-4000-9000-0000000000a1',
    jsonb_build_object('soldes', '[{"devise": "TND", "reste": "474.620", "echu": "236.810", "facturesAPayer": 2, "facturesEchues": 1}]'::jsonb,
                       'retard', jsonb_build_object('depuis', v_auj - 23, 'jours', 23, 'numero', 'FAC-1', 'ecran', '/x'), 'dernierReglement', null),
    jsonb_build_array(tests.facture('FAC-1', v_auj - 31, v_auj - 23, '236.810'), tests.facture('FAC-2', v_auj - 1, v_auj + 8, '237.810')));
  update plateforme.facturation_situations set lue_le = now() + p_quand where boutique_id = tests.id(p_boutique);
end $$;
select pg_temp.lire('A', '0'), pg_temp.lire('B', '1 minute');

-- ---------------------------------------------------------------------
-- « Ne pas payer », écrite depuis A
-- ---------------------------------------------------------------------
select tests.service();
select is(public.console_revenus(pg_temp.admin()) #>> '{skanfact,echu}', '236.810', 'avant : 236,810 échu, une seule fois pour les deux boutiques');
select public.console_consigne_facture(pg_temp.admin(), tests.id('A'), 'FAC-1', 'ne_pas_payer', null, 'Émise par erreur');
select is(public.console_facturation(tests.id('B')) #>> '{factures,0,consigne,genre}', 'ne_pas_payer', 'sur la fiche de la deuxième boutique, la même facture porte la consigne');
select ok(public.console_facturation(tests.id('B')) #> '{situation,retard}' = 'null', 'et n''est plus un retard');
select is(public.console_revenus(pg_temp.admin()) #>> '{skanfact,reste}', '237.810', 'Revenus : il reste celle du mois, quelle que soit la boutique lue en dernier');
select is(public.console_revenus(pg_temp.admin()) #>> '{skanfact,echu}', '0.000', 'et plus rien d''échu');
select is(public.console_revenus(pg_temp.admin()) #>> '{skanfact,en_retard}', '0', 'aucun client en retard');
reset role;
select is(private.mois_facture_encaisse(date_trunc('month', (select auj - 31 from j407))::date) ->> 'annulees', '1', 'le mois de cette facture la dit annulée une fois');
select tests.connecte('proprio_b');
select is((select x #>> '{consigne,mot}' from jsonb_array_elements(public.gestion_abonnement(tests.id('B')) #> '{facturation,factures}') x where x ->> 'numero' = 'FAC-1'), 'Émise par erreur', 'le commerçant le lit dans l''Abonnement de ses deux boutiques');
reset role; select tests.service();

-- Changée depuis B : une seule consigne pour cette facture.
select public.console_consigne_facture(pg_temp.admin(), tests.id('B'), 'FAC-1', null);
select is((select count(*) from plateforme.factures_consignes where numero = 'FAC-1'), 1::bigint, 'enlevée depuis l''autre boutique : la même ligne, pas une deuxième');
select ok(not (public.console_facturation(tests.id('A')) #> '{factures,0}' ? 'consigne'), 'et la première la voit de nouveau à payer');

-- ---------------------------------------------------------------------
-- Le PDF, joint depuis A, se prend depuis B, et d'aucune autre
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.ticket_fichiers (chemin, boutique_id, nom, poids) values ('essai/assistance/f-407407407407407407407407407407ab.pdf', tests.id('A'), 'FAC-1.pdf', 1000);
select tests.service();
select public.console_facture_pdf(pg_temp.admin(), tests.id('A'), 'FAC-1', 'essai/assistance/f-407407407407407407407407407407ab.pdf');
select is(public.console_facture_jointe(pg_temp.admin(), tests.id('B'), 'FAC-1') ->> 'nom', 'FAC-1.pdf', 'la console l''ouvre depuis la deuxième boutique');
reset role; select tests.connecte('proprio_b');
select is(public.gestion_facture_skanecom(tests.id('B'), 'FAC-1') ->> 'nom', 'FAC-1.pdf', 'son commerçant aussi');
select throws_ok($$ select public.gestion_facture_skanecom(tests.id('A'), 'FAC-1') $$, '42501', null, 'mais pas au nom de la première, dont il n''est pas');
reset role;
update plateforme.facturation_liens set client = gen_random_uuid() where boutique_id = tests.id('B');
select tests.connecte('proprio_b');
select ok(public.gestion_facture_skanecom(tests.id('B'), 'FAC-1') is null, 'reliée à un autre client, elle n''y a plus droit');
reset role;
update plateforme.facturation_liens set client = '00000000-0000-4000-9000-0000000000a1' where boutique_id = tests.id('B');
select pg_temp.lire('B', '1 minute');

-- ---------------------------------------------------------------------
-- La relance
-- ---------------------------------------------------------------------
select tests.service();
select ok(public.console_noter_relance(pg_temp.admin(), tests.id('A'), 'appel', '{FAC-1}', 236810, 'Karim'), 'relancé depuis la première boutique');
select ok(not public.console_noter_relance(pg_temp.admin(), tests.id('B'), 'appel', '{FAC-1}', 236810, 'Karim'), 'la même, notée aussitôt depuis la seconde, ne compte pas deux fois');
select is(public.console_facturation(tests.id('B')) #>> '{relances,0,a_qui}', 'Karim', 'la fiche de la seconde dit que Karim a été appelé');
select is((select x #>> '{facturation,relance,canal}' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'id' = tests.id('B')::text), 'appel', 'l''accueil aussi');

-- ---------------------------------------------------------------------
-- « Votre facture est prête »
-- ---------------------------------------------------------------------
select public.console_consigne_facture(pg_temp.admin(), tests.id('A'), 'FAC-2', 'repoussee', (select auj + 20 from j407));
create temporary table a407 as select x from jsonb_array_elements(public.factures_a_annoncer(tests.id('A'))) x;
select is((select x ->> 'echeance' from a407 where x ->> 'numero' = 'FAC-2'), (select (auj + 20)::text from j407), 'une échéance repoussée avant l''e-mail : c''est la nouvelle qui s''annonce');
select public.console_consigne_facture(pg_temp.admin(), tests.id('A'), 'FAC-2', 'ne_pas_payer');
select is(public.factures_a_annoncer(tests.id('B')), '[]', 'à ne pas payer : la seconde boutique ne l''annonce pas non plus');
reset role;

-- ---------------------------------------------------------------------
-- Démonstration, puis cliente : Google se compte de son ouverture à elle
-- ---------------------------------------------------------------------
insert into plateforme.boutiques (id, slug, nom, statut, demonstration, created_at) values (tests.nouvel_id('dz'), 'demo-407', 'Dar Zina', 'active', true, now() - interval '70 days');
insert into plateforme.journal_audit (boutique_id, action, cible, at) values (tests.id('dz'), 'boutique.statut', 'active', now() - interval '60 days');
create function pg_temp.depuis() returns timestamptz language sql as $$ select (x #>> '{google,depuis}')::timestamptz from jsonb_array_elements(public.console_sante(tests.id('admin_plateforme'))) x where x ->> 'id' = tests.id('dz')::text $$;
select tests.service();
select public.console_devient_cliente(pg_temp.admin(), tests.id('dz'));
reset role;
select ok((select ouverte_le is null from plateforme.boutiques where id = tests.id('dz')), 'devenue cliente : pas encore ouverte');
update plateforme.boutiques set statut = 'active' where id = tests.id('dz');
insert into plateforme.journal_audit (boutique_id, action, cible) values (tests.id('dz'), 'boutique.statut', 'active');
select is(pg_temp.depuis(), now(), 'ouverte aujourd''hui : son compte part d''aujourd''hui, pas de ses soixante jours de démonstration');

select ok(not has_function_privilege('authenticated', 'private.boutiques_du_client(uuid)', 'execute'), 'les fonctions privées le restent');
select ok(not has_function_privilege('service_role', 'private.consigne_ou(uuid,text)', 'execute'), 'toutes les deux');

select * from finish();
rollback;
