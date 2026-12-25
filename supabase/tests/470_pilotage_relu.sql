-- =====================================================================
-- 470 · Le pilotage, relu (…_pilotage_relu) : le rappel du téléphone une fois par jour, le patron qui est aussi client,
--       l'appel sans réponse ; ce qui restait dû, à la main ; le nom donné par une boutique, chez elle seulement
-- =====================================================================
begin;
\ir outils.psql

select plan(40);

create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.passe(p_quand timestamptz) returns integer language sql security definer as $$ select public.commandes_attente_rappeler(p_quand) $$;
create function pg_temp.files() returns text language sql security definer as $$
  select (select count(*) from public.courriels_equipe where boutique_id = tests.id('A') and genre = 'attente') || '/' || (select count(*) from plateforme.notifications where boutique_id = tests.id('A') and genre = 'attente') $$;
create function pg_temp.mercredi(p_plus text default '0') returns timestamptz language sql as $$
  select ((date_trunc('week', now() - interval '8 days') + interval '2 days 10 hours')::timestamp + p_plus::interval) at time zone 'Africa/Tunis' $$;
create function pg_temp.attente() returns jsonb language sql security definer as $$ select private.commandes_en_attente(tests.id('A')) $$;
create function pg_temp.rappel() returns jsonb language sql security definer as $$ select private.rappel_commandes(tests.id('A')) $$;

update public.commandes set statut = 'annulee' where boutique_id = tests.id('A') and statut in ('a_arbitrer', 'recue');
alter table public.commande_evenements disable trigger user;
delete from public.commande_evenements where boutique_id = tests.id('A');
delete from public.confirmations where boutique_id = tests.id('A');
delete from public.courriels_equipe where boutique_id = tests.id('A');
delete from public.reglages where boutique_id = tests.id('A') and cle like 'livraison.jours%';
select pg_temp.regle('livraison.jours_feries', 'false');
select pg_temp.regle('commande.rappel_equipe_jours', '"2"');
insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at)
  select tests.nouvel_id('oubliee'), tests.id('A'), k.id, 'recue', 'Moncef Ayari', '+21620318745', '27 rue Ibn El Jazzar', 'Tunis', 'tunis', 35000, 8000, 43000, now() - interval '30 days'
    from public.clients k where k.boutique_id = tests.id('A') limit 1;
delete from public.commande_evenements where boutique_id = tests.id('A');

-- ---------------------------------------------------------------------
-- 1. Une fois par jour, même quand les e-mails ne partent plus
-- ---------------------------------------------------------------------
insert into plateforme.appareils (boutique_id, user_id, endpoint, p256dh, auth) values
  (tests.id('A'), tests.id('proprio_a'), 'https://fcm.googleapis.com/fcm/send/essai-1', repeat('a', 87), repeat('b', 22));
select is(pg_temp.passe(pg_temp.mercredi()), 1, 'mercredi, 10 h : rappelée');
select is(pg_temp.files(), '1/1', 'un e-mail et une notification');
select is(pg_temp.passe(pg_temp.mercredi('1 hour')), 0, 'à 11 h, l''e-mail pas encore parti : rien');
select is(pg_temp.passe(pg_temp.mercredi('1 day')), 1, 'jeudi, l''e-mail de mercredi attend encore : le téléphone rappelle');
select is(pg_temp.passe(pg_temp.mercredi('1 day 1 hour')) + pg_temp.passe(pg_temp.mercredi('1 day 2 hours')) + pg_temp.passe(pg_temp.mercredi('1 day 7 hours')), 0, 'jeudi à 11 h, midi et 17 h : plus rien');
select is(pg_temp.files(), '1/2', 'un seul e-mail en file, une notification par jour');
delete from plateforme.appareils where boutique_id = tests.id('A');
select is(pg_temp.passe(pg_temp.mercredi('2 days')), 0, 'vendredi, sans téléphone et l''e-mail toujours en file : rien de neuf, rien de compté');

