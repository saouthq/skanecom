-- =====================================================================
-- 313 · Le nom et le téléphone d'une commande se corrigent, et le colis
--       porte qui le reçoit (…_a_qui_on_livre ; bêta, Slim S015 S018 S014,
--       Hajer H007 H016 H019 H033)
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

create function pg_temp.num(p text default 'commande_a') returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.contact(p text default 'commande_a') returns text language sql security definer as $$
  select concat_ws('|', contact_nom, contact_telephone, coalesce(livraison_nom, '-'), coalesce(livraison_telephone, '-')) from public.commandes where id = tests.id(p) $$;
create function pg_temp.modifie(p jsonb, p_c text default 'commande_a') returns text language sql as $$
  select coalesce(r ->> 'raison', case when (r ->> 'inchangee')::boolean then 'inchangee' else 'ok' end) from (select public.gestion_modifier_contact(tests.id('A'), pg_temp.num(p_c), p) as r) x $$;
create function pg_temp.dernier(p text default 'commande_a') returns public.commande_evenements language sql security definer as $$
  select e from public.commande_evenements e where e.commande_id = tests.id(p) order by e.created_at desc, e.id desc limit 1 $$;
create function pg_temp.mails(p_c text default 'commande_a') returns text language sql security definer as $$
  select string_agg(evenement || ':' || etat, ' ' order by evenement) from public.courriels_commandes where commande_id = tests.id(p_c) $$;
create function pg_temp.jeton() returns text language sql as $$ select repeat('ab', 32) $$;

-- Une commande sans compte, celle de l'invité ; et une cliente qui en a une autre.
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, contact_email, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, jeton_suivi_hash) values
  (tests.nouvel_id('commande_i'), tests.id('A'), tests.id('fiche_invite_a'), 'Invité', '+21620000003', 'invite@exemple.tn', '8 rue du Lac', 'Tunis', 'tunis', 95000, 95000, sha256(convert_to(pg_temp.jeton(), 'UTF8')));
select pg_temp.regle('commande.courriels_client', 'true');

-- ---------------------------------------------------------------------
-- 1. Qui reçoit, lu et vérifié
-- ---------------------------------------------------------------------
select is(private.qui_recoit('', null, 'Hajer', '+21698204517'), '{}'::jsonb, 'rien d''écrit : la même personne');
select is(private.qui_recoit(' Hajer ', '98 204 517', 'Hajer', '+21698204517'), '{}'::jsonb, 'elle-même, recopiée : la même personne');
select is(private.qui_recoit('Zohra  M''barek', '55 310 882', 'Hajer', '+21698204517'), '{"nom": "Zohra M''barek", "telephone": "+21655310882"}'::jsonb, 'quelqu''un d''autre');
select is(private.qui_recoit('Zohra', null, 'Hajer', '+21698204517'), '{"nom": "Zohra"}'::jsonb, 'un nom, joignable au numéro de la commande');
select is(private.qui_recoit('Zohra', '5531', 'Hajer', '+21698204517') ->> 'raison', 'recoit_telephone', 'un numéro illisible se dit');
select is(private.qui_recoit('Z', '55310882', 'Hajer', '+21698204517') ->> 'raison', 'recoit_nom', 'un nom d''une lettre aussi');

