-- =====================================================================
-- 287 · Ce que la boutique change, le client l'apprend ; prête, il est
--       prévenu, et la boutique sait par quoi (…_client_prevenu)
-- =====================================================================
begin;
\ir outils.psql

select plan(40);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
grant execute on function tests.indice(text) to authenticated;
create function pg_temp.num(p text default 'commande_a') returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.lue() returns jsonb language sql as $$ select c from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = pg_temp.num() $$;
create function pg_temp.sujet(p text, p_c text default 'commande_a') returns jsonb language sql as $$
  select s from jsonb_array_elements(public.gestion_prevenir(tests.id('A'), pg_temp.num(p_c)) -> 'sujets') s where s ->> 'sujet' = p $$;
create function pg_temp.mails(p_c text default 'commande_a') returns text language sql security definer as $$
  select string_agg(evenement || ':' || etat, ' ' order by evenement) from public.courriels_commandes where commande_id = tests.id(p_c) $$;

insert into public.gouvernorats (code, nom_fr, nom_ar, position) values ('sousse', 'Sousse', 'سوسة', 90) on conflict do nothing;
update public.commandes set sous_total_millimes = 189000, frais_livraison_millimes = 6000, total_millimes = 195000 where id = tests.id('commande_a');

-- ---------------------------------------------------------------------
-- Les e-mails éteints : rien ne part, la fiche le dit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_modifier_livraison(tests.id('A'), pg_temp.num(), '{"ligne1": "5 rue du Port", "ville": "Akouda", "gouvernorat": "sousse"}', true) ->> 'enregistree', 'false', 'simulée');
reset role;
select is((select count(*)::int from public.commande_evenements where commande_id = tests.id('commande_a') and detail is not null), 0, 'une simulation ne raconte rien');
create temp table t (total bigint); grant all on t to authenticated;
select tests.connecte('proprio_a');
insert into t select (public.gestion_modifier_livraison(tests.id('A'), pg_temp.num(), '{"ligne1": "5 rue du Port", "ville": "Akouda", "gouvernorat": "sousse"}', true) ->> 'total_millimes')::bigint;
select is(public.gestion_modifier_livraison(tests.id('A'), pg_temp.num(), '{"ligne1": "5 rue du Port", "ville": "Akouda", "gouvernorat": "sousse"}', false, (select total from t)) ->> 'enregistree', 'true', 'la boutique change l''adresse et les frais');
select is(pg_temp.mails(), null, 'e-mails éteints : aucun ne part');
select is(pg_temp.sujet('modifiee') ->> 'reste', 'true', 'la fiche dit qu''il reste à prévenir le client');
select is(public.gestion_prevenir(tests.id('A'), pg_temp.num()) ->> 'courriels', 'false', 'et pourquoi : la boutique n''envoie pas d''e-mail');
select is(public.gestion_signes(tests.id('A'), array[pg_temp.num()]) -> pg_temp.num(), '["a_prevenir"]'::jsonb, 'la liste aussi');
select is(tests.indice($$ select public.gestion_noter_prevenu(tests.id('A'), pg_temp.num(), 'modifiee', 'pigeon') $$), 'canal', 'un canal inconnu : non');
select is(tests.indice($$ select public.gestion_noter_prevenu(tests.id('A'), pg_temp.num(), 'prete', 'appel') $$), 'change', 'rien à dire de prêt : non');
select lives_ok($$ select public.gestion_noter_prevenu(tests.id('A'), pg_temp.num(), 'modifiee', 'whatsapp') $$, 'prévenu sur WhatsApp');
select public.gestion_noter_prevenu(tests.id('A'), pg_temp.num(), 'modifiee', 'whatsapp');
select is(pg_temp.sujet('modifiee') #>> '{note,canal}', 'whatsapp', 'c''est retenu');
select is(pg_temp.sujet('modifiee') #>> '{note,auteur}', 'proprio_a@tests.skanecom.local', 'avec qui');
select is(pg_temp.sujet('modifiee') ->> 'reste', 'false', 'il n''y a plus rien à faire');
reset role;
select is((select count(*)::int from public.commande_prevenances where boutique_id = tests.id('A')), 1, 'deux clics : une note');
select tests.connecte('lecture_a');
select is(tests.indice($$ select public.gestion_noter_prevenu(tests.id('A'), pg_temp.num(), 'modifiee', 'appel') $$), 'role', 'la lecture ne note rien');

-- ---------------------------------------------------------------------
-- Le client le lit : quoi, quand, avant, après, le total
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select is(jsonb_array_length(pg_temp.lue() -> 'changements'), 1, 'un changement');
select is(pg_temp.lue() #>> '{changements,0,avant}', '1 rue de Rome, Tunis', 'dans son compte : l''adresse d''avant, en entier');
select is(pg_temp.lue() #>> '{changements,0,total_avant}', '195000', 'et le total d''avant');
select is((pg_temp.lue() #>> '{changements,0,total_apres}')::bigint, (select total from t), 'et celui d''après');
reset role; select tests.anonyme();
select is(public.suivre_commande(tests.id('A'), pg_temp.num(), '20000001') #>> '{changements,0,avant}', 'Tunis', 'au suivi sans compte : la ville seulement');
select is(public.suivre_commande(tests.id('A'), pg_temp.num(), '20000001') #>> '{changements,0,apres}', 'Akouda, Sousse', 'des deux côtés');
reset role;
-- Une commande d'avant : l'historique n'a que sa phrase.
insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire) values
  (tests.id('A'), tests.id('commande_ab_a'), 'recue', 'recue', 'Adresse changée : 1 rue A, Gabès → 2 rue B, Sousse'),
  (tests.id('A'), tests.id('commande_ab_a'), 'recue', 'recue', 'Une note sans rapport');
select tests.connecte('client_ab');
select is(jsonb_path_query_array(public.mes_commandes(tests.id('A')), '$[*].changements[*].avant'), '["1 rue A, Gabès"]'::jsonb, 'les changements d''avant se lisent aussi, et eux seuls');

-- ---------------------------------------------------------------------
-- Les e-mails et les SMS allumés : ils partent, avec ce qui a changé
-- ---------------------------------------------------------------------
reset role;
select pg_temp.regle('commande.courriels_client', 'true'); select pg_temp.regle('commande.messages_client', '"sms"');
delete from t;
select tests.connecte('confirm_a');
insert into t select (public.gestion_modifier_commande(tests.id('A'), pg_temp.num(), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 2)), true) ->> 'total_millimes')::bigint;
select is(public.gestion_modifier_commande(tests.id('A'), pg_temp.num(), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 2)), false, (select total from t)) ->> 'enregistree', 'true', 'deux pièces au lieu d''une');
select is(pg_temp.mails(), 'modifiee:a_envoyer', 'l''e-mail part');
select is(pg_temp.sujet('modifiee') ->> 'reste', 'false', 'la fiche n''a rien à demander');
select is(pg_temp.sujet('modifiee') #>> '{message,canal}', 'sms', 'le SMS part aussi');
select public.gestion_modifier_livraison(tests.id('A'), pg_temp.num(), '{"ligne1": "6 rue du Port", "ville": "Akouda", "gouvernorat": "sousse"}', false, (select total from t));
reset role;
select is((select jsonb_path_query_array(detail, '$[*].quoi') from public.courriels_commandes where commande_id = tests.id('commande_a') and evenement = 'modifiee'), '["articles", "adresse"]'::jsonb, 'deux changements avant l''envoi : un seul e-mail, les deux dedans');
select tests.service();
select is((select f #>> '{detail,0,apres}' from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 10)) f where f ->> 'evenement' = 'modifiee'), '2 × Valise cabine (Noir)', 'la file le porte');
select is((select m ->> 'evenement' from jsonb_array_elements(public.messages_commandes_file(tests.id('A'), 10)) m), 'modifiee', 'celle des SMS aussi');
reset role;
update public.courriels_commandes set etat = 'refuse' where commande_id = tests.id('commande_a'); update public.messages_commandes set etat = 'refuse' where commande_id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('modifiee') ->> 'reste', 'true', 'non partis : la main revient à la boutique');

-- ---------------------------------------------------------------------
-- Prête au magasin, pour un client sans adresse e-mail
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'retrait_magasin') on conflict do nothing;
select pg_temp.regle('commande.messages_client', '"aucun"');
update auth.users set email = null, phone = '21620000003' where id = tests.id('client_ab');
insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, mode_livraison, sous_total_millimes, total_millimes)
values (tests.nouvel_id('hichem'), tests.id('A'), tests.id('fiche_client_ab_a'), 'Hichem', '+21620000002', 'retrait', 7900, 7900);
update public.commandes set statut = 'confirmee' where id = tests.id('hichem');
select tests.connecte('proprio_a');
select is(pg_temp.sujet('prete', 'hichem'), null, 'pas encore prête : rien à dire');
select public.gestion_expedier(tests.id('A'), pg_temp.num('hichem'), 'confirmee');
reset role; select tests.service(); select public.courriels_commandes_file(tests.id('A'), 50);
reset role; select tests.connecte('proprio_a');
select is(public.gestion_prevenir(tests.id('A'), pg_temp.num('hichem')) - 'sujets' - 'changements' - 'arrivee' - 'reponse_par' - 'echeance', '{"courriels": true, "adresse": false, "messages": "aucun"}'::jsonb, 'la boutique envoie des e-mails, lui n''a pas d''adresse');
select is(pg_temp.sujet('prete', 'hichem') ->> 'reste', 'true', 'personne ne l''a prévenu');
select is(public.gestion_suites(tests.id('A')) #>> '{a_prevenir,numero}', pg_temp.num('hichem'), '« Aujourd''hui » le rappelle');
select public.gestion_noter_prevenu(tests.id('A'), pg_temp.num('hichem'), 'prete', 'appel');
select is(public.gestion_suites(tests.id('A')) -> 'a_prevenir', null, 'appelé : c''est fait');
-- Défaite et refaite, il faut le redire.
select public.gestion_defaire_geste(tests.id('A'), pg_temp.num('hichem'), 'expediee');
reset role; update public.commande_prevenances set le = le - interval '1 hour';
select tests.connecte('proprio_a');
select public.gestion_expedier(tests.id('A'), pg_temp.num('hichem'), 'confirmee');
select is(pg_temp.sujet('prete', 'hichem') -> 'note', 'null'::jsonb, 'prête une seconde fois : l''ancienne note ne vaut plus');

-- Une adresse donnée depuis : l'e-mail « prête » est le sien.
select is(pg_temp.sujet('prete', 'hichem') -> 'courriel', 'null'::jsonb, 'sans adresse, l''e-mail n''est pas compté comme envoyé');

-- Un échange : ses frais convenus ne bougent pas avec l'adresse, ses articles ne se changent pas.
reset role;
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a'); update public.commandes set statut = 'expediee' where id = tests.id('commande_a'); update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('commande_a');
insert into tests.ids (nom, id) select 'ligne_a', id from public.commande_lignes where commande_id = tests.id('commande_a');
create temp table e (numero text); grant all on e to authenticated;
select tests.connecte('proprio_a');
insert into e select public.gestion_echanger(tests.id('A'), pg_temp.num(), 'cle-287-echange-0001', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('ligne_a'), 'quantite', 1, 'remettre', true)),
  jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 'defaut', null, '{"mode": "envoi"}', '{}', false, 0, 0) ->> 'numero';
select is(public.gestion_modifier_commande(tests.id('A'), (select numero from e), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 2)), true) ->> 'raison', 'echange', 'les articles d''un échange ne se modifient pas');
select is(public.gestion_modifier_livraison(tests.id('A'), (select numero from e), '{"ligne1": "9 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', true) ->> 'total_millimes', '0', 'une autre adresse : toujours rien à payer');

reset role;
select tests.connecte('proprio_a');
select is((select count(*)::int from public.commande_prevenances), 0, 'les notes ne se lisent que par la fiche');

select * from finish();
rollback;
