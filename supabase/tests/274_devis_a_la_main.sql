-- =====================================================================
-- 274 · Le devis fait à la main (alpha, N029 ; le vrai total, N038)
-- =====================================================================
begin;
\ir outils.psql

select plan(82);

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

do $$ begin perform tests.cree_utilisateur(u) from unnest(array['compta_a', 'vendeur_a']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable'), (tests.id('A'), tests.id('vendeur_a'), 'vendeur');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 57000, 100, true),
  (tests.nouvel_id('tube'),  tests.id('A'), tests.id('produit_a'), 'TUBE-20',  '{"couleur": "Bleu"}',  10000, 10, true);
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('gaine'), 55500);

create function tests.journal(p_cible text) returns setof plateforme.journal_audit language sql security definer set search_path = '' as $$
  select * from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'devis.envoyer' and cible = p_cible order by id $$;

-- La liste de Bâtiplus : 60 gaines, 2 tubes (null : le prix proposé).
create function pg_temp.liste(p_q integer default 60, p_prix bigint default null) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', p_q, 'prix_millimes', p_prix),
                           jsonb_build_object('variante_id', tests.id('tube'), 'quantite', 2)) $$;
create function pg_temp.enr(p_client jsonb, p_lignes jsonb default pg_temp.liste(), p_options jsonb default '{}', p_envoyer boolean default false,
                            p_numero text default null, p_cle text default gen_random_uuid()::text, p_version timestamptz default null) returns jsonb language sql as $$
  select public.gestion_enregistrer_devis(tests.id('A'), p_numero, p_cle, p_client, p_lignes, p_options, p_envoyer, p_version) $$;
create function pg_temp.d(p_numero text) returns jsonb language sql as $$ select public.gestion_devis(tests.id('A'), p_numero) $$;
create function pg_temp.batiplus() returns jsonb language sql immutable as $$ select '{"telephone": "22 333 444", "raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000"}'::jsonb $$;

-- ---------------------------------------------------------------------
-- Le module, les rôles
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.enr(pg_temp.batiplus()) $$), 'module', 'sans le module devis : non');
select is(tests.indice($$ select public.gestion_devis_catalogue(tests.id('A')) $$), 'module', '… ni son catalogue');
reset role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'devis'), (tests.id('A'), 'comptes_pro');
select tests.connecte('vendeur_a');
select throws_ok($$ select pg_temp.enr(pg_temp.batiplus()) $$, '42501', null, 'le magasin ne fait pas de devis');
select tests.connecte('compta_a');
select throws_ok($$ select pg_temp.enr(pg_temp.batiplus()) $$, '42501', null, 'la comptabilité non plus');
select tests.connecte('lecture_a');
select throws_ok($$ select pg_temp.enr(pg_temp.batiplus()) $$, '42501', null, 'la lecture non plus');
select throws_ok($$ select public.gestion_chercher_client(tests.id('A'), 'client') $$, '42501', null, '… ni ne cherche un client à servir');
select tests.connecte('proprio_b');
select throws_ok($$ select pg_temp.enr(pg_temp.batiplus()) $$, '42501', null, 'une autre boutique non plus');

