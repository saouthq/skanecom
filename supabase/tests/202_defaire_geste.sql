-- =====================================================================
-- 202 · Défaire le dernier geste d'une commande (migration …_defaire_geste) :
--       dans les 24 heures, tant que rien n'est engagé après.
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

create function pg_temp.numero() returns text language sql as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.statut() returns text language sql as $$ select statut::text || '/' || statut_paiement::text from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.peut() returns jsonb language sql as $$ select public.gestion_geste_defaisable(tests.id('A'), pg_temp.numero()) $$;
create function pg_temp.defait() returns text language sql as $$ select public.gestion_defaire_geste(tests.id('A'), pg_temp.numero()) $$;
grant execute on function pg_temp.numero(), pg_temp.statut(), pg_temp.peut(), pg_temp.defait() to authenticated;

-- ---------------------------------------------------------------------
-- Rien à défaire sur une commande qui vient d'arriver
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.peut() ->> 'possible', 'false', 'une commande reçue : rien à défaire');
select throws_like($$ select pg_temp.defait() $$, 'Rien à défaire%', 'et le geste est refusé');

-- ---------------------------------------------------------------------
-- Confirmée par erreur
-- ---------------------------------------------------------------------
reset role;
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(pg_temp.peut() - 'le' - 'jusqu_a', '{"possible": true, "raison": null, "de": "confirmee", "vers": "recue"}'::jsonb, 'confirmée : on peut la remettre à confirmer');
select is(pg_temp.defait(), 'recue', 'défaite : elle revient « reçue »');
reset role;
select is((select commentaire from public.commande_evenements where commande_id = tests.id('commande_a') and statut_avant = 'confirmee' and statut_apres = 'recue'),
  'Geste défait : « Confirmée » par erreur', 'l''historique le dit');

-- ---------------------------------------------------------------------
-- Livrée par erreur (paiement à la livraison)
-- ---------------------------------------------------------------------
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee', transporteur = 'Aramex' where id = tests.id('commande_a');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('commande_a');
select tests.connecte('prepa_a');
select is(pg_temp.peut() ->> 'possible', 'false', 'un préparateur qui n''a pas fait le geste ne voit pas « Défaire »');
select throws_ok($$ select pg_temp.defait() $$, '42501', null, 'ni ne peut le faire');
reset role; select tests.connecte('proprio_a');
select is(pg_temp.defait(), 'expediee', 'la propriétaire la remet « expédiée »');
select is(pg_temp.statut(), 'expediee/en_attente', 'et l''argent redevient à encaisser');

-- Livrée de nouveau, puis rapprochée d'un versement : on ne défait plus.
reset role;
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_enregistrer_versement(%L, 'Aramex', array[%L], 0, (now() at time zone 'Africa/Tunis')::date) $$,
  tests.id('A'), pg_temp.numero()), 'le livreur reverse');
select alike(pg_temp.peut() ->> 'raison', '%versement du livreur%', 'rapprochée d''un versement : la raison est dite');
select throws_like($$ select pg_temp.defait() $$, 'On ne peut plus défaire ce geste%', 'et le geste est refusé');

-- ---------------------------------------------------------------------
-- Plus de 24 heures
-- ---------------------------------------------------------------------
reset role;
delete from public.versement_commandes where commande_id = tests.id('commande_a');
update public.commande_evenements set created_at = now() - interval '25 hours' where commande_id = tests.id('commande_a');
select tests.connecte('proprio_a');
select alike(pg_temp.peut() ->> 'raison', 'Plus de 24 heures%', 'au-delà de 24 heures : plus de « Défaire »');

-- Le client dit ne pas l'avoir reçue : plus d'heure limite (…_livree_trop_tot ; bêta, Slim S021).
reset role;
insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (tests.id('A'), tests.id('commande_a'), 'non_recue', 'Je n''étais pas là.');
select tests.connecte('proprio_a');
select is(pg_temp.peut() - 'le', '{"possible": true, "raison": null, "de": "livree", "vers": "expediee", "jusqu_a": null, "pas_recue": true}'::jsonb,
  'il n''a rien reçu : « Livrée » se défait, même le lendemain');
select is(pg_temp.defait(), 'expediee', 'elle revient en route');
reset role;
select is((select livree_at from public.commandes where id = tests.id('commande_a')), null, 'sans date de réception : ses délais partiront du vrai jour');

-- ---------------------------------------------------------------------
-- Refusée par erreur : les pièces revenues ressortent
-- ---------------------------------------------------------------------
reset role;
update public.commandes set statut = 'expediee', statut_paiement = 'en_attente', livree_at = null, cloturee_at = null where id = tests.id('commande_a');
create temp table avant on commit drop as select tests.stock(tests.id('variante_a')) as s,
  (select nb_refus from public.clients where id = tests.id('fiche_client_a')) as refus;
update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('commande_a');
select is(tests.stock(tests.id('variante_a')), (select s + 1 from avant), 'le refus rend la pièce au stock');
grant select on avant to authenticated;
select tests.connecte('proprio_a');
select is(pg_temp.defait(), 'expediee', 'le refus est défait');
reset role;
select is(tests.stock(tests.id('variante_a')), (select s from avant), 'la pièce ressort du stock (au journal)');
select is((select nb_refus from public.clients where id = tests.id('fiche_client_a')), (select refus from avant), 'et le refus ne compte plus au client');

select * from finish();
rollback;
