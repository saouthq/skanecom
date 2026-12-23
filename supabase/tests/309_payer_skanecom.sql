-- =====================================================================
-- 309 · Comment payer sa facture SkanEcom, et l'e-mail à chaque facture
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

-- La clé d'un RIB
select ok(private.rib_valide('10006035183598478831'), 'un RIB juste');
select ok(not private.rib_valide('10006035183598478813'), 'ses deux derniers chiffres inversés : faux');
select ok(not private.rib_valide('1000603518359847883') and not private.rib_valide(''), 'dix-neuf chiffres, ou rien : faux');

-- Régler le compte : le super-administrateur seul
reset role; select tests.connecte('proprio_a');
select throws_ok($$ select public.paiement_skanecom() $$, '42501', null, 'un commerçant ne lit pas la fonction de la plateforme');
select throws_ok(format($$ select public.console_regler_paiement(%L, 'X', null, '10006035183598478831') $$, tests.id('proprio_a')), '42501', null, 'ni ne règle le compte');
reset role; select tests.service();
select throws_ok(format($$ select public.console_regler_paiement(%L, 'Pirate', null, '10006035183598478831') $$, tests.id('proprio_a')), '42501', null, 'la base refuse un acteur qui n''est pas super-administrateur');
select ok(public.paiement_skanecom() is null, 'rien de réglé : rien à montrer');
select throws_like(format($$ select public.console_regler_paiement(%L, 'SkanEcom', null, '10006035183598478832') $$, tests.id('admin_plateforme')), '%la clé%', 'un RIB mal recopié est refusé, en disant quoi');
select throws_like(format($$ select public.console_regler_paiement(%L, 'SkanEcom', null, '1234') $$, tests.id('admin_plateforme')), '%vingt chiffres%', 'trop court : refusé');
select throws_like(format($$ select public.console_regler_paiement(%L, '', null, '10006035183598478831') $$, tests.id('admin_plateforme')), '%titulaire%', 'sans titulaire : refusé');
select throws_like(format($$ select public.console_regler_paiement(%L, 'SkanEcom', 'STB', '') $$, tests.id('admin_plateforme')), '%RIB%', 'un titulaire sans RIB : refusé');
select ok(public.console_regler_paiement(tests.id('admin_plateforme'), '  SkanEcom   SARL ', 'STB', 'RIB : 10 006 0351835984788-31'), 'réglé, recopié avec ses espaces');
select is(public.paiement_skanecom(), '{"titulaire": "SkanEcom SARL", "banque": "STB", "rib": "10006035183598478831"}'::jsonb, 'gardé sans ses espaces');
select ok(not public.console_regler_paiement(tests.id('admin_plateforme'), 'SkanEcom SARL', 'STB', '10006035183598478831'), 'le même : rien ne change');
select is((select count(*)::int from plateforme.journal_audit where action = 'plateforme.paiement'), 1, 'un changement, une ligne au journal');

-- Le commerçant le lit dans son Abonnement
reset role; select tests.connecte('proprio_a');
select is(public.gestion_abonnement(tests.id('A')) -> 'payer' ->> 'rib', '10006035183598478831', 'le commerçant voit où payer');
reset role; update plateforme.boutiques set demonstration = true where id = tests.id('B'); select tests.connecte('proprio_b');
select is(public.gestion_abonnement(tests.id('B')) -> 'payer', 'null'::jsonb, 'une démonstration, non : rien ne lui est facturé');

-- Les factures à écrire
reset role; create temp table jour as select private.jour_tunis() as j; grant select on jour to public; select tests.service();
create temp table c (client uuid); insert into c values ('00000000-0000-4000-8888-000000000001');
select public.console_lier_skanfact(tests.id('admin_plateforme'), tests.id('A'), (select client from c), 'Menuiserie du Lac', null);
select public.console_garder_situation(tests.id('A'), (select client from c), '{}', jsonb_build_array(
  jsonb_build_object('id', 'vieille', 'numero', 'FAC-001', 'datePiece', to_char((select j from jour) - 3, 'YYYY-MM-DD'), 'reste', '49.000', 'netAPayer', '49.000'),
  jsonb_build_object('id', 'neuve', 'numero', 'FAC-002', 'datePiece', to_char((select j from jour), 'YYYY-MM-DD'), 'echeance', to_char((select j from jour) + 15, 'YYYY-MM-DD'), 'devise', 'TND', 'reste', '50.000', 'netAPayer', '50.000'),
  jsonb_build_object('id', 'brouillon', 'numero', null, 'datePiece', to_char((select j from jour), 'YYYY-MM-DD'), 'reste', '50.000')));
create temp table prises as select public.factures_a_annoncer() as x;
select is((select jsonb_array_length(x) from prises), 1, 'une seule à écrire : ni celle d''avant le lien, ni celle qui n''a pas de numéro');
select is((select x -> 0 ->> 'numero' || ' ' || (x -> 0 ->> 'reste') from prises), 'FAC-002 50.000', 'la neuve, avec ce qui reste à payer');
select ok((select jsonb_array_length(x -> 0 -> 'courriels') from prises) >= 1, 'et à qui l''écrire : les propriétaires');
select is(public.factures_a_annoncer(), '[]'::jsonb, 'jamais deux fois la même');
select public.facture_non_annoncee(tests.id('A'), 'neuve');
select is(jsonb_array_length(public.factures_a_annoncer(tests.id('B'))), 0, 'demandées pour une autre boutique : rien');
select is(jsonb_array_length(public.factures_a_annoncer(tests.id('A'))), 1, 'un envoi raté la rend : réessayée');
select throws_ok($$ insert into plateforme.factures_annoncees (boutique_id, piece) values (tests.id('A'), 'neuve') $$, '23505', null, 'la table ne garde qu''une ligne par facture');

-- Retirer
select ok(public.console_regler_paiement(tests.id('admin_plateforme'), '', '', ''), 'tout vide : retiré');
select ok(public.paiement_skanecom() is null, 'et plus rien n''est montré');
reset role; select tests.connecte('proprio_a');
select throws_ok($$ select * from plateforme.factures_annoncees $$, '42501', null, 'la table reste à la plateforme');

select * from finish();
rollback;
