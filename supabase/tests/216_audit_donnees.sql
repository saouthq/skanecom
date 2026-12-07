-- =====================================================================
-- 216 · L'audit des données du 07/12 (migration …_audit_donnees) : chaque
--       attaque rejouée échoue, et l'usage normal marche toujours.
-- =====================================================================
begin;
\ir outils.psql

select plan(50);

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

-- Une commande saisie au téléphone : la valise noire de A (189,000), livrée à Tunis (6,000).
create function tests.saisir(p_cle text, p_telephone text) returns jsonb language sql as $$
  select public.gestion_saisir_commande(tests.id('A'), p_cle, 'telephone',
           jsonb_build_object('nom', 'Nadia Ben Salah', 'telephone', p_telephone),
           jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)),
           '{"mode": "domicile", "ligne1": "7 rue des Jasmins", "ville": "La Marsa", "gouvernorat": "tunis"}',
           '{}', false, null, 195000)
$$;
create function tests.chiffrer(p_telephone text) returns jsonb language sql as $$
  select public.gestion_chiffrer_saisie(tests.id('A'), p_telephone,
           jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)),
           '{"mode": "domicile", "gouvernorat": "tunis"}')
$$;
-- Le récapitulatif du panier, demandé par n'importe qui (la vitrine).
create function tests.devis(p_quantite integer) returns jsonb language sql as $$
  select public.devis_commande(tests.id('A'),
           jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', p_quantite)), 'tunis')
$$;
-- Ce que le rôle courant lit, en direct par l'API, de chaque table de A.
create function tests.vues(p_tables text[]) returns jsonb language plpgsql as $$
declare
  t text;
  n bigint;
  r jsonb := '{}';
begin
  foreach t in array p_tables loop
    execute format('select count(*) from public.%I where boutique_id = %L', t, tests.id('A')) into n;
    r := r || jsonb_build_object(t, n);
  end loop;
  return r;
end;
$$;
create function pg_temp.stock_a(p_stock integer) returns void language plpgsql as $$
begin
  perform set_config('skanecom.ecriture_stock', 'on', true);
  update public.variantes set stock = p_stock where id = tests.id('variante_a');
  perform set_config('skanecom.ecriture_stock', '', true);
end;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- =====================================================================
-- 4 (fait d'abord : le stock de la valise est encore entier) · Le récapitulatif
--   du panier ne dit plus le stock exact au-dessus du seuil d'alerte (2)
-- =====================================================================
select pg_temp.stock_a(37);
select tests.anonyme();
select is((tests.devis(999) -> 'lignes' -> 0 ->> 'quantite_disponible')::int, 999,
  'attaque : 999 pièces demandées par un visiteur, 37 en stock → le récapitulatif ne dit plus « 37 »');
select is((tests.devis(999) ->> 'complet')::boolean, false,
  'le panier reste chiffré sur le vrai stock : il n''est pas complet');
select is((tests.devis(999) -> 'lignes' -> 0 ->> 'quantite_disponible')::int,
  (select (v ->> 'stock')::int from public.vitrine_produits p, jsonb_array_elements(p.variantes) v
    where p.id = tests.id('produit_a') and v ->> 'id' = tests.id('variante_a')::text),
  'il dit ce que dit la vitrine (« assez »)');
select ok((select (r ->> 'complet')::boolean and (r -> 'lignes' -> 0 ->> 'quantite_disponible')::int = 2 from (select tests.devis(2) r) x),
  'usage normal : deux valises demandées, deux disponibles, panier complet');
reset role;
select pg_temp.stock_a(2);
select tests.anonyme();
select ok((select not (r ->> 'complet')::boolean and (r -> 'lignes' -> 0 ->> 'quantite_disponible')::int = 2 from (select tests.devis(5) r) x),
  'au seuil d''alerte, le vrai reste, comme la vitrine (« Plus que 2 »), pour ajuster le panier');
reset role;
select pg_temp.stock_a(5);

-- =====================================================================
-- 1 · Une commande saisie au backoffice ne va plus sur la fiche d'un compte
--     qui a seulement DÉCLARÉ le numéro
-- =====================================================================
-- L'auteur : un compte e-mail (« inconnu », numéro jamais prouvé) déclare le numéro de sa victime.
select tests.connecte('inconnu');
select lives_ok($$ select public.modifier_mon_profil(tests.id('A'), 'Nadia Ben Salah', null, '98 765 432') $$,
  'un compte e-mail déclare le numéro d''une autre personne (rien ne le prouve)');
reset role;
select tests.nouvel_id('fiche_auteur');
update tests.ids set id = (select c.id from public.clients c where c.boutique_id = tests.id('A') and c.user_id = tests.id('inconnu'))
 where nom = 'fiche_auteur';
select is((select telephone from public.clients where id = tests.id('fiche_auteur')), '+21698765432', 'sa fiche porte ce numéro');
-- Et la fait passer pour un compte pro, au prix pro.
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
insert into public.comptes_pro (boutique_id, client_id, raison_sociale, statut) values (tests.id('A'), tests.id('fiche_auteur'), 'Fausse SARL', 'valide');
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('variante_a'), 170000);

-- La vraie Nadia appelle la boutique.
select tests.connecte('confirm_a');
select is(public.gestion_saisie_client(tests.id('A'), '98765432') ->> 'connu', 'false',
  'gestion_saisie_client : le numéro n''est pas reconnu sur la fiche d''un compte qui ne l''a pas prouvé');
select is(tests.chiffrer('98765432') ->> 'tarif', 'public',
  'gestion_chiffrer_saisie : ni le compte de l''auteur, ni son prix pro');
select is(tests.saisir('audit-saisie-nadia-0001', '98765432') ->> 'statut', 'recue', 'gestion_saisir_commande : la commande est saisie');
reset role;
select ok((select cl.user_id is null and cl.telephone = '+21698765432' and cl.id <> tests.id('fiche_auteur')
             from public.commandes c join public.clients cl on cl.boutique_id = c.boutique_id and cl.id = c.client_id
            where c.cle_idempotence = 'audit-saisie-nadia-0001'),
  'elle va sur une fiche sans compte, pas sur celle de l''auteur');
select tests.connecte('inconnu');
select is(jsonb_array_length(public.mes_commandes(tests.id('A'))), 0, 'l''auteur ne lit pas la commande de sa victime');
select is(public.mon_profil(tests.id('A')) ->> 'derniere_adresse', null, '… ni son adresse');
select throws_ok($$ select public.inscrire_client(tests.id('A'), 'Nadia Ben Salah', '98765432') $$, '42501', null,
  'inscrire_client (qui écrasait même un numéro prouvé) n''est plus ouverte');

-- Un compte qui a prouvé UN AUTRE numéro ne fait pas mieux.
reset role;
update auth.users set phone = '21655000111', phone_confirmed_at = now() where id = tests.id('inconnu');
select tests.connecte('confirm_a');
select ok((select not (r ->> 'compte')::boolean and (r ->> 'id')::uuid <> tests.id('fiche_auteur')
             from (select public.gestion_saisie_client(tests.id('A'), '98765432') r) x),
  'un compte dont le numéro prouvé est un autre n''est pas retenu non plus : la fiche sans compte l''est');
select is(tests.saisir('audit-saisie-nadia-0002', '98765432') ->> 'statut', 'recue', 'une deuxième commande au même numéro');
reset role;
select is((select count(distinct client_id)::int from public.commandes where cle_idempotence like 'audit-saisie-nadia-%'), 1,
  'elle retrouve la même fiche sans compte (pas une fiche de plus)');

-- Usage normal : Nadia se connecte avec son numéro, prouvé par un code SMS.
select tests.cree_utilisateur('nadia');
update auth.users set phone = '21698765432', phone_confirmed_at = now() where id = tests.id('nadia');
select tests.connecte('nadia');
select ok(public.rattacher_mon_client(tests.id('A')), 'connectée par SMS, Nadia retrouve la fiche de ses commandes');
select is(jsonb_array_length(public.mes_commandes(tests.id('A'))), 2, 'elle lit ses deux commandes');
select tests.connecte('confirm_a');
select ok((select (r ->> 'compte')::boolean and r ->> 'nom' = 'Nadia Ben Salah' from (select public.gestion_saisie_client(tests.id('A'), '98765432') r) x),
  'son compte a prouvé le numéro : la saisie le reconnaît');
select is(tests.saisir('audit-saisie-nadia-0003', '98765432') ->> 'statut', 'recue', 'une troisième commande au téléphone');
reset role;
select is((select cl.user_id from public.commandes c join public.clients cl on cl.boutique_id = c.boutique_id and cl.id = c.client_id
            where c.cle_idempotence = 'audit-saisie-nadia-0003'), tests.id('nadia'),
  'elle va sur la fiche de son compte');

-- =====================================================================
-- 2 · La RLS refuse ce que les fonctions refusent
-- =====================================================================
insert into public.devis (id, boutique_id, rang, numero, client_id)
values (tests.nouvel_id('devis_216'), tests.id('A'), 1, 'DEV-00001', tests.id('fiche_client_a'));
insert into public.devis_lignes (boutique_id, devis_id, variante_id, quantite, produit_nom, prix_catalogue_millimes)
values (tests.id('A'), tests.id('devis_216'), tests.id('variante_a'), 12, 'Valise cabine', 189000);
insert into public.codes_promo (id, boutique_id, code, type, valeur) values (tests.nouvel_id('bon_216'), tests.id('A'), 'FIDELE-ESSAI216', 'montant', 5000);
insert into public.fidelite_bons (boutique_id, client_id, palier, code_promo_id) values (tests.id('A'), tests.id('fiche_client_a'), 1, tests.id('bon_216'));
insert into public.fournisseurs (boutique_id, nom) values (tests.id('A'), 'Atlas Bagages');
create temp table fichier (t text[]) on commit drop;
insert into fichier values ('{clients,adresses,devis,devis_lignes,comptes_pro,prix_pro,fidelite_bons}');
grant select on fichier to authenticated;

-- Restriction éteinte (par défaut) : rien ne change.
select tests.connecte('prepa_a');
select is((select jsonb_object_agg(k, v) from jsonb_each(tests.vues((select t from fichier))) x(k, v) where v = '0'), null,
  'restriction éteinte : la préparation lit le fichier clients, comme avant');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'equipe.preparation_restreinte', 'true');