-- ---------------------------------------------------------------------
-- 2. « Rappel envoyé le… », pour ce qui attend en ce moment
-- ---------------------------------------------------------------------
update public.courriels_equipe set etat = 'fait', fait_le = now() - interval '20 days' where boutique_id = tests.id('A');
select ok(pg_temp.attente() #>> '{equipe,rappele_le}' is not null, 'une commande de trente jours, rappelée il y a vingt jours : la console le dit');
update public.commandes set created_at = now() - interval '10 days' where id = tests.id('oubliee');
select is(pg_temp.attente() #>> '{equipe,rappele_le}', null, 'une commande de dix jours : ce rappel-là était pour une autre');

-- ---------------------------------------------------------------------
-- 3. L'équipe travaille : le patron aussi client chez lui, l'appel sans réponse
-- ---------------------------------------------------------------------
create function pg_temp.alerte() returns bigint language sql security definer as $$
  select private.surveillance_commandes((select max(id) from plateforme.surveillance_passages));
  select count(*) from plateforme.surveillance_releves where genre = 'commandes' and boutique_id = tests.id('A') and passage_id = (select max(id) from plateforme.surveillance_passages) $$;
insert into plateforme.surveillance_passages (debut, declencheur) values (now(), 'heure');
select is(pg_temp.attente() ->> 'dernier_geste', null, 'personne n''a rien fait');
select is(pg_temp.alerte(), 1::bigint, 'la surveillance le signale');
-- Un client connecté (il annule, il relance) n'est pas l'équipe.
insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, auteur_id) select tests.id('A'), tests.id('oubliee'), 'recue', 'recue', k.user_id from public.clients k where k.boutique_id = tests.id('A') and k.user_id is not null limit 1;
select is(pg_temp.attente() ->> 'dernier_geste', null, 'le geste d''un client n''en est pas un de l''équipe');
select ok(pg_temp.rappel() is not null, 'et le rappel attend toujours');
delete from public.commande_evenements where boutique_id = tests.id('A');
-- Un appel sans réponse, noté depuis la fiche.
select tests.connecte('proprio_a');
select is(public.gestion_appel(tests.id('A'), (select numero from public.commandes where id = tests.id('oubliee')), 'appel', 'injoignable'), 'recue', 'le patron appelle : pas de réponse, il le note');
reset role;
select ok(pg_temp.attente() ->> 'dernier_geste' is not null, 'c''est un geste de son équipe');
insert into plateforme.surveillance_passages (debut, declencheur) values (now(), 'heure');
select is(pg_temp.alerte(), 0::bigint, 'la console ne dit plus « son équipe n''a encore traité aucune commande »');
delete from public.confirmations where boutique_id = tests.id('A');
-- Le patron a un jour commandé chez lui.
update public.clients set user_id = null where boutique_id = tests.id('A') and user_id = tests.id('proprio_a');
insert into public.clients (boutique_id, user_id, nom, telephone) values (tests.id('A'), tests.id('proprio_a'), 'Le patron', '+21698700111');
insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, auteur_id) values (tests.id('A'), tests.id('oubliee'), 'recue', 'recue', tests.id('proprio_a'));
select ok(pg_temp.attente() ->> 'dernier_geste' is not null, 'aussi client de sa boutique, son geste compte pour l''équipe');
select is(pg_temp.rappel(), null, 'et le rappel se tait');

-- « Être prévenu sur cet appareil » dit ce qui sonne vraiment.
select tests.connecte('proprio_a');
select ok(public.gestion_mes_appareils(tests.id('A')) -> 'genres' ? 'attente' and public.gestion_mes_appareils(tests.id('A')) -> 'genres' ? 'demande', 'le rappel allumé est dans la liste, et les demandes des clients');
reset role;
select pg_temp.regle('commande.rappel_equipe_jours', '"jamais"');
select tests.connecte('proprio_a');
select ok(not public.gestion_mes_appareils(tests.id('A')) -> 'genres' ? 'attente', 'éteint, il n''y est pas');
reset role;

-- ---------------------------------------------------------------------
-- 4. Ce qui restait dû, additionné à la main
-- ---------------------------------------------------------------------
create function tests.facture(p_numero text, p_date date, p_net text, p_reste text default null) returns jsonb language sql as $$
  select jsonb_build_object('id', 'id-' || p_numero, 'numero', p_numero, 'datePiece', p_date, 'echeance', p_date + 10, 'devise', 'TND', 'netAPayer', p_net, 'reste', coalesce(p_reste, p_net), 'ecran', '/v10/?f=' || p_numero) $$;
create temporary table j470 as select private.jour_tunis() as auj, date_trunc('month', private.jour_tunis())::date as m0,
  (date_trunc('month', private.jour_tunis()) - interval '1 month')::date as m1, (date_trunc('month', private.jour_tunis()) - interval '2 months')::date as m2;
