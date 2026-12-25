-- =====================================================================
-- 340 · Au suivi sans compte, on ne change plus rien et on ne lit plus ce
--       qui est privé (alpha, clients N062 ; …_suivi_sans_compte)
-- =====================================================================
begin;
\ir outils.psql

select plan(61);

create function pg_temp.num(p text default 'commande_a') returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.etat(p text default 'commande_a') returns text language sql security definer as $$
  select concat_ws('|', statut, contact_nom, livraison_ligne1, livraison_ville, coalesce(livraison_nom, '-'), total_millimes) from public.commandes where id = tests.id(p) $$;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.corrige(p text, p_champs jsonb, p_simuler boolean default true, p_total bigint default null) returns jsonb language sql as $$
  select public.corriger_commande_suivie(tests.id('A'), pg_temp.num(p), '20 000 001', p_champs, p_simuler, p_total) $$;
create function pg_temp.vue(p text default 'commande_a') returns jsonb language sql as $$ select public.suivre_commande(tests.id('A'), pg_temp.num(p), '20 000 001') $$;
create function pg_temp.demande(p text, p_genre text) returns public.commande_demandes language sql security definer as $$
  select d.* from public.commande_demandes d where d.commande_id = tests.id(p) and d.genre = p_genre order by d.traitee_le nulls first, d.cree_le desc limit 1 $$;

select pg_temp.regle('commande.courriel_equipe', 'true');
select pg_temp.regle('commande.courriels_client', 'true');
select pg_temp.regle('commande.annulation_client', 'true');
select pg_temp.regle('commande.messages_client', '"sms"');
-- Moncef : la même boutique, le même téléphone, sans compte ; sa femme reçoit le colis.
insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('fiche_moncef'), tests.id('A'), 'Moncef Ayari', '+21620318745');
insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_nom, livraison_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
  values (tests.nouvel_id('moncef'), tests.id('A'), tests.id('fiche_moncef'), 'recue', 'Moncef Ayari', '+21620000001', 'Salma Ayari', '+21655310882', '27 rue Ibn El Jazzar', 'Tunis', 'tunis', 35000, 8000, 43000);
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.id('A'), tests.id('moncef'), tests.id('variante_a'), 'Valise cabine', 35000, 1, 35000);
create temporary table t as select pg_temp.etat() as compte, pg_temp.etat('moncef') as moncef; grant select on t to public;

-- ---------------------------------------------------------------------
-- 1. La commande d'un compte : se connecter
-- ---------------------------------------------------------------------
set local role service_role;
select is(pg_temp.corrige('commande_a', '{"nom": "Pirate"}') ->> 'raison', 'connexion', 'corriger : se connecter, même pour regarder le nouveau total');
select is(pg_temp.corrige('commande_a', '{"ligne1": "1 rue du Pirate", "ville": "Sousse", "gouvernorat": "sousse"}', false, 197000) ->> 'raison', 'connexion', 'une autre adresse : non plus');
select is(public.annuler_suivie(tests.id('A'), pg_temp.num(), '20 000 001') ->> 'raison', 'connexion', 'annuler : se connecter, même quand la boutique laisse les clients annuler');
select is(pg_temp.corrige('commande_a', '{}') ->> 'raison', 'connexion', 'rien d''écrit : la même réponse');
select is(pg_temp.vue() ->> 'compte', 'true', 'le suivi le dit : c''est la commande d''un compte');
select is(pg_temp.vue() ->> 'corrigeable', 'true', 'et qu''elle se corrige encore, une fois connecté');
select is(public.demander_suivie(tests.id('A'), pg_temp.num(), '20 000 001', '{"genre": "message", "message": "Livrez au 12 rue de Gabès."}') ->> 'ok', 'true', 'laisser un message reste ouvert');
reset role;
select is(pg_temp.etat(), (select compte from t), 'la commande n''a pas bougé d''un millime');
select is((pg_temp.demande('commande_a', 'message')).voie, 'suivi', 'le message dit d''où il vient');
select tests.connecte('client_a');
select is(public.corriger_ma_commande(tests.id('A'), pg_temp.num(), '{"nom": "Client Abc"}', false, (public.corriger_ma_commande(tests.id('A'), pg_temp.num(), '{"nom": "Client Abc"}', true) ->> 'total_millimes')::bigint) ->> 'enregistree', 'true', 'connecté, il la corrige toujours');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), '{"genre": "message", "message": "Je suis au bureau."}') ->> 'ok', 'true', 'et ajoute un mot');
reset role;
select is((pg_temp.demande('commande_a', 'message')).voie, 'suivi', 'l''ensemble garde sa provenance : on vérifie avant de s''y fier');

