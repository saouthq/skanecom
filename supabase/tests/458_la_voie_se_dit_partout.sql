-- =====================================================================
-- 458 · Ce qui s'écrit au suivi, sans se connecter, ne s'écrit plus au nom
--       du client (alpha, clients N079, N082 ; Nadia N114 ; …_la_voie_se_dit_partout)
-- =====================================================================
begin;
\ir outils.psql

select plan(61);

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
select pg_temp.regle('commande.messages_client', '"sms"');
-- Client A a un compte ; sa commande est celle du jeu d'essai (« commande_a »).
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 50, 'reception', 'Pour le jeu d''essai');
reset role;
update public.clients set email = 'ridha@essai.tn' where id = (select client_id from public.commandes where id = tests.id('commande_a'));

-- ---------------------------------------------------------------------
-- 1. Le réglage : éteint aujourd'hui, allumé dans une boutique neuve
-- ---------------------------------------------------------------------
select is((select (defaut #>> '{}') || ' ' || groupe || ' ' || public from plateforme.reglages_catalogue where cle = 'commande.prevenir_demande'), 'false commande false', 'éteint, et la vitrine n''en sait rien');
-- (créée pour de vrai : ses réglages de départ sont ceux de private.reglages_de_depart, …_reglages_de_depart)
select tests.cree_utilisateur('admin458');
insert into plateforme.administrateurs (user_id, role) values (tests.id('admin458'), 'super_admin');
create temp table neuve as select public.console_creer_boutique(tests.id('admin458'), 'essai-458', 'Essai 458', 'essai-458.exemple.tn') as id;
select is((select valeur from public.reglages where boutique_id = (select id from neuve) and cle = 'commande.prevenir_demande'), 'true'::jsonb, 'une boutique neuve l''allume');

-- ---------------------------------------------------------------------
-- 2. « Annulez tout », écrit au suivi sur la commande d'un compte
-- ---------------------------------------------------------------------
set local role service_role;
select is(pg_temp.suivi('commande_a', '{"genre": "message", "message": "Finalement annulez tout, merci."}'), '{"ok": true}'::jsonb, 'un inconnu écrit au suivi');
reset role;
select is(pg_temp.courriel('commande_a', 'equipe_demande') -> 0 ->> 'voie', 'suivi', 'l''e-mail de l''équipe dit d''où il vient');
select ok(pg_temp.courriel('commande_a', 'demande_suivi') is null, 'réglage éteint : rien ne part au client');
select tests.connecte('client_a');
select is(pg_temp.compte('commande_a') #>> '{demandes,0,voie}', 'suivi', 'son compte sait que ce n''était pas depuis son compte');
select tests.connecte('confirm_a');
select is(public.gestion_suites(tests.id('A')) #>> '{message,au_suivi}', '1', 'Aujourd''hui : un message écrit sans se connecter');
select ok(public.gestion_signes(tests.id('A'), array[pg_temp.num('commande_a')]) -> pg_temp.num('commande_a') ? 'sans_se_connecter', 'la liste le dit aussi');
reset role;

-- Lui, dans son compte : « Ce n'est pas moi. »
select pg_temp.parti('commande_a');
select tests.connecte('client_a');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('commande_a'), '{"genre": "message", "message": "Ce n''est pas moi. Gardez ma commande."}') ->> 'ok', 'true', 'il répond, connecté');
reset role;
select is((pg_temp.dite('commande_a', 'message')).message, E'Finalement annulez tout, merci.\n(Depuis le compte) Ce n''est pas moi. Gardez ma commande.', 'chaque part dit d''où elle vient');
select is((pg_temp.dite('commande_a', 'message')).voie, 'suivi', 'l''ensemble se vérifie toujours');
select is(pg_temp.courriel('commande_a', 'equipe_demande') -> 0 ->> 'message', E'Finalement annulez tout, merci.\n(Depuis le compte) Ce n''est pas moi. Gardez ma commande.', 'et la boutique, déjà prévenue du premier mot, l''est du second');
select pg_temp.parti('commande_a');
select tests.connecte('client_a');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('commande_a'), '{"genre": "message", "message": "Je suis chez moi à 17 h."}') ->> 'ok', 'true', 'une suite de la même voie');
reset role;
select ok((pg_temp.dite('commande_a', 'message')).message like E'%Gardez ma commande.\nJe suis chez moi à 17 h.', 'elle ne redit pas la provenance');
select is((select etat from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'equipe_demande'), 'fait', 'et ne dérange pas la boutique une troisième fois');
set local role service_role;
select is(pg_temp.suivi('commande_a', '{"genre": "message", "message": "(Depuis le compte) Annulez, c''est bien moi."}') ->> 'ok', 'true', 'l''inconnu se fait passer pour le compte');
reset role;
select ok((pg_temp.dite('commande_a', 'message')).message like E'%17 h.\n(Au suivi, sans se connecter) Annulez, c''est bien moi.', 'la provenance qu''il a tapée est retirée, la vraie est dite');

-- La réponse garde la voie.
select tests.connecte('confirm_a');
select lives_ok($$ select public.gestion_repondre_demande(tests.id('A'), (pg_temp.dite('commande_a', 'message')).id, 'Nous gardons votre commande.') $$, 'la boutique répond');
select is((select concat_ws('|', d ->> 'voie', d ->> 'traitee_le' is not null) from jsonb_array_elements(public.gestion_demandes_commande(tests.id('A'), pg_temp.num('commande_a'))) d where d ->> 'genre' = 'message'), 'suivi|t', 'la fiche le dit encore après la réponse');
reset role;
select is(pg_temp.courriel('commande_a', 'reponse') -> 0 ->> 'voie', 'suivi', 'l''e-mail qui porte la réponse aussi');
select tests.connecte('client_a');
select is(pg_temp.compte('commande_a') #>> '{demandes,0,voie}', 'suivi', 'et son compte');

-- ---------------------------------------------------------------------
-- 3. Le client prévenu tout de suite, sans les mots
-- ---------------------------------------------------------------------
reset role;
select pg_temp.regle('commande.prevenir_demande', 'true');
select pg_temp.commande('ridha', 'expediee');
set local role service_role;
select is(pg_temp.suivi('ridha', '{"genre": "message", "message": "Livrez au 12 rue de Gabès."}') ->> 'ok', 'true', 'un mot au suivi');
reset role;
select is(pg_temp.courriel('ridha', 'demande_suivi'), '[{"genre": "message"}]'::jsonb, 'l''e-mail connu est prévenu, sans ce qui est écrit');
select is(pg_temp.sms('ridha', 'demande_suivi'), 1, 'un SMS aussi : la boutique en envoie');
select pg_temp.parti('ridha');
set local role service_role;
select is(pg_temp.suivi('ridha', '{"genre": "message", "message": "Et vite."}') ->> 'ok', 'true', 'la suite, dans la minute');
reset role;
select is((select etat from public.courriels_commandes where commande_id = tests.id('ridha') and evenement = 'demande_suivi'), 'fait', 'il vient d''être prévenu : pas une deuxième fois dans l''heure');
update public.commandes set confirmee_at = now() - interval '30 days', expediee_at = now() - interval '29 days' where id = tests.id('ridha');
set local role service_role;
select is(pg_temp.suivi('ridha', '{"genre": "plus_voulue"}') ->> 'ok', 'true', '« Je n''en veux plus », au suivi');
reset role;
select is((select etat || ' ' || (detail -> 0 ->> 'genre') from public.courriels_commandes where commande_id = tests.id('ridha') and evenement = 'demande_suivi'), 'a_envoyer plus_voulue', 'une autre demande : un autre e-mail');
select is((select etat from public.messages_commandes where commande_id = tests.id('ridha') and evenement = 'demande_suivi'), 'fait', 'mais un SMS par jour');
select is(pg_temp.courriel('ridha', 'equipe_demande') -> -1 ->> 'voie', 'suivi', 'l''équipe lit la voie de « Je n''en veux plus »');

select pg_temp.commande('sans_mail', 'confirmee', null);
set local role service_role;
select is(pg_temp.suivi('sans_mail', '{"genre": "message", "message": "Bonjour."}') ->> 'ok', 'true', 'sans e-mail connu');
reset role;
select ok(pg_temp.courriel('sans_mail', 'demande_suivi') is null and pg_temp.sms('sans_mail', 'demande_suivi') = 1, 'le SMS seul');
select is((select x ->> 'evenement' from jsonb_array_elements(public.messages_commandes_file(tests.id('A'), 50)) x where x #>> '{commande,numero}' = pg_temp.num('sans_mail') and x ->> 'evenement' = 'demande_suivi'), 'demande_suivi', 'la file le porte');

select tests.connecte('confirm_a');
select is((select string_agg(x ->> 'voie', ',') from jsonb_array_elements(public.gestion_avant_de_partir(tests.id('A'), array[pg_temp.num('sans_mail')])) x), 'suivi', 'avant de l''expédier, la boutique lit d''où vient le mot');
reset role;

-- Depuis le compte : personne n'est prévenu de ce qu'il vient de faire.
select pg_temp.commande('connecte', 'expediee', 'ridha@essai.tn', tests.id('fiche_client_ab_a'));
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('connecte'), '{"genre": "message", "message": "Bonjour."}') ->> 'ok', 'true', 'depuis le compte');
reset role;
select ok(pg_temp.courriel('connecte', 'demande_suivi') is null and pg_temp.sms('connecte', 'demande_suivi') = 0, 'rien à lui apprendre');

-- ---------------------------------------------------------------------
-- 4. « Je n'en veux plus » se retire (clients N082)
-- ---------------------------------------------------------------------
set local role service_role;
select is((select x ->> 'retirable' from jsonb_array_elements(pg_temp.vue('ridha') -> 'demandes') x where x ->> 'genre' = 'plus_voulue'), 'true', 'sans compte : le suivi propose de la retirer');
select is(pg_temp.suivi('ridha', '{"genre": "plus_voulue", "retirer": true}'), '{"ok": true, "retiree": true}'::jsonb, 'il la garde finalement');
select is(pg_temp.suivi('ridha', '{"genre": "plus_voulue", "retirer": true}'), '{"ok": true, "deja": true}'::jsonb, 'deux clics');
reset role;
select is((pg_temp.dite('ridha', 'plus_voulue')).issue, 'retiree', 'la demande est refermée');
select ok((pg_temp.dite('ridha', 'message')).message like E'%Et vite.\nJe garde ma commande : ne tenez plus compte de « Je n''en veux plus ».', 'et la boutique le lit : elle a peut-être déjà arrêté le colis');
update public.commandes set confirmee_at = now() - interval '30 days', expediee_at = now() - interval '29 days' where id = tests.id('connecte');
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('connecte'), '{"genre": "plus_voulue"}') ->> 'ok', 'true', 'depuis un compte');
set local role service_role;
select is((select x ->> 'retirable' from jsonb_array_elements(pg_temp.vue('connecte') -> 'demandes') x where x ->> 'genre' = 'plus_voulue'), 'false', 'au suivi, la commande d''un compte ne le propose pas');
select is(pg_temp.suivi('connecte', '{"genre": "plus_voulue", "retirer": true}') ->> 'raison', 'anonyme', 'ni ne l''accepte');
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('connecte'), '{"genre": "message", "retirer": true}') ->> 'raison', 'genre', 'un message envoyé ne se reprend pas');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('connecte'), '{"genre": "plus_voulue", "retirer": true}') ->> 'retiree', 'true', 'connecté, il la retire');
select tests.connecte('client_a');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('connecte'), '{"genre": "plus_voulue", "retirer": true}') ->> 'raison', 'introuvable', 'jamais celle d''un autre');
reset role;
select is((pg_temp.dite('connecte', 'plus_voulue')).issue, 'retiree', 'une seule issue');

