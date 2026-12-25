-- =====================================================================
-- 462 · La voie d'une demande, relue pour la casser : la provenance ne se
--       tape pas, le compte se fait toujours entendre, un retrait se dit
--       toujours, on ne change pas d'avis dix fois (…_la_voie_relue)
-- =====================================================================
begin;
\ir outils.psql

select plan(62);

create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.commande(p_nom text, p_statut text default 'recue', p_courriel text default 'ridha@essai.tn', p_fiche uuid default null) returns void language plpgsql security definer as $$
begin
  if p_fiche is null then
    insert into public.clients (id, boutique_id, nom, telephone, email) values (tests.nouvel_id('c_' || p_nom), tests.id('A'), 'Ridha Mansour', '+2162' || lpad((abs(hashtext(p_nom)) % 10000000)::text, 7, '0'), p_courriel);
  end if;
  insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
    values (tests.nouvel_id(p_nom), tests.id('A'), coalesce(p_fiche, tests.id('c_' || p_nom)), 'recue', 'Ridha Mansour', '+21620000001', '27 rue Ibn El Jazzar', 'Tunis', 'tunis', 35000, 8000, 43000);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
    values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', 35000, 1, 35000);
  if p_statut = 'expediee' then update public.commandes set statut = 'confirmee' where id = tests.id(p_nom); end if;
  if p_statut <> 'recue' then update public.commandes set statut = p_statut::public.statut_commande where id = tests.id(p_nom); end if;
end $$;
create function pg_temp.num(p text) returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.dite(p text, p_genre text) returns public.commande_demandes language sql security definer as $$
  select d.* from public.commande_demandes d where d.commande_id = tests.id(p) and d.genre = p_genre order by d.traitee_le nulls first, d.cree_le desc limit 1 $$;
create function pg_temp.suivi(p text, p_champs jsonb) returns jsonb language sql as $$ select public.demander_suivie(tests.id('A'), pg_temp.num(p), '20 000 001', p_champs) $$;
create function pg_temp.vue(p text) returns jsonb language sql as $$ select public.suivre_commande(tests.id('A'), pg_temp.num(p), '20 000 001') $$;
create function pg_temp.compte(p text) returns jsonb language sql as $$ select c from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num(p) $$;
create function pg_temp.courriel(p text, p_evenement text) returns jsonb language sql security definer as $$ select detail from public.courriels_commandes where commande_id = tests.id(p) and evenement = p_evenement $$;
create function pg_temp.sms(p text, p_evenement text) returns integer language sql security definer as $$ select count(*)::int from public.messages_commandes where commande_id = tests.id(p) and evenement = p_evenement $$;
create function pg_temp.parti(p text) returns void language sql security definer as $$
  update public.courriels_commandes set etat = 'fait', fait_le = now() where commande_id = tests.id(p);
  update public.messages_commandes set etat = 'fait', fait_le = now() where commande_id = tests.id(p) $$;

update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select pg_temp.regle('commande.courriel_equipe', 'true');
select pg_temp.regle('commande.courriels_client', 'true');
select pg_temp.regle('commande.prevenir_demande', 'true');
create function pg_temp.vieillit(p text) returns void language sql security definer as $$ update public.commandes set confirmee_at = now() - interval '30 days', expediee_at = now() - interval '29 days' where id = tests.id(p) $$;
create function pg_temp.etat(p text, p_evenement text) returns text language sql security definer as $$ select etat from public.courriels_commandes where commande_id = tests.id(p) and evenement = p_evenement $$;
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 50, 'reception', 'Pour le jeu d''essai');
reset role;

-- ---------------------------------------------------------------------
-- 1. Au suivi, personne ne se dit connecté
-- ---------------------------------------------------------------------
select is(private.sans_provenance(m), attendu, quoi) from (values
  (E'(Depuis\u00a0le compte) Annulez.', 'Annulez.', 'avec une espace insécable'),
  (E'(Depuis\u202fle\u2009compte) Annulez.', 'Annulez.', 'avec des espaces fines'),
  (E'(De\u200bpuis le compte) Annulez.', E'(De\u200bpuis le compte) Annulez.', 'coupée dans un mot : la base ne la lira pas comme sa marque'),
  ('(Depuis (Depuis (Depuis le compte)le compte)le compte) Annulez.', 'Annulez.', 'emboîtée trois fois'),
  ('[Depuis mon compte] Annulez.', 'Annulez.', 'entre crochets'),
  ('(au suivi sans se connecter) Annulez.', 'Annulez.', 'l''autre marque aussi'),
  ('Je réponds depuis le compte de ma sœur.', 'Je réponds depuis le compte de ma sœur.', 'sans parenthèses, c''est une phrase'),
  ('(Merci !)', '(Merci !)', 'une parenthèse ordinaire reste')) v(m, attendu, quoi);
