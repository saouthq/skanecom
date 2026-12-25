-- =====================================================================
-- 251 · Le client corrige sa commande tant qu'elle n'est pas confirmée
--       (…_corriger_commande, réglage commande.correction_client)
-- =====================================================================
begin;
\ir outils.psql

select plan(41);

-- La commande de client_a : Tunis (zone à 6 TND), une valise à 189 ; hors zone, 8 TND.
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '8000'),
  (tests.id('A'), 'commande.courriel_equipe', 'true');
update public.commandes set sous_total_millimes = 189000, frais_livraison_millimes = 6000, total_millimes = 195000,
       contact_nom = '98104566', livraison_ligne1 = 'Sfax', livraison_ville = 'rue de Rome', livraison_zone_nom = 'Grand Tunis'
 where id = tests.id('commande_a');
update public.clients set nom = '98104566' where id = tests.id('fiche_client_a');
update public.adresses set nom_destinataire = '98104566', ligne1 = 'Sfax', ville = 'rue de Rome' where client_id = tests.id('fiche_client_a');
insert into public.adresses (boutique_id, client_id, nom_destinataire, telephone, ligne1, ville, gouvernorat_code) values
  (tests.id('A'), tests.id('fiche_client_a'), 'Maman', '+21620000009', '4 rue des Pins', 'Nabeul', 'nabeul');

create table tests.nums as select nom, (select c.numero from public.commandes c where c.id = i.id) as numero from tests.ids i where nom like 'commande_%';
grant select on tests.nums to anon, authenticated, service_role;
create function tests.num(p text) returns text language sql stable as $$ select numero from tests.nums where nom = p $$;
create function tests.corrige(p_commande text, p_champs jsonb, p_simuler boolean default false, p_total bigint default null) returns jsonb
language sql as $$ select public.corriger_ma_commande(tests.id('A'), tests.num(p_commande), p_champs, p_simuler, p_total) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Qui, et quand
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.corriger_ma_commande(uuid, text, jsonb, boolean, bigint)', 'execute'), 'un visiteur ne corrige pas par le compte');
select ok(not has_function_privilege('authenticated', 'public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint)', 'execute')
      and not has_function_privilege('anon', 'public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint)', 'execute'), 'le suivi sans compte passe par le serveur');
select tests.connecte('client_ab');
select is(tests.corrige('commande_a', '{"nom": "Pirate"}') ->> 'raison', 'introuvable', 'la commande d''un autre : introuvable');
reset role;
select tests.connecte('client_a');
select is((select (c ->> 'corrigeable')::boolean from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c limit 1), true, '« Mes commandes » dit qu''elle se corrige');
select is((select c -> 'adresse' ->> 'ligne1' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c limit 1), 'Sfax', 'et montre l''adresse qu''elle porte');

-- ---------------------------------------------------------------------
-- 2. Le même gouvernorat : les frais ne bougent pas
-- ---------------------------------------------------------------------
select is(tests.corrige('commande_a', '{"nom": "Hichem Trabelsi", "ligne1": "12 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', true) ->> 'total_millimes',
          '195000', 'simulée : le même total');
reset role;
select is((select contact_nom from public.commandes where id = tests.id('commande_a')), '98104566', 'simulée : rien n''est écrit');
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"nom": "Hichem Trabelsi", "ligne1": "12 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis", "carnet": "oui"}', false, 195000) ->> 'enregistree',
          'true', 'enregistrée au total vu');
reset role;
select is((select concat_ws('|', contact_nom, livraison_ligne1, livraison_ville, livraison_gouvernorat, total_millimes) from public.commandes where id = tests.id('commande_a')),
          'Hichem Trabelsi|12 rue de Rome|Tunis|tunis|195000', 'la commande porte la bonne adresse');
select is((select commentaire from public.commande_evenements where commande_id = tests.id('commande_a') order by created_at desc limit 1),
          'Corrigée par le client : 98104566, Sfax, rue de Rome, Tunis → Hichem Trabelsi, 12 rue de Rome, Tunis, Tunis', 'l''historique garde l''avant et l''après');
select is((select evenement from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_corrigee'), 'equipe_corrigee', 'l''équipe est prévenue');
select is((select concat_ws('|', nom_destinataire, ligne1, ville) from public.adresses where client_id = tests.id('fiche_client_a') and par_defaut),
          'Hichem Trabelsi|12 rue de Rome|Tunis', 'le carnet, qui gardait la fausse, est corrigé : il l''a demandé');
select is((select ligne1 from public.adresses where client_id = tests.id('fiche_client_a') and not par_defaut), '4 rue des Pins', 'ses autres adresses ne bougent pas');
select is((select nom from public.clients where id = tests.id('fiche_client_a')), 'Hichem Trabelsi', 'le nom du compte aussi');

-- ---------------------------------------------------------------------
-- 3. Un autre gouvernorat : les frais suivent, et se réacceptent
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"ligne1": "3 avenue Hédi Chaker", "ville": "Sfax", "gouvernorat": "sfax"}', false, 195000) - 'ok',
          '{"enregistree": false, "frais_avant_millimes": 6000, "frais_livraison_millimes": 8000, "total_avant_millimes": 195000, "total_millimes": 197000}'::jsonb,
          'l''ancien total ne vaut plus : rien n''est écrit, le nouveau est rendu');
reset role;
select is((select livraison_ville from public.commandes where id = tests.id('commande_a')), 'Tunis', 'toujours l''ancienne adresse');
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"ligne1": "3 avenue Hédi Chaker", "ville": "Sfax", "gouvernorat": "sfax"}', false, 197000) ->> 'enregistree', 'true', 'le nouveau total accepté : enregistrée');
reset role;
select is((select concat_ws('|', frais_livraison_millimes, total_millimes, livraison_zone_nom) from public.commandes where id = tests.id('commande_a')), '8000|197000',
          'frais, total ; et plus de zone (Sfax n''est dans aucune)');
