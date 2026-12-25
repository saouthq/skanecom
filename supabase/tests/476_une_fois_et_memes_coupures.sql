-- =====================================================================
-- 476 · La file réunie des messages au client : la demande du suivi et les
--       deux rappels d'échéance y partent ensemble, une fois chacun ; les
--       mêmes coupures pour l'e-mail et le SMS (…_memes_coupures_partout) ;
--       rien ne part deux fois, rien ne se perd en route
--       (…_chaque_message_une_fois).
-- =====================================================================
begin;
\ir outils.psql

select plan(38);

create function pg_temp.regle(p_cle text, p_valeur text, p_boutique text default 'A') returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id(p_boutique), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.jour(p integer) returns date language sql stable as $$ select private.jour_tunis() + p $$;
-- Une commande de la boutique ; p_echeance : livrée, à régler ce jour-là.
create function pg_temp.commande(p_nom text, p_statut text default 'expediee', p_courriel text default 'ridha@essai.tn', p_echeance date default null) returns void language plpgsql security definer as $$
begin
  insert into public.clients (id, boutique_id, nom, telephone, email) values (tests.nouvel_id('c_' || p_nom), tests.id('A'), 'Ridha Mansour', '+2162' || lpad((abs(hashtext(p_nom)) % 10000000)::text, 7, '0'), p_courriel);
  insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, contact_email, livraison_ligne1, livraison_ville, livraison_gouvernorat, mode_paiement, reglement_moyen, echeance_le,
                                sous_total_millimes, frais_livraison_millimes, total_millimes, confirmee_at, expediee_at, livree_at, cloturee_at)
    values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('c_' || p_nom), p_statut::public.statut_commande, 'Ridha Mansour', '+21620000001', p_courriel, '27 rue Ibn El Jazzar', 'Tunis', 'tunis',
            case when p_echeance is null then 'cod' else 'echeance' end::public.mode_paiement, case when p_echeance is not null then 'cheque' end, p_echeance, 35000, 8000, 43000, now() - interval '12 days',
            case when p_statut = 'livree' then now() - interval '11 days' else now() - interval '2 hours' end, case when p_statut = 'livree' then now() - interval '10 days' end, case when p_statut = 'livree' then now() - interval '10 days' end);
end $$;
create function pg_temp.num(p text) returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.ecrit(p text, p_mot text) returns boolean language sql as $$ select (public.demander_suivie(tests.id('A'), pg_temp.num(p), '20 000 001', jsonb_build_object('genre', 'message', 'message', p_mot)) ->> 'ok')::boolean $$;
-- Un tour de la file : « commande:événement », dans l'ordre ; e-mails ou SMS.
create function pg_temp.tour(p_file text default 'courriels') returns text language sql security definer as $$
  select coalesce(string_agg(i.nom || ':' || (x ->> 'evenement'), ' ' order by i.nom, x ->> 'evenement'), '')
    from jsonb_array_elements(case p_file when 'sms' then public.messages_commandes_file(tests.id('A'), 50) else public.courriels_commandes_file(tests.id('A'), 50) end) x
    join public.commandes c on c.boutique_id = tests.id('A') and c.numero = x #>> '{commande,numero}' join tests.ids i on i.id = c.id $$;
create function pg_temp.etats(p_file text, p_etat text) returns text language sql security definer as $$
  select coalesce(string_agg(i.nom || ':' || e.evenement, ' ' order by i.nom, e.evenement), '') from (
      select commande_id, evenement, etat from public.courriels_commandes where p_file = 'courriels' union all select commande_id, evenement, etat from public.messages_commandes where p_file = 'sms') e
    join tests.ids i on i.id = e.commande_id where e.etat = p_etat $$;
create function pg_temp.vide() returns void language sql security definer as $$
  delete from public.courriels_commandes where boutique_id = tests.id('A'); delete from public.messages_commandes where boutique_id = tests.id('A') $$;
create function pg_temp.boutique(p_statut text, p_motif text default null) returns void language sql security definer as $$
  update plateforme.boutiques set statut = p_statut::plateforme.statut_boutique, suspension_motif = p_motif where id = tests.id('A') $$;
create function pg_temp.passage() returns integer language sql security definer as $$
  select public.commandes_echeances_rappeler(500, (pg_temp.jour(0) + time '10:00') at time zone 'Africa/Tunis') $$;

