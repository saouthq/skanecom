-- =====================================================================
-- 328 · Ses messages à la boutique, dans son compte (migration
--       …_mes_messages ; bêta, Hajer H034)
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

update auth.users set email = 'amel@exemple.tn', email_confirmed_at = now(), phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into public.demandes_contact (boutique_id, rang, numero, nom, telephone, email, message, note, reponses, created_at) values
  (tests.id('A'), 901, 'DEM-00901', 'Amel', null, 'amel@exemple.tn', 'Pouvez-vous me faire une facture ?', 'Cliente difficile', '[{"cle": "x", "le": "2026-12-20T10:00:00Z", "par": "y", "texte": "Oui, avec le colis."}]', now() - interval '2 days'),
  (tests.id('A'), 902, 'DEM-00902', 'Amel', '+21620000001', null, 'Et livrez-vous à Djerba ?', null, '[]', now()),
  (tests.id('A'), 903, 'DEM-00903', 'Zohra', '+21622334455', 'zohra@exemple.tn', 'Une question à moi seule.', null, '[]', now()),
  (tests.id('B'), 901, 'DEM-00901', 'Amel', null, 'amel@exemple.tn', 'Écrit à une autre boutique.', null, '[]', now());

select tests.anonyme();
select throws_ok($$ select public.mes_messages(tests.id('A')) $$, '42501', null, 'un visiteur ne lit aucun message');
reset role; select tests.connecte('client_a');
create temp table m as select public.mes_messages(tests.id('A')) as j;
select is((select jsonb_agg(x ->> 'numero') from m, jsonb_array_elements(j) x), '["DEM-00902", "DEM-00901"]'::jsonb, 'les siens, par son numéro ou son adresse, le dernier d''abord ; pas ceux d''une autre');
select is((select j #>> '{1,reponses,0,texte}' from m), 'Oui, avec le colis.', 'avec la réponse de la boutique');
select ok((select j::text not like '%difficile%' and not (j #> '{1,reponses,0}') ?| array['par', 'cle'] from m), 'sans la note de l''équipe, ni qui a répondu');
select is(jsonb_array_length(public.mes_messages(tests.id('B'))), 1, 'chaque boutique, les siens');

-- Une adresse seulement déclarée, jamais prouvée, n'ouvre rien.
reset role;
update auth.users set email_confirmed_at = null where id = tests.id('client_a');
select tests.connecte('client_a');
select is((select jsonb_agg(x ->> 'numero') from jsonb_array_elements(public.mes_messages(tests.id('A'))) x), '["DEM-00902"]'::jsonb, 'une adresse jamais prouvée ne montre rien');
reset role; select tests.connecte('client_ab');
select is(public.mes_messages(tests.id('A')), '[]'::jsonb, 'un autre client ne voit rien');
reset role;
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select tests.connecte('client_a');
select is(jsonb_array_length(public.mes_messages(tests.id('A'))), 1, 'suspendue : ses messages lui restent (alpha, clients N070)');
reset role;
delete from public.commandes where boutique_id = tests.id('A');
update plateforme.boutiques set statut = 'en_preparation', ouverte_le = null where id = tests.id('A');
select tests.connecte('client_a');
select is(public.mes_messages(tests.id('A')), '[]'::jsonb, 'une boutique jamais ouverte ne montre rien');

select * from finish();
rollback;
