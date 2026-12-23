-- =====================================================================
-- 271 · Ouvrir soi-même un compte professionnel (alpha, N029)
-- =====================================================================
begin;
\ir outils.psql

select plan(44);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end;
$$;
grant execute on function tests.indice(text) to anon, authenticated, service_role;

create function pg_temp.ouvre(p_client jsonb, p_metier text default null) returns jsonb language sql as $$
  select public.gestion_ouvrir_compte_pro(tests.id('A'), p_client, p_metier) $$;
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('variante_a'), 150000);
create function pg_temp.mon_prix() returns bigint language sql as $$
  select (public.devis_commande(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 'tunis') -> 'lignes' -> 0 ->> 'prix_unitaire_millimes')::bigint $$;

select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus"}') $$), 'module', 'sans le module : non');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');

-- ---------------------------------------------------------------------
-- Qui ouvre, et ce qu'il faut
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select throws_ok($$ select pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus"}') $$, '42501', null, 'la confirmation n''ouvre pas de compte : c''est un prix');
select tests.connecte('proprio_b');
select throws_ok($$ select pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus"}') $$, '42501', null, 'une autre boutique non plus');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "123", "raison_sociale": "Bâtiplus"}') $$), 'telephone', 'un numéro illisible : non');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 444", "nom": "Walid"}') $$), 'raison_sociale', 'sans raison sociale : non');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 444"}') $$), 'nom', 'ni nom ni société : non');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus", "matricule_fiscal": "XX"}') $$), 'matricule', 'un matricule illisible : non');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus", "email": "pas une adresse"}') $$), 'email', 'une adresse illisible : non');
select is(tests.indice($$ select pg_temp.ouvre('{"id": "00000000-0000-4000-8000-000000000000", "raison_sociale": "Bâtiplus"}') $$), 'client', 'un client inconnu : non');
select is(tests.indice(format($$ select pg_temp.ouvre('{"id": "%s", "raison_sociale": "Bâtiplus"}') $$, tests.id('fiche_client_ab_b'))), 'client', 'le client d''une autre boutique : non');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus"}', repeat('x', 81)) $$), 'metier', 'un métier trop long : non');

-- ---------------------------------------------------------------------
-- Un client créé sur place, qui se connecte ensuite avec son numéro
-- ---------------------------------------------------------------------
select is(pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567a/m/000", "email": "Contact@Batiplus.tn"}', 'Maçonnerie') ->> 'raison_sociale',
  'Bâtiplus SARL', 'le compte s''ouvre, la fiche naît avec lui');
reset role;
select results_eq($$ select cp.statut, cp.origine, cp.raison_sociale, cp.matricule_fiscal, cp.metier, cp.acces_email, cp.decide_par from public.comptes_pro cp join public.clients c on c.id = cp.client_id where c.boutique_id = tests.id('A') and c.telephone = '+21622333444' $$,
  format($$ values ('valide'::text, 'equipe'::text, 'Bâtiplus SARL'::text, '1234567A/M/000'::text, 'Maçonnerie'::text, 'contact@batiplus.tn'::text, %L::uuid) $$, tests.id('proprio_a')), 'ouvert par l''équipe, avec son matricule et son e-mail');
select is((select count(*)::int from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'clients.compte_pro'), 1, 'au journal');
select is((select count(*)::int from public.courriels_equipe), 0, 'l''équipe n''est pas prévenue de ce qu''elle vient de faire');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 444", "raison_sociale": "Bâtiplus SARL"}') $$), 'deja', 'déjà ouvert : on le dit');
select is(tests.indice($$ select pg_temp.ouvre('{"telephone": "22 333 445", "raison_sociale": "Autre", "email": "contact@batiplus.tn"}') $$), 'email', 'une adresse n''ouvre qu''un compte');

reset role;
do $$ begin perform tests.cree_utilisateur(u) from unnest(array['walid_tel', 'walid_mail', 'curieux']) u; end $$;
update auth.users set phone = '21622333444', phone_confirmed_at = now(), email = null where id = tests.id('walid_tel');
select tests.connecte('walid_tel');
select is(pg_temp.mon_prix(), 150000::bigint, 'il se connecte avec ce numéro : ses prix pro valent tout de suite');
select is((public.mes_prix_pro(tests.id('A'), array[tests.id('produit_a')]) ->> tests.id('variante_a')::text)::bigint, 150000::bigint, '… sur les fiches aussi');
select ok(public.rattacher_mon_client(tests.id('A')), 'sa fiche se rattache à son compte');
select is(public.mon_compte_pro(tests.id('A')) ->> 'statut', 'valide', '« Mes commandes » dit son compte professionnel');
select ok(not public.rattacher_mon_client(tests.id('A')), 'une fois');
reset role;
select is((select count(*)::int from public.clients where boutique_id = tests.id('A') and telephone = '+21622333444'), 1, 'pas de seconde fiche');