delete from plateforme.facturation_liens; delete from plateforme.facturation_pieces; delete from plateforme.facturation_reglements;
update plateforme.boutiques set statut = 'active', demonstration = false where id in (tests.id('A'), tests.id('B'));
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale, lie_le) values
  (tests.id('A'), '00000000-0000-4000-9000-0000000000a1', 'Khelil Matériaux', now() - interval '90 days'),
  (tests.id('B'), '00000000-0000-4000-9000-0000000000b1', 'La boutique d''à côté', now() - interval '90 days');
create function pg_temp.lire(p_boutique text, p_quand interval, p_reglement jsonb, variadic p_factures jsonb[]) returns void language plpgsql as $$
begin
  perform public.console_garder_situation(tests.id(p_boutique), (select client from plateforme.facturation_liens where boutique_id = tests.id(p_boutique)),
    jsonb_build_object('soldes', jsonb_build_array(jsonb_build_object('devise', 'TND', 'reste', (select sum((f ->> 'reste')::numeric)::text from unnest(p_factures) f),
                         'echu', '0.000', 'facturesAPayer', cardinality(p_factures), 'facturesEchues', 0)), 'retard', null, 'dernierReglement', p_reglement), to_jsonb(p_factures));
  update plateforme.facturation_situations set lue_le = now() + p_quand where boutique_id = tests.id(p_boutique);
