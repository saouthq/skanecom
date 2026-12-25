-- =====================================================================
-- 467 · Revenus, mois par mois ; ce qui est mis de côté ; « il dit avoir payé »
--       (console N093, N122, N123)
-- =====================================================================
begin;
\ir outils.psql

select plan(43);

create function tests.facture(p_numero text, p_date date, p_echeance date, p_net text, p_reste text default null) returns jsonb language sql as $$
  select jsonb_build_object('id', 'id-' || p_numero, 'numero', p_numero, 'datePiece', p_date, 'echeance', p_echeance, 'devise', 'TND', 'netAPayer', p_net, 'reste', coalesce(p_reste, p_net), 'ecran', '/v10/?f=' || p_numero) $$;
create function pg_temp.admin() returns uuid language sql as $$ select tests.id('admin_plateforme') $$;
-- m0 : le premier de ce mois ; m1 : celui d'avant ; m2 : deux mois avant.
create temporary table j467 as select private.jour_tunis() as auj, date_trunc('month', private.jour_tunis())::date as m0,
  (date_trunc('month', private.jour_tunis()) - interval '1 month')::date as m1, (date_trunc('month', private.jour_tunis()) - interval '2 months')::date as m2;
grant select on j467 to authenticated, service_role;

delete from plateforme.facturation_liens;
delete from plateforme.facturation_pieces;
delete from plateforme.facturation_reglements;
update plateforme.boutiques set statut = 'active', demonstration = false where id in (tests.id('A'), tests.id('B'));
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale, lie_le)
  select tests.id(x), '00000000-0000-4000-9000-0000000000a1', 'Khelil Matériaux', now() - interval '90 days' from unnest('{A,B}'::text[]) x;

create function pg_temp.lire(p_boutique text, p_quand interval, p_reglement jsonb, variadic p_factures jsonb[]) returns void language plpgsql as $$
begin
  perform public.console_garder_situation(tests.id(p_boutique), '00000000-0000-4000-9000-0000000000a1',
    jsonb_build_object('soldes', jsonb_build_array(jsonb_build_object('devise', 'TND', 'reste', (select sum((f ->> 'reste')::numeric)::text from unnest(p_factures) f),
                         'echu', '0.000', 'facturesAPayer', cardinality(p_factures), 'facturesEchues', 0)), 'retard', null, 'dernierReglement', p_reglement), to_jsonb(p_factures));
  update plateforme.facturation_situations set lue_le = now() + p_quand where boutique_id = tests.id(p_boutique);
end $$;

