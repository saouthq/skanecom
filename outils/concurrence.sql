-- =====================================================================
-- Outils de outils/concurrence.sh : le jeu d'essai, la préparation de
-- chaque course et la vérification de ses invariants.
-- =====================================================================
-- Installé dans le schéma « concurrence » de la base d'essai
-- (skanecom_concurrence) par outils/concurrence.sh — jamais par une
-- migration, jamais dans la base du développement.
--
-- Chaque scénario <nom> a deux fonctions :
--   concurrence.prepare_<nom>(k, tour) prépare ses données (COMMITTÉES : la
--     préparation est une instruction à part) et rend les k sessions à
--     lancer ensemble : (role, sub, appel). « appel » est l'expression SQL
--     que la session évalue, exactement l'appel RPC que fait l'API.
--   concurrence.verifie_<nom>() lit ce que chaque session a reçu
--     (pg_temp.resultats, chargé par le script) et l'état de la base, et
--     rend une ligne par invariant violé (aucune ligne : la course est juste).
-- Le contexte d'un tour (la déclinaison, la commande…) passe de l'une à
-- l'autre par concurrence.contexte.
-- =====================================================================
set client_min_messages = warning;
set check_function_bodies = off;

create schema if not exists concurrence;
create table if not exists concurrence.ids (nom text primary key, id uuid not null);
create table if not exists concurrence.contexte (cle text primary key, valeur text);
create sequence if not exists concurrence.compteur;

create or replace function concurrence.id(p_nom text) returns uuid
language sql stable as $$ select id from concurrence.ids where nom = p_nom $$;

create or replace function concurrence.retient(p_nom text, p_id uuid) returns uuid
language sql as $$
  insert into concurrence.ids (nom, id) values (p_nom, p_id)
  on conflict (nom) do update set id = excluded.id
  returning id
$$;

create or replace function concurrence.n() returns bigint
language sql as $$ select nextval('concurrence.compteur') $$;

create or replace function concurrence.boutique() returns uuid
language sql stable as $$ select concurrence.id('boutique') $$;

create or replace function concurrence.pose(p_cle text, p_valeur text) returns void
language sql as $$
  insert into concurrence.contexte (cle, valeur) values (p_cle, p_valeur)
  on conflict (cle) do update set valeur = excluded.valeur
$$;

create or replace function concurrence.ctx(p_cle text) returns text
language sql stable as $$ select valeur from concurrence.contexte where cle = p_cle $$;

-- Un numéro tunisien neuf (huit chiffres) : chaque client de chaque course a le sien.
create or replace function concurrence.telephone() returns text
language sql as $$ select '2' || lpad((concurrence.n() % 10000000)::text, 7, '0') $$;

-- Le même, tel que la base l'écrit (+216…).
create or replace function concurrence.tel_base(p_tel text) returns text
language sql immutable as $$ select '+216' || p_tel $$;

create or replace function concurrence.cle() returns text
language sql as $$ select 'concurrence-' || concurrence.n() || '-' || substr(md5(random()::text), 1, 12) $$;

-- Une empreinte de visiteur neuve (son adresse IP, signée par le serveur de la vitrine).
create or replace function concurrence.empreinte() returns text
language sql as $$ select 'ip-concurrence-' || concurrence.n() $$;

create or replace function concurrence.utilisateur(p_nom text, p_telephone text default null) returns uuid
language sql as $$
  insert into auth.users (id, email, phone, raw_user_meta_data)
  values (gen_random_uuid(), p_nom || '-' || concurrence.n() || '@concurrence.skanecom.local',
          case when p_telephone is not null then '216' || p_telephone end, '{}'::jsonb)
  returning id
$$;

-- Une déclinaison neuve, seule de son produit (publié).
create or replace function concurrence.variante(p_stock integer, p_prix bigint default 50000) returns uuid
language plpgsql as $$
declare
  v_n bigint := concurrence.n();
  v_produit uuid;
  v_variante uuid;
begin
  insert into public.produits (boutique_id, categorie_id, slug, nom_fr, publie)
  values (concurrence.boutique(), concurrence.id('rayon'), 'article-' || v_n, 'Article ' || v_n, true)
  returning id into v_produit;
  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, actif)
  values (concurrence.boutique(), v_produit, 'CC-' || v_n, '{}', p_prix, p_stock, true)
  returning id into v_variante;
  return v_variante;
end;
$$;

create or replace function concurrence.stock(p_variante uuid) returns integer
language sql stable as $$ select stock from public.variantes where id = p_variante $$;

create or replace function concurrence.panier(p_variante uuid, p_quantite integer default 1) returns jsonb
language sql immutable as $$ select jsonb_build_array(jsonb_build_object('variante_id', p_variante, 'quantite', p_quantite)) $$;

create or replace function concurrence.contact(p_telephone text, p_email text default null) returns jsonb
language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('nom', 'Client Concurrence', 'telephone', p_telephone,
                                              'email', p_email, 'accepte_conditions', true))
$$;

create or replace function concurrence.adresse() returns jsonb
language sql immutable as $$ select '{"ligne1": "12 rue de Marseille", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb $$;

-- Le total que la vitrine a affiché (le devis de la base), code compris.
create or replace function concurrence.total(p_panier jsonb, p_code text default null) returns bigint
language sql stable as $$
  select (public.devis_commande(concurrence.boutique(), p_panier, 'tunis', 'domicile', p_code) ->> 'total_millimes')::bigint
$$;

-- Un passage, comme le serveur de la vitrine le demande après Turnstile.
create or replace function concurrence.passage(p_empreinte text) returns text
language sql as $$ select public.commande_passage(concurrence.boutique(), p_empreinte) $$;

-- L'appel RPC de la vitrine : passer_commande, avec son passage.
create or replace function concurrence.appel_commande(p_cle text, p_panier jsonb, p_telephone text, p_passage text,
                                                      p_code text default null, p_email text default null) returns text
language sql as $$
  select format('public.passer_commande(%L::uuid, %L, %L::jsonb, %L::jsonb, %L::jsonb, %s, null, %L, %L)',
                concurrence.boutique(), p_cle, p_panier, concurrence.contact(p_telephone, p_email), concurrence.adresse(),
                concurrence.total(p_panier, p_code), p_code, p_passage)
$$;