select matches((select commentaire from public.commande_evenements where commande_id = tests.id('commande_a') order by created_at desc limit 1),
          '\(total 195,000 TND → 197,000 TND\)$', 'l''historique dit le changement de total');
select is((select count(*)::integer from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_corrigee' and etat = 'a_envoyer'), 1,
          'corrigée deux fois : un e-mail à partir, avec la dernière adresse');

-- La livraison offerte par le seuil se rejuge ; le total à accepter aussi.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.seuil_gratuite_millimes', '150000');
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"ligne1": "3 rue X", "ville": "Tunis", "gouvernorat": "tunis"}', true) ->> 'total_millimes', '189000', 'au-dessus du seuil : offerte');
reset role;
delete from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.seuil_gratuite_millimes';

-- ---------------------------------------------------------------------
-- 4. Le nom seul, ce qui ne va pas, ce qui ne change rien
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"nom": "Hichem Trabelsi"}', false, 1) ->> 'inchangee', 'true', 'rien à changer : rien n''est tracé');
select is(tests.corrige('commande_a', '{"nom": "Hichem B. Trabelsi"}', false, 197000) ->> 'enregistree', 'true', 'le nom seul, sans redonner l''adresse');
select is(tests.corrige('commande_a', '{"nom": "H"}', true) ->> 'raison', 'nom', 'un nom d''une lettre');
select is(tests.corrige('commande_a', '{"ligne1": "3 rue X"}', true) ->> 'raison', 'ville', 'une adresse à moitié donnée');
select is(tests.corrige('commande_a', '{"ligne1": "3 rue X", "ville": "Sfax", "gouvernorat": "paris"}', true) ->> 'raison', 'gouvernorat', 'un gouvernorat inconnu');
select is(tests.corrige('commande_a', '{"ligne1": "3 rue X", "ville": "Sfax", "gouvernorat": "sfax", "code_postal": "30"}', true) ->> 'raison', 'code_postal', 'un code postal à deux chiffres');
select is(tests.corrige('commande_a', '{"ville": "Sfax"}', true) ->> 'raison', 'ligne1', 'la rue manque');
reset role;
select is((select contact_nom || '|' || livraison_ligne1 from public.commandes where id = tests.id('commande_a')), 'Hichem B. Trabelsi|3 avenue Hédi Chaker', 'le nom a changé, l''adresse est restée');

-- ---------------------------------------------------------------------
-- 5. Depuis le suivi, sans compte
-- ---------------------------------------------------------------------
select tests.service();
select is(public.corriger_commande_suivie(tests.id('A'), tests.num('commande_a'), '20 000 001', '{"nom": "Hichem T."}', false, 197000) ->> 'raison', 'connexion', 'il a un compte : le numéro et le téléphone ne suffisent plus (N062, test 340)');
select is(public.corriger_commande_suivie(tests.id('A'), tests.num('commande_a'), '20 000 002', '{"nom": "Pirate"}', false, 197000) ->> 'raison', 'introuvable', 'un autre téléphone : introuvable, et l''essai compte');
select ok(not (public.suivre_commande(tests.id('A'), tests.num('commande_a'), '20 000 001') ? 'adresse'), 'le suivi par numéro ne montre toujours pas l''adresse');
select is(public.suivre_commande(tests.id('A'), tests.num('commande_a'), '20 000 001') ->> 'corrigeable', 'true', 'mais dit qu''elle se corrige');
select throws_ok(format($$ do $x$ begin for i in 1..5 loop perform public.corriger_commande_suivie(%L, %L, '20 000 003', '{}'); end loop; end $x$ $$, tests.id('A'), tests.num('commande_a')),
                 '23514', null, 'cinq essais manqués : la base fait attendre, comme pour le suivi');
reset role;

-- ---------------------------------------------------------------------
-- 6. Trop tard, payée, ou réglage éteint
-- ---------------------------------------------------------------------
update public.commandes set statut_paiement = 'paye', mode_paiement = 'konnect' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"ligne1": "3 rue X", "ville": "Tunis", "gouvernorat": "tunis"}', true) ->> 'raison', 'payee', 'payée en ligne : son montant ne change pas sans la boutique');
select is(tests.corrige('commande_a', '{"ligne1": "3 rue X", "ville": "Sfax", "gouvernorat": "sfax"}', true) ->> 'total_millimes', '197000', 'mais la rue se corrige, au même montant');
reset role;
update public.commandes set statut_paiement = 'en_attente', mode_paiement = 'cod' where id = tests.id('commande_a');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.correction_client', 'false');
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"nom": "Autre"}', true) ->> 'raison', 'reglage', 'commande.correction_client éteint : il le dit à la boutique');
select is((select (c ->> 'corrigeable')::boolean from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c limit 1), false, 'et la page ne le propose plus');
reset role;
delete from public.reglages where boutique_id = tests.id('A') and cle = 'commande.correction_client';
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
select tests.connecte('client_a');
select is(tests.corrige('commande_a', '{"nom": "Autre"}', false, 197000) ->> 'raison', 'confirmee', 'commande.correction_client allumé (d''origine), mais confirmée : trop tard');
reset role;
select is((select count(*)::integer from public.commande_evenements where commande_id = tests.id('commande_a') and commentaire like 'Corrigée par le client%'), 3, 'trois corrections tracées, pas une de plus');
select is(translate(private.montant_lisible(1196005), chr(160) || chr(8239), '  '), '1 196,005 TND', 'un montant écrit pour être lu');

select * from finish();
rollback;