-- ---------------------------------------------------------------------
-- Trois mois : F-1 (deux mois avant, 300 réglés depuis ce mois-ci en entier), F-2 (le mois d'avant, 119 dont 19 réglés), F-3 (ce mois).
-- ---------------------------------------------------------------------
select pg_temp.lire('A', '0', null, tests.facture('F-1', (select m2 from j467), (select m2 + 10 from j467), '300.000'), tests.facture('F-9', (select m2 from j467), (select m2 + 10 from j467), '50.000'));
select pg_temp.lire('B', '0', null, tests.facture('F-1', (select m2 from j467), (select m2 + 10 from j467), '300.000'), tests.facture('F-2', (select m1 from j467), (select m1 + 10 from j467), '119.000'));
select pg_temp.lire('A', '1 minute', jsonb_build_object('date', (select m1 + 4 from j467), 'montant', '19.000', 'devise', 'TND', 'facture', 'F-2'),
  tests.facture('F-1', (select m2 from j467), (select m2 + 10 from j467), '300.000'), tests.facture('F-2', (select m1 from j467), (select m1 + 10 from j467), '119.000', '100.000'));
select pg_temp.lire('A', '2 minutes', jsonb_build_object('date', (select m0 from j467), 'montant', '300.000', 'devise', 'TND', 'facture', 'F-1'),
  tests.facture('F-2', (select m1 from j467), (select m1 + 10 from j467), '119.000', '100.000'), tests.facture('F-3', (select m0 from j467), (select auj + 8 from j467), '237.810'));

select tests.service();
create temporary table r467 as select public.console_revenus_mois(pg_temp.admin()) as r;
grant all on r467 to service_role;
select is((select r ->> 'depuis' from r467), (select m2::text from j467), 'le premier mois est celui de la première facture que SkanFact a montrée');
select is((select jsonb_array_length(r -> 'mois') from r467), 3, 'trois mois, et pas un de plus');
select is((select r #>> '{mois,0,mois}' from r467), (select m0::text from j467), 'celui-ci en tête');
select is((select r #>> '{mois,2,facture}' from r467), '350000', 'deux mois avant : 350,000 facturés, une fois pour les deux boutiques du client');
select is((select r #>> '{mois,2,encaisse}' from r467), '0', 'rien d''encaissé');
select is((select r #>> '{mois,2,du}' from r467), '300000', '300,000 encore dus ce soir-là : réglés seulement ce mois-ci');
select is((select r #>> '{mois,2,inconnues}' from r467), '1', 'et une facture sortie de la liste sans règlement vu : dite, pas devinée');
select is((select r #>> '{mois,1,facture}' from r467), '119000', 'le mois d''avant : 119,000 facturés');
select is((select r #>> '{mois,1,encaisse}' from r467), '19000', '19,000 encaissés');
select is((select r #>> '{mois,1,du}' from r467), '400000', 'restaient dus 300,000 et 100,000');
select is((select r #>> '{mois,0,encaisse}' from r467), '300000', 'ce mois : les 300,000');
select is((select r #>> '{mois,0,du}' from r467), '337810', 'et il reste dû 100,000 et 237,810');
select is((select r #>> '{mois,0,dues}' from r467), '2', 'sur deux factures');
select is((select r -> 'detail' from r467), 'null'::jsonb, 'sans mois demandé, pas de détail');

create temporary table d467 as select public.console_revenus_mois(pg_temp.admin(), (select m1 + 12 from j467)) -> 'detail' as d;
grant all on d467 to service_role;
select is((select d ->> 'mois' from d467), (select m1::text from j467), 'n''importe quel jour donne son mois');
select is((select d #>> '{pieces,0,numero}' from d467) || ' ' || (select d #>> '{pieces,0,net}' from d467) || ' ' || (select d #>> '{pieces,0,reste}' from d467), 'F-2 119000 100000', 'sa facture, son montant, ce qu''il en reste aujourd''hui');
select is((select jsonb_array_length(d -> 'reglements') from d467), 1, 'son règlement');
select is((select d #>> '{reglements,0,facture}' from d467), 'F-2', 'et la facture qu''il paie');
select is((select jsonb_agg(x ->> 'numero' order by x ->> 'numero') from d467, jsonb_array_elements(d -> 'dues') x where x ->> 'du' is not null), '["F-1", "F-2"]'::jsonb, 'ce qui restait dû ce soir-là, facture par facture');
select ok(has_function_privilege('service_role', 'public.console_revenus_mois(uuid,date)', 'execute') and not has_function_privilege('authenticated', 'public.console_revenus_mois(uuid,date)', 'execute'), 'à la console seulement');
select throws_ok(format('select public.console_revenus_mois(%L)', tests.id('proprio_a')), '42501', null, 'un commerçant n''y lit rien');

-- ---------------------------------------------------------------------
-- « Ne pas la payer » : mise de côté, jusqu'à l'avoir
-- ---------------------------------------------------------------------
select is(public.console_revenus(pg_temp.admin()) #> '{a_part,mis_de_cote}', '[]'::jsonb, 'rien de côté pour l''instant');
select public.console_consigne_facture(pg_temp.admin(), tests.id('A'), 'F-2', 'ne_pas_payer', null, 'En double');
select is(jsonb_array_length(public.console_revenus(pg_temp.admin()) #> '{a_part,mis_de_cote}'), 1, 'mise de côté : une ligne, une seule pour les deux boutiques');
select is(public.console_revenus(pg_temp.admin()) #>> '{a_part,mis_de_cote,0,numero}' || ' ' || (public.console_revenus(pg_temp.admin()) #>> '{a_part,mis_de_cote,0,reste}') || ' ' || (public.console_revenus(pg_temp.admin()) #>> '{a_part,mis_de_cote,0,mot}'), 'F-2 100.000 En double', 'sa facture, ce qu''elle réclame encore, et le mot dit au client');
select is(public.console_revenus_mois(pg_temp.admin()) #>> '{mois,0,du}', '237810', 'elle ne compte plus dans le dû');
reset role;
select pg_temp.lire('A', '3 minutes', null, tests.facture('F-3', (select m0 from j467), (select auj + 8 from j467), '237.810'));
select tests.service();
select is(public.console_revenus(pg_temp.admin()) #> '{a_part,mis_de_cote}', '[]'::jsonb, 'l''avoir fait, SkanFact ne la réclame plus : la ligne part d''elle-même');

-- ---------------------------------------------------------------------
-- « Il dit avoir payé »
-- ---------------------------------------------------------------------
reset role;
select pg_temp.lire('A', '4 minutes', null, tests.facture('F-3', (select auj - 40 from j467), (select auj - 30 from j467), '237.810'));
select pg_temp.lire('B', '4 minutes', null, tests.facture('F-3', (select auj - 40 from j467), (select auj - 30 from j467), '237.810'));
create function pg_temp.pilote(p_boutique text) returns jsonb language sql as $$ select x -> 'facturation' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'id' = tests.id(p_boutique)::text $$;
select tests.service();
select is(pg_temp.pilote('A') ->> 'numero', 'F-3', 'avant : une facture à réclamer');
select throws_ok(format('select public.console_facture_dite_payee(%L, %L, %L, %L, %L)', pg_temp.admin(), tests.id('A'), 'F-3', (select auj + 1 from j467), 'virement'), '23514', null, 'pas demain');
select throws_ok(format('select public.console_facture_dite_payee(%L, %L, %L, %L, %L)', pg_temp.admin(), tests.id('A'), 'F-3', (select auj from j467), 'troc'), '23514', null, 'un moyen connu');
select throws_ok(format('select public.console_facture_dite_payee(%L, %L, %L, %L, %L)', pg_temp.admin(), tests.id('A'), 'F-77', (select auj from j467), 'virement'), 'P0002', null, 'une facture que SkanFact réclame');
select throws_ok(format('select public.console_facture_dite_payee(%L, %L, %L, %L, %L)', tests.id('proprio_a'), tests.id('A'), 'F-3', (select auj from j467), 'virement'), '42501', null, 'la console seulement');
select ok(public.console_facture_dite_payee(pg_temp.admin(), tests.id('A'), 'F-3', (select auj - 2 from j467), 'virement', ' VIR 8841 '), 'noté : virement d''avant-hier');
select ok(not public.console_facture_dite_payee(pg_temp.admin(), tests.id('A'), 'F-3', (select auj - 2 from j467), 'virement', 'VIR 8841'), 'deux clics, une seule note');
select is(public.console_facturation(tests.id('B')) #>> '{factures,0,dite_payee,reference}', 'VIR 8841', 'l''autre boutique du même client le lit aussi');
select ok(public.console_facturation(tests.id('A')) #> '{situation,retard}' = 'null', 'plus de retard à relancer');
select is(public.console_revenus(pg_temp.admin()) #>> '{skanfact,reste}' || ' ' || (public.console_revenus(pg_temp.admin()) #>> '{skanfact,echu}'), '237.810 237.810', 'mais elle reste due, et échue, au millime');
select is(public.console_revenus(pg_temp.admin()) #>> '{a_part,dites_payees,0,numero}', 'F-3', 'et Revenus la nomme');
select ok(pg_temp.pilote('A') ->> 'echeance' is null and pg_temp.pilote('A') #>> '{dite_payee,numero}' = 'F-3', '« À surveiller » : rien à relancer, un relevé à vérifier');
reset role; select tests.connecte('proprio_a');
select is(public.gestion_abonnement(tests.id('A')) #> '{facturation,factures,0,dite_payee}', jsonb_build_object('le', (select auj - 2 from j467), 'moyen', 'virement', 'reference', 'VIR 8841'), 'le commerçant lit que c''est noté, sans le nom de qui l''a noté');
reset role; select tests.service();
select ok(public.console_facture_dite_payee(pg_temp.admin(), tests.id('B'), 'F-3'), 'finalement non, dit depuis l''autre boutique');
select is(pg_temp.pilote('A') ->> 'numero', 'F-3', 'la relance reprend');
reset role;
select is((select count(*) from plateforme.journal_audit where action = 'facturation.dite_payee'), 2::bigint, 'le journal garde les deux gestes');
select ok(exists (select 1 from private.effacement_garde() where tableau = 'plateforme.factures_dites_payees'), 'une boutique effacée : on sait encore ce qu''elle disait avoir payé');

select * from finish();
rollback;