-- Agir, pendant la préparation, sous l'identité d'un membre de l'équipe ou d'un client : le
-- jeton d'une session ouverte par le mot de passe (le backoffice l'exige, …_comptes_et_codes).
create or replace function concurrence.comme(p_qui uuid) returns void
language sql as $$
  select set_config('request.jwt.claims',
    case when p_qui is null then '' else json_build_object('sub', p_qui, 'role', 'authenticated', 'aal', 'aal1',
      'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text end, true)
$$;

-- Une commande passée d'avance (hors API, par le serveur de base : sans passage), en invité ou
-- par le compte d'un client.
create or replace function concurrence.commande(p_variante uuid, p_quantite integer default 1, p_telephone text default null,
                                                p_client uuid default null, p_email text default null) returns text
language plpgsql as $$
declare
  v_panier jsonb := concurrence.panier(p_variante, p_quantite);
  v jsonb;
begin
  perform concurrence.comme(p_client);
  v := public.passer_commande(concurrence.boutique(), concurrence.cle(), v_panier,
         concurrence.contact(coalesce(p_telephone, concurrence.telephone()), p_email), concurrence.adresse(),
         concurrence.total(v_panier));
  perform concurrence.comme(null);
  return v ->> 'numero';
end;
$$;

-- Mener une commande jusqu'à un état, par la propriétaire.
create or replace function concurrence.avancer(p_numero text, p_vers text) returns void
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
begin
  perform concurrence.comme(concurrence.id('proprio'));
  if p_vers = 'annulee' then
    perform public.gestion_annuler(b, p_numero, null, 'Annulée avant la course');
  else
    if p_vers in ('confirmee', 'expediee', 'livree') then
      perform public.gestion_appel(b, p_numero, 'appel', 'confirmee');
    end if;
    if p_vers in ('expediee', 'livree') then
      perform public.gestion_expedier(b, p_numero, 'confirmee');
    end if;
    if p_vers = 'livree' then
      perform public.gestion_livrer(b, p_numero, 'expediee');
    end if;
  end if;
  perform concurrence.comme(null);
end;
$$;

create or replace function concurrence.commande_id(p_numero text) returns uuid
language sql stable as $$ select id from public.commandes where boutique_id = concurrence.boutique() and numero = p_numero $$;

-- Les réglages de la boutique d'essai, remis à l'état de base avant chaque course : invités
-- acceptés, pas de limite de commandes en attente (les courses en passent des centaines), le
-- reste tel que la plateforme le livre. Un scénario pose ensuite ce qu'il éprouve.
create or replace function concurrence.reglages(p_valeurs jsonb default '{}') returns void
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
begin
  delete from public.reglages where boutique_id = b;
  insert into public.reglages (boutique_id, cle, valeur)
  select b, x.key, x.value from jsonb_each(jsonb_build_object(
    'compte.obligatoire', false,
    'commande.max_en_attente', 0,
    'catalogue.precommandes', true,
    'vitrine.lettre', true,
    'vitrine.formulaire_contact', true,
    'fidelite.actif', true,
    'fidelite.palier_millimes', 100000,
    'commande.annulation_client', true) || p_valeurs) x;
end;
$$;


-- ---------------------------------------------------------------------
-- Le jeu d'essai : une boutique neuve à chaque lancement
-- ---------------------------------------------------------------------
create or replace function concurrence.installer() returns uuid
language plpgsql as $$
declare
  b uuid;
  v_nom text;
begin
  truncate concurrence.ids, concurrence.contexte;
  insert into plateforme.boutiques (slug, nom, statut)
  values ('concurrence-' || concurrence.n(), 'Essai de concurrence', 'active')
  returning id into b;
  perform concurrence.retient('boutique', b);
  insert into plateforme.modules_actifs (boutique_id, module) values (b, 'promotions'), (b, 'devis');
  perform concurrence.reglages();

  -- L'équipe : la propriétaire, une administratrice, un confirmateur, un préparateur.
  foreach v_nom in array array['proprio', 'admin', 'confirm', 'prepa'] loop
    perform concurrence.retient(v_nom, concurrence.utilisateur(v_nom));
  end loop;
  insert into plateforme.membres (boutique_id, user_id, role) values
    (b, concurrence.id('proprio'), 'proprietaire'),
    (b, concurrence.id('admin'),   'admin'),
    (b, concurrence.id('confirm'), 'confirmateur'),
    (b, concurrence.id('prepa'),   'preparateur');

  insert into public.categories (id, boutique_id, slug, nom_fr, actif)
  values (concurrence.retient('rayon', gen_random_uuid()), b, 'valises', 'Valises', true);
  return b;
end;
$$;


-- ---------------------------------------------------------------------
-- Aides de vérification (sur pg_temp.resultats : i, role, statut
-- « ok | erreur | panne », sqlstate, indice, debut, texte)
-- ---------------------------------------------------------------------
create or replace function concurrence.nb_ok() returns bigint
language sql as $$ select count(*) from pg_temp.resultats where statut = 'ok' $$;

create or replace function concurrence.nb_indice(p_indice text) returns bigint
language sql as $$ select count(*) from pg_temp.resultats where statut = 'erreur' and indice = p_indice $$;

-- Un compte qui ne tombe pas juste.
create or replace function concurrence.attendu(p_quoi text, p_vu bigint, p_attendu bigint) returns setof text
language sql as $$
  select format('%s : %s (attendu : %s)', p_quoi, coalesce(p_vu::text, 'rien'), coalesce(p_attendu::text, 'rien'))
   where p_vu is distinct from p_attendu
$$;

-- Une condition qui doit tenir.
create or replace function concurrence.exige(p_vrai boolean, p_message text) returns setof text
language sql as $$ select p_message where p_vrai is not true $$;

-- Tout refus qui n'est pas l'un de ceux attendus (une erreur brute, sans indice, en est un).
create or replace function concurrence.refus_autres(p_permis text[]) returns setof text
language sql as $$
  select format('session %s : refus inattendu (%s, indice « %s ») : %s', i, sqlstate, coalesce(indice, 'aucun'), texte)
    from pg_temp.resultats
   where statut = 'erreur' and (indice is null or not indice = any (p_permis))
$$;

-- Le journal du stock d'une déclinaison est une chaîne : chaque mouvement part du stock que
-- le précédent a laissé, et le dernier dit le stock réel (aucune mise à jour perdue).
create or replace function concurrence.chaine_stock(p_variante uuid) returns setof text
language sql as $$
  with m as (
    select delta, stock_apres, motif,
           lag(stock_apres) over (order by created_at, id) as avant,
           row_number() over (order by created_at, id) as rang
      from public.stock_mouvements where variante_id = p_variante
  )
  select format('journal du stock : le mouvement n° %s (%s, %s) part de %s alors que le précédent laissait %s',
                rang, motif, delta, stock_apres - delta, avant)
    from m where rang > 1 and stock_apres - delta is distinct from avant
  union all
  select format('journal du stock : le dernier mouvement laisse %s, la déclinaison en a %s',
                (select stock_apres from m order by rang desc limit 1), concurrence.stock(p_variante))
   where (select stock_apres from m order by rang desc limit 1) is distinct from concurrence.stock(p_variante)
  union all
  select format('stock négatif : %s', concurrence.stock(p_variante)) where concurrence.stock(p_variante) < 0
$$;

create or replace function concurrence.mouvements(p_variante uuid, p_motif text) returns bigint
language sql stable as $$
  select count(*) from public.stock_mouvements where variante_id = p_variante and motif::text = p_motif
$$;

-- Les changements d'état d'une commande vers un statut (le journal de la commande).
create or replace function concurrence.transitions(p_commande uuid, p_vers text) returns bigint
language sql stable as $$
  select count(*) from public.commande_evenements
   where commande_id = p_commande and statut_avant is not null and statut_avant is distinct from statut_apres
     and statut_apres::text = p_vers
$$;

create or replace function concurrence.statut(p_numero text) returns text
language sql stable as $$
  select statut::text from public.commandes where boutique_id = concurrence.boutique() and numero = p_numero
$$;

-- Un seul gagnant parmi les sessions, les autres refusées avec l'un des indices permis.
create or replace function concurrence.un_gagnant(p_permis text[]) returns setof text
language sql as $$
  select * from concurrence.attendu('sessions gagnantes', concurrence.nb_ok(), 1)
  union all select * from concurrence.refus_autres(p_permis)
$$;

-- Le rôle de la session gagnante (quand les sessions ne font pas toutes la même chose).
create or replace function concurrence.gagnant() returns text
language sql as $$ select role from pg_temp.resultats where statut = 'ok' order by i limit 1 $$;


-- =====================================================================
-- 1. La dernière pièce
-- =====================================================================
create or replace function concurrence.prepare_piece(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  v uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(1);
  perform concurrence.pose('variante', v::text);
  -- k clients, chacun son numéro, sa clé, son passage (sa connexion).
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(),
                                      concurrence.passage(concurrence.empreinte()))
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_piece() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
begin
  return query select * from concurrence.un_gagnant('{stock}');
  return query select * from concurrence.attendu('stock final', concurrence.stock(v), 0);
  return query select * from concurrence.attendu('mouvements « vente »', concurrence.mouvements(v, 'vente'), 1);
  return query select * from concurrence.attendu('lignes de commande sur la pièce',
    (select count(*) from public.commande_lignes where variante_id = v), 1);
  return query select * from concurrence.chaine_stock(v);
end;
$$;


-- =====================================================================
-- 1 bis. La dernière place d'un arrivage (précommande)
-- =====================================================================
create or replace function concurrence.prepare_precommande(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  a uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(0);
  insert into public.arrivages (boutique_id, nom, date_prevue) values (b, 'Camion ' || concurrence.n(), current_date + 10)
  returning id into a;
  insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (b, a, v, 1);
  perform concurrence.pose('variante', v::text);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(),
                                      concurrence.passage(concurrence.empreinte()))
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_precommande() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
begin
  return query select * from concurrence.un_gagnant('{stock}');
  return query select * from concurrence.attendu('lignes en précommande sur la place',
    (select count(*) from public.commande_lignes where variante_id = v and precommande), 1);
  return query select * from concurrence.attendu('places encore libres',
    private.capacite_precommande(concurrence.boutique(), v), 0);
  return query select * from concurrence.attendu('stock (rien n''est arrivé)', concurrence.stock(v), 0);
  return query select * from concurrence.attendu('mouvements « vente »', concurrence.mouvements(v, 'vente'), 0);
end;
$$;


-- =====================================================================
-- 2. Le double clic : la même clé d'idempotence, plusieurs envois
-- =====================================================================
create or replace function concurrence.prepare_double_clic(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  v uuid;
  v_cle text := concurrence.cle();
  v_tel text := concurrence.telephone();
  v_ip text := concurrence.empreinte();
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  perform concurrence.pose('variante', v::text);
  perform concurrence.pose('cle', v_cle);
  -- Chaque envoi passe par la route : chacun son passage, du même visiteur.
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(v_cle, concurrence.panier(v), v_tel, concurrence.passage(v_ip))
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_double_clic() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('envois aboutis', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('réponses « nouvelle commande » (rejouee = false)',
    (select count(*) from pg_temp.resultats where statut = 'ok' and texte::jsonb ->> 'rejouee' = 'false'), 1);
  return query select * from concurrence.attendu('numéros de commande différents dans les réponses',
    (select count(distinct texte::jsonb ->> 'numero') from pg_temp.resultats where statut = 'ok'), 1);
  return query select * from concurrence.attendu('commandes portant la clé',
    (select count(*) from public.commandes where boutique_id = concurrence.boutique() and cle_idempotence = concurrence.ctx('cle')), 1);
  return query select * from concurrence.attendu('stock final', concurrence.stock(v), 9);
  return query select * from concurrence.chaine_stock(v);
end;
$$;


-- =====================================================================
-- 2 bis. Deux onglets : le même numéro, des clés différentes
--        (commande.max_en_attente = 3)
-- =====================================================================
create or replace function concurrence.prepare_onglets(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  v uuid;
  v_tel text := concurrence.telephone();
  v_ip text := concurrence.empreinte();
begin
  perform concurrence.reglages('{"commande.max_en_attente": 3}');
  v := concurrence.variante(100);
  perform concurrence.pose('telephone', v_tel);
  perform concurrence.pose('variante', v::text);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), v_tel, concurrence.passage(v_ip))
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_onglets() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('commandes acceptées pour le numéro', concurrence.nb_ok(), least(n, 3));
  return query select * from concurrence.refus_autres('{en_attente}');
  return query select * from concurrence.attendu('commandes en attente du numéro en base',
    (select count(*) from public.commandes where boutique_id = concurrence.boutique()
        and contact_telephone = concurrence.tel_base(concurrence.ctx('telephone')) and statut in ('a_arbitrer', 'recue')), least(n, 3));
  return query select * from concurrence.chaine_stock(concurrence.ctx('variante')::uuid);
end;
$$;


-- =====================================================================
-- 2 ter. Un passage rejoué : le même passage pour deux commandes
-- =====================================================================
create or replace function concurrence.prepare_passage(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  v uuid;
  v_passage text;
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  v_passage := concurrence.passage(concurrence.empreinte());
  perform concurrence.pose('variante', v::text);
  perform concurrence.pose('passage', v_passage);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(), v_passage)
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_passage() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
begin
  return query select * from concurrence.un_gagnant('{passage}');
  return query select * from concurrence.attendu('commandes passées avec le passage',
    (select count(*) from public.commande_lignes where variante_id = v), 1);
  return query select * from concurrence.exige(
    (select servi_le is not null from private.passages_commande
      where jeton_hash = sha256(convert_to(concurrence.ctx('passage'), 'UTF8'))),
    'le passage n''est pas noté servi');
end;
$$;


-- =====================================================================
-- 2 quater. La même clé, deux numéros différents (le client corrige son
--           numéro et renvoie pendant que le premier envoi court)
-- =====================================================================
create or replace function concurrence.prepare_cle_partagee(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  v uuid;
  v_cle text := concurrence.cle();
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  perform concurrence.pose('variante', v::text);
  perform concurrence.pose('cle', v_cle);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(v_cle, concurrence.panier(v), concurrence.telephone(),
                                      concurrence.passage(concurrence.empreinte()))
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_cle_partagee() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
begin
  -- Comme l'un après l'autre : le premier commande, les autres « cette clé appartient à une autre commande ».
  return query select * from concurrence.un_gagnant('{cle}');
  return query select * from concurrence.attendu('commandes portant la clé',
    (select count(*) from public.commandes where boutique_id = concurrence.boutique() and cle_idempotence = concurrence.ctx('cle')), 1);
  return query select * from concurrence.attendu('stock final', concurrence.stock(v), 9);
end;
$$;


-- =====================================================================
-- 3. Un code promo à usage unique, pris par plusieurs clients
-- =====================================================================
create or replace function concurrence.prepare_code(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_code text := 'CC' || concurrence.n();
  v_id uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(100);
  insert into public.codes_promo (boutique_id, code, type, valeur, limite_utilisations, une_fois_par_client)
  values (b, v_code, 'pourcentage', 10, 1, false) returning id into v_id;
  perform concurrence.pose('code', v_id::text);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(),
                                      concurrence.passage(concurrence.empreinte()), v_code)
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_code() returns setof text
language plpgsql as $$
declare
  v_code uuid := concurrence.ctx('code')::uuid;
begin
  return query select * from concurrence.un_gagnant('{code}');
  return query select * from concurrence.attendu('commandes avec le code',
    (select count(*) from public.commandes where code_promo_id = v_code and statut <> 'annulee'), 1);
  return query select * from concurrence.attendu('utilisations comptées',
    private.utilisations_code(concurrence.boutique(), v_code), 1);
end;
$$;


-- =====================================================================
-- 3 bis. Un code « une fois par client », envoyé de deux onglets
-- =====================================================================
create or replace function concurrence.prepare_code_client(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_code text := 'CC' || concurrence.n();
  v_id uuid;
  v_tel text := concurrence.telephone();
begin
  perform concurrence.reglages();
  v := concurrence.variante(100);
  insert into public.codes_promo (boutique_id, code, type, valeur, limite_utilisations, une_fois_par_client)
  values (b, v_code, 'montant', 5000, null, true) returning id into v_id;
  perform concurrence.pose('code', v_id::text);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), v_tel,
                                      concurrence.passage(concurrence.empreinte()), v_code)
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_code_client() returns setof text
language plpgsql as $$
begin
  return query select * from concurrence.un_gagnant('{code}');
  return query select * from concurrence.attendu('commandes du client avec le code',
    (select count(*) from public.commandes where code_promo_id = concurrence.ctx('code')::uuid and statut <> 'annulee'), 1);
end;
$$;


-- =====================================================================
-- 3 ter. Un avoir (le solde d'un retour) pris par deux commandes
-- =====================================================================
create or replace function concurrence.prepare_avoir(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_code text := 'AVOIR-CC' || concurrence.n();
  v_id uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(100, 50000);
  -- 30 TND d'avoir ; chaque commande en vaut 50 : la première le prend tout entier.
  insert into public.codes_promo (boutique_id, code, type, valeur, limite_utilisations, une_fois_par_client, avoir)
  values (b, v_code, 'montant', 30000, null, false, true) returning id into v_id;
  perform concurrence.pose('code', v_id::text);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(),
                                      concurrence.passage(concurrence.empreinte()), v_code)
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_avoir() returns setof text
language plpgsql as $$
declare
  v_code uuid := concurrence.ctx('code')::uuid;
begin
  return query select * from concurrence.un_gagnant('{code}');
  return query select * from concurrence.attendu('remise totale tirée de l''avoir (millimes)',
    (select coalesce(sum(remise_millimes), 0)::bigint from public.commandes where code_promo_id = v_code and statut <> 'annulee'), 30000);
  return query select * from concurrence.attendu('solde restant de l''avoir', private.avoir_solde(concurrence.boutique(), v_code), 0);
end;
$$;


-- =====================================================================
-- 3 quater. Le même avoir, sur le site et au magasin (…_avoir_au_comptoir)
-- =====================================================================
create or replace function concurrence.prepare_avoir_partout(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_code text := 'AVOIR-CP' || concurrence.n();
  v_id uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(100, 50000);
  insert into public.codes_promo (boutique_id, code, type, valeur, limite_utilisations, une_fois_par_client, avoir)
  values (b, v_code, 'montant', 30000, null, false, true) returning id into v_id;
  perform concurrence.pose('code', v_id::text);
  return query
    -- Une fois sur deux sur le site, sinon au comptoir : 50 TND, dont 30 d'avoir, il reste 20 à payer.
    select case when i % 2 = 0 then 'anon' else 'authenticated' end, case when i % 2 = 0 then null::uuid else concurrence.id('confirm') end,
           case when i % 2 = 0 then concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(),
                                                               concurrence.passage(concurrence.empreinte()), v_code)
                else format('public.gestion_saisir_commande(%L::uuid, %L, %L, %L::jsonb, %L::jsonb, %L::jsonb, %L::jsonb, true, null, 20000)',
                            b, concurrence.cle(), 'magasin', jsonb_build_object('nom', 'Nadia Ben Salah', 'telephone', concurrence.telephone()),
                            concurrence.panier(v), '{"mode": "comptoir"}', jsonb_build_object('code', v_code)) end
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_avoir_partout() returns setof text
language sql as $$ select * from concurrence.verifie_avoir() $$;


-- =====================================================================
-- 4. Deux employés sur la même commande
-- =====================================================================
-- La commande d'un tour : une pièce de 5, menée jusqu'à l'état voulu.
create or replace function concurrence.commande_du_tour(p_etat text, p_client uuid default null) returns text
language plpgsql as $$
declare
  v uuid := concurrence.variante(5);
  v_numero text;
begin
  v_numero := concurrence.commande(v, 1, null, p_client);
  if p_etat <> 'recue' then
    perform concurrence.avancer(v_numero, p_etat);
  end if;
  perform concurrence.pose('variante', v::text);
  perform concurrence.pose('numero', v_numero);
  perform concurrence.pose('commande', concurrence.commande_id(v_numero)::text);
  return v_numero;
end;
$$;

-- Confirmer (à l'appel) et annuler en même temps.
create or replace function concurrence.prepare_confirmer_annuler(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('recue');
  -- L'ordre des deux sessions alterne d'un tour à l'autre.
  return query
    select x.role, x.sub, x.appel from (values
      (1, 'authenticated', concurrence.id('confirm'), format('public.gestion_appel(%L::uuid, %L, %L, %L)', b, v_numero, 'appel', 'confirmee')),
      (2, 'authenticated', concurrence.id('proprio'), format('public.gestion_annuler(%L::uuid, %L, %L, %L)', b, v_numero, 'recue', 'Le client a changé d''avis'))
    ) x (rang, role, sub, appel)
    order by case when p_tour % 2 = 0 then x.rang else -x.rang end;
end;
$$;

create or replace function concurrence.verifie_confirmer_annuler() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  c uuid := concurrence.ctx('commande')::uuid;
  v_statut text := concurrence.statut(concurrence.ctx('numero'));
begin
  return query select * from concurrence.un_gagnant('{change}');
  -- gestion_appel rend « confirmee » ; gestion_annuler ne rend rien.
  if exists (select 1 from pg_temp.resultats where statut = 'ok' and texte = 'confirmee') then
    return query select * from concurrence.exige(v_statut = 'confirmee', format('la confirmation a gagné mais la commande est « %s »', v_statut));
    return query select * from concurrence.attendu('stock (la pièce reste réservée)', concurrence.stock(v), 4);
    return query select * from concurrence.attendu('mouvements « annulation »', concurrence.mouvements(v, 'annulation'), 0);
  else
    return query select * from concurrence.exige(v_statut = 'annulee', format('l''annulation a gagné mais la commande est « %s »', v_statut));
    return query select * from concurrence.attendu('stock (la pièce est revenue)', concurrence.stock(v), 5);
    return query select * from concurrence.attendu('mouvements « annulation »', concurrence.mouvements(v, 'annulation'), 1);
  end if;
  return query select * from concurrence.attendu('changements d''état au journal',
    (select count(*) from public.commande_evenements where commande_id = c and statut_avant is not null and statut_avant is distinct from statut_apres), 1);
  return query select * from concurrence.chaine_stock(v);
end;
$$;

-- Annuler plusieurs fois.
create or replace function concurrence.prepare_annuler(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
  v_qui text[] := array['proprio', 'admin', 'confirm'];
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('recue');
  return query
    select 'authenticated', concurrence.id(v_qui[1 + (i % 3)]),
           format('public.gestion_annuler(%L::uuid, %L, %L, %L)', b, v_numero, 'recue', 'Annulée par l''équipe (' || i || ')')
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_annuler() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  c uuid := concurrence.ctx('commande')::uuid;
begin
  return query select * from concurrence.un_gagnant('{change}');
  return query select * from concurrence.attendu('statut « annulee »', (concurrence.statut(concurrence.ctx('numero')) = 'annulee')::int, 1);
  return query select * from concurrence.attendu('stock (la pièce revient une fois)', concurrence.stock(v), 5);
  return query select * from concurrence.attendu('mouvements « annulation »', concurrence.mouvements(v, 'annulation'), 1);
  return query select * from concurrence.attendu('passages à « annulee » au journal', concurrence.transitions(c, 'annulee'), 1);
  return query select * from concurrence.chaine_stock(v);
end;
$$;

-- Expédier plusieurs fois.
create or replace function concurrence.prepare_expedier(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
  v_qui text[] := array['prepa', 'proprio', 'admin'];
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('confirmee');
  return query
    select 'authenticated', concurrence.id(v_qui[1 + (i % 3)]),
           format('public.gestion_expedier(%L::uuid, %L, %L, %L, %L)', b, v_numero, 'confirmee', 'Livreur ' || i, 'SUIVI-' || i)
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_expedier() returns setof text
language plpgsql as $$
declare
  c uuid := concurrence.ctx('commande')::uuid;
begin
  return query select * from concurrence.un_gagnant('{change}');
  return query select * from concurrence.attendu('statut « expediee »', (concurrence.statut(concurrence.ctx('numero')) = 'expediee')::int, 1);
  return query select * from concurrence.attendu('passages à « expediee » au journal', concurrence.transitions(c, 'expediee'), 1);
  return query select * from concurrence.chaine_stock(concurrence.ctx('variante')::uuid);
end;
$$;

-- Livrer plusieurs fois.
create or replace function concurrence.prepare_livrer(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
  v_qui text[] := array['prepa', 'proprio', 'confirm'];
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('expediee');
  return query
    select 'authenticated', concurrence.id(v_qui[1 + (i % 3)]),
           format('public.gestion_livrer(%L::uuid, %L, %L)', b, v_numero, 'expediee')
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_livrer() returns setof text
language plpgsql as $$
declare
  c uuid := concurrence.ctx('commande')::uuid;
begin
  return query select * from concurrence.un_gagnant('{change}');
  return query select * from concurrence.attendu('statut « livree », payée',
    (select count(*) from public.commandes where id = c and statut = 'livree' and statut_paiement = 'paye'), 1);
  return query select * from concurrence.attendu('passages à « livree » au journal', concurrence.transitions(c, 'livree'), 1);
  return query select * from concurrence.attendu('stock (la pièce est partie)', concurrence.stock(concurrence.ctx('variante')::uuid), 4);
end;
$$;

-- Refuser à la livraison plusieurs fois.
create or replace function concurrence.prepare_refuser(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
  v_qui text[] := array['prepa', 'proprio', 'confirm'];
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('expediee');
  return query
    select 'authenticated', concurrence.id(v_qui[1 + (i % 3)]),
           format('public.gestion_refuser(%L::uuid, %L, %L, %L, %L)', b, v_numero, 'expediee', 'client', 'Refusé à la porte (' || i || ')')
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_refuser() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  c uuid := concurrence.ctx('commande')::uuid;
begin
  return query select * from concurrence.un_gagnant('{change}');
  return query select * from concurrence.attendu('statut « refusee »', (concurrence.statut(concurrence.ctx('numero')) = 'refusee')::int, 1);
  return query select * from concurrence.attendu('stock (la pièce revient une fois)', concurrence.stock(v), 5);
  return query select * from concurrence.attendu('mouvements « retour_refus »', concurrence.mouvements(v, 'retour_refus'), 1);
  return query select * from concurrence.attendu('refus comptés au client',
    (select cl.nb_refus from public.clients cl join public.commandes k on k.client_id = cl.id where k.id = c), 1);
  return query select * from concurrence.attendu('passages à « refusee » au journal', concurrence.transitions(c, 'refusee'), 1);
  return query select * from concurrence.chaine_stock(v);
end;
$$;

-- Livrer et refuser en même temps.
create or replace function concurrence.prepare_livrer_refuser(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('expediee');
  return query
    select x.role, x.sub, x.appel from (values
      (1, 'authenticated', concurrence.id('prepa'), format('public.gestion_livrer(%L::uuid, %L, %L)', b, v_numero, 'expediee')),
      (2, 'authenticated', concurrence.id('confirm'), format('public.gestion_refuser(%L::uuid, %L, %L, %L)', b, v_numero, 'expediee', 'livreur'))
    ) x (rang, role, sub, appel)
    order by case when p_tour % 2 = 0 then x.rang else -x.rang end;
end;
$$;

create or replace function concurrence.verifie_livrer_refuser() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  v_statut text := concurrence.statut(concurrence.ctx('numero'));
begin
  return query select * from concurrence.un_gagnant('{change}');
  if v_statut = 'livree' then
    return query select * from concurrence.attendu('stock (livrée : la pièce est partie)', concurrence.stock(v), 4);
    return query select * from concurrence.attendu('mouvements « retour_refus »', concurrence.mouvements(v, 'retour_refus'), 0);
  elsif v_statut = 'refusee' then
    return query select * from concurrence.attendu('stock (refusée : la pièce revient)', concurrence.stock(v), 5);
    return query select * from concurrence.attendu('mouvements « retour_refus »', concurrence.mouvements(v, 'retour_refus'), 1);
  else
    return next format('statut final inattendu : %s', v_statut);
  end if;
  return query select * from concurrence.attendu('changements d''état au journal après l''expédition',
    (select count(*) from public.commande_evenements where commande_id = concurrence.ctx('commande')::uuid
        and statut_avant = 'expediee'), 1);
  return query select * from concurrence.chaine_stock(v);
end;
$$;

-- Le client annule depuis son compte pendant que l'équipe confirme.
create or replace function concurrence.prepare_client_annule(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_tel text := concurrence.telephone();
  v_client uuid := concurrence.utilisateur('client', v_tel);
  v_numero text;
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('recue', v_client);
  return query
    select x.role, x.sub, x.appel from (values
      (1, 'authenticated', v_client, format('public.annuler_ma_commande(%L::uuid, %L)', b, v_numero)),
      (2, 'authenticated', concurrence.id('confirm'), format('public.gestion_appel(%L::uuid, %L, %L, %L)', b, v_numero, 'appel', 'confirmee'))
    ) x (rang, role, sub, appel)
    order by case when p_tour % 2 = 0 then x.rang else -x.rang end;
end;
$$;

create or replace function concurrence.verifie_client_annule() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  v_statut text := concurrence.statut(concurrence.ctx('numero'));
  v_client jsonb := (select texte::jsonb from pg_temp.resultats where statut = 'ok' and texte like '{%' limit 1);
  v_equipe boolean := exists (select 1 from pg_temp.resultats where statut = 'ok' and texte = 'confirmee');
begin
  -- annuler_ma_commande répond sans erreur (« ok » vrai ou faux) ; gestion_appel refuse si elle arrive après.
  return query select * from concurrence.refus_autres('{change}');
  if v_statut = 'annulee' then
    return query select * from concurrence.exige((v_client ->> 'ok')::boolean and not v_equipe,
      format('annulée, mais le client a reçu %s et l''équipe %s', v_client, case when v_equipe then 'une confirmation' else 'un refus' end));
    return query select * from concurrence.attendu('stock (la pièce revient)', concurrence.stock(v), 5);
    return query select * from concurrence.attendu('mouvements « annulation »', concurrence.mouvements(v, 'annulation'), 1);
  elsif v_statut = 'confirmee' then
    return query select * from concurrence.exige(v_equipe and v_client ->> 'raison' = 'confirmee',
      format('confirmée, mais le client a reçu %s', v_client));
    return query select * from concurrence.attendu('stock (la pièce reste réservée)', concurrence.stock(v), 4);
  else
    return next format('statut final inattendu : %s', v_statut);
  end if;
end;
$$;


-- Deux lots d'expédition qui se recouvrent, cochés dans un ordre différent, et une expédition
-- à l'unité : chaque commande part une fois, sans interblocage.
create or replace function concurrence.prepare_lots(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numeros text[];
begin
  perform concurrence.reglages();
  select array_agg(concurrence.commande(concurrence.variante(5))) into v_numeros from generate_series(1, 4);
  perform concurrence.avancer(x, 'confirmee') from unnest(v_numeros) x;
  perform concurrence.pose('numeros', array_to_string(v_numeros, ','));
  return query
    select x.role, x.sub, x.appel from (values
      (1, 'authenticated', concurrence.id('prepa'),
          format('public.gestion_expedier_lot(%L::uuid, %L::text[], %L)', b, v_numeros, 'Livreur du matin')),
      (2, 'authenticated', concurrence.id('proprio'),
          format('public.gestion_expedier_lot(%L::uuid, %L::text[], %L)', b, array(select v_numeros[i] from generate_series(4, 1, -1) i), 'Livreur du soir')),
      (3, 'authenticated', concurrence.id('admin'),
          format('public.gestion_expedier(%L::uuid, %L, %L)', b, v_numeros[2 + p_tour % 3], 'confirmee'))
    ) x (rang, role, sub, appel)
    order by (x.rang + p_tour) % 3;
end;
$$;

create or replace function concurrence.verifie_lots() returns setof text
language plpgsql as $$
declare
  v_numeros text[] := string_to_array(concurrence.ctx('numeros'), ',');
  v_faites text[];
begin
  return query select * from concurrence.refus_autres('{change}');
  select array_agg(f) into v_faites from (
    select jsonb_array_elements_text(texte::jsonb -> 'faites') f from pg_temp.resultats where statut = 'ok' and texte like '{%'
    union all
    select null from pg_temp.resultats where statut = 'ok' and texte = '') x;
  return query select * from concurrence.attendu('expéditions faites (lots et unité réunis)', cardinality(v_faites), 4);
  return query select * from concurrence.attendu('commandes expédiées deux fois',
    (select count(*) - count(distinct f) from unnest(v_faites) f where f is not null), 0);
  return query
    select format('commande %s : %s passage(s) à « expediee », statut « %s »', n, concurrence.transitions(concurrence.commande_id(n), 'expediee'), concurrence.statut(n))
      from unnest(v_numeros) n
     where concurrence.transitions(concurrence.commande_id(n), 'expediee') <> 1 or concurrence.statut(n) <> 'expediee';
end;
$$;

-- « Je m'en occupe » touché au même instant par trois personnes de l'équipe, toutes devant une
-- fiche qui disait « personne » (…_prise_commande) : une seule l'a, les autres l'apprennent.
create or replace function concurrence.prepare_prendre(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
  -- L'ordre des personnes tourne d'un tour à l'autre ; l'administratrice se la confie à elle-même.
  v_noms text[] := array['prepa', 'confirm', 'admin'];
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('recue');
  for i in 1 .. p_k loop
    perform concurrence.pose('sub_' || i, concurrence.id(v_noms[1 + (i - 1 + p_tour) % 3])::text);
  end loop;
  return query
    select 'authenticated', concurrence.id(v_noms[1 + (i - 1 + p_tour) % 3]),
           format('public.gestion_prendre_commande(%L::uuid, %L, %L::uuid, %L)', b, v_numero, concurrence.id(v_noms[1 + (i - 1 + p_tour) % 3]), '')
      from generate_series(1, p_k) i order by i;
end;
$$;

create or replace function concurrence.verifie_prendre() returns setof text
language plpgsql as $$
declare
  v_gagnant integer := (select i from pg_temp.resultats where statut = 'ok' order by i limit 1);
  v_pris uuid := (select pris_par from public.commandes where id = concurrence.ctx('commande')::uuid);
begin
  return query select * from concurrence.un_gagnant('{prise}');
  if v_gagnant is not null then
    return query select * from concurrence.exige(v_pris is not distinct from concurrence.ctx('sub_' || v_gagnant)::uuid,
      format('la session %s a gagné, mais la commande est à %s', v_gagnant, coalesce(v_pris::text, 'personne')));
  end if;
end;
$$;


-- =====================================================================
-- 4 bis. Un retour client saisi deux fois (la même pièce)
-- =====================================================================
create or replace function concurrence.prepare_retour(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
  v_ligne uuid;
  v_qui text[] := array['confirm', 'proprio', 'prepa'];
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('livree');
  select l.id into v_ligne from public.commande_lignes l where l.commande_id = concurrence.ctx('commande')::uuid;
  return query
    select 'authenticated', concurrence.id(v_qui[1 + (i % 3)]),
           format('public.gestion_retour_client(%L::uuid, %L, %L::jsonb, %L, %L)', b, v_numero,
                  jsonb_build_array(jsonb_build_object('ligne_id', v_ligne, 'quantite', 1, 'remettre', true)), 'taille', 'Échange')
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_retour() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
begin
  return query select * from concurrence.un_gagnant('{quantite}');
  return query select * from concurrence.attendu('pièces revenues au journal des retours',
    (select coalesce(sum(quantite), 0) from public.commande_retours where commande_id = concurrence.ctx('commande')::uuid), 1);
  return query select * from concurrence.attendu('stock (la pièce revient une fois)', concurrence.stock(v), 5);
  return query select * from concurrence.attendu('mouvements « retour_client »', concurrence.mouvements(v, 'retour_client'), 1);
  return query select * from concurrence.chaine_stock(v);
end;
$$;


-- ---------------------------------------------------------------------
-- 4 ter. La même pièce remboursée au SAV (deux écrans) et sur la commande
-- ---------------------------------------------------------------------
create or replace function concurrence.prepare_sav(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_numero text;
  v_c public.commandes;
  v_ligne uuid;
  v_sav text := 'SAV-T' || p_tour;
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('livree');
  select * into v_c from public.commandes c where c.id = concurrence.ctx('commande')::uuid;
  select l.id into v_ligne from public.commande_lignes l where l.commande_id = v_c.id;
  insert into public.sav_demandes (boutique_id, rang, numero, client_id, commande_id, ligne_id, produit_nom, description, statut)
  select b, 9000 + p_tour, v_sav, v_c.client_id, v_c.id, v_ligne, 'Pièce', 'Elle ne marche plus depuis hier', 'en_cours';
  return query
    select 'authenticated', concurrence.id((array['confirm', 'proprio', 'prepa'])[1 + (i % 3)]),
           case when i % 3 = 0
             then format('public.gestion_retour_client(%L::uuid, %L, %L::jsonb, %L, null, 5000, %L)', b, v_numero,
                         jsonb_build_array(jsonb_build_object('ligne_id', v_ligne, 'quantite', 1, 'remettre', false)), 'defaut', 'especes')
             else format('public.gestion_avancer_sav(%L::uuid, %L, %L, %L, %L, null, %L::jsonb)', b, v_sav, 'en_cours', 'resolue', 'remboursement',
                         jsonb_build_object('mode', 'especes', 'montant_millimes', 5000)) end
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_sav() returns setof text
language plpgsql as $$
begin
  return query select * from concurrence.un_gagnant('{etape,rembourse,quantite}');
  return query select * from concurrence.attendu('pièces revenues au journal des retours',
    (select coalesce(sum(quantite), 0) from public.commande_retours where commande_id = concurrence.ctx('commande')::uuid), 1);
  return query select * from concurrence.attendu('argent rendu (une fois)',
    (select rembourse_millimes from public.commandes where id = concurrence.ctx('commande')::uuid), 5000);
end;
$$;


-- ---------------------------------------------------------------------
-- 4 quater. Une vente à échéance et son échange, touchés par trois gestes à la fois
-- ---------------------------------------------------------------------
-- Deux pièces à 50 vendues à un professionnel, l'une échangée contre une à 60 : il doit 110 sur les deux commandes. Un
-- employé reprend la pièce de l'échange, un autre celle de la vente, un troisième note son virement. Un seul compte : ce
-- qu'il a donné, moins ce qui lui est rendu, plus ce qu'il doit encore, vaut toujours les pièces qu'il garde.
create or replace function concurrence.prepare_famille(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b        uuid := concurrence.boutique();
  v        uuid := concurrence.variante(5);
  v_autre  uuid := concurrence.variante(5, 60000);
  v_numero text;
  v_echange text;
  v_vente  uuid;
begin
  perform concurrence.reglages('{"paiement.echeance": true}');
  insert into plateforme.modules_actifs (boutique_id, module) values (b, 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
  v_numero := concurrence.commande(v, 2);
  v_vente := concurrence.commande_id(v_numero);
  perform concurrence.avancer(v_numero, 'livree');
  insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, reglement_moyen, reglement_delai)
  select b, c.client_id, 'valide', 'Bâtiplus SARL', 'virement', 30 from public.commandes c where c.id = v_vente;
  update public.commandes set mode_paiement = 'echeance', statut_paiement = 'en_attente', frais_livraison_millimes = 0, total_millimes = 100000 where id = v_vente;
  perform concurrence.comme(concurrence.id('proprio'));
  v_echange := public.gestion_echanger(b, v_numero, gen_random_uuid()::text,
    (select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.commande_id = v_vente),
    jsonb_build_array(jsonb_build_object('variante_id', v_autre, 'quantite', 1)), 'taille', null, '{"mode": "place"}', '{"mode": "echeance"}', false, 10000, 0) ->> 'numero';
  perform concurrence.comme(null);
  perform concurrence.pose('commande', v_vente::text);
  perform concurrence.pose('echange', concurrence.commande_id(v_echange)::text);
  return query
    select 'authenticated', concurrence.id('proprio'), format('public.gestion_retour_client(%L::uuid, %L, %L::jsonb, %L, null, 60000, %L)', b, v_echange,
             (select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.commande_id = concurrence.commande_id(v_echange)), 'taille', 'virement')
    union all
    select 'authenticated', concurrence.id('confirm'), format('public.gestion_retour_client(%L::uuid, %L, %L::jsonb, %L, null, 50000, %L)', b, v_numero,
             (select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'quantite', 1, 'remettre', true)) from public.commande_lignes l where l.commande_id = v_vente), 'taille', 'virement')
    union all
    select 'authenticated', concurrence.id('admin'), format('public.gestion_noter_reglement(%L::uuid, array[%L, %L], %L, 110000, current_date, null, null, %L, null)', b, v_numero, v_echange, 'virement', gen_random_uuid());
end;
$$;

create or replace function concurrence.verifie_famille() returns setof text
language plpgsql as $$
declare
  v_ids uuid[] := array[concurrence.ctx('commande')::uuid, concurrence.ctx('echange')::uuid];
  v_recu bigint;
  v_sorti bigint;
  v_du bigint;
begin
  -- Le règlement arrivé après un retour : la somme dépasse ce qu'il doit, la base le dit.
  return query select * from concurrence.refus_autres('{deja,trop}');
  return query select * from concurrence.exige(concurrence.nb_ok() >= 2, 'les deux retours passent toujours');
  select sum(c.regle_millimes), sum(private.doit_encore(c)) into v_recu, v_du from public.commandes c where c.id = any (v_ids);
  select coalesce(sum(r.montant_millimes - r.deduit_millimes), 0) into v_sorti from public.commande_remboursements r where r.commande_id = any (v_ids);
  return query select * from concurrence.exige(v_sorti <= v_recu, format('%s sortis pour %s reçus', v_sorti, v_recu));
  return query select * from concurrence.attendu('le compte de la vente et de son échange (rien gardé)', v_recu - v_sorti + v_du, 0);
end;
$$;


-- =====================================================================
-- 5. Un devis accepté plusieurs fois
-- =====================================================================
create or replace function concurrence.prepare_devis(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_tel text := concurrence.telephone();
  v_client uuid := concurrence.utilisateur('client-devis', v_tel);
  v_numero text;
  v_cle text := concurrence.cle();
  v_prix jsonb;
begin
  perform concurrence.reglages();
  v := concurrence.variante(10, 80000);
  perform concurrence.comme(v_client);
  v_numero := public.demander_devis(b, concurrence.panier(v, 2), 'Pour un hôtel : deux pièces') ->> 'numero';
  perform concurrence.comme(concurrence.id('proprio'));
  select jsonb_object_agg(l.id, 70000) into v_prix
    from public.devis_lignes l join public.devis d on d.id = l.devis_id where d.boutique_id = b and d.numero = v_numero;
  perform public.gestion_chiffrer_devis(b, v_numero, v_prix, 0, 10, 'Prix pour deux pièces', true);
  perform concurrence.comme(null);
  perform concurrence.pose('variante', v::text);
  perform concurrence.pose('devis', v_numero);
  -- Le double clic (la même clé), puis un second onglet (une autre clé).
  return query
    select 'authenticated', v_client,
           format('public.accepter_devis(%L::uuid, %L, %L, %L::jsonb, %L::jsonb)', b, v_numero,
                  case when i % 2 = 1 then v_cle else concurrence.cle() end, concurrence.contact(v_tel), concurrence.adresse())
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_devis() returns setof text
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid := concurrence.ctx('variante')::uuid;
  d public.devis;
begin
  select * into d from public.devis where boutique_id = b and numero = concurrence.ctx('devis');
  return query select * from concurrence.un_gagnant('{deja}');
  return query select * from concurrence.exige(d.statut = 'accepte' and d.commande_id is not null, 'le devis n''est pas accepté avec sa commande');
  return query select * from concurrence.attendu('commandes nées du devis',
    (select count(*) from public.commandes where boutique_id = b and note_client = 'Devis ' || d.numero || ' accepté'), 1);
  return query select * from concurrence.attendu('stock (deux pièces parties une fois)', concurrence.stock(v), 8);
  return query select * from concurrence.chaine_stock(v);
end;
$$;


-- =====================================================================
-- 6. Le retour de paiement Konnect reçu plusieurs fois
-- =====================================================================
create or replace function concurrence.prepare_konnect_commun(p_k integer, p_annulee boolean)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  v_numero text;
  v_commande uuid;
  v_ref text := 'cc-pay-' || concurrence.n();
  v_montant bigint;
begin
  perform concurrence.reglages();
  v_numero := concurrence.commande_du_tour('recue');
  v_commande := concurrence.commande_id(v_numero);
  select total_millimes into v_montant from public.commandes where id = v_commande;
  -- Le paiement ouvert par la route (clé service_role).
  perform public.konnect_ouvert(v_commande, v_ref, 'https://gateway.sandbox.konnect.network/pay?ref=' || v_ref, v_montant, 'essai');
  if p_annulee then
    perform concurrence.avancer(v_numero, 'annulee');
  end if;
  perform concurrence.pose('reference', v_ref);
  return query
    select 'service_role', null::uuid,
           format('public.konnect_noter(%L, %L, %s, %L::jsonb)', v_ref, 'paye', v_montant, '{"status": "completed"}')
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.prepare_konnect(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language sql as $$ select * from concurrence.prepare_konnect_commun(p_k, false) $$;

create or replace function concurrence.prepare_konnect_annulee(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language sql as $$ select * from concurrence.prepare_konnect_commun(p_k, true) $$;

create or replace function concurrence.verifie_konnect() returns setof text
language plpgsql as $$
declare
  c uuid := concurrence.ctx('commande')::uuid;
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('retours traités', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('réponses « change » (le paiement noté une fois)',
    (select count(*) from pg_temp.resultats where statut = 'ok' and texte::jsonb ->> 'change' = 'true'), 1);
  return query select * from concurrence.attendu('paiements « paye » de la commande',
    (select count(*) from plateforme.paiements where commande_id = c and statut = 'paye'), 1);
  return query select * from concurrence.attendu('commande payée en ligne',
    (select count(*) from public.commandes where id = c and statut_paiement = 'paye' and mode_paiement = 'konnect'), 1);
  return query select * from concurrence.attendu('changements d''état de la commande',
    (select count(*) from public.commande_evenements where commande_id = c and statut_avant is not null and statut_avant is distinct from statut_apres), 0);
end;
$$;

create or replace function concurrence.verifie_konnect_annulee() returns setof text
language plpgsql as $$
declare
  c uuid := concurrence.ctx('commande')::uuid;
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('retours traités', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('réponses « change »',
    (select count(*) from pg_temp.resultats where statut = 'ok' and texte::jsonb ->> 'change' = 'true'), 1);
  return query select * from concurrence.attendu('paiements « paye » de la commande',
    (select count(*) from plateforme.paiements where commande_id = c and statut = 'paye'), 1);
  return query select * from concurrence.attendu('« à rembourser » au journal de la commande (une fois)',
    (select count(*) from public.commande_evenements where commande_id = c and commentaire like 'Paiement en ligne reçu après%'), 1);
  return query select * from concurrence.attendu('statut « annulee » gardé', (concurrence.statut(concurrence.ctx('numero')) = 'annulee')::int, 1);
end;
$$;


-- =====================================================================
-- 7. Un ajustement de stock au backoffice pendant que des clients commandent
-- =====================================================================
create or replace function concurrence.prepare_ajustement(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  perform concurrence.pose('variante', v::text);
  -- Trois clients prennent une pièce chacun ; la réception en ajoute cinq ; la casse en ôte deux.
  return query
    select x.role, x.sub, x.appel from (
      select i as rang, 'anon' as role, null::uuid as sub,
             concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(),
                                        concurrence.passage(concurrence.empreinte())) as appel
        from generate_series(1, 3) i
      union all
      select 4, 'authenticated', concurrence.id('prepa'),
             format('public.gestion_mouvement_stock(%L::uuid, %L::uuid, %L, %s, %L)', b, v, 'reception', 5, 'Arrivée du fournisseur')
      union all
      select 5, 'authenticated', concurrence.id('proprio'),
             format('public.gestion_mouvement_stock(%L::uuid, %L::uuid, %L, %s, %L)', b, v, 'casse', 2, 'Deux roues cassées')
    ) x
    order by (x.rang * 7 + p_tour) % 5;
end;
$$;

create or replace function concurrence.verifie_ajustement() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('sessions abouties', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('stock final (10 − 3 + 5 − 2)', concurrence.stock(v), 10);
  return query select * from concurrence.chaine_stock(v);
end;
$$;

-- 7 bis. Un inventaire compté pendant que des clients commandent : le compté
-- de l'étagère est le stock à vendre plus le réservé, quel que soit l'ordre.
create or replace function concurrence.prepare_inventaire(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  perform concurrence.pose('variante', v::text);
  return query
    select x.role, x.sub, x.appel from (
      select i as rang, 'anon' as role, null::uuid as sub,
             concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(),
                                        concurrence.passage(concurrence.empreinte())) as appel
        from generate_series(1, 2) i
      union all
      select 3, 'authenticated', concurrence.id('prepa'),
             format('public.gestion_mouvement_stock(%L::uuid, %L::uuid, %L, %s, %L)', b, v, 'inventaire', 12, 'Inventaire du soir')
    ) x
    order by (x.rang + p_tour) % 3;
end;
$$;

create or replace function concurrence.verifie_inventaire() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  v_reserve integer := coalesce((select r.reserve from private.stock_reserve(concurrence.boutique()) r where r.variante_id = v), 0);
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('sessions abouties', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('stock à vendre + réservé (= les 12 comptés sur l''étagère)',
    concurrence.stock(v) + v_reserve, 12);
  return query select * from concurrence.chaine_stock(v);
end;
$$;


-- =====================================================================
-- 8. Les limites horaires sous rafale
-- =====================================================================
-- commande.max_par_visiteur = 3 : une rafale d'un même visiteur.
create or replace function concurrence.prepare_visiteur(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  v uuid;
  v_ip text := concurrence.empreinte();
begin
  perform concurrence.reglages('{"commande.max_par_visiteur": 3}');
  v := concurrence.variante(100);
  perform concurrence.pose('empreinte', v_ip);
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(v), concurrence.telephone(), concurrence.passage(v_ip))
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_visiteur() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('commandes acceptées du visiteur', concurrence.nb_ok(), least(n, 3));
  return query select * from concurrence.refus_autres('{essais}');
  return query select * from concurrence.attendu('commandes comptées au visiteur',
    (select count(*) from private.visiteurs_gestes where geste = 'commande'
        and empreinte = private.empreinte_visiteur(concurrence.boutique(), concurrence.ctx('empreinte'))), least(n, 3));
end;
$$;

-- La lettre : cinq inscriptions par heure depuis une même connexion.
create or replace function concurrence.prepare_lettre(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_ip text := concurrence.empreinte();
begin
  perform concurrence.reglages();
  -- (la limite de la boutique, cent par heure, n'est pas celle qu'on éprouve ici)
  delete from public.lettre_abonnes where boutique_id = b;
  perform concurrence.pose('empreinte', v_ip);
  return query
    select 'service_role', null::uuid,
           format('public.lettre_inscrire(%L::uuid, %L, %L, %L, %L)', b, 'abonne-' || concurrence.n() || '@exemple.tn',
                  'J''accepte de recevoir la lettre de la boutique.', '/', v_ip)
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_lettre() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('inscriptions acceptées du visiteur', concurrence.nb_ok(), least(n, 5));
  return query select * from concurrence.refus_autres('{essais}');
  return query select * from concurrence.attendu('inscriptions en base',
    (select count(*) from public.lettre_abonnes where boutique_id = concurrence.boutique()), least(n, 5));
end;
$$;

-- La lettre : la même adresse envoyée plusieurs fois en même temps (deux onglets, un rechargement).
create or replace function concurrence.prepare_lettre_adresse(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_email text := 'meme-' || concurrence.n() || '@exemple.tn';
begin
  perform concurrence.reglages();
  delete from public.lettre_abonnes where boutique_id = b;
  perform concurrence.pose('email', v_email);
  return query
    select 'service_role', null::uuid,
           format('public.lettre_inscrire(%L::uuid, %L, %L, %L, %L)', b, v_email,
                  'J''accepte de recevoir la lettre de la boutique.', '/', concurrence.empreinte())
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_lettre_adresse() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  -- Comme l'un après l'autre : la demande, puis deux nouveaux liens (trois e-mails par jour), puis « essais ».
  return query select * from concurrence.attendu('demandes acceptées', concurrence.nb_ok(), least(n, 3));
  return query select * from concurrence.refus_autres('{essais}');
  return query select * from concurrence.attendu('lignes pour l''adresse',
    (select count(*) from public.lettre_abonnes where boutique_id = concurrence.boutique() and email = concurrence.ctx('email')), 1);
  return query select * from concurrence.attendu('e-mails de confirmation comptés',
    (select envois from public.lettre_abonnes where boutique_id = concurrence.boutique() and email = concurrence.ctx('email')), least(n, 3));
end;
$$;

-- Le formulaire de contact : cinq demandes par heure depuis une même connexion.
create or replace function concurrence.prepare_contact(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_ip text := concurrence.empreinte();
begin
  perform concurrence.reglages();
  -- (la limite de la boutique, soixante par heure, n'est pas celle qu'on éprouve ici)
  delete from public.demandes_contact where boutique_id = b;
  perform concurrence.pose('empreinte', v_ip);
  return query
    select 'service_role', null::uuid,
           format('public.contact_envoyer(%L::uuid, %L, %L, %L, %L, %L, %L, %L, %L)', b, 'Sami Trabelsi', concurrence.telephone(),
                  null, null, 'Bonjour, la valise cabine existe-t-elle en vert ?', null, '/contact', v_ip)
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_contact() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('demandes acceptées du visiteur', concurrence.nb_ok(), least(n, 5));
  return query select * from concurrence.refus_autres('{essais}');
  return query select * from concurrence.attendu('demandes en base',
    (select count(*) from public.demandes_contact where boutique_id = concurrence.boutique()), least(n, 5));
end;
$$;


-- Les limites de la boutique (cent inscriptions à la lettre par heure, soixante demandes de
-- contact) : la boutique est presque à la limite, une rafale de visiteurs différents arrive.
create or replace function concurrence.prepare_lettre_boutique(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
begin
  perform concurrence.reglages();
  delete from public.lettre_abonnes where boutique_id = b;
  insert into public.lettre_abonnes (boutique_id, email, consentement)
  select b, 'deja-' || concurrence.n() || '@exemple.tn', 'J''accepte de recevoir la lettre de la boutique.'
    from generate_series(1, 97);
  return query
    select 'service_role', null::uuid,
           format('public.lettre_inscrire(%L::uuid, %L, %L, %L, %L)', b, 'abonne-' || concurrence.n() || '@exemple.tn',
                  'J''accepte de recevoir la lettre de la boutique.', '/', concurrence.empreinte())
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_lettre_boutique() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('inscriptions acceptées (97 dans l''heure, 100 au plus)', concurrence.nb_ok(), least(n, 3));
  return query select * from concurrence.refus_autres('{essais}');
  return query select * from concurrence.attendu('inscriptions de l''heure en base',
    (select count(*) from public.lettre_abonnes where boutique_id = concurrence.boutique()), 97 + least(n, 3));
end;
$$;

create or replace function concurrence.prepare_contact_boutique(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
begin
  perform concurrence.reglages();
  delete from public.demandes_contact where boutique_id = b;
  insert into public.demandes_contact (boutique_id, rang, numero, nom, telephone, message)
  select b, i, 'DEM-' || lpad(i::text, 5, '0'), 'Client ' || i, concurrence.tel_base(concurrence.telephone()), 'Une demande déjà arrivée dans l''heure.'
    from generate_series(1, 57) i;
  return query
    select 'service_role', null::uuid,
           format('public.contact_envoyer(%L::uuid, %L, %L, %L, %L, %L, %L, %L, %L)', b, 'Sami Trabelsi', concurrence.telephone(),
                  null, null, 'Bonjour, la valise cabine existe-t-elle en vert ?', null, '/contact', concurrence.empreinte())
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_contact_boutique() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('demandes acceptées (57 dans l''heure, 60 au plus)', concurrence.nb_ok(), least(n, 3));
  return query select * from concurrence.refus_autres('{essais}');
  return query select * from concurrence.attendu('demandes de l''heure en base',
    (select count(*) from public.demandes_contact where boutique_id = concurrence.boutique()), 57 + least(n, 3));
  return query
    select format('numéros des demandes : %s demandes, %s rangs distincts, jusqu''au rang %s', count(*), count(distinct rang), max(rang))
      from public.demandes_contact where boutique_id = concurrence.boutique()
    having count(*) <> count(distinct rang) or max(rang) <> count(*);
end;
$$;


-- =====================================================================
-- 9. Les autres points de concurrence
-- =====================================================================
-- La numérotation des commandes : k commandes simultanées (des articles différents : rien ne
-- les sérialise que le compteur) ; des numéros tous différents, sans trou.
create or replace function concurrence.prepare_numeros(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
begin
  perform concurrence.reglages();
  return query
    select 'anon', null::uuid,
           concurrence.appel_commande(concurrence.cle(), concurrence.panier(concurrence.variante(5)), concurrence.telephone(),
                                      concurrence.passage(concurrence.empreinte()))
      from generate_series(1, p_k);
end;
$$;

-- Tous les numéros de la boutique (toutes les courses depuis le lancement) : 1, 2, 3… sans
-- doublon ni trou (un refus annule sa transaction, compteur compris).
create or replace function concurrence.numeros_sans_trou() returns setof text
language sql as $$
  with r as (
    select (regexp_match(numero, '-(\d+)$'))[1]::integer as rang from public.commandes where boutique_id = concurrence.boutique()
  )
  select format('numéros de commande : %s commandes, %s numéros distincts, du n° %s au n° %s',
                count(*), count(distinct rang), min(rang), max(rang))
    from r having count(*) <> count(distinct rang) or min(rang) <> 1 or max(rang) <> count(*)
$$;

create or replace function concurrence.verifie_numeros() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('commandes acceptées', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('numéros distincts dans les réponses',
    (select count(distinct texte::jsonb ->> 'numero') from pg_temp.resultats where statut = 'ok'), n);
  return query select * from concurrence.numeros_sans_trou();
end;
$$;

-- La numérotation des devis : k clients demandent un devis en même temps.
create or replace function concurrence.prepare_devis_numeros(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  return query
    select 'authenticated', concurrence.utilisateur('client-devis', concurrence.telephone()),
           format('public.demander_devis(%L::uuid, %L::jsonb, %L)', b, concurrence.panier(v, 3), 'Un devis pour trois pièces')
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_devis_numeros() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('devis demandés', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('numéros distincts',
    (select count(distinct texte::jsonb ->> 'numero') from pg_temp.resultats where statut = 'ok'), n);
  return query
    select format('numéros de devis : %s devis, du rang %s au rang %s', count(*), min(rang), max(rang))
      from public.devis where boutique_id = concurrence.boutique()
    having count(*) <> count(distinct rang) or min(rang) <> 1 or max(rang) <> count(*);
end;
$$;

-- Un client neuf demande deux devis à la fois (deux onglets) : sa fiche naît une fois, les deux
-- demandes partent (trois devis en cours sont permis).
create or replace function concurrence.prepare_devis_onglets(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_client uuid := concurrence.utilisateur('client-neuf', concurrence.telephone());
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  perform concurrence.pose('client', v_client::text);
  return query
    select 'authenticated', v_client,
           format('public.demander_devis(%L::uuid, %L::jsonb, %L)', b, concurrence.panier(v, i), 'Onglet ' || i)
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_devis_onglets() returns setof text
language plpgsql as $$
declare
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('devis demandés', concurrence.nb_ok(), least(n, 3));
  return query select * from concurrence.refus_autres('{trop}');
  return query select * from concurrence.attendu('fiches client du compte',
    (select count(*) from public.clients where boutique_id = concurrence.boutique() and user_id = concurrence.ctx('client')::uuid), 1);
end;
$$;

-- La fidélité : deux commandes du même client livrées en même temps. Le bon suit le cumul
-- livré (palier de 100 TND) : comme l'une après l'autre, le plus haut palier gagné vaut le
-- cumul divisé par le palier, et aucune livraison n'échoue.
create or replace function concurrence.prepare_fidelite(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_tel text := concurrence.telephone();
  v_numeros text[];
  v_qui text[] := array['prepa', 'proprio', 'confirm'];
begin
  perform concurrence.reglages();
  -- Un tour sur deux : 60 TND la pièce (le cumul ne passe le palier qu'avec les deux), sinon
  -- 100 TND (chaque livraison passe un palier).
  v := concurrence.variante(10, case when p_tour % 2 = 0 then 60000 else 100000 end);
  select array_agg(concurrence.commande(v, 1, v_tel)) into v_numeros from generate_series(1, p_k);
  perform concurrence.avancer(x, 'expediee') from unnest(v_numeros) x;
  perform concurrence.pose('client', (select client_id from public.commandes where boutique_id = b and numero = v_numeros[1])::text);
  return query
    select 'authenticated', concurrence.id(v_qui[1 + (i % 3)]),
           format('public.gestion_livrer(%L::uuid, %L, %L)', b, v_numeros[i], 'expediee')
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_fidelite() returns setof text
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_client uuid := concurrence.ctx('client')::uuid;
  n bigint := (select count(*) from pg_temp.resultats);
  v_cumul bigint := private.fidelite_cumul(b, v_client);
begin
  return query select * from concurrence.attendu('livraisons abouties', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu(format('plus haut palier de fidélité gagné (cumul livré : %s millimes)', v_cumul),
    (select coalesce(max(palier), 0) from public.fidelite_bons where boutique_id = b and client_id = v_client), v_cumul / 100000);
  return query select * from concurrence.attendu('bons en double pour un palier',
    (select count(*) - count(distinct palier) from public.fidelite_bons where boutique_id = b and client_id = v_client), 0);
end;
$$;

-- La même chose, en lot : un employé livre le lot (les deux commandes du client et une autre),
-- un autre livre à l'unité l'une des deux. Chacune livrée une fois, le bon juste, et aucun
-- interblocage (le lot ne doit pas tenir le verrou du client en attendant une commande).
create or replace function concurrence.prepare_fidelite_lot(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_tel text := concurrence.telephone();
  v_numeros text[];
begin
  perform concurrence.reglages();
  v := concurrence.variante(10, case when p_tour % 2 = 0 then 60000 else 100000 end);
  v_numeros := array[concurrence.commande(v, 1, v_tel), concurrence.commande(v, 1, v_tel), concurrence.commande(v, 1)];
  perform concurrence.avancer(x, 'expediee') from unnest(v_numeros) x;
  perform concurrence.pose('client', (select client_id from public.commandes where boutique_id = b and numero = v_numeros[1])::text);
  perform concurrence.pose('numeros', array_to_string(v_numeros, ','));
  return query
    select x.role, x.sub, x.appel from (values
      (1, 'authenticated', concurrence.id('prepa'), format('public.gestion_livrer_lot(%L::uuid, %L::text[])', b, v_numeros)),
      (2, 'authenticated', concurrence.id('confirm'), format('public.gestion_livrer(%L::uuid, %L, %L)', b, v_numeros[2], 'expediee'))
    ) x (rang, role, sub, appel)
    order by case when p_tour % 4 < 2 then x.rang else -x.rang end;
end;
$$;

create or replace function concurrence.verifie_fidelite_lot() returns setof text
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v_client uuid := concurrence.ctx('client')::uuid;
  v_numeros text[] := string_to_array(concurrence.ctx('numeros'), ',');
  v_cumul bigint := private.fidelite_cumul(b, v_client);
begin
  return query select * from concurrence.refus_autres('{change}');
  return query select * from concurrence.attendu('le lot livré',
    (select count(*) from pg_temp.resultats where statut = 'ok' and texte like '{%'), 1);
  return query
    select format('commande %s : %s passage(s) à « livree », statut « %s »', n, concurrence.transitions(concurrence.commande_id(n), 'livree'), concurrence.statut(n))
      from unnest(v_numeros) n
     where concurrence.transitions(concurrence.commande_id(n), 'livree') <> 1 or concurrence.statut(n) <> 'livree';
  return query select * from concurrence.attendu(format('plus haut palier de fidélité gagné (cumul livré : %s millimes)', v_cumul),
    (select coalesce(max(palier), 0) from public.fidelite_bons where boutique_id = b and client_id = v_client), v_cumul / 100000);
end;
$$;

-- La file des e-mails de commande : plusieurs envoyeurs la prennent en même temps ; chaque
-- e-mail est pris une fois.
create or replace function concurrence.prepare_courriels(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_numero text;
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  -- (une file vide de ce qu'auraient laissé les autres scénarios)
  update public.courriels_commandes set etat = 'fait', fait_le = now() where boutique_id = b and etat = 'a_envoyer';
  for i in 1 .. 2 loop
    v_numero := concurrence.commande(v, 1, null, null, 'client' || concurrence.n() || '@exemple.tn');
    insert into public.courriels_commandes (boutique_id, commande_id, evenement)
    select b, concurrence.commande_id(v_numero), e
      from unnest(array['recue', 'confirmee', 'expediee', 'livree', 'annulee', 'equipe', 'equipe_annulee']) e
    on conflict (commande_id, evenement) do nothing;
  end loop;
  perform concurrence.pose('file', (select count(*) from public.courriels_commandes where boutique_id = b and etat = 'a_envoyer')::text);
  return query
    select 'service_role', null::uuid, format('public.courriels_commandes_file(%L::uuid, %s)', b, 5)
      from generate_series(1, p_k);
end;
$$;

create or replace function concurrence.verifie_courriels() returns setof text
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  n bigint := (select count(*) from pg_temp.resultats);
  v_pris bigint;
  v_distincts bigint;
begin
  return query select * from concurrence.attendu('envoyeurs servis', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  select count(*), count(distinct x ->> 'id') into v_pris, v_distincts
    from pg_temp.resultats r, jsonb_array_elements(r.texte::jsonb) x where r.statut = 'ok';
  return query select * from concurrence.attendu('e-mails pris deux fois', v_pris - v_distincts, 0);
  return query select * from concurrence.attendu('e-mails pris (la file entière, n × 5 ≥ 14)',
    v_pris, least(concurrence.ctx('file')::bigint, n * 5));
  return query select * from concurrence.attendu('e-mails tentés plus d''une fois',
    (select count(*) from public.courriels_commandes where boutique_id = b and essais > 1), 0);
end;
$$;

-- Un arrivage reçu deux fois en même temps : le stock n'entre qu'une fois.
create or replace function concurrence.prepare_arrivage(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  a uuid;
  v_qui text[] := array['prepa', 'proprio', 'admin'];
begin
  perform concurrence.reglages();
  v := concurrence.variante(0);
  insert into public.arrivages (boutique_id, nom, date_prevue) values (b, 'Camion ' || concurrence.n(), current_date + 3)
  returning id into a;
  insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (b, a, v, 5);
  perform concurrence.pose('variante', v::text);
  return query
    select 'authenticated', concurrence.id(v_qui[1 + (i % 3)]),
           format('public.gestion_recevoir_arrivage(%L::uuid, %L::uuid, %L::jsonb)', b, a, concurrence.panier(v, 5))
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_arrivage() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
begin
  return query select * from concurrence.un_gagnant('{etat}');
  return query select * from concurrence.attendu('stock (l''arrivage entre une fois)', concurrence.stock(v), 5);
  return query select * from concurrence.attendu('mouvements « reception »', concurrence.mouvements(v, 'reception'), 1);
  return query select * from concurrence.chaine_stock(v);
end;
$$;

-- La saisie d'une commande au backoffice (téléphone, Instagram) : le double clic.
create or replace function concurrence.prepare_saisie(p_k integer, p_tour integer)
returns table (role text, sub uuid, appel text)
language plpgsql as $$
declare
  b uuid := concurrence.boutique();
  v uuid;
  v_tel text := concurrence.telephone();
  v_cle text := concurrence.cle();
  v_livraison jsonb := concurrence.adresse() || '{"mode": "domicile"}';
  v_total bigint;
begin
  perform concurrence.reglages();
  v := concurrence.variante(10);
  perform concurrence.comme(concurrence.id('proprio'));
  v_total := (public.gestion_chiffrer_saisie(b, v_tel, concurrence.panier(v), v_livraison) ->> 'total_millimes')::bigint;
  perform concurrence.comme(null);
  perform concurrence.pose('variante', v::text);
  perform concurrence.pose('cle', v_cle);
  return query
    -- (la même personne : une clé naît dans l'écran de saisie d'un membre de l'équipe)
    select 'authenticated', concurrence.id('confirm'),
           format('public.gestion_saisir_commande(%L::uuid, %L, %L, %L::jsonb, %L::jsonb, %L::jsonb, %L::jsonb, true, null, %s)',
                  b, v_cle, 'telephone', jsonb_build_object('nom', 'Nadia Ben Salah', 'telephone', v_tel), concurrence.panier(v),
                  v_livraison, '{}', v_total)
      from generate_series(1, p_k) i;
end;
$$;

create or replace function concurrence.verifie_saisie() returns setof text
language plpgsql as $$
declare
  v uuid := concurrence.ctx('variante')::uuid;
  n bigint := (select count(*) from pg_temp.resultats);
begin
  return query select * from concurrence.attendu('saisies abouties', concurrence.nb_ok(), n);
  return query select * from concurrence.refus_autres('{}');
  return query select * from concurrence.attendu('réponses « nouvelle commande »',
    (select count(*) from pg_temp.resultats where statut = 'ok' and texte::jsonb ->> 'rejouee' = 'false'), 1);
  return query select * from concurrence.attendu('commandes portant la clé',
    (select count(*) from public.commandes where boutique_id = concurrence.boutique() and cle_idempotence = concurrence.ctx('cle')), 1);
  return query select * from concurrence.attendu('stock final', concurrence.stock(v), 9);
end;
$$;

reset check_function_bodies;
