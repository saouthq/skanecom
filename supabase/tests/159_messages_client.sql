-- =====================================================================
-- 159 · Les messages au client (SMS / WhatsApp) : file, réglage, comptoir
-- =====================================================================
begin;
\ir outils.psql

select plan(6);

select c.id as cmd_id, c.numero as cmd_numero from public.commandes c
 where c.boutique_id = tests.id('A') and c.statut = 'recue' and not c.sur_place limit 1 \gset

-- Coupé par défaut : rien dans la file.
update public.commandes set statut = 'confirmee' where id = :'cmd_id';
select is((select count(*)::int from public.messages_commandes where commande_id = :'cmd_id'), 0, 'coupé : aucun message');

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.messages_client', '"sms"');
update public.commandes set statut = 'expediee' where id = :'cmd_id';
select is((select evenement || '/' || canal from public.messages_commandes where commande_id = :'cmd_id'), 'expediee/sms',
  'allumé (sms) : « remise au livreur » part en SMS');

-- La file ne se lit qu'avec la clé de service.
select tests.connecte('proprio_a');
select throws_ok($$ select public.messages_commandes_file(null, 10) $$, '42501', null, 'la file : pas pour une session');
select is(jsonb_array_length(public.gestion_messages_commande(tests.id('A'), :'cmd_numero')), 1, 'la fiche voit le message');
reset role;

select is(jsonb_array_length(public.messages_commandes_file(tests.id('A'), 10)), 1, 'la clé de service le prend');
select public.messages_commandes_noter((select id from public.messages_commandes where commande_id = :'cmd_id'), true, null);
select is((select etat from public.messages_commandes where commande_id = :'cmd_id'), 'fait', 'noté parti');

select * from finish();
rollback;
