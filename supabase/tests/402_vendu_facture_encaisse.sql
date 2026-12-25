-- =====================================================================
-- 402 · Vendu, facturé, encaissé ; ne pas payer, relancer ; première facture
--       passée ; l'avis du bon client (console N107, N108, N112, N118, Mourad N066)
-- =====================================================================
begin;
\ir outils.psql

select plan(50);

create function tests.facture(p_numero text, p_date date, p_echeance date, p_net text, p_reste text default null) returns jsonb language sql as $$
  select jsonb_build_object('id', 'id-' || p_numero, 'numero', p_numero, 'datePiece', p_date, 'echeance', p_echeance, 'devise', 'TND', 'netAPayer', p_net, 'reste', coalesce(p_reste, p_net), 'ecran', '/v10/?f=' || p_numero) $$;
create temporary table j402 as select private.jour_tunis() as auj, date_trunc('month', private.jour_tunis())::date as mois;
grant select on j402 to authenticated, service_role;

delete from plateforme.facturation_liens;
update plateforme.boutiques set statut = 'active', demonstration = false where id in (tests.id('A'), tests.id('B'));
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale, contrat, prochaine_le, periode)
  values (tests.id('A'), '00000000-0000-4000-9000-0000000000a1', 'Khelil Matériaux', gen_random_uuid(), (select auj + 20 from j402), 'mois');
select tests.service();

-- Première lecture : la vieille facture et celle du mois.
select ok(public.console_garder_situation(tests.id('A'), '00000000-0000-4000-9000-0000000000a1',
  '{"soldes": [{"devise": "TND", "reste": "474.620", "echu": "236.810", "facturesAPayer": 2, "facturesEchues": 1}], "retard": {"depuis": "2020-01-01", "jours": 23, "numero": "FAC-2026-005", "ecran": "/x"}, "dernierReglement": null}',
  jsonb_build_array(tests.facture('FAC-2026-005', (select mois - 31 from j402), (select auj - 23 from j402), '236.810'), tests.facture('FAC-2027-006', (select mois from j402), (select auj + 8 from j402), '237.810'))), 'la première lecture se garde');
create function pg_temp.mois() returns jsonb language sql as $$ select public.console_revenus(tests.id('admin_plateforme')) -> 'mois' $$;
select is(pg_temp.mois() ->> 'facture', '237810', 'facturé ce mois : la facture de ce mois seulement, au millime, timbre compris');
select is(pg_temp.mois() ->> 'factures', '1', 'une facture');
select is(pg_temp.mois() ->> 'encaisse', '0', 'rien d''encaissé');

-- Il paie celle du mois : elle quitte la liste de SkanFact, le règlement paraît.
select public.console_garder_situation(tests.id('A'), '00000000-0000-4000-9000-0000000000a1',
  jsonb_build_object('soldes', '[{"devise": "TND", "reste": "236.810", "echu": "236.810", "facturesAPayer": 1, "facturesEchues": 1}]'::jsonb, 'retard', jsonb_build_object('depuis', (select auj - 23 from j402), 'numero', 'FAC-2026-005', 'ecran', '/x'),
                     'dernierReglement', jsonb_build_object('date', (select mois from j402), 'montant', '237.810', 'devise', 'TND', 'facture', 'FAC-2027-006')),
  jsonb_build_array(tests.facture('FAC-2026-005', (select mois - 31 from j402), (select auj - 23 from j402), '236.810')));
select is(pg_temp.mois() ->> 'facture', '237810', 'payée, elle reste facturée');
select is(pg_temp.mois() ->> 'encaisse', '237810', 'et l''argent est encaissé');
-- La même lecture, deux fois : rien ne se compte deux fois.
select public.console_garder_situation(tests.id('A'), '00000000-0000-4000-9000-0000000000a1', (select situation from plateforme.facturation_situations where boutique_id = tests.id('A')),
  (select factures from plateforme.facturation_situations where boutique_id = tests.id('A')));
select is(pg_temp.mois() ->> 'encaisse', '237810', 'relue, elle ne compte pas deux fois');
select is(pg_temp.mois() ->> 'reglements', '1', 'un seul règlement');
reset role;
-- Une deuxième boutique du même client : ses factures sont les mêmes.
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale) values (tests.id('B'), '00000000-0000-4000-9000-0000000000a1', 'Khelil Matériaux');
select tests.service();
select public.console_garder_situation(tests.id('B'), '00000000-0000-4000-9000-0000000000a1', (select situation from plateforme.facturation_situations where boutique_id = tests.id('A')),
  (select factures from plateforme.facturation_situations where boutique_id = tests.id('A')));