select pg_temp.boutique('active');
select pg_temp.regle(c, v) from (values ('commande.courriels_client', 'true'), ('commande.prevenir_demande', 'true'), ('commande.messages_client', '"sms"'), ('paiement.echeance', 'true'), ('paiement.rappel_echeance_jours', '5')) r(c, v);

-- ---------------------------------------------------------------------
-- 1. Ensemble dans la file, une fois chacun
-- ---------------------------------------------------------------------
select pg_temp.commande('bientot', 'livree', 'ridha@essai.tn', pg_temp.jour(3)), pg_temp.commande('passee', 'livree', 'ridha@essai.tn', pg_temp.jour(-1)), pg_temp.commande('suivi');
select pg_temp.vide();
set local role service_role;
select ok(pg_temp.ecrit('suivi', 'Où en est mon colis ?'), 'une demande faite au suivi, sans connexion');
reset role;
select is(pg_temp.passage(), 2, 'et les deux rappels du jour');
select is(pg_temp.tour(), 'bientot:echeance_bientot passee:echeance_passee suivi:demande_suivi', 'les trois e-mails partent ensemble');
select is(pg_temp.tour('sms'), 'suivi:demande_suivi', 'la demande, aussi par SMS (les rappels sont des e-mails)');
select is(pg_temp.tour() || pg_temp.tour('sms'), '', 'un second envoyeur, aussitôt : rien');
select public.courriels_commandes_noter(id, true) from public.courriels_commandes where boutique_id = tests.id('A');
select public.messages_commandes_noter(id, true) from public.messages_commandes where boutique_id = tests.id('A');
update public.courriels_commandes set prochain_essai = now() where boutique_id = tests.id('A');
select is(pg_temp.passage(), 0, 'la tâche de l''heure d''après : rien de neuf');
select is(pg_temp.tour() || pg_temp.tour('sms'), '', 'partis, ils ne repartent pas');