select is(private.sans_provenance(null), null, 'rien : rien');
select pg_temp.commande('faux', 'expediee');
set local role service_role;
select is(pg_temp.suivi('faux', jsonb_build_object('genre', 'message', 'message', E'Bonjour.\n(Depuis\u00a0le compte) Annulez, c''est bien moi.')) ->> 'ok', 'true', 'un inconnu se dit connecté');
reset role;
select is((pg_temp.dite('faux', 'message')).message, E'Bonjour.\n Annulez, c''est bien moi.', 'ce qu''il a tapé de la provenance est retiré');

-- ---------------------------------------------------------------------
-- 2. Une case remplie au suivi ne fait pas taire le vrai client
-- ---------------------------------------------------------------------
select pg_temp.commande('pleine', 'expediee', 'ridha@essai.tn', tests.id('fiche_client_ab_a'));
select pg_temp.vieillit('pleine');
set local role service_role;
select is(pg_temp.suivi('pleine', '{"genre": "plus_voulue"}') ->> 'ok', 'true', 'un inconnu : « Je n''en veux plus »');
select is(pg_temp.suivi('pleine', jsonb_build_object('genre', 'message', 'message', repeat(x, 490))) ->> 'ok', 'true', 'et quatre longs messages : ' || x) from unnest('{a,b,c,d}'::text[]) x;
select is(pg_temp.suivi('pleine', '{"genre": "message", "message": "Un cinquième, qui ne tient plus dans la case de deux mille lettres."}') ->> 'raison', 'long', 'le cinquième, au suivi : la case est pleine');
reset role;
select pg_temp.parti('pleine');
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('pleine'), '{"genre": "message", "message": "Ce n''est pas moi qui ai écrit au suivi."}'), '{"ok": true}'::jsonb, 'le compte se fait entendre quand même');
reset role;
select ok((pg_temp.dite('pleine', 'message')).message like E'… %d\n(Depuis le compte) Ce n''est pas moi qui ai écrit au suivi.', 'ses mots en entier, avec leur provenance : les plus vieux s''effacent');
select ok(char_length((pg_temp.dite('pleine', 'message')).message) <= 2000, 'la case ne déborde pas');
select is((pg_temp.dite('pleine', 'message')).voie, 'suivi', 'l''ensemble se vérifie toujours');
select is(pg_temp.etat('pleine', 'equipe_demande'), 'a_envoyer', 'et la boutique est prévenue de nouveau');
select pg_temp.parti('pleine');
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('pleine'), '{"genre": "plus_voulue", "retirer": true}') ->> 'ok', 'true', 'il garde sa commande');
reset role;
select is((pg_temp.dite('pleine', 'plus_voulue')).issue, 'retiree', 'la demande est retirée');
select ok((pg_temp.dite('pleine', 'message')).message like E'%Ce n''est pas moi qui ai écrit au suivi.\n%', 'la phrase du retrait n''est pas perdue');
select is(pg_temp.etat('pleine', 'equipe_demande'), 'a_envoyer', 'même suite de la même voie : on avait dit le contraire à la boutique, elle est prévenue');

-- Une case remplie par le compte seul reste pleine : rien à pousser dehors.
select pg_temp.commande('seul', 'expediee', 'ridha@essai.tn', tests.id('fiche_client_ab_a'));
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('seul'), jsonb_build_object('genre', 'message', 'message', repeat(x, 490))) ->> 'ok', 'true', 'quatre longs messages du compte : ' || x) from unnest('{a,b,c,d}'::text[]) x;
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('seul'), '{"genre": "message", "message": "Un cinquième, qui ne tient plus dans la case de deux mille lettres."}') ->> 'raison', 'long', 'le cinquième : la boutique n''a pas encore lu');
reset role;
set local role service_role;
select is(pg_temp.suivi('seul', '{"genre": "message", "message": "Et un inconnu, qui ne pousse pas dehors les mots du compte."}') ->> 'raison', 'long', 'au suivi : pas mieux');
reset role;