end $$;
create function pg_temp.regler(p_le date, p_montant text, p_facture text) returns jsonb language sql as $$ select jsonb_build_object('date', p_le, 'montant', p_montant, 'devise', 'TND', 'facture', p_facture) $$;
-- R-1 : 236,810 il y a deux mois ; 100,000 réglés et vus le mois d'après ; le solde, 136,810, réglé sans que la console l'ait vu.
-- R-2 : 119,000 il y a deux mois ; 19,001 puis 99,999 réglés, tous deux vus. R-3 : 10,005 ce mois-ci.
select pg_temp.lire('A', '0', null, tests.facture('R-1', m2, '236.810'), tests.facture('R-2', m2, '119.000')) from j470;
select pg_temp.lire('A', '1 min', pg_temp.regler(m1 + 3, '100.000', 'R-1'), tests.facture('R-1', m2, '236.810', '136.810'), tests.facture('R-2', m2, '119.000')) from j470;
select pg_temp.lire('A', '2 min', pg_temp.regler(m1 + 5, '19.001', 'R-2'), tests.facture('R-1', m2, '236.810', '136.810'), tests.facture('R-2', m2, '119.000', '99.999')) from j470;
select pg_temp.lire('A', '3 min', pg_temp.regler(m0, '99.999', 'R-2'), tests.facture('R-3', m0, '10.005')) from j470;
select tests.service();
create temporary table r470 as select public.console_revenus_mois(tests.id('admin_plateforme')) as r, public.console_revenus(tests.id('admin_plateforme')) as t;
reset role;
select is((select r #>> '{mois,2,facture}' from r470), '355810', '236,810 et 119,000 : 355,810 facturés');
select is((select r #>> '{mois,1,encaisse}' from r470), '119001', '100,000 et 19,001 encaissés');
select is((select r #>> '{mois,0,encaisse}' from r470), '99999', 'puis 99,999');
select is((select r #>> '{mois,2,du}' from r470), '119000', 'le premier soir : 119,000 sûrs (R-2) ; R-1 ne se compte pas pour sa seule partie vue');
select is((select r #>> '{mois,2,inconnues}' from r470), '1', 'elle se dit à part');
select is((select r #>> '{mois,1,du}' from r470), '99999', 'le mois d''après : 99,999 (R-2)');
select is((select r #>> '{mois,1,inconnues}' from r470), '1', 'et R-1 toujours à part');
select is((select r #>> '{mois,0,du}' from r470), '10005', 'ce soir : 10,005, ce que SkanFact réclame');
select is((select r #>> '{mois,0,inconnues}' from r470), '0', 'ce soir, rien d''inconnu : sortie de SkanFact, elle n''est plus due');
select is((select (r #>> '{mois,0,du}')::bigint from r470), (select private.dinars_en_millimes(t #>> '{skanfact,reste}') from r470), 'le même nombre que « Reste à encaisser »');

-- La boutique d'à côté ferme en devant 59,310 : dit à côté de « Reste à encaisser », compté dans le mois.
select pg_temp.lire('B', '0', null, tests.facture('G-1', m1, '59.310')) from j470;
update plateforme.boutiques set statut = 'fermee' where id = tests.id('B');
select tests.service();
truncate r470;
insert into r470 select public.console_revenus_mois(tests.id('admin_plateforme')), public.console_revenus(tests.id('admin_plateforme'));
reset role;
select is((select t #>> '{fermees}' from r470), '59310', '59,310 dus par une boutique fermée');
select is((select (r #>> '{mois,0,du}')::bigint from r470), (select private.dinars_en_millimes(t #>> '{skanfact,reste}') + (t ->> 'fermees')::bigint from r470), 'les deux ensemble font le reste dû du mois');

-- Cinq ans de factures : la page répond.
insert into plateforme.facturation_pieces (boutique_id, client, piece, numero, le, net_millimes)
  select tests.id('A'), '00000000-0000-4000-9000-0000000000a1', 'z' || i, 'Z-' || i, (select auj from j470) - (i % 1700), 237810 from generate_series(1, 3000) i;
insert into plateforme.facturation_reglements (boutique_id, client, le, montant_millimes, facture)
  select tests.id('A'), '00000000-0000-4000-9000-0000000000a1', (select auj from j470) - (i % 1700) + 20, 237810, 'Z-' || i from generate_series(1, 3000) i;
analyze plateforme.facturation_pieces;
analyze plateforme.facturation_reglements;
set local statement_timeout = '8s';
select lives_ok($$ select public.console_revenus_mois(tests.id('admin_plateforme')) $$, 'trois mille factures, soixante mois : huit secondes suffisent largement');
set local statement_timeout = 0;

-- ---------------------------------------------------------------------
-- 5. Le nom donné par A ne se lit pas chez B
-- ---------------------------------------------------------------------
select tests.cree_utilisateur('nadir470');
update auth.users set email = 'nadir@skanecom-essai.test' where id = tests.id('nadir470');
insert into plateforme.membres (boutique_id, user_id, role, nom) values (tests.id('A'), tests.id('nadir470'), 'admin', 'Nadir de chez A');
insert into plateforme.imports (boutique_id, acteur, fichier, statut, origine, rapport)
  select x.id, tests.id('nadir470'), 'catalogue.csv', 'pret', 'console', '{}'::jsonb from (values (tests.id('A')), (tests.id('B'))) x(id);
select is(private.imports_de(tests.id('A')) #>> '{0,acteur}', 'Nadir de chez A', 'chez A, son import se signe du nom que A lui donne');
select is(private.imports_de(tests.id('B')) #>> '{0,acteur}', 'nadir@skanecom-essai.test', 'chez B, où il aide sans y travailler : son adresse');
insert into public.lettre_campagnes (boutique_id, sujet, texte, cree_par) values (tests.id('A'), 'Les soldes commencent', 'Tout le magasin est à moitié prix cette semaine.', tests.id('nadir470'));
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('B'), tests.id('nadir470'), 'lecture');
select tests.connecte('proprio_a');
select is(public.gestion_lettre_campagnes(tests.id('A')) #>> '{campagnes,0,par}', 'Nadir de chez A', 'sa lettre aussi, même s''il travaille ailleurs');
reset role;

-- ---------------------------------------------------------------------
-- 6. Rien de tout cela ne s'appelle de l'extérieur
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'private.pieces_dues_le(date)', 'execute') and not has_function_privilege('service_role', 'private.pieces_dues_le(date)', 'execute'), 'le livre reste à la base');
select ok(not has_function_privilege('authenticated', 'public.console_revenus(uuid)', 'execute') and not has_function_privilege('anon', 'public.console_revenus_mois(uuid, date)', 'execute'), 'les revenus, à la console');
select ok(not has_table_privilege('authenticated', 'plateforme.factures_dites_payees', 'select') and not has_table_privilege('anon', 'plateforme.factures_dites_payees', 'select'), 'ce que chacun dit avoir payé aussi');
select throws_ok($$ select public.console_revenus_mois(tests.id('proprio_a')) $$, '42501', null, 'un commerçant n''y entre pas');

select * from finish();
rollback;