-- ---------------------------------------------------------------------
-- La direction : un client créé sur place, un brouillon, l'envoi
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.enr('{"telephone": "22"}') $$), 'telephone', 'un numéro illisible : non');
select is(tests.indice($$ select pg_temp.enr('{"telephone": "22 333 444"}') $$), 'nom', 'ni nom ni société : non');
select is(tests.indice($$ select pg_temp.enr(pg_temp.batiplus(), '[]') $$), 'panier', 'une liste vide : non');
select is(tests.indice($$ select pg_temp.enr(pg_temp.batiplus(), pg_temp.liste() || pg_temp.liste()) $$), 'panier', 'un article deux fois : non');
select is(tests.indice($$ select pg_temp.enr(pg_temp.batiplus(), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a_brouillon'), 'quantite', 1))) $$), 'panier', 'un article hors vente : non');
select is(tests.indice($$ select pg_temp.enr(pg_temp.batiplus(), pg_temp.liste(60, -5)) $$), 'prix', 'un prix négatif : non');
select is(tests.indice($$ select pg_temp.enr(pg_temp.batiplus(), pg_temp.liste(), '{}', false, null, 'court') $$), 'cle', 'une clé illisible : non');
select is((select count(*)::int from public.devis), 0, 'rien n''est né de ces refus');
select is(pg_temp.enr(pg_temp.batiplus(), pg_temp.liste(), '{"frais": 60000, "validite_jours": 15, "note": "Livré sur le chantier"}', false, null, 'cle-devis-0000000001') ->> 'numero', 'DEV-00001', 'un brouillon : DEV-00001');
select is(pg_temp.enr(pg_temp.batiplus(), pg_temp.liste(), '{}', false, null, 'cle-devis-0000000001') ->> 'rejoue', 'true', 'le même envoi deux fois : un seul devis');
select results_eq($$ select x ->> 'statut', x ->> 'origine', x -> 'client' ->> 'nom', x -> 'client' ->> 'matricule_fiscal', (x ->> 'frais_livraison_millimes')::bigint, x ->> 'note' from (select pg_temp.d('DEV-00001') x) q $$,
  $$ values ('demande'::text, 'equipe'::text, 'Bâtiplus SARL'::text, '1234567A/M/000'::text, 60000::bigint, 'Livré sur le chantier'::text) $$, 'le brouillon : fait par l''équipe, au nom de la société');
select results_eq($$ select l ->> 'sku', (l ->> 'quantite')::int, (l ->> 'prix_devis_millimes')::bigint from jsonb_array_elements(pg_temp.d('DEV-00001') -> 'lignes') l $$,
  $$ values ('GAINE-25'::text, 60, 57000::bigint), ('TUBE-20', 2, 10000) $$, 'sans compte professionnel : le prix du catalogue est proposé');
select is(pg_temp.d('DEV-00001') -> 'jeton', 'null'::jsonb, 'un brouillon n''a pas de lien');
reset role;
select is((select count(*)::int from public.courriels_equipe), 0, 'l''équipe n''est pas prévenue d''une demande qui n''en est pas une');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true');

-- Son compte professionnel ouvert, ses prix sont proposés d'office.
select tests.connecte('proprio_a');
select public.gestion_ouvrir_compte_pro(tests.id('A'), pg_temp.batiplus());
select is(pg_temp.enr(null, pg_temp.liste(), '{"frais": 60000}', false, 'DEV-00001') ->> 'numero', 'DEV-00001', 'la liste se réenregistre');
select is((pg_temp.d('DEV-00001') -> 'lignes' -> 0 ->> 'prix_devis_millimes')::bigint, 55500::bigint, 'son prix pro est proposé d''office');
select is(pg_temp.enr(null, pg_temp.liste(80, 54000), '{"frais": 60000, "validite_jours": 30}', true, 'DEV-00001') ->> 'statut', 'envoye', '80 plutôt que 60, à 54 TND : envoyé');
select results_eq($$ select x ->> 'statut', (x ->> 'total_millimes')::bigint, (x ->> 'valide_jusqu_au')::date - (now() at time zone 'Africa/Tunis')::date, jsonb_array_length(x -> 'lignes') from (select pg_temp.d('DEV-00001') x) q $$,
  $$ values ('envoye'::text, (80 * 54000 + 20000)::bigint, 30, 2) $$, 'ses lignes, son total, sa validité');
select ok(pg_temp.d('DEV-00001') ->> 'jeton' ~ '^[0-9a-f]{64}$', 'envoyé : la direction a le lien du client');
select results_eq($$ select (j -> 'apres' ->> 'articles')::bigint, (j -> 'apres' ->> 'frais')::bigint, (j -> 'apres' ->> 'total')::bigint from jsonb_array_elements(pg_temp.d('DEV-00001') -> 'journal') j where j ->> 'action' = 'devis.envoyer' $$,
  $$ values ((80 * 54000 + 20000)::bigint, 60000::bigint, (80 * 54000 + 80000)::bigint) $$, 'le journal porte le vrai total, transport compris');
select is((public.gestion_liste_devis(tests.id('A'), 'envoyes') -> 'devis' -> 0 ->> 'frais_livraison_millimes')::bigint, 60000::bigint, 'la liste a de quoi montrer le même');
select is(tests.indice($$ select pg_temp.enr(null, pg_temp.liste(), '{}', false, 'DEV-00001') $$), 'envoye', 'chez le client, il ne change pas sans être renvoyé');
select is(tests.indice($$ select pg_temp.enr(null, pg_temp.liste(), '{}', true, 'DEV-00001', null, now() - interval '1 day') $$), 'change', 'un collègue l''a changé entre-temps : non');
create temp table jetons as select pg_temp.d('DEV-00001') ->> 'jeton' as avant;
select lives_ok($$ select pg_temp.enr(null, jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 70, 'prix_millimes', 54000)), '{"frais": null}', true, 'DEV-00001') $$, 'renvoyé avec une ligne de moins');
select is(jsonb_array_length(pg_temp.d('DEV-00001') -> 'lignes'), 1, 'le tube n''y est plus');
select is(pg_temp.d('DEV-00001') ->> 'jeton', (select avant from jetons), 'le même lien : celui que le client a déjà');
select is((select (j -> 'avant' ->> 'total')::bigint from (select to_jsonb(a) as j from tests.journal('DEV-00001') a) x order by j ->> 'id' desc limit 1), (80 * 54000 + 80000)::bigint, 'renvoyé, le journal garde aussi l''ancien total');

-- ---------------------------------------------------------------------
-- La personne aux appels prépare, la direction envoie
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select is(tests.indice($$ select pg_temp.enr('{"telephone": "20 000 001", "nom": "Client A"}', pg_temp.liste(), '{}', true) $$), 'role', 'la confirmation n''envoie pas');
select is(pg_temp.enr('{"telephone": "23 555 666", "nom": "Hichem"}', pg_temp.liste(5, 1), '{"note": "Rappelle à 17 h", "frais": 0}') ->> 'numero', 'DEV-00002', 'elle prépare un brouillon');
select results_eq($$ select (x -> 'lignes' -> 0 ->> 'prix_devis_millimes')::bigint, x -> 'frais_livraison_millimes', x ->> 'note', (x ->> 'a_moi')::boolean, x -> 'jeton' from (select pg_temp.d('DEV-00002') x) q $$,
  $$ values (57000::bigint, 'null'::jsonb, 'Rappelle à 17 h'::text, true, 'null'::jsonb) $$, 'aux prix proposés : ni prix à elle, ni livraison offerte, ni lien');
select lives_ok($$ select pg_temp.enr(null, pg_temp.liste(8), '{}', false, 'DEV-00002') $$, 'elle corrige son brouillon');
select is(tests.indice($$ select pg_temp.enr(null, pg_temp.liste(8), '{}', false, 'DEV-00001') $$), 'envoye', 'un devis envoyé, non');
select is(tests.indice(format($$ select public.gestion_chiffrer_devis(%L, 'DEV-00002', '{}', 0, 15, null, true) $$, tests.id('A'))), 'role', 'elle ne l''envoie pas par un autre chemin');
select tests.connecte('proprio_a');
select is(pg_temp.enr('{"telephone": "23 555 777", "nom": "Moez"}') ->> 'numero', 'DEV-00003', 'un brouillon de la direction');
select tests.connecte('confirm_a');
select is(tests.indice($$ select pg_temp.enr(null, pg_temp.liste(8), '{}', false, 'DEV-00003') $$), 'role', 'elle ne touche pas à celui de la direction');

-- ---------------------------------------------------------------------
-- L'accord donné au téléphone
-- ---------------------------------------------------------------------
create function pg_temp.accord(p_numero text, p_cle text default gen_random_uuid()::text, p_livraison jsonb default '{"mode": "domicile", "ligne1": "Zone industrielle", "ville": "Tunis", "gouvernorat": "tunis"}', p_tel text default '22 333 444') returns jsonb language sql as $$
  select public.gestion_accorder_devis(tests.id('A'), p_numero, p_cle, 'telephone', jsonb_build_object('nom', 'Walid Hamdi', 'telephone', p_tel), p_livraison, true) $$;
select is(tests.indice($$ select pg_temp.accord('DEV-00002') $$), 'role', 'un brouillon n''engage pas un prix : la direction d''abord');
select tests.connecte('vendeur_a');
select throws_ok($$ select pg_temp.accord('DEV-00001') $$, '42501', null, 'le magasin ne note pas d''accord');
select tests.connecte('confirm_a');
select is(tests.indice($$ select pg_temp.accord('DEV-00001', 'cle-accord-000000001', '{"mode": "domicile", "ville": "Tunis", "gouvernorat": "tunis"}') $$), 'adresse', 'sans adresse : non');
select is(tests.indice($$ select pg_temp.accord('DEV-00999') $$), 'devis', 'un devis inconnu : non');
create temp table fait as select pg_temp.accord('DEV-00001') as r;
select is((select r ->> 'statut' from fait), 'confirmee', 'le client a dit oui à Rim : la commande naît, confirmée');
reset role;
create function pg_temp.commande() returns public.commandes language sql as $$ select c.* from public.commandes c join fait on c.numero = r ->> 'numero' where c.boutique_id = tests.id('A') $$;
select results_eq($$ select origine::text, canal, saisie_par, note_interne, sous_total_millimes, frais_livraison_millimes from pg_temp.commande() $$,
  format($$ values ('manuelle'::text, 'telephone'::text, %L::uuid, 'Devis DEV-00001 accepté'::text, (70 * 54000)::bigint, 6000::bigint) $$, tests.id('confirm_a')), 'aux prix du devis, avec les frais de la zone, saisie par elle');
select is((select client_id from public.devis where numero = 'DEV-00001' and boutique_id = tests.id('A')), (pg_temp.commande()).client_id, 'sur la fiche du client du devis');
select results_eq($$ select statut, accord_par, commande_id from public.devis where numero = 'DEV-00001' and boutique_id = tests.id('A') $$,
  $$ select 'accepte'::text, 'equipe'::text, (pg_temp.commande()).id $$, 'le devis est accepté, relié à sa commande');
select is((select stock from public.variantes where id = tests.id('gaine')), 30, 'le stock est réservé (100 − 70)');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.accord('DEV-00001') $$), 'etat', 'un devis ne s''accepte qu''une fois');
select ok(exists (select 1 from jsonb_array_elements(pg_temp.d('DEV-00001') -> 'journal') j where j ->> 'action' = 'devis.accord' and j -> 'apres' ->> 'par' = 'equipe'), 'l''accord est au journal');

