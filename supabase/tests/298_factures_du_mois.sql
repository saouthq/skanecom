-- =====================================================================
-- 298 · Ce que paie une boutique : un prix hors taxe ou tout compris, la date
--       convenue, et les échéances que l'exploitant relit (N050, N059, N060)
-- =====================================================================
begin;
\ir outils.psql

select plan(27);

select tests.cree_utilisateur('support_plateforme');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support_plateforme'), 'support');
insert into plateforme.formules (code, nom, prix_mensuel_millimes, position) values ('essai298', 'Essai', 49000, 990);
update plateforme.boutiques set formule = 'essai298' where id in (tests.id('A'), tests.id('B'), tests.id('C'));
create function tests.droits() returns text[] language sql stable security definer as $$ select array_agg(d.code) from plateforme.droits d where private.droit(tests.id('A'), d.code) $$;
grant execute on function tests.droits() to service_role;
create function tests.jour(n integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date + n $$;
grant execute on function tests.jour(integer) to service_role;

create function tests.echeance(p text) returns jsonb language sql stable as $$ select e from jsonb_array_elements(public.console_echeances(tests.id('admin_plateforme'))) e where e ->> 'id' = tests.id(p)::text $$;
grant execute on function tests.echeance(text) to service_role;

-- 1. Le calcul : jamais plus que le prix convenu, un millime de moins au pire.
select is(private.abonnement_ttc(49000), 58310, '49,000 hors taxe font 58,310');
select is(private.abonnement_ht(49000), 41176, '49,000 tout compris : 41,176 hors taxe');
select ok((select bool_and(t - private.abonnement_ttc(private.abonnement_ht(t)) in (0, 1)) from generate_series(0, 250000, 13) t), 'l''arrondi vaut toujours zéro ou un millime');

-- 2. L'offre, dite partout.
select is(private.offre_de(tests.id('A')) - 'periode', '{"formule": "Essai", "prix": 49000, "ttc": 58310, "ttc_fixe": false, "prochaine_le": null, "convenue": false, "premiere_passee": null}'::jsonb, 'le prix de la formule, et son tout compris');
select tests.service();
select throws_ok(format($$ select public.console_personnaliser_formule(%L, %L, tests.droits(), 49000, true) $$, tests.id('support_plateforme'), tests.id('A')), '42501', null, 'le support ne fixe pas un prix');
select throws_ok(format($$ select public.console_personnaliser_formule(%L, %L, tests.droits(), 49000, true, tests.jour(-1)) $$, tests.id('admin_plateforme'), tests.id('A')), '22023', null, 'une première facture ne se convient pas pour hier');
create temp table r as select public.console_personnaliser_formule(tests.id('admin_plateforme'), tests.id('A'), tests.droits(), 49000, true, tests.jour(9)) as x;
select is((select x -> 'prix_change' from r), 'true'::jsonb, 'un prix tout compris est fixé');
select is((select x -> 'date_change' from r), 'true'::jsonb, 'et la date convenue');
reset role;
select is((select prix_mensuel_millimes || ' ' || prix_ttc_millimes from plateforme.boutiques where id = tests.id('A')), '41176 49000', 'le hors taxe en est tiré, le tout compris gardé');
select is((private.offre_de(tests.id('A')) ->> 'ttc')::int, 49000, 'l''offre dit 49,000 tout compris');
select is(private.offre_de(tests.id('A')) ->> 'prochaine_le', tests.jour(9)::text, 'et la date convenue, faute de contrat');
select is(private.offre_de(tests.id('A')) -> 'convenue', 'true'::jsonb, 'en disant qu''elle est seulement convenue');
select is((select apres ->> 'ttc' from plateforme.journal_audit where action = 'boutique.droits' and boutique_id = tests.id('A') order by id desc limit 1), '49000', 'le journal garde les deux montants');
select tests.connecte('proprio_a');
select is(public.gestion_abonnement(tests.id('A')) -> 'offre' ->> 'ttc', '49000', 'le commerçant lit le même');
select is(public.gestion_conditions(tests.id('A')) -> 'offre' ->> 'prochaine_le', tests.jour(9)::text, 'ses conditions aussi, avec la date');
reset role;

-- 3. Un contrat suivi : sa date vaut, plus celle qu'on avait convenue.
select tests.service();
select lives_ok(format($$ select public.console_lier_skanfact(%L, %L, '00000000-0000-4000-8888-0000000000aa', 'Le client', '1234567A') $$, tests.id('admin_plateforme'), tests.id('A')), 'reliée');
select lives_ok(format($$ select public.console_garder_contrat(%L, %L, '00000000-0000-4000-8888-0000000000cc', 'Abonnement') $$, tests.id('admin_plateforme'), tests.id('A')), 'son contrat suivi');
select public.console_noter_echeance(tests.id('A'), '00000000-0000-4000-8888-0000000000cc', tests.jour(20), 'mois');
reset role;
select is(private.offre_de(tests.id('A')) ->> 'prochaine_le', tests.jour(20)::text, 'la date du contrat remplace celle qu''on avait convenue');

-- 4. Les autres boutiques reliées au même client : la console peut prévenir.
select tests.service();
select is(public.console_facturation(tests.id('B')) -> 'autres' @> jsonb_build_array(jsonb_build_object('client', '00000000-0000-4000-8888-0000000000aa', 'nom', 'Essai A')), true, 'le client de A se voit depuis B');
select is(public.console_facturation(tests.id('A')) -> 'autres' @> '[{"nom": "Essai A"}]', false, 'jamais la boutique elle-même');

-- 5. Les échéances : les clientes, et une fermée dont le contrat court.
select throws_ok(format($$ select public.console_echeances(%L) $$, tests.id('proprio_a')), '42501', null, 'un commerçant ne lit pas les échéances des autres');
select is(tests.echeance('A') ->> 'contrat', '00000000-0000-4000-8888-0000000000cc', 'A et son contrat');
select is(tests.echeance('B') -> 'contrat', 'null'::jsonb, 'B n''en a pas : cela se voit');
select is(tests.echeance('C') ->> 'statut', 'suspendue', 'une suspendue y est, avec son statut');
reset role; update plateforme.boutiques set statut = 'fermee' where id in (tests.id('A'), tests.id('B')); update plateforme.boutiques set demonstration = true where id = tests.id('C');
select tests.service();
select isnt(tests.echeance('A'), null, 'fermée, mais son contrat court : elle y reste');
select is(tests.echeance('B'), null, 'fermée sans contrat : elle n''y est plus');
select is(tests.echeance('C'), null, 'une démonstration n''est jamais facturée');

select * from finish();
rollback;
