-- =====================================================================
-- 275 · Le lien d'un devis : lire, accepter, refuser sans compte (N029)
-- =====================================================================
begin;
\ir outils.psql

select plan(67);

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

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'devis'), (tests.id('A'), 'comptes_pro'), (tests.id('B'), 'devis');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true'), (tests.id('A'), 'paiement.echeance', 'true'), (tests.id('A'), 'commande.max_par_visiteur', '2');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 57000, 100, true);

create function tests.envoie(p_quantite integer, p_options jsonb default '{"frais": 60000}', p_client jsonb default '{"telephone": "22 333 444", "raison_sociale": "Bâtiplus SARL", "matricule_fiscal": "1234567A/M/000", "email": "contact@batiplus.tn"}') returns text language sql as $$
  select public.gestion_enregistrer_devis(tests.id('A'), null, gen_random_uuid()::text, p_client,
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', p_quantite, 'prix_millimes', 55000)), p_options, true) ->> 'numero' $$;
create function tests.jeton(p_numero text) returns text language sql security definer set search_path = '' as $$
  select l.jeton from private.devis_liens l join public.devis d on d.id = l.devis_id where d.boutique_id = tests.id('A') and d.numero = p_numero $$;
create function pg_temp.lit(p_numero text) returns jsonb language sql as $$ select public.devis_par_lien(tests.id('A'), tests.jeton(p_numero)) $$;
create function pg_temp.accepte(p_numero text, p_total bigint, p_cle text default gen_random_uuid()::text, p_plus jsonb default '{}', p_livraison jsonb default '{"ligne1": "Zone industrielle", "ville": "Tunis", "gouvernorat": "tunis"}', p_visiteur text default null) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  -- Comme le serveur de la vitrine : par l'API, avec le passage du visiteur.
  perform set_config('request.headers', '{"x-forwarded-for": "198.51.100.37"}', true);
  begin
    v := public.devis_lien_accepter(tests.id('A'), tests.jeton(p_numero), p_cle,
      '{"nom": "Walid Hamdi", "telephone": "22 333 444", "accepte_conditions": true}'::jsonb || p_plus, p_livraison, p_total,
      case when p_visiteur is not null then public.commande_passage(tests.id('A'), p_visiteur) end);
  exception when others then
    perform set_config('request.headers', '', true);
    raise;
  end;
  perform set_config('request.headers', '', true);
  return v;
end $$;

select tests.connecte('proprio_a');
select is(tests.envoie(60), 'DEV-00001', 'un devis envoyé : 60 gaines');

-- ---------------------------------------------------------------------
-- Le lien : à personne d'autre qu'au serveur
-- ---------------------------------------------------------------------
select throws_ok($$ select * from private.devis_liens $$, '42501', null, 'l''équipe ne lit pas la table des liens');
select throws_ok($$ select pg_temp.lit('DEV-00001') $$, '42501', null, '… ni n''appelle la fonction du lien');
select tests.anonyme();
select throws_ok($$ select pg_temp.lit('DEV-00001') $$, '42501', null, 'un visiteur non plus, par l''API : le serveur seul (l''anti-robots ne se contourne pas)');
select throws_ok($$ select pg_temp.accepte('DEV-00001', 0) $$, '42501', null, '… ni pour accepter');
select tests.connecte('lecture_a');
select is(public.gestion_devis(tests.id('A'), 'DEV-00001') -> 'jeton', 'null'::jsonb, 'le lien n''est donné qu''à la direction');
reset role;
select ok((select count(distinct jeton) = count(*) and bool_and(jeton ~ '^[0-9a-f]{64}$') from private.devis_liens), 'soixante-quatre signes tirés au hasard, jamais deux fois les mêmes');

select tests.service();
select throws_ok($$ select * from private.devis_liens $$, '42501', null, 'le serveur lui-même ne lit pas la table');
select is(public.devis_par_lien(tests.id('A'), repeat('a', 64)), null, 'un jeton inventé : rien');
select is(public.devis_par_lien(tests.id('A'), 'DEV-00001'), null, 'un numéro n''est pas un jeton');
select is(public.devis_par_lien(tests.id('B'), tests.jeton('DEV-00001')), null, 'le jeton d''une boutique n''ouvre rien chez une autre');

-- ---------------------------------------------------------------------
-- Lire
-- ---------------------------------------------------------------------
select results_eq($$ select x ->> 'statut', x -> 'client' ->> 'raison_sociale', x -> 'client' ->> 'matricule_fiscal', (x ->> 'total_millimes')::bigint, (x ->> 'frais_livraison_millimes')::bigint, (x -> 'lignes' -> 0 ->> 'quantite')::int from (select pg_temp.lit('DEV-00001') x) q $$,
  $$ values ('envoye'::text, 'Bâtiplus SARL'::text, '1234567A/M/000'::text, 3300000::bigint, 60000::bigint, 60) $$, 'le devis entier : la société, son matricule, les lignes, le total');
select ok(not (pg_temp.lit('DEV-00001') -> 'lignes' -> 0) ?| array['stock', 'achat_millimes', 'variante_id'], 'ni stock, ni prix d''achat');
select results_eq($$ select (x ->> 'frais_livraison_millimes')::bigint, (x ->> 'total_millimes')::bigint from (select public.devis_lien_chiffrer(tests.id('A'), tests.jeton('DEV-00001'), 'tunis', 'domicile') x) q $$,
  $$ values (60000::bigint, 3360000::bigint) $$, 'chiffré pour son gouvernorat : les frais du devis');
select is(tests.indice($$ select public.devis_lien_chiffrer(tests.id('A'), tests.jeton('DEV-00001'), 'tunis', 'avion') $$), 'adresse', 'un mode inconnu : non');

-- ---------------------------------------------------------------------
-- Accepter
-- ---------------------------------------------------------------------
select is(tests.indice($$ select pg_temp.accepte('DEV-00001', 3360000, 'cle-lien-devis-000001', '{"accepte_conditions": false}') $$), 'conditions', 'sans accepter les conditions : non');
select is(tests.indice($$ select pg_temp.accepte('DEV-00001', 3360000, 'cle-lien-devis-000001', '{"telephone": "12"}') $$), 'contact', 'sans numéro lisible : non');
select is(tests.indice($$ select pg_temp.accepte('DEV-00001', 3360000, 'cle-lien-devis-000001', '{}', '{"ville": "Tunis", "gouvernorat": "tunis"}') $$), 'adresse', 'sans adresse : non');
select is(tests.indice($$ select pg_temp.accepte('DEV-00001', 1000, 'cle-lien-devis-000001') $$), 'total', 'un total qui n''est pas celui du devis : non');
select is(tests.indice($$ select public.devis_lien_accepter(tests.id('A'), tests.jeton('DEV-00001'), 'cle-lien-devis-000001', '{"nom": "W", "accepte_conditions": true}', '{}', 0, 'faux passage') $$), 'passage', 'un passage inventé : non');
create temp table fait as select pg_temp.accepte('DEV-00001', 3360000, 'cle-lien-devis-000001', '{}', '{"ligne1": "Zone industrielle", "ville": "Tunis", "gouvernorat": "tunis"}', 'visiteur-1') as r;
select ok((select r ->> 'numero' is not null and r ->> 'jeton' ~ '^[0-9a-f]{64}$' from fait), 'accepté sans compte, même si la boutique en exige un pour commander');
reset role;
create function pg_temp.commande() returns public.commandes language sql as $$ select c.* from public.commandes c join fait on c.numero = r ->> 'numero' where c.boutique_id = tests.id('A') $$;
select results_eq($$ select origine::text, statut::text, sous_total_millimes, frais_livraison_millimes, note_client, conditions_acceptees is not null from pg_temp.commande() $$,
  $$ values ('vitrine'::text, 'recue'::text, 3300000::bigint, 60000::bigint, 'Devis DEV-00001 accepté'::text, true) $$, 'la commande naît aux prix du devis, à confirmer comme les autres');
select is((pg_temp.commande()).client_id, (select client_id from public.devis where boutique_id = tests.id('A') and numero = 'DEV-00001'), 'sur la fiche du client du devis, pas une nouvelle');
select is((pg_temp.commande()).facturation ->> 'raison_sociale', 'Bâtiplus SARL', 'la facture sera au nom de la société, comme le devis');
select is((select nom from public.clients where id = (pg_temp.commande()).client_id), 'Walid Hamdi', 'son nom complète la fiche de la société');
select is((select count(*)::int from private.visiteurs_gestes where boutique_id = tests.id('A') and geste = 'commande'), 1, 'elle compte parmi les commandes de ce visiteur');
select tests.service();
select is(pg_temp.lit('DEV-00001') ->> 'statut', 'accepte', 'le lien le dit ensuite');
select is(pg_temp.lit('DEV-00001') ->> 'commande', (select r ->> 'numero' from fait), '… avec le numéro de la commande');
select is(tests.indice($$ select pg_temp.accepte('DEV-00001', 3360000) $$), 'deja', 'un devis ne s''accepte qu''une fois');
select is(tests.indice($$ select public.devis_lien_refuser(tests.id('A'), tests.jeton('DEV-00001')) $$), 'deja', '… ni ne se refuse après coup');

-- Il manque des pièces : 50 demandées, 40 en stock. La boutique s'est engagée : son client dit oui (N043).
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.max_par_article', '20'), (tests.id('A'), 'commande.max_en_attente', '1');
insert into public.arrivages (id, boutique_id, nom, date_prevue) values (tests.nouvel_id('janvier'), tests.id('A'), 'Janvier', current_date + 9);
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (tests.id('A'), tests.id('janvier'), tests.id('gaine'), 30);
select tests.connecte('proprio_a');
select is(tests.envoie(50), 'DEV-00002', 'un second devis : 50 gaines, 40 en stock');
select tests.service();
select is(pg_temp.lit('DEV-00002') -> 'a_venir', jsonb_build_object('date_prevue', current_date + 9), 'avant d''accepter, il lit que des pièces arrivent, et quand');
create temp table suite as select pg_temp.accepte('DEV-00002', 2810000) as r;
select ok((select r ->> 'numero' is not null from suite), 'accepté, au-delà des plafonds d''un panier ordinaire');
select results_eq($$ select (x ->> 'attend_pieces')::boolean, (x ->> 'arrivage_prevu')::date, (x ->> 'total_millimes')::bigint, (select sum((l ->> 'quantite')::int)::int from jsonb_array_elements(x -> 'lignes') l where (l ->> 'precommande')::boolean)
  from (select public.commande_suivie(tests.id('A'), r ->> 'numero', r ->> 'jeton') x from suite) q $$,
  $$ values (true, current_date + 9, 2810000::bigint, 10) $$, 'son client lit que dix pièces arrivent, et quand');
select is(tests.indice($$ select pg_temp.accepte('DEV-00002', 2810000) $$), 'deja', 'une fois');
reset role;
select is((select count(*)::int from public.courriels_equipe where boutique_id = tests.id('A') and genre = 'devis_reponse'), 0, 'accepté, c''est une commande : l''équipe l''apprend comme les autres');

-- Refuser.
reset role; select tests.connecte('proprio_a');
select is(tests.envoie(5), 'DEV-00003', 'un troisième');
select tests.service();
select is(tests.indice(format($$ select public.devis_lien_refuser(tests.id('A'), tests.jeton('DEV-00003'), %L) $$, repeat('x', 301))), 'motif', 'un motif trop long : non');
select lives_ok($$ select public.devis_lien_refuser(tests.id('A'), tests.jeton('DEV-00003'), 'Trouvé moins cher') $$, 'refusé, avec son mot');
select is(public.courriels_equipe_file(tests.id('A')) -> 0 -> 'demande' ->> 'message', 'Trouvé moins cher', 'l''équipe est prévenue par e-mail, avec sa raison');
select tests.connecte('proprio_a');
select is(public.gestion_devis(tests.id('A'), 'DEV-00003') ->> 'motif', 'Trouvé moins cher', 'l''équipe le lit');
select ok(exists (select 1 from jsonb_array_elements(public.gestion_devis(tests.id('A'), 'DEV-00003') -> 'journal') j where j ->> 'action' = 'devis.refus' and j -> 'auteur' = 'null'::jsonb), '… au journal, sans auteur de l''équipe');

-- ---------------------------------------------------------------------
-- Périmé avec le devis
-- ---------------------------------------------------------------------
select is(tests.envoie(5), 'DEV-00004', 'un quatrième');
reset role;
update public.devis set valide_jusqu_au = (now() at time zone 'Africa/Tunis')::date - 1 where boutique_id = tests.id('A') and numero in ('DEV-00001', 'DEV-00004');
select tests.service();
select is(pg_temp.lit('DEV-00004') - 'valide_jusqu_au', '{"numero": "DEV-00004", "statut": "expire"}'::jsonb, 'expiré : son numéro et la date, plus un prix');
select is(pg_temp.lit('DEV-00001') ->> 'statut', 'expire', 'accepté aussi, le lien meurt à sa date');
select is(tests.indice($$ select pg_temp.accepte('DEV-00004', 335000) $$), 'expire', 'il ne s''accepte plus');
reset role; select tests.connecte('proprio_a');
select public.gestion_annuler_devis(tests.id('A'), 'DEV-00004', 'Article plus fabriqué');
reset role;
update public.devis set valide_jusqu_au = current_date + 5 where boutique_id = tests.id('A') and numero = 'DEV-00004';
select tests.service();
select is(pg_temp.lit('DEV-00004') - 'valide_jusqu_au', '{"numero": "DEV-00004", "statut": "annule", "motif": "Article plus fabriqué"}'::jsonb, 'annulé : le motif, plus un prix');
select is(tests.indice($$ select pg_temp.accepte('DEV-00004', 335000) $$), 'devis', '… et rien à accepter');

-- ---------------------------------------------------------------------
-- Le règlement convenu, la limite des visiteurs, les portes fermées
-- ---------------------------------------------------------------------
reset role; select tests.connecte('proprio_a');
select public.gestion_ouvrir_compte_pro(tests.id('A'), '{"telephone": "22 333 444", "raison_sociale": "Bâtiplus SARL"}');
select is(tests.envoie(2, '{"frais": 0, "reglement": {"moyen": "virement", "delai": 30}}'), 'DEV-00005', 'un devis à trente jours');
select tests.service();
select is(pg_temp.lit('DEV-00005') -> 'reglement' ->> 'moyen', 'virement', 'le client lit comment il réglera');
update fait set r = pg_temp.accepte('DEV-00005', 110000, 'cle-lien-devis-000005', '{}', '{"ligne1": "Zone industrielle", "ville": "Tunis", "gouvernorat": "tunis"}', 'visiteur-1');
reset role;
select results_eq($$ select mode_paiement::text, reglement_moyen, reglement_delai::int from pg_temp.commande() $$, $$ values ('echeance'::text, 'virement'::text, 30) $$, 'sa commande le porte');
select tests.connecte('proprio_a');
select tests.envoie(1);
select tests.service();
select is(tests.indice($$ select pg_temp.accepte('DEV-00006', 115000, 'cle-lien-devis-000006', '{}', '{"ligne1": "Zone industrielle", "ville": "Tunis", "gouvernorat": "tunis"}', 'visiteur-1') $$), 'essais', 'la limite de commandes par visiteur vaut ici aussi');
select is(public.devis_courriel(tests.id('A'), 'DEV-00006') ->> 'email', 'contact@batiplus.tn', 'l''e-mail du devis part à son adresse');
-- ---------------------------------------------------------------------
-- Les frais habituels : dits tout de suite quand le tarif est le même partout
-- ---------------------------------------------------------------------
reset role;
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.mode_frais', '"fixe"'), (tests.id('A'), 'livraison.frais_fixes_millimes', '7000'), (tests.id('A'), 'livraison.seuil_gratuite_millimes', '500000')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select is(tests.envoie(2, '{}'), 'DEV-00007', 'un devis aux frais habituels');
select tests.envoie(10, '{}');
select results_eq($$ select (x ->> 'frais_prevus_millimes')::bigint, x -> 'frais_livraison_millimes', x -> 'tarif' from (select public.gestion_devis(tests.id('A'), 'DEV-00007') x) q $$,
  $$ values (7000::bigint, 'null'::jsonb, '{"frais_millimes": 7000, "seuil_millimes": 500000}'::jsonb) $$, 'la fiche dit le tarif unique, sans le figer');
select is(public.gestion_devis_catalogue(tests.id('A')) -> 'tarif' ->> 'frais_millimes', '7000', 'le formulaire le compte dans le total');
select is((select (d ->> 'frais_livraison_millimes')::bigint from jsonb_path_query(public.gestion_liste_devis(tests.id('A'), 'envoyes', 50, 0), '$.devis[*] ? (@.numero == "DEV-00007")') d), 7000::bigint, 'la liste aussi');
select tests.service();
select results_eq($$ select (x ->> 'frais_prevus_millimes')::bigint, x -> 'frais_livraison_millimes' from (select pg_temp.lit('DEV-00007') x) q $$, $$ values (7000::bigint, 'null'::jsonb) $$, 'le client le lit avant de dire son gouvernorat');
select is((pg_temp.lit('DEV-00008') ->> 'frais_prevus_millimes')::bigint, 0::bigint, 'au-dessus du seuil : offerte');
select is(pg_temp.lit('DEV-00006') -> 'frais_prevus_millimes', 'null'::jsonb, 'des frais fixés dans le devis : rien à prévoir');
select is((public.devis_courriel(tests.id('A'), 'DEV-00007') ->> 'frais_millimes')::bigint, 7000::bigint, 'l''e-mail dit le même total');
select is((public.devis_lien_chiffrer(tests.id('A'), tests.jeton('DEV-00007'), 'tunis', 'domicile') ->> 'frais_livraison_millimes')::bigint, 7000::bigint, 'et la commande comptera la même chose');
reset role;
update public.reglages set valeur = '"zone"' where boutique_id = tests.id('A') and cle = 'livraison.mode_frais';
select tests.service();
select is(pg_temp.lit('DEV-00007') -> 'frais_prevus_millimes', 'null'::jsonb, 'des frais par zone : le gouvernorat décide');
select is(public.devis_courriel(tests.id('A'), 'DEV-00007') -> 'frais_millimes', 'null'::jsonb, '… dans l''e-mail aussi');
select tests.connecte('proprio_a');
select is(public.gestion_devis_catalogue(tests.id('A')) -> 'tarif', 'null'::jsonb, '… et le formulaire n''avance aucun montant');

reset role;
update plateforme.modules_actifs set actif = false where boutique_id = tests.id('A') and module = 'devis';
select tests.service();
select is(pg_temp.lit('DEV-00006'), null, 'module coupé : le lien ne montre plus rien');
reset role;
update plateforme.modules_actifs set actif = true where boutique_id = tests.id('A') and module = 'devis';
update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select tests.service();
select is(pg_temp.lit('DEV-00006'), null, 'boutique suspendue : non plus');

select * from finish();
rollback;