-- ---------------------------------------------------------------------
-- 40 demandées, 30 en stock : un devis envoyé s'accepte, sa commande attend ce qui manque (N043)
-- ---------------------------------------------------------------------
select pg_temp.enr(pg_temp.batiplus(), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 40, 'prix_millimes', 54000)), '{"frais": 0}', true);
create temp table attend as select pg_temp.accord('DEV-00004') as r;
select is((select r ->> 'statut' from attend), 'confirmee', 'il manque dix pièces : la commande naît quand même, confirmée');
reset role;
create function pg_temp.c2() returns public.commandes language sql as $$ select c.* from public.commandes c join attend on c.numero = r ->> 'numero' where c.boutique_id = tests.id('A') $$;
create function pg_temp.lignes2() returns setof text language sql as $$ select l.quantite || case when l.precommande and l.precommande_servie_le is null then ' attendues' else ' réservées' end || ' ' || l.total_ligne_millimes from public.commande_lignes l where l.commande_id = (pg_temp.c2()).id order by l.precommande and l.precommande_servie_le is null $$;
select results_eq($$ select * from pg_temp.lignes2() $$, $$ values ('30 réservées 1620000'::text), ('10 attendues 540000'::text) $$, 'trente réservées, dix attendues, aux prix du devis');
select results_eq($$ select total_millimes, en_attente_arrivage from pg_temp.c2() $$, $$ values (2160000::bigint, true) $$, 'le total du devis ; la commande sait qu''elle attend');
select is((select stock from public.variantes where id = tests.id('gaine')), 0, 'plus rien à vendre, et jamais moins que zéro');
select tests.connecte('proprio_a');
select results_eq($$ select (x ->> 'attend_pieces')::boolean, x -> 'arrivage_prevu' from (select public.gestion_commande(tests.id('A'), (select r ->> 'numero' from attend)) x) q $$,
  $$ values (true, 'null'::jsonb) $$, 'la fiche dit qu''elle attend ; aucune date : rien n''est annoncé');
