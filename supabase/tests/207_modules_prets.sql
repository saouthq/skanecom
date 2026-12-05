-- =====================================================================
-- 207 · Des modules prêts à servir (…_modules_prets) : ce qui manque à un
--       module actif est dit (Aujourd'hui, Réglages, console) ; les avoirs
--       sont à part des codes promo, ni réglables ni supprimables.
-- =====================================================================
begin;
\ir outils.psql

select plan(14);

-- Trois modules actifs, rien de renseigné : le retrait, le conseil WhatsApp, SkanFact.
insert into plateforme.modules_actifs (boutique_id, module) values
  (tests.id('A'), 'retrait_magasin'), (tests.id('A'), 'conseil_whatsapp'), (tests.id('A'), 'skanfact'), (tests.id('A'), 'avis')
  on conflict do nothing;
delete from public.reglages where boutique_id = tests.id('A') and cle in ('retrait.adresse', 'retrait.ville', 'contact.whatsapp');

select tests.connecte('proprio_a');
select is((select array_agg(x ->> 'module' order by x ->> 'module') from jsonb_array_elements(public.gestion_modules_a_finir(tests.id('A'))) x),
  array['conseil_whatsapp', 'retrait_magasin', 'skanfact'], 'trois modules attendent la boutique (les avis, eux, n''attendent rien)');
select alike(public.gestion_modules_a_finir(tests.id('A')) #>> '{0,manque}', '%', 'chacun dit ce qui lui manque');
select tests.connecte('prepa_a');
select is(public.gestion_modules_a_finir(tests.id('A')), '[]'::jsonb, 'un préparateur ne voit pas cette liste (la direction règle)');

reset role;
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'retrait.adresse', '"Rue Ibn Khaldoun 14"'), (tests.id('A'), 'retrait.ville', '"Tunis"'), (tests.id('A'), 'contact.whatsapp', '"+21622410330"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select is((select array_agg(x ->> 'module') from jsonb_array_elements(public.gestion_modules_a_finir(tests.id('A'))) x),
  array['skanfact'], 'l''adresse et le numéro donnés : reste SkanFact');

reset role; select tests.service();
select is(public.console_module_manque(tests.id('A'), 'skanfact'), 'la connexion à SkanFact', 'la console sait quoi dire à l''activation');
select is(public.console_module_manque(tests.id('A'), 'retrait_magasin'), null, 'et ne promet plus rien de faux : le retrait est prêt');
reset role; select tests.connecte('proprio_a');
select throws_ok($$ select public.console_module_manque(tests.id('A'), 'skanfact') $$, '42501', null, 'cette fonction n''est qu''à la console');

-- ---------------------------------------------------------------------
-- Les avoirs : à part, avec leur solde ; ni réglés ni retirés
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict do nothing;
insert into public.codes_promo (boutique_id, code, type, valeur, avoir, limite_utilisations, une_fois_par_client)
values (tests.id('A'), 'AVOIR-ESSAI00001', 'montant', 50000, true, null, false);
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_enregistrer_code(tests.id('A'), null, 'ETE10', 'pourcentage', 10, 0, null, null, null, true, null) $$, 'un vrai code promo');
select is((select array_agg(x ->> 'code') from jsonb_array_elements(public.gestion_codes_promo(tests.id('A')) -> 'codes') x), array['ETE10'],
  'la liste des codes promo ne montre plus l''avoir');
select is(public.gestion_codes_promo(tests.id('A')) #>> '{avoirs,0,code}', 'AVOIR-ESSAI00001', 'il est à part, dans « avoirs »');
select is(public.gestion_codes_promo(tests.id('A')) #>> '{avoirs,0,solde_millimes}', '50000', 'avec ce qui en reste');
select throws_like($$ select public.gestion_enregistrer_code(tests.id('A'), (select id from public.codes_promo where code = 'AVOIR-ESSAI00001'),
    'AVOIR-ESSAI00001', 'montant', 900000, 0, null, null, null, false, null) $$, 'Un avoir ne se règle pas%', 'son montant ne se règle pas');
select throws_like($$ select public.gestion_geste_code(tests.id('A'), (select id from public.codes_promo where code = 'AVOIR-ESSAI00001'), 'retirer') $$,
  'Un avoir ne se retire pas%', 'il ne se retire pas');
select lives_ok($$ select public.gestion_geste_code(tests.id('A'), (select id from public.codes_promo where code = 'AVOIR-ESSAI00001'), 'couper') $$,
  'il se coupe (un avoir donné par erreur, le temps d''appeler le client)');

select * from finish();
rollback;