-- ---------------------------------------------------------------------
-- 2. Le navigateur qui vient de commander garde ses droits
-- ---------------------------------------------------------------------
update public.commandes set jeton_suivi_hash = sha256(convert_to(repeat('ab', 32), 'UTF8')) where id = tests.id('commande_a');
set local role service_role;
select is(public.corriger_commande_passee(tests.id('A'), pg_temp.num(), repeat('ab', 32), '{"nom": "Client Abcd", "recoit_nom": "Mounir", "recoit_telephone": ""}', true) ->> 'ok', 'true', 'la page « merci » corrige, celui qui reçoit compris');

-- ---------------------------------------------------------------------
-- 3. Sans compte : une demande, que la boutique applique
-- ---------------------------------------------------------------------
select is(pg_temp.corrige('moncef', '{"recoit_nom": "Pirate", "recoit_telephone": "55 555 555"}') ->> 'raison', 'recoit_suivi', 'qui reçoit ne se change pas au suivi');
select is(pg_temp.corrige('moncef', '{"recoit_nom": ""}') ->> 'raison', 'recoit_suivi', 'ni ne s''efface');
select is(pg_temp.corrige('moncef', '{"ligne1": "1", "ville": "Sousse", "gouvernorat": "sousse"}') ->> 'raison', 'ligne1', 'les mêmes contrôles qu''avant');
create temporary table s as select pg_temp.corrige('moncef', '{"nom": "Moncef Ayari", "ligne1": "1 rue du Port", "ville": "Sousse", "gouvernorat": "sousse"}') as r; grant select on s to public;
select is((select r ->> 'demande' from s), 'true', 'le nouveau total se lit d''abord, et la page sait que ce sera une demande');
select is(pg_temp.corrige('moncef', '{"nom": "Moncef Ayari", "ligne1": "1 rue du Port", "ville": "Sousse", "gouvernorat": "sousse"}', false, 1) ->> 'enregistree', 'false', 'un autre total que celui qu''il a lu : rien ne part');
select is(pg_temp.corrige('moncef', '{"nom": "Moncef Ayari", "ligne1": "1 rue du Port", "ville": "Sousse", "gouvernorat": "sousse"}', false, (select (r ->> 'total_millimes')::bigint from s)) - 'total_millimes',
  '{"ok": true, "enregistree": true, "demande": true}'::jsonb, 'envoyée');