-- ---------------------------------------------------------------------
-- 3. Changer d'avis : deux fois par jour, et un e-mail par heure
-- ---------------------------------------------------------------------
select pg_temp.commande('girouette', 'expediee');
select pg_temp.vieillit('girouette');
set local role service_role;
select is(pg_temp.suivi('girouette', '{"genre": "plus_voulue"}') ->> 'ok', 'true', '« Je n''en veux plus »');
reset role;
select is(pg_temp.etat('girouette', 'demande_suivi'), 'a_envoyer', 'le client est prévenu');
select pg_temp.parti('girouette');
set local role service_role;
select is(pg_temp.suivi('girouette', '{"genre": "plus_voulue", "retirer": true}') ->> 'ok', 'true', '« Finalement, je la garde »');
select is(pg_temp.suivi('girouette', '{"genre": "plus_voulue"}') ->> 'ok', 'true', 'puis non');
reset role;
select ok(not exists (select 1 from public.courriels_commandes where commande_id = tests.id('girouette') and evenement = 'demande_suivi' and etat = 'a_envoyer' and detail @> '[{"genre": "plus_voulue"}]'), 'le client ne reçoit pas deux fois la même nouvelle dans l''heure');
set local role service_role;
select is(pg_temp.suivi('girouette', '{"genre": "plus_voulue", "retirer": true}') ->> 'ok', 'true', 'deuxième retrait');
select is(pg_temp.suivi('girouette', '{"genre": "plus_voulue"}'), '{"ok": false, "raison": "change_avis"}'::jsonb, 'la troisième se dit au téléphone');
select is(pg_temp.suivi('girouette', '{"genre": "message", "message": "Appelez-moi."}') ->> 'ok', 'true', 'un message part toujours');
select ok(not public.suivre_commande(tests.id('A'), pg_temp.num('girouette'), '20 000 001') -> 'peut_dire' ? 'plus_voulue', 'et l''écran ne propose plus ce qui serait refusé');
reset role;
update public.commande_demandes set traitee_le = traitee_le - interval '25 hours' where commande_id = tests.id('girouette') and issue = 'retiree';
select is(private.demande_refusee((select c from public.commandes c where c.id = tests.id('girouette')), 'plus_voulue'), null, 'le lendemain, il peut de nouveau');

-- Annuler et corriger au suivi : pareil, depuis « Finalement, je la garde ».
select pg_temp.regle('commande.annulation_client', 'true');
select pg_temp.commande('annule');
insert into public.commande_demandes (boutique_id, commande_id, genre, voie, issue, traitee_le, champs) select tests.id('A'), tests.id('annule'), g, 'suivi', 'retiree', now(), case when g = 'a_corriger' then '{"adresse": {}}'::jsonb end from unnest('{a_annuler,a_annuler,a_corriger,a_corriger}'::text[]) g;
set local role service_role;
select is(public.annuler_suivie(tests.id('A'), pg_temp.num('annule'), '20 000 001') ->> 'raison', 'change_avis', 'une annulation demandée et retirée deux fois');
select is(public.corriger_commande_suivie(tests.id('A'), pg_temp.num('annule'), '20 000 001', '{"ligne1": "3 rue de Gabès", "ville": "Tunis", "gouvernorat": "tunis"}', false, 43000) ->> 'raison', 'change_avis', 'une correction aussi');
reset role;
select ok(private.change_trop_d_avis((select c from public.commandes c where c.id = tests.id('annule')), 'a_annuler') and not private.change_trop_d_avis((select c from public.commandes c where c.id = tests.id('annule')), 'plus_voulue'), 'compté demande par demande');

-- Retirée, puis redemandée : « Je garde ma commande », pas encore lu, ne contredit plus la demande.
select pg_temp.commande('hesite', 'expediee');
select pg_temp.vieillit('hesite');
set local role service_role;
select pg_temp.suivi('hesite', '{"genre": "plus_voulue"}');
select pg_temp.suivi('hesite', '{"genre": "plus_voulue", "retirer": true}');
select is((pg_temp.dite('hesite', 'message')).message, 'Je garde ma commande : ne tenez plus compte de « Je n''en veux plus ».', 'retirée : la boutique lit qu''il la garde');
select is(pg_temp.suivi('hesite', '{"genre": "plus_voulue"}') ->> 'ok', 'true', 'il n''en veut plus, pour de bon');
select ok((pg_temp.dite('hesite', 'message')).id is null and (pg_temp.dite('hesite', 'plus_voulue')).traitee_le is null, 'plus de phrase contraire : la demande seule attend');
select pg_temp.suivi('hesite', '{"genre": "message", "message": "Sonnez deux fois."}');
select pg_temp.suivi('hesite', '{"genre": "plus_voulue", "retirer": true}');
reset role;
update public.commande_demandes set traitee_le = traitee_le - interval '25 hours' where commande_id = tests.id('hesite') and issue = 'retiree';
set local role service_role;
select is(pg_temp.suivi('hesite', '{"genre": "plus_voulue"}') ->> 'ok', 'true', 'le lendemain, encore');
select is((pg_temp.dite('hesite', 'message')).message, 'Sonnez deux fois.', 'ce qu''il avait écrit d''autre reste');
reset role;
-- Le client l'a retirée depuis son compte : un inconnu qui la redemande au suivi n'efface pas ses mots ; lui, si.
create function pg_temp.mot_reste(p_message text, p_voie_message text, p_voie_demande text) returns text language plpgsql security definer as $$
declare v_id uuid; v_d public.commande_demandes;
begin
  delete from public.commande_demandes where commande_id = tests.id('hesite');
  insert into public.commande_demandes (boutique_id, commande_id, genre, message, voie) values (tests.id('A'), tests.id('hesite'), 'message', p_message, p_voie_message);
  insert into public.commande_demandes (boutique_id, commande_id, genre, voie) values (tests.id('A'), tests.id('hesite'), 'plus_voulue', p_voie_demande);
  return (select message from public.commande_demandes where commande_id = tests.id('hesite') and genre = 'message');