select results_eq($$ select (c ->> 'a_preparer')::int, (c ->> 'precommandes')::int from (select public.gestion_liste_commandes(tests.id('A'), 'precommandes') -> 'compteurs' as c) x $$,
  $$ values (1, 1) $$, 'hors de « À préparer » : seule la première commande s''y trouve');
select throws_ok(format($$ select public.gestion_expedier(%L, %L, null, null, null) $$, tests.id('A'), (select r ->> 'numero' from attend)), '23514', 'Cette commande attend son arrivage : elle part quand toutes ses pièces sont arrivées', 'elle ne part pas incomplète');
select is(tests.indice($$ select pg_temp.enr(null, pg_temp.liste(), '{}', true, 'DEV-00004') $$), 'etat', 'ses prix sont dits : ils ne changent plus');

-- Un arrivage trop petit, puis un qui couvre : la date, et ce qui se précommande encore à la vitrine.
reset role;
insert into public.arrivages (id, boutique_id, nom, date_prevue) values (tests.nouvel_id('petit'), tests.id('A'), 'Petit', current_date + 5), (tests.nouvel_id('grand'), tests.id('A'), 'Grand', current_date + 12);
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (tests.id('A'), tests.id('petit'), tests.id('gaine'), 4);
select is(private.arrivage_prevu(tests.id('A'), (pg_temp.c2()).id), null, 'quatre annoncées pour dix : toujours pas de date');
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (tests.id('A'), tests.id('grand'), tests.id('gaine'), 20);
select is(private.arrivage_prevu(tests.id('A'), (pg_temp.c2()).id), current_date + 12, 'vingt de plus : la date de celui qui complète');
select is(private.capacite_precommande(tests.id('A'), tests.id('gaine')), 14, 'des vingt-quatre à venir, dix sont promises : la vitrine n''en offre que quatorze');
update public.arrivages set statut = 'annule' where id = tests.id('grand');
select is(private.arrivage_prevu(tests.id('A'), (pg_temp.c2()).id), null, 'annulé : la date s''efface, on ne promet plus rien');