reset role;
select is(pg_temp.etat('moncef'), (select moncef from t), 'la commande de Moncef n''a pas bougé : ni l''adresse, ni le total, ni Salma');
select is((select count(*)::int from public.courriels_commandes where commande_id = tests.id('moncef') and evenement = 'modifiee'), 0, 'et on ne lui dit pas qu''elle a changé');
select is((pg_temp.demande('moncef', 'a_corriger')).message, 'Moncef Ayari, 1 rue du Port, Sousse', 'la boutique lit ce qui est demandé');
select is((select detail -> -1 ->> 'genre' from public.courriels_commandes where commande_id = tests.id('moncef') and evenement = 'equipe_demande'), 'a_corriger', 'elle en est prévenue');
set local role service_role;
select is(pg_temp.vue('moncef') ->> 'compte', 'false', 'le suivi sait qu''il n''a pas de compte');
select is(pg_temp.vue('moncef') -> 'demandes' -> 0 ->> 'genre', 'a_corriger', 'et dit que la correction est demandée');
select is(pg_temp.vue('moncef') -> 'demandes' -> 0 -> 'message', 'null'::jsonb, 'sans redire l''adresse');
-- L'équipe la lit, avec ce qu'elle changerait.
select tests.connecte('confirm_a');
create temporary table lue as select d from jsonb_array_elements(public.gestion_demandes_commande(tests.id('A'), pg_temp.num('moncef'))) d; grant select on lue to public;
select is((select concat_ws('|', d ->> 'voie', d ->> 'compte', d ->> 'courriel') from lue), 'suivi|false|false', 'elle lit d''où vient la demande, et que Moncef n''a ni compte ni e-mail');
select is((select (d #>> '{effet,total_millimes}')::bigint from lue), (select (r ->> 'total_millimes')::bigint from s), 'et le total que cela ferait');
select is(public.gestion_suites(tests.id('A')) #>> '{a_corriger,numero}', pg_temp.num('moncef'), 'Aujourd''hui le montre');
select ok(public.gestion_signes(tests.id('A'), array[pg_temp.num('moncef')]) -> pg_temp.num('moncef') ? 'demande_a_corriger', 'la liste aussi');
-- Redemandée pendant l'appel : on n'applique pas ce qu'on n'a pas lu.
set local role service_role;
select is(pg_temp.corrige('moncef', '{"ligne1": "9 rue du Lac", "ville": "Tunis", "gouvernorat": "tunis"}', false, 43000) ->> 'demande', 'true', 'demandée autrement');
select tests.connecte('confirm_a');
select throws_like($$ select public.gestion_appliquer_demande(tests.id('A'), (pg_temp.demande('moncef', 'a_corriger')).id, (select (d ->> 'cree_le')::timestamptz from lue), 43000) $$, '%a changé entre-temps%', 'la demande lue n''est plus celle-là : relire');
select throws_like($$ select public.gestion_appliquer_demande(tests.id('A'), (pg_temp.demande('moncef', 'a_corriger')).id, (pg_temp.demande('moncef', 'a_corriger')).cree_le, 1) $$, '%total a changé%', 'un autre total que celui lu : non');
select tests.connecte('prepa_a');
select throws_ok($$ select public.gestion_appliquer_demande(tests.id('A'), (pg_temp.demande('moncef', 'a_corriger')).id, (pg_temp.demande('moncef', 'a_corriger')).cree_le, 43000) $$, '42501', null, 'la préparation n''applique pas');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_appliquer_demande(tests.id('A'), (pg_temp.demande('moncef', 'a_corriger')).id, (pg_temp.demande('moncef', 'a_corriger')).cree_le, 43000) $$, '42501', null, 'ni une autre boutique');
select tests.connecte('confirm_a');
select is(public.gestion_appliquer_demande(tests.id('A'), (pg_temp.demande('moncef', 'a_corriger')).id, (pg_temp.demande('moncef', 'a_corriger')).cree_le, 43000) ->> 'ok', 'true', 'Moncef rappelé : c''est bien lui, elle applique');
reset role;
select is(pg_temp.etat('moncef'), 'recue|Moncef Ayari|9 rue du Lac|Tunis|Salma Ayari|43000', 'l''adresse est corrigée, Salma reçoit toujours');
select is((select concat_ws('|', left(commentaire, 33), auteur_id = tests.id('confirm_a'), detail ->> 'par', detail ->> 'voie') from public.commande_evenements where commande_id = tests.id('moncef') and detail ->> 'quoi' is not null), 'Corrigée à la demande du client :|t|client|demande', 'l''historique dit à la demande de qui, et qui l''a appliquée');
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('moncef') and genre = 'correction'), 0, 'la boutique ne se prévient pas de ce qu''elle vient de faire');
select is((select issue from pg_temp.demande('moncef', 'a_corriger')), 'acceptee', 'la demande est refermée');
select is((select count(*)::int from public.messages_commandes where commande_id = tests.id('moncef') and evenement = 'modifiee'), 1, 'et le vrai Moncef reçoit un SMS');
select tests.connecte('confirm_a');
select throws_like($$ select public.gestion_appliquer_demande(tests.id('A'), (pg_temp.demande('moncef', 'a_corriger')).id, (pg_temp.demande('moncef', 'a_corriger')).cree_le, 43000) $$, '%déjà occupé%', 'deux clics : une correction');

-- Annuler : une demande aussi.
set local role service_role;
select is(public.annuler_suivie(tests.id('A'), pg_temp.num('moncef'), '20 000 001'), '{"ok": true, "demande": true}'::jsonb, 'annuler sans compte : on le demande');
select is(public.annuler_suivie(tests.id('A'), pg_temp.num('moncef'), '20 000 001') ->> 'ok', 'true', 'deux clics : une demande');
select is(pg_temp.vue('moncef') ->> 'statut', 'recue', 'rien n''est annulé');
select is(pg_temp.vue('moncef') -> 'annulable_des', 'null'::jsonb, 'et le suivi ne promet pas qu''il pourra le faire seul');
select tests.connecte('confirm_a');
select is(public.gestion_appliquer_demande(tests.id('A'), (pg_temp.demande('moncef', 'a_annuler')).id, (pg_temp.demande('moncef', 'a_annuler')).cree_le) ->> 'ok', 'true', 'rappelé, elle l''annule');
reset role;
select is((select statut || '|' || (private.annulation_dite(c) ->> 'par') from public.commandes c where id = tests.id('moncef')), 'annulee|demande', 'annulée sur une demande du suivi : on ne dit pas « par le client », rien ne dit que c''était lui (N079)');

-- ---------------------------------------------------------------------
-- 4. Le suivi ne lit plus ce qui est privé
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select is(public.gestion_repondre_demande(tests.id('A'), (pg_temp.demande('commande_a', 'message')).id, 'Votre avoir : AVOIR-9EEFF9B1BF. Livré 27 rue Ibn El Jazzar.') ->> 'ok', 'true', 'la boutique répond, et cite l''adresse et un code');
reset role;
update public.commandes set echange_de = tests.id('commande_ab_a') where id = tests.id('moncef');
insert into public.commande_remboursements (boutique_id, commande_id, echange_id, mode, montant_millimes) values (tests.id('A'), tests.id('commande_ab_a'), tests.id('moncef'), 'avoir', 5000);
update public.commandes set motif_annulation = 'Vous n''habitez plus rue Ibn El Jazzar' where id = tests.id('moncef');
select tests.anonyme();
select ok(pg_temp.vue()::text !~ 'AVOIR|Jazzar|Gabès|bureau', 'ni ce qu''il a écrit, ni ce qu''on lui a répondu, ni un code');
select is(pg_temp.vue() #>> '{demandes,0,repondue}', 'true', 'on dit seulement que la boutique a répondu');
select is(pg_temp.vue() ->> 'reponse_ou', 'compte', 'et où le lire : dans son compte');
select is(pg_temp.vue('moncef') ->> 'reponse_ou', 'boutique', 'sans compte ni e-mail : auprès de la boutique');
select is(pg_temp.vue('moncef') -> 'rendu', '{"mode": "avoir", "deduit_millimes": 0, "montant_millimes": 5000}'::jsonb, 'un avoir rendu : son montant, jamais son code');
select is(pg_temp.vue('moncef') -> 'annulation', '{"par": "boutique"}'::jsonb, 'le motif écrit par la boutique ne s''y lit pas');
select ok(not (pg_temp.vue() ? 'retractation_reponses'), 'ni ce qu''elle a répondu à une rétractation');
select ok(pg_temp.vue()::text !~ 'Mounir|Salma', 'ni qui reçoit');
select ok(not exists (select 1 from jsonb_array_elements(coalesce(pg_temp.vue('moncef') #> '{facture,documents}', '[]')) d where d ? 'jeton'), 'ni le lien de sa facture');
select tests.connecte('client_a');
select ok((select c::text from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num()) ~ 'AVOIR-9EEFF9B1BF', 'dans son compte, il lit tout');

-- ---------------------------------------------------------------------
-- 5. Les portes
-- ---------------------------------------------------------------------
reset role;
select ok(not has_function_privilege('anon', 'public.gestion_appliquer_demande(uuid, uuid, timestamptz, bigint)', 'execute'), 'appliquer : jamais sans compte');
select is((select array_agg(p.proname::text order by 1) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
            and pg_get_function_arguments(p.oid) ~ 'p_numero' and pg_get_function_arguments(p.oid) ~ 'p_telephone'), '{suivre_commande}'::text[], 'une seule fonction ouverte à tous prend un numéro et un téléphone, et elle ne fait que lire');

select * from finish();
rollback;
