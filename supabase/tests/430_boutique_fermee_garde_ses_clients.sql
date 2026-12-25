-- =====================================================================
-- 430 · Une boutique suspendue ou fermée garde ses clients (alpha,
--       clients N070, console N106 ; …_boutique_fermee_garde_ses_clients)
-- =====================================================================
begin;
\ir outils.psql

select plan(41);

create function pg_temp.num(p text default 'commande_a') returns text language sql security definer as $$ select numero from public.commandes where id = tests.id(p) $$;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.passe(p_statut text, p_motif text default null) returns void language sql security definer as $$
  update plateforme.boutiques set statut = p_statut::plateforme.statut_boutique, suspension_motif = p_motif, ouverte_le = coalesce(ouverte_le, now()) where id = tests.id('A') $$;

select pg_temp.regle('contact.telephone', '"71 000 000"');
select pg_temp.regle('legal.email', '"contact@essai-a.tn"');
select pg_temp.regle('commande.annulation_client', 'true');
update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');

-- ---------------------------------------------------------------------
-- 1. Ouverte : rien de tout cela
-- ---------------------------------------------------------------------
select pg_temp.passe('active');
set role anon;
select is(public.boutique_fermee_cadre('essai-a'), null, 'ouverte : pas de cadre « fermée »');
reset role;

