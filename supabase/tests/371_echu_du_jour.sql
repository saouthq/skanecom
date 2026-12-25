-- =====================================================================
-- 371 · Ce qui est échu se compte aujourd'hui (…_echu_du_jour) : les
--       factures passées depuis la lecture, dans Revenus, sur la fiche et
--       chez le commerçant ; et les factures déjà parties ce mois-ci
-- =====================================================================
begin;
\ir outils.psql

select plan(19);

create function tests.jour(n integer) returns text language sql stable as $$ select ((now() at time zone 'Africa/Tunis')::date + n)::text $$;
create function tests.facture(p_numero text, p_echeance text, p_reste text, p_devise text default 'TND') returns jsonb language sql as $$
  select jsonb_build_object('id', p_numero, 'numero', p_numero, 'datePiece', tests.jour(-20), 'echeance', p_echeance, 'devise', p_devise, 'netAPayer', p_reste, 'reste', p_reste, 'ecran', '/v10/?f=' || p_numero) $$;
grant execute on function tests.jour(integer) to service_role, authenticated;

-- Les chiffres de l'alpha : lus il y a deux semaines, quand rien d'autre n'était échu.
delete from plateforme.facturation_liens;
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale) values
  (tests.id('A'), gen_random_uuid(), 'Khelil'), (tests.id('B'), gen_random_uuid(), 'Menuiserie'), (tests.id('C'), gen_random_uuid(), 'À jour');
insert into plateforme.facturation_situations (boutique_id, situation, factures, lue_le) values
  (tests.id('A'), '{"soldes": [{"devise": "TND", "reste": "236.810", "echu": "0.000", "facturesAPayer": 1, "facturesEchues": 0}], "retard": null, "dernierReglement": null}',
   jsonb_build_array(tests.facture('FAC-5', tests.jour(-2), '236.810')), now() - interval '14 days'),
  (tests.id('B'), jsonb_build_object('soldes', '[{"devise": "TND", "reste": "892.190", "echu": "773.190", "facturesAPayer": 2, "facturesEchues": 1}]'::jsonb,
                                     'retard', jsonb_build_object('depuis', tests.jour(-42), 'jours', 28, 'numero', 'FAC-1', 'ecran', '/v10/?f=1'), 'dernierReglement', null),
   jsonb_build_array(tests.facture('FAC-1', tests.jour(-42), '773.190'), tests.facture('FAC-3', tests.jour(-1), '119.000')), now() - interval '14 days'),
  (tests.id('C'), '{"soldes": [{"devise": "TND", "reste": "58.310", "echu": "0.000", "facturesAPayer": 1, "facturesEchues": 0}], "retard": null, "dernierReglement": null}',
   jsonb_build_array(tests.facture('FAC-6', tests.jour(0), '58.310')), now() - interval '14 days');

select tests.service();
create temp table r as select public.console_revenus(tests.id('admin_plateforme')) as j;
select is((select j #>> '{skanfact,reste}' from r), '1187.310', 'le reste à encaisser ne bouge pas');
select is((select j #>> '{skanfact,echu}' from r), '1129.000', 'l''échu compte ce qui l''est devenu depuis la lecture : 773,190 + 236,810 + 119,000');
select is((select j #>> '{skanfact,en_retard}' from r), '2', 'deux clients en retard, sans ouvrir leur fiche');
create function pg_temp.b(p text) returns jsonb language sql as $$ select x -> 'skanfact' from r, jsonb_array_elements(j -> 'boutiques') x where x ->> 'slug' = p $$;
select is(pg_temp.b('essai-a') ->> 'retard', '2', 'échue depuis deux jours, dite « 2 »');
select is(pg_temp.b('essai-b') ->> 'retard', '42', 'le retard d''avant grandit chaque jour');
select is(pg_temp.b('essai-b') ->> 'echu', '892.190', 'ses deux factures échues');
select is(pg_temp.b('essai-suspendue') -> 'retard', 'null'::jsonb, 'celle qui échoit aujourd''hui n''est pas en retard');
select is(pg_temp.b('essai-suspendue') ->> 'echu', '0.000', 'ni échue');
select is((select public.console_facturation(tests.id('A')) #>> '{situation,retard,numero}'), 'FAC-5', 'la fiche nomme la facture');
select is((select public.console_facturation(tests.id('A')) #>> '{situation,retard,ecran}'), '/v10/?f=FAC-5', 'et la montre dans SkanFact');
select is((select public.console_facturation(tests.id('A')) #>> '{situation,soldes,0,facturesEchues}'), '1', 'une facture échue');

-- Le commerçant lit le même, sans le lien vers SkanFact.
reset role;
select tests.connecte('proprio_a');
create temp table m as select public.gestion_abonnement(tests.id('A')) -> 'facturation' as f;
select is((select f #>> '{soldes,0,echu}' from m), '236.810', 'chez le commerçant aussi');
select is((select f -> 'retard' from m), jsonb_build_object('depuis', tests.jour(-2), 'jours', 2, 'numero', 'FAC-5'), 'son retard, sans l''écran de SkanFact');
reset role;

-- Ce que SkanFact comptait échu le reste, même hors de la liste ; une autre devise ne s'y mêle pas.
select is(private.situation_du_jour('{"soldes": [{"devise": "TND", "reste": "10.000", "echu": "10.000", "facturesEchues": 1}], "retard": null}', jsonb_build_array(tests.facture('E', tests.jour(-3), '500.00', 'EUR'))) #>> '{soldes,0,echu}',
  '10.000', 'l''échu de SkanFact est gardé, des euros ne s''ajoutent pas à des dinars');
select is(private.situation_du_jour(null, null), null, 'jamais lue : rien');
select is(private.situation_du_jour('{"soldes": []}', '[]') -> 'retard', 'null'::jsonb, 'rien à payer : pas de retard');

-- Ce qui est déjà parti.
select tests.service();
create temp table e as select x from jsonb_array_elements(public.console_echeances(tests.id('admin_plateforme'))) x where x ->> 'slug' = 'essai-b';
select is((select x -> 'factures' -> 0 from e), jsonb_build_object('numero', 'FAC-1', 'date', tests.jour(-20), 'echeance', tests.jour(-42), 'devise', 'TND', 'net', '773.190', 'reste', '773.190', 'consigne', null, 'dite_payee', null), 'les échéances disent les factures parties');
select ok((select x ->> 'lue_le' is not null from e), 'et quand elles ont été lues');
reset role;
select ok(not has_function_privilege('service_role', 'private.situation_du_jour(jsonb, jsonb)', 'execute'), 'le calcul ne s''appelle pas de l''extérieur');

select * from finish();
rollback;