-- Allumée : l'attaque de l'audit (GET /rest/v1/clients?boutique_id=eq.A&select=nom,telephone,…).
select tests.connecte('prepa_a');
select is_empty($$ select nom, telephone, email, note_interne, niveau_risque from public.clients where boutique_id = tests.id('A') $$,
  'attaque : allumée, la préparation ne lit plus les clients par l''API');
select is((select jsonb_object_agg(k, v) from jsonb_each(tests.vues((select t from fichier))) x(k, v) where v <> '0'), null,
  '… ni les adresses, les devis et leurs lignes, les comptes pro, les prix pro, les bons de fidélité');
select ok((select count(*) from public.commandes where boutique_id = tests.id('A')) > 0,
  'elle garde les commandes à préparer');
select tests.connecte('confirm_a');
select is((select jsonb_object_agg(k, v) from jsonb_each(tests.vues((select t from fichier))) x(k, v) where v = '0'), null,
  'la confirmation lit toujours tout le fichier clients');
select tests.connecte('lecture_a');
select is((select jsonb_object_agg(k, v) from jsonb_each(tests.vues((select t from fichier))) x(k, v) where v = '0'), null,
  'la lecture aussi');
select tests.connecte('client_a');
select is((select count(*)::int from public.adresses), 1, 'le client lit toujours son carnet d''adresses');