-- ---------------------------------------------------------------------
-- 2. Suspendue : les mêmes droits qu'hier, et plus rien à vendre
-- ---------------------------------------------------------------------
select pg_temp.passe('suspendue', 'impaye');
set role anon;
create temporary table c as select public.boutique_fermee_cadre('essai-a') as j;
grant select on c to public;
select is((select j -> 'fermee' from c), '{"etat": "suspendue", "fraude": false}'::jsonb, 'suspendue : la vitrine sait pourquoi elle ne vend pas');
select is((select j #>> '{configuration,reglages,contact.telephone}' from c), '71 000 000', 'le téléphone de la boutique reste');
select is((select jsonb_build_array(j -> 'categories', j -> 'pages', j -> 'conseils') from c), '[[], [], 0]'::jsonb, 'ni rayon, ni page, ni conseil');
select ok(not (select (j #> '{configuration,modules}') ? 'codes_promo' from c), 'ni module qui vend');
select is((select count(*)::int from c, jsonb_object_keys(j #> '{configuration,reglages}') k where k !~ '^(compte|commande|livraison|paiement|retrait|sav|contact|legal)\.'), 0,
  'et seulement les réglages de ses commandes');
select is(public.boutique_publique('essai-a'), null, 'la vitrine qui vend, elle, ne répond plus');
reset role;
select tests.connecte('client_a');
select ok(exists (select 1 from jsonb_array_elements(public.mes_commandes(tests.id('A'))) x where x ->> 'numero' = pg_temp.num()), 'ses commandes se lisent toujours dans son compte');
select is(public.modifier_mon_profil(tests.id('A'), 'Amel Client', null, null) #>> '{client,nom}', 'Amel Client', 'son compte aussi : il se corrige');
select is(public.demander_a_la_boutique(tests.id('A'), pg_temp.num(), '{"genre": "message", "message": "Où en êtes-vous ?"}') ->> 'ok', 'true', 'il laisse un message');
select is(public.annuler_ma_commande(tests.id('A'), pg_temp.num()) ->> 'ok', 'true', 'et il annule, comme hier');
reset role;
select is((select statut::text from public.commandes where id = tests.id('commande_a')), 'annulee', 'pour de vrai');
select is((select message from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'message'), 'Où en êtes-vous ?', 'et la boutique a son message');

-- Rien ne s'achète.
set role anon;
select throws_ok(format($$ select public.passer_commande(%L, 'livraison', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 0, null, null, null) $$, tests.id('A')), null, null, 'commander : refusé');
reset role;

-- ---------------------------------------------------------------------
-- 3. Fermée pour de bon : ce qui n'est pas parti s'annule tout de suite
-- ---------------------------------------------------------------------
select pg_temp.regle('commande.annulation_client', 'false');
insert into public.clients (id, boutique_id, nom, telephone) values (tests.nouvel_id('fiche_moncef'), tests.id('A'), 'Moncef Ayari', '+21620318745');
insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
  values (tests.nouvel_id('moncef'), tests.id('A'), tests.id('fiche_moncef'), 'recue', 'Moncef Ayari', '+21620318745', '27 rue Ibn El Jazzar', 'Tunis', 'tunis', 35000, 8000, 43000);
insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.id('A'), tests.id('moncef'), tests.id('variante_a'), 'Valise cabine', 35000, 1, 35000);
set role service_role;
select isnt(public.annuler_suivie(tests.id('A'), pg_temp.num('moncef'), '20 318 745') ->> 'ok', 'true', 'suspendue, une boutique qui n''annule pas en ligne : pareil qu''hier');
reset role;
select pg_temp.passe('fermee');
set role service_role;
select is(public.suivre_commande(tests.id('A'), pg_temp.num('moncef'), '20 318 745') ->> 'annulable', 'true', 'fermée pour de bon : elle s''annule sans attendre');
select is(public.annuler_suivie(tests.id('A'), pg_temp.num('moncef'), '20 318 745') ->> 'ok', 'true', 'et le geste répond');
reset role;
select is((select genre from public.commande_demandes where commande_id = tests.id('moncef') and traitee_le is null), 'a_annuler', 'sans compte, c''est toujours une demande à la boutique');

-- Se connecter : un code ne part qu'à qui y a déjà commandé.
select ok(private.client_connu(tests.id('A'), '20 318 745', null), 'Moncef est connu par son numéro');
select ok(not private.client_connu(tests.id('A'), '20 999 999', null), 'un inconnu ne l''est pas');
select ok(not private.client_connu(tests.id('A'), null, null) and not private.client_connu(tests.id('A'), '', ''), 'rien d''écrit : personne');
set role service_role;
select public.vitrine_annoncer_sms(tests.id('A'), '+21620318745', false);
select public.vitrine_annoncer_sms(tests.id('A'), '+21620999999', false);
reset role;
select is((select count(*)::int from plateforme.sms_annonces where empreinte = private.empreinte_telephone('+21620318745')), 1, 'fermée : son code s''annonce');
select is((select count(*)::int from plateforme.sms_annonces where empreinte = private.empreinte_telephone('+21620999999')), 0, 'pas celui d''un inconnu : une boutique fermée n''inscrit personne');
reset role;

-- ---------------------------------------------------------------------
-- 4. Pour fraude : ses commandes, jamais son numéro
-- ---------------------------------------------------------------------
select pg_temp.passe('suspendue', 'securite');
set role anon;
create temporary table f as select public.boutique_fermee_cadre('essai-a') as j, public.boutique_non_servie('essai-a') as p;
select is((select j -> 'fermee' from f), '{"etat": "suspendue", "fraude": true}'::jsonb, 'pour fraude : la page le sait');
select ok((select j::text not like '%71 000 000%' and j::text not like '%contact@essai-a.tn%' and p::text not like '%71 000 000%' and p::text not like '%contact@essai-a.tn%' from f),
  'ni son téléphone ni son e-mail ne sortent');
select is((select jsonb_build_array(j #> '{theme,logo_chemin}', j #> '{theme,favicon_chemin}', j -> 'magasins') from f), '[null, null, []]'::jsonb, 'ni logo, ni magasin');
reset role;
select tests.connecte('client_a');
select ok(jsonb_array_length(public.mes_commandes(tests.id('A'))) > 0, 'ses commandes, si : c''est sa preuve');
reset role;
select public.console_changer_statut(tests.id('admin_plateforme'), tests.id('A'), 'fermee');
select is((select suspension_motif from plateforme.boutiques where id = tests.id('A')), 'securite', 'fermée ensuite pour de bon : le motif reste');
set role anon;
select is(public.boutique_non_servie('essai-a') -> 'telephone', 'null'::jsonb, 'donc toujours pas son numéro');
reset role;
-- Fermée par sa date, le soir, et pas à la main : pareil (…_la_reunion_relue).
select pg_temp.passe('suspendue', 'securite');
insert into plateforme.fermetures_prevues (boutique_id, le, prevenir) values (tests.id('A'), private.jour_tunis() - 1, false);
select is(public.fermetures_du_jour() #>> '{0,slug}', 'essai-a', 'sa date passée, la tâche de l''heure la ferme');
select is((select statut::text || ' ' || suspension_motif from plateforme.boutiques where id = tests.id('A')), 'fermee securite', 'et la raison reste');
set role anon;
select is(public.boutique_non_servie('essai-a') -> 'telephone', 'null'::jsonb, 'son numéro ne revient pas chez les clients');
reset role;

-- ---------------------------------------------------------------------
-- 5. En pause : pareil, si elle avait ouvert
-- ---------------------------------------------------------------------
select pg_temp.passe('active');
insert into plateforme.maintenances (boutique_id, message) values (tests.id('A'), 'Inventaire');
set role anon;
select is(public.boutique_fermee_cadre('essai-a') #>> '{fermee,etat}', 'pause', 'en pause : ses clients gardent leurs commandes');
select is(public.maintenance_etat() #>> '{boutiques,essai-a,ouverte}', 'true', 'la façade le sait');
reset role;
update plateforme.boutiques set ouverte_le = null where id = tests.id('A');
set role anon;
select is(public.boutique_fermee_cadre('essai-a'), null, 'avant l''ouverture : rien');
select is(public.maintenance_etat() #>> '{boutiques,essai-a,ouverte}', 'false', 'et la façade le sait aussi');
reset role;
delete from plateforme.maintenances where boutique_id = tests.id('A');

-- ---------------------------------------------------------------------
-- 6. Jamais ouverte : rien, même fermée
-- ---------------------------------------------------------------------
update plateforme.boutiques set statut = 'en_preparation', ouverte_le = null where id = tests.id('A');
set role anon;
select is(public.boutique_fermee_cadre('essai-a'), null, 'en préparation : pas de cadre');
reset role; select tests.connecte('client_a');
select is(public.mes_commandes(tests.id('A')), '[]'::jsonb, 'en préparation : pas de compte');
reset role;
delete from public.commandes where boutique_id = tests.id('A');
update plateforme.boutiques set statut = 'fermee', ouverte_le = null where id = tests.id('A');
set role anon;
select is(public.boutique_fermee_cadre('essai-a'), null, 'fermée sans avoir jamais servi : pas de cadre');
select is(public.boutique_non_servie('essai-a'), null, 'ni page');
reset role;
set role anon;
select throws_ok($$ select private.boutique_suivie(gen_random_uuid()) $$, '42501', null, 'la règle reste interne');
reset role;

select * from finish();
rollback;