select is(pg_temp.mois() ->> 'encaisse', '237810', 'deux boutiques d''un même client : un seul règlement');
select is(public.console_revenus(tests.id('admin_plateforme')) #>> '{skanfact,reste}', '236.810', 'et un seul reste à encaisser');
select is(public.console_revenus(tests.id('admin_plateforme')) #>> '{skanfact,en_retard}', '1', 'un seul client en retard');
reset role;
-- Reliée à un autre client : les factures du premier ne sont plus les siennes.
update plateforme.facturation_liens set client = gen_random_uuid() where boutique_id = tests.id('B');
delete from plateforme.facturation_situations where boutique_id = tests.id('B');
select is(private.mois_facture_encaisse((select mois from j402)) ->> 'facture', '237810', 'une boutique reliée ailleurs n''emporte pas les factures du premier client');

-- Le détail par boutique : qui part, qui a son contrat.
create function pg_temp.b(p text) returns jsonb language sql security definer as $$ select x from jsonb_array_elements(public.console_revenus(tests.id('admin_plateforme')) -> 'boutiques') x where x ->> 'slug' = p $$;
select is(pg_temp.b('essai-a') #>> '{skanfact,suspendu}', 'false', 'son contrat court');
update plateforme.facturation_liens set prochaine_le = null where boutique_id = tests.id('A');
select is(pg_temp.b('essai-a') #>> '{skanfact,suspendu}', 'true', 'sans prochaine facture, il est suspendu');
insert into plateforme.fermetures_prevues (boutique_id, le) values (tests.id('A'), (select auj + 20 from j402));
select is(pg_temp.b('essai-a') ->> 'ferme_le', (select (auj + 20)::text from j402), 'une boutique qui ferme se dit');
delete from plateforme.fermetures_prevues;

-- « Ne la payez pas ».
select throws_ok(format($$ select public.console_consigne_facture(%L, %L, 'FAC-9', 'ne_pas_payer') $$, tests.id('admin_plateforme'), tests.id('A')), 'P0002', null, 'une facture inconnue est refusée');
select throws_ok(format($$ select public.console_consigne_facture(%L, %L, 'FAC-2026-005', 'jeter') $$, tests.id('admin_plateforme'), tests.id('A')), '23514', null, 'une consigne inconnue aussi');
select throws_ok(format($$ select public.console_consigne_facture(%L, %L, 'FAC-2026-005', 'repoussee', private.jour_tunis() - 1) $$, tests.id('admin_plateforme'), tests.id('A')), '23514', null, 'une échéance passée aussi');
select throws_ok(format($$ select public.console_consigne_facture(%L, %L, 'FAC-2026-005', 'ne_pas_payer') $$, tests.id('proprio_a'), tests.id('A')), '42501', null, 'le commerçant ne se dispense pas de payer');
select is(private.situation_du_jour(s.situation, private.factures_suivies(s.boutique_id, s.factures)) #>> '{retard,jours}', '23', 'avant : en retard de 23 jours') from plateforme.facturation_situations s where s.boutique_id = tests.id('A');
select public.console_consigne_facture(tests.id('admin_plateforme'), tests.id('A'), 'FAC-2026-005', 'ne_pas_payer', null, 'C''est notre retard : nous la refaisons.');
select tests.connecte('proprio_a');
create temporary table a402 as select public.gestion_abonnement(tests.id('A')) -> 'facturation' as f;
select ok((select jsonb_typeof(f -> 'retard') = 'null' from a402), 'chez le commerçant : plus de retard');
select is((select f -> 'soldes' from a402), '[]'::jsonb, 'plus rien à payer');
select is((select f #>> '{factures,0,consigne,genre}' from a402), 'ne_pas_payer', 'la facture porte la consigne');
select is((select f #>> '{factures,0,consigne,mot}' from a402), 'C''est notre retard : nous la refaisons.', 'et le mot de SkanEcom');
reset role;
select tests.service();
select is(public.console_revenus(tests.id('admin_plateforme')) #>> '{skanfact,en_retard}', '0', 'la console ne la compte plus en retard');
select is((select x #>> '{facturation,echeance}' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'slug' = 'essai-a'), null, 'elle ne remonte plus « À surveiller »');
select is(public.console_facturation(tests.id('A')) #>> '{factures,0,consigne,genre}', 'ne_pas_payer', 'la fiche montre ce qu''on lui a dit');

-- Repoussée : la nouvelle date compte.
select public.console_consigne_facture(tests.id('admin_plateforme'), tests.id('A'), 'FAC-2026-005', 'repoussee', (select auj + 5 from j402));
select is(public.console_facturation(tests.id('A')) #>> '{situation,soldes,0,echu}', '0.000', 'repoussée : rien d''échu');
select is(public.console_facturation(tests.id('A')) #>> '{situation,soldes,0,reste}', '236.810', 'mais toujours à payer');
select is(public.console_facturation(tests.id('A')) #>> '{factures,0,echeance}', (select (auj + 5)::text from j402), 'à sa nouvelle échéance');
-- Enlevée : comme avant.
select public.console_consigne_facture(tests.id('admin_plateforme'), tests.id('A'), 'FAC-2026-005', '');
select is(public.console_facturation(tests.id('A')) #>> '{situation,retard,jours}', '23', 'la consigne enlevée, le retard revient');

-- Son PDF.
select public.ticket_noter_fichier('essai-a', 'essai-a/assistance/f-0123456789abcdef0123456789abcdef.pdf', 'FAC-2026-005.pdf', 1200);
select public.ticket_noter_fichier('essai-a', 'essai-a/assistance/f-0123456789abcdef0123456789abcdef.csv', 'x.csv', 1200);
select throws_ok(format($$ select public.console_facture_pdf(%L, %L, 'FAC-2026-005', 'essai-a/assistance/f-0123456789abcdef0123456789abcdef.csv') $$, tests.id('admin_plateforme'), tests.id('A')), '23514', 'Joignez la facture en PDF', 'un tableur n''est pas une facture');
select public.console_facture_pdf(tests.id('admin_plateforme'), tests.id('A'), 'FAC-2026-005', 'essai-a/assistance/f-0123456789abcdef0123456789abcdef.pdf');
reset role;
select tests.connecte('proprio_a');
select is(public.gestion_facture_skanecom(tests.id('A'), 'FAC-2026-005') ->> 'nom', 'FAC-2026-005.pdf', 'le commerçant télécharge sa facture');
select is(public.gestion_abonnement(tests.id('A')) #>> '{facturation,factures,0,pdf}', 'FAC-2026-005.pdf', 'son écran le propose');
select throws_ok(format($$ select public.gestion_facture_skanecom(%L, 'FAC-2026-005') $$, tests.id('B')), '42501', null, 'jamais celle d''une autre boutique');
reset role;

-- Relancer.
select tests.service();
select throws_ok(format($$ select public.console_noter_relance(%L, %L, 'pigeon', array['FAC-2026-005'], 236810) $$, tests.id('admin_plateforme'), tests.id('A')), '23514', null, 'un canal inconnu est refusé');
select is(public.console_noter_relance(tests.id('admin_plateforme'), tests.id('A'), 'whatsapp', array['FAC-2026-005'], 236810, '+21620000000'), true, 'une relance se note');
select is(public.console_noter_relance(tests.id('admin_plateforme'), tests.id('A'), 'whatsapp', array['FAC-2026-005'], 236810, '+21620000000'), false, 'un double clic n''en fait qu''une');
select is(public.console_facturation(tests.id('A')) #>> '{relances,0,canal}', 'whatsapp', 'la fiche dit la dernière relance');
select is((select x #>> '{facturation,relance,canal}' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'slug' = 'essai-a'), 'whatsapp', 'l''accueil aussi');
select is((select x #>> '{facturation,joignable}' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'slug' = 'essai-a'), 'true', 'son propriétaire a une adresse');
reset role;
update plateforme.membres set actif = false where boutique_id = tests.id('A') and role = 'proprietaire';
select is((select x #>> '{facturation,joignable}' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'slug' = 'essai-a'), 'false', 'sans propriétaire ni contact : personne à relancer, et c''est dit');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'facturation.relance'), 1, 'une ligne au journal');

-- La première facture convenue, passée sans rien.
update plateforme.facturation_liens set contrat = null where boutique_id = tests.id('A');
update plateforme.boutiques set premiere_facture_le = (select auj - 7 from j402) where id = tests.id('B');
select is(private.offre_de(tests.id('B')) ->> 'premiere_passee', (select (auj - 7)::text from j402), 'la date passée se dit');
select is((select x ->> 'premiere_passee' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'slug' = 'essai-b'), (select (auj - 7)::text from j402), 'à la console aussi');
update plateforme.boutiques set premiere_facture_le = (select auj + 3 from j402) where id = tests.id('B');
select is(private.offre_de(tests.id('B')) ->> 'premiere_passee', null, 'une date à venir : rien');

-- L'avis du client de la boutique, pas celui d'une autre.
select tests.service();
select public.console_avis_skanfact('avis-402-autre', 'facture.emise', gen_random_uuid());
select is(public.console_facturation(tests.id('A')) -> 'dernier_avis', 'null'::jsonb, 'l''avis d''un autre client n''est pas le sien');
select is(public.console_facturation(tests.id('A')) -> 'avis_recus', 'true'::jsonb, 'mais il prouve que l''abonnement est branché : l''écran ne le redemande pas');
select public.console_avis_skanfact('avis-402', 'reglement.recu', '00000000-0000-4000-9000-0000000000a1');
select is(public.console_facturation(tests.id('A')) #>> '{dernier_avis,evenement}', 'reglement.recu', 'le sien, si');
reset role;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'
            and p.proname in ('factures_suivies', 'livre_des_factures', 'mois_facture_encaisse', 'premiere_facture_passee', 'dinars_en_millimes') and has_function_privilege('service_role', p.oid, 'execute')), 0, 'les calculs ne s''appellent pas de l''extérieur');

select * from finish();
rollback;