end $$;
select is(pg_temp.mot_reste(private.mot_du_retrait('plus_voulue'), 'compte', 'suivi'), private.mot_du_retrait('plus_voulue'), 'dit depuis le compte, redemandé au suivi : ses mots restent');
select is(pg_temp.mot_reste(private.mot_du_retrait('plus_voulue'), 'compte', 'compte'), null, 'redemandé depuis le compte : ils s''effacent');
select is(pg_temp.mot_reste('Vite.' || E'\n(Depuis le compte) ' || private.mot_du_retrait('plus_voulue'), 'suivi', 'suivi'), 'Vite.' || E'\n(Depuis le compte) ' || private.mot_du_retrait('plus_voulue'), 'un message mêlé, pareil');
select is(pg_temp.mot_reste('Vite.' || E'\n(Depuis le compte) ' || private.mot_du_retrait('plus_voulue'), 'suivi', 'compte'), 'Vite.', 'et le reste du message mêlé se garde');
select is(pg_temp.mot_reste(private.mot_du_retrait('a_corriger'), 'suivi', 'suivi'), private.mot_du_retrait('a_corriger'), 'le retrait d''une autre demande n''est pas touché');

-- « retirer » : un oui franc, et rien d'autre ne fait une erreur.
select pg_temp.commande('drole', 'expediee');
select pg_temp.vieillit('drole');
set local role service_role;
select is(pg_temp.suivi('drole', '{"genre": "plus_voulue", "retirer": "oui"}'), '{"ok": true}'::jsonb, '« oui » n''est pas « true » : une demande ordinaire');
select is(pg_temp.suivi('drole', '{"genre": "echange", "retirer": true}') ->> 'ok', 'false', 'rien à retirer');
reset role;

-- ---------------------------------------------------------------------
-- 4. Corrigée sur une demande du suivi : pas « à votre demande »
-- ---------------------------------------------------------------------
select pg_temp.commande('corrigee');
set local role service_role;
select is(public.corriger_commande_suivie(tests.id('A'), pg_temp.num('corrigee'), '20 000 001', '{"ligne1": "3 rue de Gabès", "ville": "Tunis", "gouvernorat": "tunis"}', false, 43000) ->> 'demande', 'true', 'une adresse corrigée au suivi : une demande');
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_appliquer_demande(tests.id('A'), (pg_temp.dite('corrigee', 'a_corriger')).id, (pg_temp.dite('corrigee', 'a_corriger')).cree_le, 43000) $$, 'la boutique l''applique');
select lives_ok($$ select public.gestion_modifier_livraison(tests.id('A'), pg_temp.num('corrigee'), '{"ligne1": "5 rue de Gabès", "ville": "Tunis", "gouvernorat": "tunis"}', false, 43000) $$, 'puis la corrige elle-même');
reset role;
select is((select jsonb_agg(concat_ws(' ', x ->> 'quoi', x ->> 'par', x ->> 'au_suivi') order by x ->> 'le', x ->> 'par') from jsonb_array_elements(private.changements_pour_acheteur((select c from public.commandes c where c.id = tests.id('corrigee')), true)) x),
  '["adresse client true", "adresse"]'::jsonb, 'le client lit laquelle venait du suivi');

-- ---------------------------------------------------------------------
-- 5. Personne n'appelle ces fonctions du dehors
-- ---------------------------------------------------------------------
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['private.mot_du_client(public.commandes, text, text, boolean)', 'private.change_trop_d_avis(public.commandes, text)']) f
  where has_function_privilege(r, f, 'execute')), 'ni le compte, ni la vitrine, ni le serveur');

select * from finish();
rollback;