-- ---------------------------------------------------------------------
-- Par l'e-mail que l'équipe a donné : celui-là seul
-- ---------------------------------------------------------------------
-- Une commande passée sans compte avec le numéro d'un autre et l'adresse d'un curieux.
insert into public.clients (id, boutique_id, nom, telephone, email) values (tests.nouvel_id('sud'), tests.id('A'), 'Moez', '+21623111222', 'curieux@exemple.tn');
update auth.users set email = 'curieux@exemple.tn', email_confirmed_at = now() where id = tests.id('curieux');
update auth.users set email = 'achats@electrosud.tn', email_confirmed_at = now() where id = tests.id('walid_mail');
select tests.connecte('proprio_a');
select lives_ok(format($$ select pg_temp.ouvre('{"id": "%s", "raison_sociale": "Électro Sud"}') $$, tests.id('sud')), 'un compte ouvert sans donner d''adresse');
select tests.connecte('curieux');
select is(pg_temp.mon_prix(), 189000::bigint, 'l''adresse laissée sur une commande n''ouvre pas la fiche : prix public');
select ok(not public.rattacher_mon_client(tests.id('A')), '… et ne la rattache pas');
reset role;
update public.comptes_pro set statut = 'retire', motif = 'Essai' where client_id = tests.id('sud');
select tests.connecte('proprio_a');
select lives_ok(format($$ select pg_temp.ouvre('{"id": "%s", "raison_sociale": "Électro Sud", "email": "achats@electrosud.tn"}') $$, tests.id('sud')), 'rouvert, avec l''adresse du client');
reset role;
update auth.users set email_confirmed_at = null where id = tests.id('walid_mail');
select tests.connecte('walid_mail');
select is(pg_temp.mon_prix(), 189000::bigint, 'une adresse pas encore prouvée par un code : prix public');
reset role;
update auth.users set email_confirmed_at = now() where id = tests.id('walid_mail');
select tests.connecte('walid_mail');
select is(pg_temp.mon_prix(), 150000::bigint, 'connecté avec cette adresse : ses prix pro');
select ok(public.rattacher_mon_client(tests.id('A')), '… et sa fiche');
select tests.connecte('client_a');
select is(pg_temp.mon_prix(), 189000::bigint, 'un autre client reste au prix public');

-- ---------------------------------------------------------------------
-- Une demande en attente, un client bloqué, la nouvelle au client
-- ---------------------------------------------------------------------
select lives_ok($$ select public.demander_compte_pro(tests.id('A'), 'Client A SARL') $$, 'le client A demande en ligne');
select tests.connecte('proprio_a');
select lives_ok(format($$ select pg_temp.ouvre('{"id": "%s"}') $$, tests.id('fiche_client_a')), 'l''équipe l''ouvre sans retaper sa raison sociale');
reset role;
select is((select origine from public.comptes_pro where client_id = tests.id('fiche_client_a')), 'client', 'c''est une réponse à sa demande');
update public.clients set niveau_risque = 'bloque' where id = tests.id('fiche_client_ab_a');
select tests.connecte('proprio_a');
select is(tests.indice(format($$ select pg_temp.ouvre('{"id": "%s", "raison_sociale": "AB"}') $$, tests.id('fiche_client_ab_a'))), 'bloque', 'un client bloqué : non, sa confiance d''abord');
select is(public.gestion_compte_pro(tests.id('A'), tests.id('sud')) -> 'compte' ->> 'acces_email', 'achats@electrosud.tn', 'la carte dit avec quelle adresse il se connecte');
select is((select x ->> 'origine' from jsonb_array_elements(public.gestion_comptes_pro(tests.id('A'), 'valides') -> 'comptes') x where x ->> 'client_id' = tests.id('fiche_client_a')::text), 'client', 'la liste dit qui l''a voulu');
select tests.service();
select is(public.compte_pro_reponse(tests.id('A'), tests.id('sud')) ->> 'email', 'achats@electrosud.tn', 'l''adresse donnée exprès suffit, sans les e-mails automatiques des commandes');
select is(public.compte_pro_reponse(tests.id('A'), tests.id('fiche_client_a')) ->> 'email', null, 'la réponse à une demande, elle, suit le réglage');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true');
select tests.service();
select is(public.compte_pro_reponse(tests.id('A'), tests.id('sud')) ->> 'origine', 'equipe', 'la nouvelle au client : ouvert par la boutique, il n''a rien demandé');
select is(public.compte_pro_reponse(tests.id('A'), tests.id('sud')) ->> 'email', 'achats@electrosud.tn', '… à l''adresse donnée');
select tests.anonyme();
select throws_ok($$ select pg_temp.ouvre('{"telephone": "22 333 999", "raison_sociale": "Pirate"}') $$, '42501', null, 'un visiteur n''ouvre rien');
-- Redemander en ligne après un retrait : la demande est de nouveau celle du client.
reset role;
update public.comptes_pro set statut = 'retire', motif = 'Essai' where client_id = tests.id('sud');
select tests.connecte('walid_mail');
select lives_ok($$ select public.demander_compte_pro(tests.id('A'), 'Électro Sud') $$, 'retiré, il redemande en ligne');
reset role;
select is((select origine from public.comptes_pro where client_id = tests.id('sud')), 'client', '… c''est sa demande');

select * from finish();
rollback;