-- Les fournisseurs : la direction seule, comme gestion_fournisseurs.
select tests.connecte('lecture_a');
select is_empty($$ select nom from public.fournisseurs $$, 'attaque : la lecture ne lit plus les fournisseurs par l''API');
select tests.connecte('confirm_a');
select is_empty($$ select nom from public.fournisseurs $$, '… ni la confirmation');
select tests.connecte('prepa_a');
select is_empty($$ select nom from public.fournisseurs $$, '… ni la préparation');
select tests.connecte('proprio_a');
select is((select count(*)::int from public.fournisseurs where boutique_id = tests.id('A')), 1, 'le propriétaire les lit');
select tests.connecte('multi');
select is((select count(*)::int from public.fournisseurs where boutique_id = tests.id('A')), 1, 'l''administrateur aussi');

-- =====================================================================
-- 3 · Les réglages ne s'écrivent plus en direct
-- =====================================================================
select tests.connecte('multi');
select throws_ok($$ insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.frais_fixes_millimes', '8000') $$,
  '42501', null, 'attaque : un administrateur n''ajoute plus un réglage en direct');
update public.reglages set valeur = '"X-Y"' where boutique_id = tests.id('A') and cle = 'commande.prefixe_numero';
delete from public.reglages where boutique_id = tests.id('A');
reset role;
select is((select valeur #>> '{}' from public.reglages where boutique_id = tests.id('A') and cle = 'commande.prefixe_numero'), 'MAY',
  '… ne change plus le préfixe des numéros (réservé à la plateforme)');
select is((select count(*)::int from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.mode_frais'), 1,
  '… ni n''efface un réglage');
select tests.connecte('proprio_a');
select is(tests.indice($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"commande.prefixe_numero": "XY"}') $$), 'cle',
  'par la fonction, le préfixe reste refusé à la boutique');
select is(public.gestion_enregistrer_reglages(tests.id('A'), '{"livraison.frais_fixes_millimes": 8000}'), 1,
  'usage normal : le propriétaire règle sa boutique par la fonction');
select tests.connecte('lecture_a');
select is((select valeur from public.reglages where boutique_id = tests.id('A') and cle = 'livraison.frais_fixes_millimes'), '8000'::jsonb,
  'et l''équipe lit toujours les réglages en direct');

-- =====================================================================
-- 5 · Les adresses de l'équipe SkanEcom ne sortent plus vers un membre
-- =====================================================================
reset role;
delete from plateforme.tickets;
select tests.connecte('lecture_a');
create temp table tk on commit drop as
  select public.gestion_ouvrir_ticket(tests.id('A'), 'Le scanner ne lit plus', 'probleme',
    'Depuis ce matin, le scanner de la réception ne lit plus rien.') as r;
select ok((select not (r ? 'prevenir') and position('admin_plateforme@' in r::text) = 0 from tk),
  'attaque : un membre en lecture qui ouvre un ticket ne reçoit plus les adresses de l''équipe SkanEcom');
select ok((select not (r ? 'prevenir') and position('admin_plateforme@' in r::text) = 0
             from (select public.gestion_repondre_ticket(tests.id('A'), (select (r ->> 'numero')::int from tk), 'Toujours rien.') r) x),
  '… ni en y répondant');
select ok((select (r ->> 'numero')::int > 0 and r -> 'boutique' ->> 'slug' = 'essai-a' from tk),
  'usage normal : le ticket est ouvert, avec ce qu''il faut pour l''annoncer');
select throws_ok($$ select public.ticket_destinataires_skanecom() $$, '42501', null, 'un membre ne lit pas la liste par l''API');
select tests.anonyme();
select throws_ok($$ select public.ticket_destinataires_skanecom() $$, '42501', null, 'un visiteur non plus');
select tests.service();
select ok(public.ticket_destinataires_skanecom() ? 'admin_plateforme@tests.skanecom.local',
  'le serveur, avec sa clé de service, sait qui prévenir chez SkanEcom');

-- =====================================================================
-- 6 · L'IP du journal ne vient plus d'un en-tête posé par un membre
-- =====================================================================
-- Usage normal : la console (clé service_role) transmet l'IP de l'administrateur.
select set_config('request.headers', '{"x-console-ip": "198.51.100.20"}', true);
select public.console_enregistrer_conditions(tests.id('admin_plateforme'), 'Conditions de service de SkanEcom',
  'Ces conditions lient SkanEcom et le commerçant. ' || repeat('Chaque engagement est écrit ici en clair. ', 10), null);
select public.console_publier_conditions(tests.id('admin_plateforme'), 1);
reset role;
select is((select host(ip) from plateforme.journal_audit where action = 'plateforme.conditions_publiees'), '198.51.100.20',
  'usage normal : l''IP transmise par le serveur de la console est au journal');

-- Un membre pose lui-même l'en-tête.
select tests.connecte('proprio_a');
select set_config('request.headers', '{"x-console-ip": "203.0.113.66"}', true);
select public.gestion_enregistrer_reglages(tests.id('A'), '{"livraison.frais_fixes_millimes": 9000}');
select is((public.gestion_accepter_conditions(tests.id('A'), 1) ->> 'a_accepter')::boolean, false,
  'le propriétaire accepte les conditions de service');
reset role;
select ok(exists (select 1 from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'reglages.modifier' and ip is null)
          and not exists (select 1 from plateforme.journal_audit where ip = '203.0.113.66'),
  'attaque : son geste est au journal, sans l''IP qu''il a écrite');
select is((select ip from plateforme.conditions_acceptations where boutique_id = tests.id('A') and version = 1), null,
  'attaque : la preuve d''acceptation ne porte pas l''IP qu''il a écrite');
select set_config('request.headers', '{}', true);

select * from finish();
rollback;