-- ---------------------------------------------------------------------
-- 2. La boutique corrige
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok($$ select pg_temp.modifie('{"nom": "X Y", "telephone": "98204517"}') $$, '42501', null, 'la préparation ne change pas le contact');
select tests.connecte('proprio_b');
select throws_ok($$ select pg_temp.modifie('{"nom": "X Y", "telephone": "98204517"}') $$, '42501', null, 'une autre boutique non plus');
select tests.connecte('confirm_a');
select is(pg_temp.modifie('{"nom": "Client A", "telephone": "20000001"}'), 'inchangee', 'le même contact : rien ne bouge');
select is(pg_temp.modifie('{"nom": "Client A", "telephone": "982045"}'), 'telephone', 'huit chiffres, sinon non');
select is(pg_temp.modifie('{"nom": "", "telephone": "98204517"}'), 'nom', 'un nom');
select is(pg_temp.modifie('{"nom": "Client A", "telephone": "98 204 517", "recoit_nom": "Zohra", "recoit_telephone": "55 310 882"}'), 'ok', 'le bon numéro, et la belle-mère qui reçoit');
reset role;
select is(pg_temp.contact(), 'Client A|+21698204517|Zohra|+21655310882', 'la commande porte les deux');
select is((pg_temp.dernier()).commentaire, 'Contact corrigé : Client A, +216 20 000 001 → Client A, +216 98 204 517 (reçoit : Zohra, +216 55 310 882)', 'l''historique dit l''avant et l''après');
select is((select telephone from public.clients where id = tests.id('fiche_client_a')), '+21620000001', 'sa fiche a un compte : son numéro ne bouge pas');
select is((select client_id from public.commandes where id = tests.id('commande_a')), tests.id('fiche_client_a'), 'et la commande reste la sienne');
select is(pg_temp.mails(), 'modifiee:a_envoyer', 'le client en est prévenu');