-- ---------------------------------------------------------------------
-- 2. Coupures : les mêmes pour chacun
-- ---------------------------------------------------------------------
-- E-mails éteints ; client sans e-mail. (Les lignes effacées, la file oublie ce qu'elle a dit : ces deux échéances sont réglées.)
update public.commandes set regle_millimes = total_millimes where id in (tests.id('bientot'), tests.id('passee'));
select pg_temp.vide();
select pg_temp.regle('commande.courriels_client', 'false');
select pg_temp.commande('eteint', 'livree', 'ridha@essai.tn', pg_temp.jour(2)), pg_temp.commande('eteint_s');
select pg_temp.vide();
set local role service_role;
select ok(pg_temp.ecrit('eteint_s', 'Bonjour ?'), 'e-mails éteints : il écrit au suivi');
reset role;
select is(pg_temp.passage(), 0, '… aucun rappel');
select is(pg_temp.tour(), '', '… et aucun e-mail au client');
select pg_temp.regle('commande.courriels_client', 'true');
delete from public.commandes where id = tests.id('eteint');
select pg_temp.commande('sans_mail', 'livree', null, pg_temp.jour(2)), pg_temp.commande('sans_mail_s', 'expediee', null);
select pg_temp.vide();
set local role service_role;
select ok(pg_temp.ecrit('sans_mail_s', 'Bonjour ?'), 'un client sans e-mail écrit au suivi');
reset role;
select is(pg_temp.passage(), 0, '… pas de rappel sans adresse');
select is(pg_temp.tour() || '|' || pg_temp.tour('sms'), '|sans_mail_s:demande_suivi', '… rien par e-mail, un SMS');
update public.commandes set regle_millimes = total_millimes where id = tests.id('sans_mail');

-- Suspendue pour impayé : l'équipe finit ses commandes, les messages de l'étape partent par les deux voies ; les relances, non.
create function pg_temp.prepare(p_nom text) returns void language plpgsql as $$
begin
  perform pg_temp.commande(p_nom || '_e', 'livree', 'ridha@essai.tn', pg_temp.jour(1)), pg_temp.commande(p_nom || '_t'), pg_temp.commande(p_nom || '_c', 'recue');
  perform pg_temp.vide();
  perform pg_temp.passage();
  insert into public.courriels_commandes (boutique_id, commande_id, evenement) values (tests.id('A'), tests.id(p_nom || '_t'), 'retard'), (tests.id('A'), tests.id(p_nom || '_c'), 'confirmee'), (tests.id('A'), tests.id(p_nom || '_c'), 'equipe');
  insert into public.messages_commandes (boutique_id, commande_id, evenement, canal) values (tests.id('A'), tests.id(p_nom || '_t'), 'retard', 'sms'), (tests.id('A'), tests.id(p_nom || '_c'), 'confirmee', 'sms');
end $$;
select pg_temp.prepare('impaye');
select is(pg_temp.etats('courriels', 'a_envoyer'), 'impaye_c:confirmee impaye_c:equipe impaye_e:echeance_bientot impaye_t:retard', 'quatre e-mails attendent quand la boutique est suspendue');
select pg_temp.boutique('suspendue', 'impaye');
select is(pg_temp.tour(), 'impaye_c:confirmee impaye_c:equipe', 'le message de l''étape part, et celui de l''équipe ; ni le retard, ni l''échéance');
select is(pg_temp.tour('sms'), 'impaye_c:confirmee', 'par SMS : la même chose');
select is(pg_temp.etats('courriels', 'refuse') || ' / ' || pg_temp.etats('sms', 'refuse'), 'impaye_t:retard / impaye_t:retard', 'le retard est dit « pas parti » à l''équipe');
select is(pg_temp.etats('courriels', 'a_envoyer') ~ 'echeance', false, 'le rappel d''échéance est retiré');
select is(pg_temp.passage(), 0, 'suspendue : la tâche n''en écrit pas d''autre');
select pg_temp.boutique('active');
select is(pg_temp.passage(), 1, 'rouverte : le rappel qui n''était pas parti revient, une fois');

-- Suspendue pour fraude : personne n'est renvoyé vers elle.
select pg_temp.prepare('fraude');
select pg_temp.boutique('suspendue', 'securite');
select is(pg_temp.tour(), 'fraude_c:equipe', 'pour fraude : aucun e-mail au client ; l''équipe reste prévenue');
select is(pg_temp.tour('sms'), '', '… ni SMS');
select is(pg_temp.etats('courriels', 'refuse') || ' / ' || pg_temp.etats('sms', 'refuse'), 'fraude_c:confirmee fraude_t:retard / fraude_c:confirmee fraude_t:retard', '… et la fiche dit qu''ils ne sont pas partis');
select pg_temp.boutique('active');
update public.commandes set regle_millimes = total_millimes where boutique_id = tests.id('A') and mode_paiement = 'echeance';

-- Une démonstration : des clients inventés, au numéro tiré au hasard.
select pg_temp.vide();
select pg_temp.commande('demo_e', 'livree', 'ridha@essai.tn', pg_temp.jour(2)), pg_temp.commande('demo_t');
select pg_temp.vide();
update public.commandes set confirmee_at = now() - interval '12 days', expediee_at = now() - interval '11 days' where id = tests.id('demo_t');
delete from public.zones_gouvernorats where boutique_id = tests.id('A');
select pg_temp.regle('commande.prevenir_retard', 'true'), pg_temp.regle('livraison.delai_ailleurs', '"2-4"');
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select is(pg_temp.passage(), 0, 'une démonstration ne rappelle aucune échéance');
select is((select count(*)::integer from generate_series(0, 14) j where public.commandes_retards_prevenir(500, (pg_temp.jour(-j) + time '10:00') at time zone 'Africa/Tunis') > 0), 0, '… et ne prévient d''aucun retard');
update plateforme.boutiques set demonstration = false where id = tests.id('A');
select ok((select count(*) from generate_series(0, 14) j where public.commandes_retards_prevenir(500, (pg_temp.jour(-j) + time '10:00') at time zone 'Africa/Tunis') > 0) = 1, 'la même, vraie : un retard, une seule fois');

-- ---------------------------------------------------------------------
-- 3. Une seconde demande pendant que la première part
-- ---------------------------------------------------------------------
create function pg_temp.ligne(p text, p_evenement text) returns public.courriels_commandes language sql security definer as $$ select e from public.courriels_commandes e where e.commande_id = tests.id(p) and e.evenement = p_evenement $$;
create function pg_temp.part(p text, p_evenement text) returns void language sql security definer as $$
  -- (dans un essai, tout a la même heure : l'autre envoyeur l'a prise il y a cinq secondes)
  update public.courriels_commandes set pris_le = now() - interval '5 seconds' where commande_id = tests.id(p) and evenement = p_evenement;
  update public.messages_commandes set pris_le = now() - interval '5 seconds' where commande_id = tests.id(p) and evenement = p_evenement $$;
select pg_temp.commande('deux');
select pg_temp.vide();
select private.courriel_commande(tests.id('A'), tests.id('deux'), 'modifiee', '{"quoi": "adresse"}');
select is(pg_temp.tour(), 'deux:modifiee', 'l''e-mail du premier changement part');
select pg_temp.part('deux', 'modifiee');
select private.courriel_commande(tests.id('A'), tests.id('deux'), 'modifiee', '{"quoi": "contact"}');
select is(pg_temp.tour(), '', 'un second changement arrive pendant ce temps : l''envoyeur d''à côté attend, il redirait le premier');
select is(public.courriels_commandes_noter((pg_temp.ligne('deux', 'modifiee')).id, true), true, 'le premier est parti : il reste quelque chose à dire');
select is((select x -> 'detail' from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x), '[{"quoi": "contact"}]'::jsonb, '… le second seul, jamais le premier deux fois');
select is(public.courriels_commandes_noter((pg_temp.ligne('deux', 'modifiee')).id, true), false, 'et c''est fini');
select private.courriel_commande(tests.id('A'), tests.id('deux'), 'modifiee', '{"quoi": "articles"}');
select pg_temp.tour(), pg_temp.part('deux', 'modifiee');
select private.courriel_commande(tests.id('A'), tests.id('deux'), 'modifiee', '{"quoi": "magasin"}');
select public.courriels_commandes_noter((pg_temp.ligne('deux', 'modifiee')).id, false, 'panne');
select is((select jsonb_path_query_array(x -> 'detail', '$[*].quoi') from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x), '["articles", "magasin"]'::jsonb, 'le premier n''était pas parti : les deux ensemble');
-- L'envoyeur est mort en route : deux minutes après, un autre reprend tout.
select pg_temp.vide();
select private.courriel_commande(tests.id('A'), tests.id('deux'), 'modifiee', '{"quoi": "adresse"}');
select pg_temp.tour();
select private.courriel_commande(tests.id('A'), tests.id('deux'), 'modifiee', '{"quoi": "contact"}');
update public.courriels_commandes set pris_le = now() - interval '3 minutes' where commande_id = tests.id('deux');
select is(pg_temp.tour(), 'deux:modifiee', 'jamais noté : repris deux minutes après');
-- La réponse de la boutique, par SMS.
select pg_temp.vide();
select private.message_commande(c, 'reponse', '{"reponse": "Il part demain."}') from public.commandes c where c.id = tests.id('deux');
select pg_temp.tour('sms'), pg_temp.part('deux', 'reponse');
select private.message_commande(c, 'reponse', '{"reponse": "Finalement ce soir."}') from public.commandes c where c.id = tests.id('deux');
select is(pg_temp.tour('sms'), '', 'la boutique répond encore pendant l''envoi : la seconde réponse attend');
select is((select public.messages_commandes_noter(id, true) from public.messages_commandes where commande_id = tests.id('deux')), true, 'la première est partie');
select is((select x #>> '{detail,reponse}' from jsonb_array_elements(public.messages_commandes_file(tests.id('A'), 50)) x), 'Finalement ce soir.', '… la seconde seule');

-- ---------------------------------------------------------------------
-- 4. Un e-mail à plusieurs : chacun une fois
-- ---------------------------------------------------------------------
select pg_temp.vide();
update plateforme.membres set actif = true where boutique_id = tests.id('A') and role in ('proprietaire', 'admin');
insert into public.courriels_commandes (boutique_id, commande_id, evenement) values (tests.id('A'), tests.id('deux'), 'equipe');
create temp table a476 as select a, n from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x, jsonb_array_elements_text(x -> 'a') with ordinality t(a, n);
select cmp_ok((select count(*)::integer from a476), '>=', 2, 'la boutique a deux personnes à prévenir');
select public.courriels_commandes_noter((pg_temp.ligne('deux', 'equipe')).id, false, 'trop vite', array(select a from a476 where n > 1));
update public.courriels_commandes set prochain_essai = now() where commande_id = tests.id('deux');
select is((select x -> 'a' from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x), (select jsonb_build_array(a) from a476 where n = 1), 'une adresse refusée : le nouvel essai n''écrit qu''à elle');

select * from finish();
rollback;
