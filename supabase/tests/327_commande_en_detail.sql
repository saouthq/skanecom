-- =====================================================================
-- 327 · La commande en détail dans son compte, la rétractation par article,
--       l'adresse du magasin dans les e-mails (bêta, Hajer H013 H026 H030 H031)
-- =====================================================================
begin;
\ir outils.psql

select plan(22);

create temp table n as select numero, sous_total_millimes, frais_livraison_millimes, total_millimes from public.commandes where id = tests.id('commande_a');
grant select on n to authenticated, anon, service_role;
create temp table l as select id, quantite, total_ligne_millimes from public.commande_lignes where commande_id = tests.id('commande_a') order by created_at, produit_nom limit 1;
grant select on l to authenticated;
create function tests.mienne() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = (select numero from n)
$$;

-- Le détail : chaque ligne avec ses prix, le total décomposé.
select tests.connecte('client_a');
select is((select (tests.mienne() ->> 'sous_total_millimes')::bigint), (select sous_total_millimes from n), 'le sous-total');
select is((select (tests.mienne() ->> 'frais_livraison_millimes')::bigint), (select frais_livraison_millimes from n), 'les frais de livraison');
select is((select (x ->> 'total_millimes')::bigint from jsonb_array_elements(tests.mienne() -> 'lignes') x where x ->> 'id' = (select id::text from l)),
  (select total_ligne_millimes from l), 'chaque ligne dit son total');
select is(tests.mienne() -> 'remboursements', '[]'::jsonb, 'rien de remboursé');
reset role;

-- Le code et l'argent rendu : dans son compte, jamais au suivi par numéro (un avoir se volerait).
update public.commandes set code_promo = 'AVOIR-SECRET' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(tests.mienne() ->> 'code_promo', 'AVOIR-SECRET', 'son code, dans son compte');
reset role;
select ok(not (private.commande_pour_acheteur(tests.id('A'), tests.id('commande_a')) ?| '{code_promo,remboursements,retractation_message}'), 'au suivi par numéro : ni code, ni argent rendu, ni mot');

-- La rétractation choisit ses articles.
update public.commandes set statut = 'livree', transporteur = 'Aramex', livree_at = now() - interval '2 days' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(public.demander_retractation(tests.id('A'), (select numero from n), null, '[]'::jsonb) ->> 'raison', 'articles', 'aucun article choisi : non');
select is(public.demander_retractation(tests.id('A'), (select numero from n), null, jsonb_build_array(jsonb_build_object('ligne_id', (select id from l), 'quantite', (select quantite + 1 from l)))) ->> 'raison',
  'articles', 'plus de pièces qu''il n''en a : non');
select is(public.demander_retractation(tests.id('A'), (select numero from n), null, jsonb_build_array(jsonb_build_object('ligne_id', gen_random_uuid(), 'quantite', 1))) ->> 'raison',
  'articles', 'une ligne qui n''est pas à lui : non');
select is((tests.mienne() ->> 'retractation_demandee_le'), null, 'et rien n''est parti');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('client_a');
select is((public.demander_retractation(tests.id('A'), (select numero from n), 'Trop grand', jsonb_build_array(jsonb_build_object('ligne_id', (select id from l), 'quantite', 1))) ->> 'ok')::boolean,
  true, 'une pièce : la demande part');
select is((tests.mienne() #>> '{retractation_articles,0,ligne_id}') || ' · ' || (tests.mienne() #>> '{retractation_articles,0,quantite}'), (select id::text || ' · 1' from l), 'son compte dit ce qu''il rend');
select is(tests.mienne() ->> 'retractation_message', 'Trop grand', 'et le mot qu''il a écrit');
reset role;
select ok((select e.detail::text like '%1 × %' from public.courriels_commandes e where e.commande_id = tests.id('commande_a') and e.evenement = 'equipe_demande' order by e.id desc limit 1),
  'l''e-mail à l''équipe dit quelle pièce revient');
select tests.connecte('proprio_a');
select is((select retractation_lignes #>> '{0,quantite}' from public.commandes where id = tests.id('commande_a')), '1', 'la boutique le lit sur la commande');
reset role;

-- Annulée : quand, et par qui.
create temp table a as select id, numero from public.commandes where boutique_id = tests.id('A') and statut in ('recue', 'a_arbitrer') order by created_at, numero limit 1;
update public.commandes set statut = 'annulee', motif_annulation = 'Plus de stock' where id = (select id from a);
create function tests.annulation() returns jsonb language sql as $$ select private.commande_pour_acheteur(tests.id('A'), (select id from a)) -> 'annulation' $$;
select is(tests.annulation(), '{"par": "boutique", "motif": "Plus de stock"}'::jsonb, 'annulée par la boutique, avec le motif qu''elle a écrit pour lui');
update public.commandes set motif_annulation = 'Annulée par le client, depuis le suivi' where id = (select id from a);
select is(tests.annulation(), '{"par": "client"}'::jsonb, 'annulée par lui');
select isnt(private.commande_pour_acheteur(tests.id('A'), (select id from a)) ->> 'annulee_le', null, 'et quand');
update public.commandes set motif_annulation = 'Commande non confirmée dans les 48 heures : annulée d''office.' where id = (select id from a);
select is(tests.annulation(), '{"par": "delai"}'::jsonb, 'annulée d''office : le délai');
insert into public.confirmations (boutique_id, commande_id, canal, resultat, note) select tests.id('A'), id, 'appel', 'refus', 'Pas sérieux' from a;
update public.commandes set motif_annulation = 'Pas sérieux' where id = (select id from a);
select is(tests.annulation(), '{"par": "appel"}'::jsonb, 'refusée au téléphone : la note de l''équipe reste à l''équipe');
drop function tests.annulation();

-- L'e-mail d'une commande à retirer dit où, même avec un seul magasin (celui des réglages).
insert into plateforme.modules_actifs (boutique_id, module, actif) values (tests.id('A'), 'retrait_magasin', true) on conflict (boutique_id, module) do update set actif = true;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'retrait.adresse', '"14, avenue Habib-Thameur"'), (tests.id('A'), 'retrait.ville', '"Tunis"'), (tests.id('A'), 'retrait.horaires', '"lundi-samedi 9 h-19 h"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
delete from public.courriels_commandes where boutique_id = tests.id('A');
update public.commandes set mode_livraison = 'retrait', contact_email = 'cliente@exemple.tn', retractation_reponses = '[]' where id = tests.id('commande_a');
select private.courriel_commande(tests.id('A'), tests.id('commande_a'), 'expediee', null);
create temp table f as select public.courriels_commandes_file(tests.id('A'), 10) as j;
select is((select j #>> '{0,commande,magasin,adresse}' from f), '14, avenue Habib-Thameur', 'l''e-mail dit où la retirer');
select is((select j #>> '{0,commande,magasin,horaires}' from f), 'lundi-samedi 9 h-19 h', 'et jusqu''à quelle heure');

select * from finish();
rollback;