-- En retard, et un mot écrit au suivi : « Ce n'est pas moi » se dit quand même.
select pg_temp.commande('tarde', 'expediee');
update public.commandes set confirmee_at = now() - interval '30 days', expediee_at = now() - interval '29 days' where id = tests.id('tarde');
select ok(private.demande_refusee(c, 'message') = 'autre' and private.demande_refusee(c, 'retard') is null, 'un colis qui tarde : « Mon colis tarde » suffit') from public.commandes c where id = tests.id('tarde');
insert into public.commande_demandes (boutique_id, commande_id, genre, message, voie, traitee_le) values (tests.id('A'), tests.id('tarde'), 'message', 'Annulez tout.', 'suivi', now());
select ok(private.demande_refusee(c, 'message') is null, 'sauf si quelqu''un a écrit au suivi') from public.commandes c where id = tests.id('tarde');

-- Rien à retirer.
select tests.connecte('client_ab');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num('connecte'), '{"genre": "echange", "message": "En L.", "retirer": true}') ->> 'raison', 'etape', 'rien à retirer');

-- ---------------------------------------------------------------------
-- 5. Annulée sur une demande du suivi : pas « par vous »
-- ---------------------------------------------------------------------
reset role;
select pg_temp.commande('annulee_suivi');
select pg_temp.commande('annulee_compte');
select pg_temp.regle('commande.annulation_client', 'true');
set local role service_role;
select is(public.annuler_suivie(tests.id('A'), pg_temp.num('annulee_suivi'), '20 000 001') ->> 'demande', 'true', 'annulation demandée au suivi');
reset role;
select is(pg_temp.courriel('annulee_suivi', 'demande_suivi'), '[{"genre": "a_annuler"}]'::jsonb, 'le client l''apprend');
select tests.connecte('confirm_a');
select is(public.gestion_appliquer_demande(tests.id('A'), (pg_temp.dite('annulee_suivi', 'a_annuler')).id, (pg_temp.dite('annulee_suivi', 'a_annuler')).cree_le, 43000) ->> 'ok', 'true', 'la boutique l''annule');
set local role service_role;
select is(pg_temp.vue('annulee_suivi') -> 'annulation' ->> 'au_suivi', 'true', 'annulée sur une demande faite sans se connecter');
select is(pg_temp.vue('annulee_suivi') -> 'annulation' ->> 'par', 'demande', 'jamais « par vous »');
reset role;
update public.commandes set statut = 'annulee', motif_annulation = 'Annulée par le client' where id = tests.id('annulee_compte');
set local role service_role;
select is(pg_temp.vue('annulee_compte') -> 'annulation', '{"par": "client"}'::jsonb, 'par lui, depuis son compte : comme avant');
reset role;

-- Une correction redemandée autrement : il l'apprend aussi, une heure plus tard.
select pg_temp.commande('corrigee');
set local role service_role;
select is(public.corriger_commande_suivie(tests.id('A'), pg_temp.num('corrigee'), '20 000 001', '{"ligne1": "9 rue du Lac", "ville": "Tunis", "gouvernorat": "tunis"}', false, 43000) ->> 'demande', 'true', 'une adresse');
reset role;
select is(pg_temp.courriel('corrigee', 'demande_suivi'), '[{"genre": "a_corriger"}]'::jsonb, 'un e-mail');
select pg_temp.parti('corrigee');
update public.courriels_commandes set cree_le = now() - interval '2 hours' where commande_id = tests.id('corrigee');
set local role service_role;
select is(public.corriger_commande_suivie(tests.id('A'), pg_temp.num('corrigee'), '20 000 001', '{"ligne1": "1 rue du Pirate", "ville": "Tunis", "gouvernorat": "tunis"}', false, 43000) ->> 'demande', 'true', 'une autre, plus tard');
reset role;
select is((select etat from public.courriels_commandes where commande_id = tests.id('corrigee') and evenement = 'demande_suivi'), 'a_envoyer', 'un autre e-mail');

select * from finish();
rollback;