-- Le bordereau et la tournée : qui reçoit ; qui a commandé, en second.
select tests.connecte('proprio_a');
select is((select concat_ws('|', c ->> 'nom', c ->> 'telephone', c #>> '{commande_par,nom}', c #>> '{commande_par,telephone}')
             from jsonb_array_elements(public.gestion_bordereaux(tests.id('A'), array[pg_temp.num()]) -> 'commandes') c),
          'Zohra|+21655310882|Client A|+21698204517', 'le livreur a le numéro de celle qui ouvre');
select is(public.gestion_commande(tests.id('A'), pg_temp.num()) #>> '{livraison,nom}', 'Zohra', 'la fiche de la commande le dit');
select is(public.gestion_commande(tests.id('A'), pg_temp.num()) #>> '{contact,telephone}', '+21698204517', 'et garde le numéro de qui commande');
select is(jsonb_array_length(public.gestion_liste_commandes(tests.id('A'), 'toutes', 'zohra') -> 'commandes'), 1, 'on la cherche au nom de qui reçoit');
select is(jsonb_array_length(public.gestion_liste_commandes(tests.id('A'), 'toutes', '55310882') -> 'commandes'), 1, 'ou à son numéro');
select is(pg_temp.modifie('{"nom": "Client A", "telephone": "98204517", "recoit_nom": "", "recoit_telephone": ""}'), 'ok', 'finalement, elle-même');
select is((select c -> 'commande_par' from jsonb_array_elements(public.gestion_bordereaux(tests.id('A'), array[pg_temp.num()]) -> 'commandes') c), 'null'::jsonb, 'plus personne d''autre au bordereau');

-- Le client le lit dans son compte ; le suivi par numéro ne montre pas les numéros.
select tests.connecte('client_a');
select ok((select c -> 'changements' -> 0 ->> 'apres' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num()) like '%+216 98 204 517%', 'son compte dit ce qui a changé');
select tests.service();
select is((public.suivre_commande(tests.id('A'), pg_temp.num(), '98 204 517') -> 'changements' -> 0) - 'le', '{"quoi": "contact"}'::jsonb, 'le suivi dit qu''il a changé, sans le montrer');
select is(public.suivre_commande(tests.id('A'), pg_temp.num(), '20 000 001'), null, 'l''ancien numéro n''ouvre plus le suivi');
reset role;

-- Partie, on corrige encore ; livrée, non ; facturée, plus le nom.
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is((public.gestion_modifier_contact(tests.id('A'), pg_temp.num(), '{"nom": "Client A", "telephone": "98204518"}')) - 'ok', '{"partie": true, "inchangee": false, "colis_cree": false}'::jsonb, 'partie : corrigée, et l''écran dira de prévenir le livreur');
reset role;
insert into public.skanfact_envois (boutique_id, commande_id, entreprise, genre, cle, etat) values (tests.id('A'), tests.id('commande_a'), gen_random_uuid(), 'facture', 'k', 'fait');
select tests.connecte('proprio_a');
select is(pg_temp.modifie('{"nom": "Autre Nom", "telephone": "98204518"}'), 'facturee', 'facturée : le nom ne change plus');
select is(pg_temp.modifie('{"nom": "Client A", "telephone": "98204519"}'), 'ok', 'le téléphone, si');
reset role;
update public.commandes set statut = 'livree' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(pg_temp.modifie('{"nom": "Client A", "telephone": "98204517"}'), 'finie', 'livrée : plus rien à corriger');

-- ---------------------------------------------------------------------
-- 3. La fiche d'un client sans compte suit son numéro
-- ---------------------------------------------------------------------
select is(pg_temp.modifie('{"nom": "Sonia Ben Ali", "telephone": "22333444"}', 'commande_i'), 'ok', 'un invité, son numéro et son nom');
reset role;
select is((select nom || '|' || telephone from public.clients where id = tests.id('fiche_invite_a')), 'Sonia Ben Ali|+21622333444', 'sa fiche n''avait que cette commande : corrigée avec elle');
-- Une seconde commande sous ce numéro : le corriger sur l'une ne touche pas l'autre.
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes)
values (tests.nouvel_id('commande_j'), tests.id('A'), tests.id('fiche_invite_a'), 'Sonia Ben Ali', '+21622333444', '8 rue du Lac', 'Tunis', 'tunis', 50000, 50000);
create temp table avant as select nb_commandes as n from public.clients where id = tests.id('fiche_invite_a'); grant select on avant to public;
select tests.connecte('proprio_a');
select is(pg_temp.modifie('{"nom": "Sonia Ben Ali", "telephone": "22333445"}', 'commande_j'), 'ok', 'la seconde, un chiffre faux');
reset role;
select is((select telephone from public.clients where id = tests.id('fiche_invite_a')), '+21622333444', 'la fiche garde le numéro de la première');
select is((select cl.telephone || '|' || cl.nb_commandes from public.commandes c join public.clients cl on cl.id = c.client_id where c.id = tests.id('commande_j')), '+21622333445|1', 'la seconde a la sienne');
select is((select nb_commandes from public.clients where id = tests.id('fiche_invite_a')), (select n - 1 from avant), 'et les comptes suivent');
select tests.connecte('proprio_a');
select is(pg_temp.modifie('{"nom": "Sonia Ben Ali", "telephone": "22333444"}', 'commande_j'), 'ok', 'corrigée de nouveau');
reset role;
select is((select client_id from public.commandes where id = tests.id('commande_j')), tests.id('fiche_invite_a'), 'elle rejoint la fiche de ce numéro');

-- ---------------------------------------------------------------------
-- 4. Le client corrige : sa page « Merci », son compte, jamais le suivi
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.corriger_commande_passee(uuid, text, text, jsonb, boolean, bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public.corriger_commande_passee(uuid, text, text, jsonb, boolean, bigint)', 'execute'), 'la page « Merci » passe par le serveur');
select tests.service();
select is(public.corriger_commande_passee(tests.id('A'), pg_temp.num('commande_i'), repeat('cd', 32), '{"nom": "Pirate"}', true) ->> 'raison', 'introuvable', 'un autre jeton : introuvable');
select is(public.corriger_commande_passee(tests.id('A'), pg_temp.num('commande_i'), pg_temp.jeton(), '{"telephone": "2233"}', true) ->> 'raison', 'telephone', 'un numéro trop court');
select is(public.corriger_commande_passee(tests.id('A'), pg_temp.num('commande_i'), pg_temp.jeton(), '{"telephone": "22 333 446", "recoit_nom": "Mounir", "recoit_telephone": ""}', false, 95000) ->> 'enregistree', 'true', 'son numéro, et qui reçoit');
select is(public.commande_suivie(tests.id('A'), pg_temp.num('commande_i'), pg_temp.jeton()) #>> '{livraison,nom}', 'Mounir', 'la page le relit');
select is(public.commande_suivie(tests.id('A'), pg_temp.num('commande_i'), pg_temp.jeton()) ->> 'corrigeable', 'true', 'et peut encore se corriger');
reset role;
select is(pg_temp.contact('commande_i'), 'Sonia Ben Ali|+21622333446|Mounir|-', 'la commande a les deux');
select is((pg_temp.dernier('commande_i')).commentaire, 'Corrigée par le client : Sonia Ben Ali, +216 22 333 444 → Sonia Ben Ali, +216 22 333 446 (reçoit : Mounir)', 'l''historique ne redit pas l''adresse qui n''a pas bougé');
select is((select message from public.commande_demandes where commande_id = tests.id('commande_i') and genre = 'correction'), 'Sonia Ben Ali, +216 22 333 446 (reçoit : Mounir)', 'la boutique le lit dans « Aujourd''hui »');
select is(pg_temp.mails('commande_i'), 'modifiee:a_envoyer', 'et la cliente le reçoit par e-mail');

select tests.service();
select is(public.corriger_commande_suivie(tests.id('A'), pg_temp.num('commande_i'), '22 333 446', '{"telephone": "55 555 555"}', true) ->> 'raison', 'telephone_suivi', 'au suivi, entré avec ce numéro, on ne le change pas');
select is(public.corriger_commande_suivie(tests.id('A'), pg_temp.num('commande_i'), '22 333 446', '{"telephone": "22 333 446", "ligne1": "9 rue du Lac", "ville": "Tunis", "gouvernorat": "tunis"}', false,
  (public.corriger_commande_suivie(tests.id('A'), pg_temp.num('commande_i'), '22 333 446', '{"ligne1": "9 rue du Lac", "ville": "Tunis", "gouvernorat": "tunis"}', true) ->> 'total_millimes')::bigint) ->> 'demande', 'true', 'l''adresse, si : sans compte, la boutique l''applique (N062, test 340)');
reset role;
select is((select voie || '|' || message from public.commande_demandes where commande_id = tests.id('commande_i') and genre = 'a_corriger'), 'suivi|9 rue du Lac, Tunis', 'la demande sait qu''elle vient du suivi');
select is(pg_temp.contact('commande_i'), 'Sonia Ben Ali|+21622333446|Mounir|-', 'qui reçoit n''a pas bougé');
select is((select detail -> -1 ->> 'par' from public.courriels_commandes where commande_id = tests.id('commande_i') and evenement = 'modifiee'), 'client', 'l''e-mail sait que ce n''est pas la boutique');
select tests.connecte('proprio_a');
select ok(not exists (select 1 from jsonb_array_elements(public.gestion_prevenir(tests.id('A'), pg_temp.num('commande_i')) -> 'sujets') s where s ->> 'sujet' = 'modifiee' and s ->> 'reste' = 'true'), 'la boutique n''a pas à prévenir la cliente de ce qu''elle a corrigé elle-même');
reset role;
update public.clients set niveau_risque = 'bloque' where id = tests.id('fiche_client_ab_a');
select tests.service();
select is(public.corriger_commande_passee(tests.id('A'), pg_temp.num('commande_i'), pg_temp.jeton(), '{"telephone": "20 000 002"}', true) ->> 'raison', 'telephone_refuse', 'pas vers un numéro que la boutique a bloqué');
reset role;

-- Le carnet d'adresses : intact, sauf s'il le demande.
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes)
values (tests.nouvel_id('commande_k'), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 50000, 50000);
select tests.connecte('client_a');
select is((select public.corriger_ma_commande(tests.id('A'), pg_temp.num('commande_k'), x.c, false, (public.corriger_ma_commande(tests.id('A'), pg_temp.num('commande_k'), x.c, true) ->> 'total_millimes')::bigint) ->> 'enregistree'
             from (values ('{"ligne1": "Hôpital, bureau 12", "ville": "Tunis", "gouvernorat": "tunis", "telephone": "98 204 517"}'::jsonb)) x(c)), 'true', 'cette commande-ci au travail');
reset role;
select is((select ligne1 from public.adresses where client_id = tests.id('fiche_client_a')), '1 rue de Rome', 'son adresse à la maison reste dans son carnet');
select is(pg_temp.contact('commande_k'), 'Client A|+21698204517|-|-', 'le numéro se corrige depuis le compte');

-- ---------------------------------------------------------------------
-- 5. Commander pour quelqu'un d'autre
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
create temp table saisie as select public.gestion_saisir_commande(tests.id('A'), 'cle-de-test-313-saisie', 'telephone', '{"nom": "Hajer M.", "telephone": "98 111 222"}',
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)),
  '{"mode": "domicile", "ligne1": "3 rue des Pins", "ville": "Tunis", "gouvernorat": "tunis", "recoit_nom": "Zohra", "recoit_telephone": "55 310 882"}', '{}', false, null, 195000) as r;
reset role;
select is((select concat_ws('|', contact_nom, livraison_nom, livraison_telephone) from public.commandes where numero = (select r ->> 'numero' from saisie) and boutique_id = tests.id('A')),
  'Hajer M.|Zohra|+21655310882', 'prise au téléphone, un cadeau');

-- La vitrine : la même chose, et le carnet garde l'adresse à son nom à elle, sans la prendre pour la sienne.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('plaid'), tests.id('A'), 'plaid-313', 'Plaid', true);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('v_plaid'), tests.id('A'), tests.id('plaid'), 'PLAID', '{}', 189000, 5);
delete from public.adresses where client_id = tests.id('fiche_client_a');
create function pg_temp.achete(p_cle text, p_recoit jsonb) returns jsonb language sql as $$
  select public.passer_commande(tests.id('A'), 'cle-313-' || rpad(p_cle, 12, '0'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_plaid'), 'quantite', 1)),
    '{"nom": "Client A", "telephone": "20000001", "accepte_conditions": true}', '{"ligne1": "3 rue des Pins", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb || p_recoit, 195000) $$;
create temp table cadeau (r jsonb); grant all on cadeau to authenticated;
select tests.connecte('client_a');
select set_config('skanecom.geste_systeme', 'on', true);
insert into cadeau select pg_temp.achete('cadeau', '{"recoit_nom": "Maman", "recoit_telephone": "24 555 666"}');
reset role;
select is((select concat_ws('|', contact_nom, contact_telephone, livraison_nom, livraison_telephone) from public.commandes where boutique_id = tests.id('A') and numero = (select r ->> 'numero' from cadeau)),
  'Client A|+21620000001|Maman|+21624555666', 'sur la vitrine, pour sa mère');
select is((select concat_ws('|', nom_destinataire, telephone, par_defaut) from public.adresses where client_id = tests.id('fiche_client_a')), 'Maman|+21624555666|f', 'le carnet garde celle de sa mère, pas comme la sienne');

-- L'échange suit : la même personne, le mot du client, et la note de l'échange.
insert into tests.ids (nom, id) select 'cadeau', id from public.commandes where boutique_id = tests.id('A') and numero = (select r ->> 'numero' from cadeau);
insert into tests.ids (nom, id) select 'ligne_cadeau', id from public.commande_lignes where commande_id = tests.id('cadeau');
update public.commandes set statut = 'confirmee', note_client = 'Appelez après 14 h', consigne_livreur = '2e étage' where id = tests.id('cadeau');
update public.commandes set statut = 'expediee' where id = tests.id('cadeau');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('cadeau');
create temp table ech (r jsonb); grant all on ech to authenticated;
select tests.connecte('proprio_a');
insert into ech select public.gestion_echanger(tests.id('A'), pg_temp.num('cadeau'), 'cle-313-echange-000', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('ligne_cadeau'), 'quantite', 1, 'remettre', false)),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('v_plaid'), 'quantite', 1)), 'defaut', 'La poignée est cassée', '{"mode": "envoi", "piece": "livreur"}', '{}', false, 0, 0);
reset role;
select is((select concat_ws('|', livraison_nom, livraison_telephone, note_client, consigne_livreur, note_interne) from public.commandes where echange_de = tests.id('cadeau')),
  'Maman|+21624555666|Appelez après 14 h|2e étage|La poignée est cassée', 'l''échange part chez la même personne, avec les mêmes mots');

select * from finish();
rollback;
