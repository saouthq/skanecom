-- =====================================================================
-- 262 · Le prix dit avant l'accord : la formule, son prix et la prochaine
--       facture à côté du contrat ; l'accord les garde ; l'Abonnement dit
--       ce qu'ajoutent les autres formules (…_offre_dite)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

delete from plateforme.facturation_liens;
update plateforme.formules set prix_mensuel_millimes = 49000 where code = 'essentiel';
update plateforme.formules set prix_mensuel_millimes = 99000 where code = 'pro';
update plateforme.formules set prix_mensuel_millimes = null where code = 'complete';
update plateforme.boutiques set formule = 'essentiel', prix_mensuel_millimes = null where id = tests.id('A');
insert into plateforme.conditions_service (version, titre, texte, publie_le)
  select 1, 'Conditions', repeat('Chaque engagement est écrit ici en clair. ', 10), now()
  where not exists (select 1 from plateforme.conditions_service);
update plateforme.conditions_service set publie_le = now(), texte = repeat('Chaque engagement est écrit ici en clair. ', 10) where publie_le is null;
select private.conditions_en_vigueur() as version \gset

-- 1. L'échéance vient du contrat que la console suit.
select tests.service();
select public.console_lier_skanfact(tests.id('admin_plateforme'), tests.id('A'), '00000000-0000-4000-8888-000000000001', 'Essai A SARL', null);
select public.console_garder_contrat(tests.id('admin_plateforme'), tests.id('A'), '00000000-0000-4000-8888-0000000000c1', 'Abonnement');
select is(public.console_offre(tests.id('admin_plateforme'), tests.id('A')) -> 'prochaine_le', 'null'::jsonb, 'contrat suivi, pas encore lu : aucune date inventée');
select public.console_noter_echeance(tests.id('A'), '00000000-0000-4000-8888-0000000000c1', '2027-01-01', 'mois');
select is(public.console_offre(tests.id('admin_plateforme'), tests.id('A')), '{"formule": "Essentiel", "prix": 49000, "ttc": 58310, "ttc_fixe": false, "prochaine_le": "2027-01-01", "convenue": false, "premiere_passee": null, "periode": "mois"}'::jsonb, 'l''offre : formule, prix, prochaine facture');
select public.console_noter_echeance(tests.id('A'), gen_random_uuid(), '2030-01-01', 'mois');
select is(public.console_offre(tests.id('admin_plateforme'), tests.id('A')) ->> 'prochaine_le', '2027-01-01', 'l''échéance d''un autre contrat ne compte pas');
select throws_ok(format($$ select public.console_noter_echeance(%L, '00000000-0000-4000-8888-0000000000c1', '2027-01-01', 'semaine') $$, tests.id('A')), '23514', null, 'une période inconnue, refusée');
select throws_ok(format($$ select public.console_offre(%L, %L) $$, tests.id('proprio_a'), tests.id('A')), '42501', null, 'l''offre se lit de la console');

-- 2. À côté du contrat ; l'accord garde ce qui a été montré.
reset role; select tests.connecte('proprio_a');
select is(public.gestion_conditions(tests.id('A')) #>> '{offre,prix}', '49000', 'le propriétaire lit son prix à côté des conditions');
select throws_ok(format($$ select public.console_offre(%L, %L) $$, tests.id('admin_plateforme'), tests.id('A')), '42501', null, 'mais n''appelle pas la fonction de la console');
select throws_ok(format($$ select private.offre_de(%L) $$, tests.id('B')), '42501', null, 'ni celle qui lit n''importe quelle boutique');
reset role; select tests.connecte('prepa_a');
select is(public.gestion_conditions(tests.id('A')) -> 'offre', 'null'::jsonb, 'un préparateur ne lit pas le prix de l''abonnement');
reset role; select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_accepter_conditions(%L, %s) $$, tests.id('A'), :'version'), 'le propriétaire accepte');
reset role;
select is((select formule_nom || ' ' || prix_millimes from plateforme.conditions_acceptations where boutique_id = tests.id('A') and version = :version), 'Essentiel 49000', 'l''accord garde la formule et le prix affichés');
update plateforme.boutiques set prix_mensuel_millimes = 42500 where id = tests.id('A');
select tests.connecte('proprio_a');
select is(public.gestion_conditions(tests.id('A')) #>> '{accords,0,prix}', '49000', 'un prix changé depuis ne réécrit pas l''accord');
select is(public.gestion_conditions(tests.id('A')) #>> '{offre,prix}', '42500', 'l''offre, elle, dit le prix d''aujourd''hui');
reset role; select tests.connecte('prepa_a');
select is(public.gestion_conditions(tests.id('A')) #> '{accords,0,prix}', 'null'::jsonb, 'un préparateur ne lit pas non plus le prix accepté');

-- 3. L'Abonnement.
reset role; select tests.connecte('proprio_a');
create temp table ab as select public.gestion_abonnement(tests.id('A')) as j;
select is((select j #>> '{offre,prochaine_le}' from ab), '2027-01-01', 'l''Abonnement dit la prochaine facture');
select is((select jsonb_path_query_array(j, '$.formules[*].nom') from ab), '["Pro", "Complète"]'::jsonb, 'et les formules qui ajoutent quelque chose, dans l''ordre');
select is((select j #>> '{formules,0,prix}' from ab), '99000', 'avec leur prix');
select is((select j #> '{formules,1,prix}' from ab), 'null'::jsonb, 'pas encore fixé : nul');
select ok((select (j #> '{formules,0,en_plus}') ? 'Achat express' and not (j #> '{formules,0,en_plus}') ? 'Favoris' from ab), 'ce qu''elles ouvrent de plus, pas ce qu''elle a déjà');
reset role;
update plateforme.boutiques set formule = 'complete' where id = tests.id('A');
select tests.connecte('proprio_a');
select is(public.gestion_abonnement(tests.id('A')) -> 'formules', '[]'::jsonb, 'tout est ouvert : rien à proposer');

-- 4. Suspendu, oublié : plus de date.
reset role; select tests.service();
select public.console_noter_echeance(tests.id('A'), '00000000-0000-4000-8888-0000000000c1', null, 'mois');
select is(public.console_offre(tests.id('admin_plateforme'), tests.id('A')) -> 'prochaine_le', 'null'::jsonb, 'suspendu : plus de prochaine facture');
select public.console_noter_echeance(tests.id('A'), '00000000-0000-4000-8888-0000000000c1', '2027-02-01', 'mois');
select public.console_garder_contrat(tests.id('admin_plateforme'), tests.id('A'), null, null);
select is(public.console_offre(tests.id('admin_plateforme'), tests.id('A')) -> 'prochaine_le', 'null'::jsonb, 'contrat oublié : la date d''avant ne vaut plus');
reset role;
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select is(private.offre_de(tests.id('A')), null, 'une démonstration ne paie rien');
select ok(not has_function_privilege('authenticated', 'public.console_noter_echeance(uuid, uuid, date, text)', 'execute'), 'l''échéance ne s''écrit que du serveur');

select * from finish();
rollback;