-- Ce qui arrive est mis de côté, même s'il en manque encore ; puis la ligne se referme.
select tests.connecte('proprio_a');
select public.gestion_reception(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 4)), 'Arrivage');
reset role;
select results_eq($$ select * from pg_temp.lignes2() $$, $$ values ('34 réservées 1836000'::text), ('6 attendues 324000'::text) $$, 'quatre arrivent : mises de côté, pas revendues');
select is((select stock from public.variantes where id = tests.id('gaine')), 0, '… le stock de la vitrine reste à zéro');
select tests.connecte('proprio_a');
select public.gestion_reception(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 16)), 'Arrivage');
reset role;
select results_eq($$ select * from pg_temp.lignes2() $$, $$ values ('40 réservées 2160000'::text) $$, 'tout est là : une seule ligne, comme au devis');
select results_eq($$ select total_millimes, en_attente_arrivage from pg_temp.c2() $$, $$ values (2160000::bigint, false) $$, 'elle passe « à préparer », au même total');
select is((select stock from public.variantes where id = tests.id('gaine')), 10, 'les dix de trop se vendent');
select is((select sum(delta)::int from public.stock_mouvements where commande_id = (pg_temp.c2()).id), -40, 'le journal du stock en a sorti quarante, ni plus ni moins');
select tests.connecte('proprio_a');

-- « C'est bon, envoie » pendant l'appel : le brouillon de la direction devient une commande. Annulée, elle rend ce qu'elle avait.
create temp table appel as select pg_temp.accord('DEV-00003', 'cle-accord-000000009', '{"mode": "domicile", "ligne1": "1 rue", "ville": "Tunis", "gouvernorat": "tunis"}', '23 555 777') as r;
select is((select r ->> 'statut' from appel), 'confirmee', 'un brouillon de la direction, accepté pendant l''appel');
select ok(pg_temp.d('DEV-00003') ->> 'envoye_le' is not null, '… il est noté envoyé au passage');
reset role;
select is((select stock from public.variantes where id = tests.id('gaine')), 0, 'il prend les dix gaines restantes, et attend les autres');
update public.commandes set statut = 'annulee', motif_annulation = 'Il a changé d''avis' where boutique_id = tests.id('A') and numero = (select r ->> 'numero' from appel);
select is((select stock from public.variantes where id = tests.id('gaine')), 10, 'annulée : elle rend les dix qu''elle avait, pas celles qu''elle attendait');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.accord('DEV-00003') $$), 'etat', 'son devis ne s''accepte pas deux fois');
select pg_temp.enr(pg_temp.batiplus(), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 40, 'prix_millimes', 54000)), '{"frais": 0}', true);
select is(tests.indice($$ select pg_temp.accord('DEV-00005', gen_random_uuid()::text, '{"mode": "comptoir"}') $$), 'comptoir', 'au comptoir on ne remet que ce qu''on a (et il faut être au magasin)');

-- Annulé, expiré.
select pg_temp.enr('{"telephone": "23 555 888", "nom": "Sami"}');
select lives_ok($$ select public.gestion_annuler_devis(tests.id('A'), 'DEV-00006', '') $$, 'un brouillon que personne n''a vu s''abandonne sans motif');
select pg_temp.enr('{"telephone": "23 555 888", "nom": "Sami"}', pg_temp.liste(1), '{}', true);
select is(tests.indice($$ select public.gestion_annuler_devis(tests.id('A'), 'DEV-00007', '') $$), 'motif', 'un devis envoyé, non : le client lit pourquoi');
reset role;
update public.devis set valide_jusqu_au = current_date - 1 where boutique_id = tests.id('A') and numero = 'DEV-00007';
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.accord('DEV-00007') $$), 'expire', 'expiré : on le renvoie d''abord');
select is(pg_temp.enr(null, pg_temp.liste(1), '{}', true, 'DEV-00007') ->> 'statut', 'envoye', '… ce qui se fait');

-- La boutique suspendue ne fait plus de devis.
reset role;
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.enr(pg_temp.batiplus()) $$), 'suspendue', 'boutique suspendue : pas de nouveau devis');

select * from finish();
rollback;
