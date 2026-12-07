-- =====================================================================
-- SkanEcom · l'audit de sécurité des données (07/12)
-- =====================================================================
-- Six constats de l'audit du 07/12, corrigés ensemble (preuve :
-- supabase/tests/216_audit_donnees.sql, qui rejoue chaque attaque) :
--
--   1. (haute) Une commande saisie au backoffice allait sur la fiche d'un
--      COMPTE dès que son numéro correspondait — un numéro que n'importe quel
--      compte e-mail peut déclarer sans le prouver (modifier_mon_profil,
--      renseigner_telephone…). L'auteur lisait ensuite la commande et
--      l'adresse de la personne. Désormais la fiche d'un compte n'est retenue
--      que si ce compte a PROUVÉ le numéro (code SMS : phone_confirmed_at, et
--      le même numéro) ; sinon la fiche sans compte du numéro, sinon une
--      fiche neuve — que la personne retrouve à sa connexion par SMS
--      (rattacher_mon_client). L'ancienne inscrire_client, que plus rien
--      n'appelle et qui écrasait même un numéro prouvé, n'est plus ouverte.
--   2. (moyenne) La RLS laissait lire à toute l'équipe ce que les fonctions
--      refusent à la préparation quand la boutique l'a restreinte
--      (equipe.preparation_restreinte) : clients, adresses, devis, comptes
--      pro, prix pro, bons de fidélité. Les policies disent maintenant la même
--      chose que les fonctions. Les fournisseurs : la direction seule, comme
--      gestion_fournisseurs.
--   3. (basse) Écrire directement dans public.reglages contournait
--      gestion_enregistrer_reglages (réglages réservés à la plateforme,
--      modules, bornes, journal). L'application n'y écrit jamais en direct :
--      les policies d'écriture disparaissent, la lecture reste.
--   4. (basse) devis_commande, ouverte à tous, disait le stock exact (999
--      pièces demandées → « il en reste 37 »). Elle le dit maintenant comme la
--      vitrine (décision « stock public » du 03/12) : exact au seuil d'alerte
--      ou en dessous, jamais au-dessus.
--   5. (basse) Ouvrir un ticket, ou y répondre, rendait à n'importe quel
--      membre les adresses e-mail de toute l'équipe SkanEcom. Le serveur les
--      lit désormais avec sa clé de service (ticket_destinataires_skanecom) ;
--      le membre ne les reçoit plus.
--   6. (basse) L'en-tête x-console-ip, que tout membre peut poser sur son
--      appel, faussait l'IP du journal et de l'acceptation des conditions de
--      service. Il ne compte plus que posé par le serveur (clé service_role).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. La fiche d'un numéro, à la saisie : un compte seulement s'il a prouvé
--    ce numéro
-- ---------------------------------------------------------------------
create function private.fiche_du_numero(p_boutique_id uuid, p_telephone text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
    from public.clients c
    left join auth.users u on u.id = c.user_id
   where c.boutique_id = p_boutique_id and c.telephone = p_telephone
     and (c.user_id is null
          or (u.phone_confirmed_at is not null and private.telephone_tunisien(u.phone) = p_telephone))
   order by (c.user_id is not null) desc, c.created_at, c.id
   limit 1;
$$;
comment on function private.fiche_du_numero(uuid, text) is
  'La fiche client d''un numéro (normalisé) pour une saisie de l''équipe : celle du compte qui a prouvé ce numéro par SMS, sinon la plus ancienne fiche sans compte ; jamais celle d''un compte qui l''a seulement déclaré. Null : une fiche neuve est à créer.';
revoke execute on function private.fiche_du_numero(uuid, text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.gestion_saisir_commande(p_boutique_id uuid, p_cle_idempotence text, p_canal text, p_client jsonb, p_lignes jsonb, p_livraison jsonb, p_ajustements jsonb, p_confirmee boolean, p_note text, p_total_attendu_millimes bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_contact   jsonb := case when jsonb_typeof(p_client) = 'object' then p_client else '{}'::jsonb end;
  v_adresse   jsonb := case when jsonb_typeof(p_livraison) = 'object' then p_livraison else '{}'::jsonb end;
  v_tel       text;
  v_nom       text := nullif(btrim(v_contact ->> 'nom'), '');
  v_email     text := nullif(lower(btrim(v_contact ->> 'email')), '');
  v_mode      text := coalesce(nullif(btrim(v_adresse ->> 'mode'), ''), 'domicile');
  v_ligne1    text := nullif(btrim(v_adresse ->> 'ligne1'), '');
  v_ligne2    text := nullif(btrim(v_adresse ->> 'ligne2'), '');
  v_ville     text := nullif(btrim(v_adresse ->> 'ville'), '');
  v_gouv      text := nullif(btrim(v_adresse ->> 'gouvernorat'), '');
  v_cp        text := nullif(btrim(v_adresse ->> 'code_postal'), '');
  v_note      text := nullif(btrim(p_note), '');
  v_existante public.commandes;
  v_client    public.clients;
  v_fiche     uuid;
  v_devis     jsonb;
  v_commande  public.commandes;
  v_statut    text;
begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  -- En préparation, seule la vitrine attend son ouverture : l'équipe vend déjà au téléphone, sur les
  -- réseaux ou au magasin. Suspendue ou fermée : plus de nouvelle commande (celles en cours se traitent).
  select b.statut::text into v_statut from plateforme.boutiques b where b.id = p_boutique_id;
  if v_statut is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found', hint = 'boutique';
  elsif v_statut = 'suspendue' then
    raise exception 'La boutique est suspendue : une nouvelle commande ne s''enregistre pas' using errcode = 'check_violation', hint = 'suspendue';
  elsif v_statut = 'fermee' then
    raise exception 'La boutique est fermée : une nouvelle commande ne s''enregistre plus' using errcode = 'check_violation', hint = 'fermee';
  end if;
  if p_cle_idempotence is null or p_cle_idempotence !~ '^[A-Za-z0-9-]{16,100}$' then
    raise exception 'Clé d''idempotence invalide' using errcode = 'check_violation', hint = 'cle';
  end if;

  -- Deux envois de la même saisie (double clic, réseau coupé) : une commande.
  perform pg_advisory_xact_lock(hashtextextended('saisie:' || p_boutique_id::text || ':' || p_cle_idempotence, 0));
  select * into v_existante from public.commandes c
   where c.boutique_id = p_boutique_id and c.cle_idempotence = p_cle_idempotence;
  if found then
    if v_existante.origine <> 'manuelle' or v_existante.saisie_par is distinct from auth.uid() then
      raise exception 'Cette clé appartient à une autre commande' using errcode = 'unique_violation', hint = 'cle';
    end if;
    return jsonb_build_object('numero', v_existante.numero, 'statut', v_existante.statut, 'sur_place', v_existante.sur_place,
                              'total_millimes', v_existante.total_millimes, 'rejouee', true);
  end if;

  if p_canal is null or p_canal not in ('telephone', 'whatsapp', 'instagram', 'facebook', 'tiktok', 'magasin', 'autre') then
    raise exception 'Dites d''où vient la commande' using errcode = 'check_violation', hint = 'canal';
  end if;
  v_tel := private.telephone_tunisien(v_contact ->> 'telephone');
  if v_tel is null then
    raise exception 'Numéro de téléphone tunisien attendu (8 chiffres)' using errcode = 'check_violation', hint = 'telephone';
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 80 then
    raise exception 'Indiquez le nom du client' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Adresse e-mail illisible' using errcode = 'check_violation', hint = 'email';
  end if;
  if v_mode not in ('domicile', 'retrait', 'comptoir') then
    raise exception 'Mode de livraison inconnu' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_mode = 'comptoir' and p_canal <> 'magasin' then
    raise exception 'Une vente au comptoir se fait au magasin' using errcode = 'check_violation', hint = 'comptoir';
  end if;
  if v_mode in ('retrait', 'comptoir') then
    v_ligne1 := null; v_ligne2 := null; v_ville := null; v_gouv := null; v_cp := null;
  else
    if v_ligne1 is null or char_length(v_ligne1) not between 3 and 200 or char_length(coalesce(v_ligne2, '')) > 200 then
      raise exception 'Indiquez l''adresse de livraison' using errcode = 'check_violation', hint = 'adresse';
    end if;
    if v_ville is null or char_length(v_ville) not between 2 and 80 then
      raise exception 'Indiquez la ville ou la délégation' using errcode = 'check_violation', hint = 'ville';
    end if;
    if v_gouv is null then
      raise exception 'Choisissez le gouvernorat' using errcode = 'check_violation', hint = 'gouvernorat';
    end if;
    if v_cp is not null and v_cp !~ '^[0-9]{4}$' then
      raise exception 'Le code postal compte 4 chiffres' using errcode = 'check_violation', hint = 'code_postal';
    end if;
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'La note compte 500 caractères au plus' using errcode = 'check_violation', hint = 'note';
  end if;

  -- Le client du numéro : la fiche d'un compte qui a PROUVÉ ce numéro (code SMS), sinon sa fiche
  -- sans compte, sinon une fiche neuve (migration …_audit_donnees : un numéro déclaré ne suffit plus).
  perform pg_advisory_xact_lock(hashtextextended('commande:' || p_boutique_id::text || ':' || v_tel, 0));
  v_fiche := private.fiche_du_numero(p_boutique_id, v_tel);
  select * into v_client from public.clients c
   where c.boutique_id = p_boutique_id and c.id = v_fiche;
  if not found then
    insert into public.clients (boutique_id, nom, telephone, email)
    values (p_boutique_id, v_nom, v_tel, v_email)
    returning * into v_client;
  elsif v_client.email is null and v_email is not null then
    update public.clients set email = v_email where boutique_id = p_boutique_id and id = v_client.id
    returning * into v_client;
  end if;

  -- Les variantes, verrouillées dans un ordre stable, puis le chiffrage.
  perform 1 from public.variantes v
   where v.boutique_id = p_boutique_id
     and v.id in (select d.variante_id from private.lignes_panier(p_lignes) d)
   order by v.id
   for update;
  v_devis := private.chiffre_saisie(p_boutique_id, v_client.id, p_lignes,
                                    jsonb_build_object('mode', v_mode, 'gouvernorat', v_gouv), p_ajustements);
  -- Au comptoir, le client repart avec ses articles : pas de pièce en précommande.
  if v_mode = 'comptoir' and exists (select 1 from jsonb_array_elements(v_devis -> 'lignes') x
                                      where jsonb_typeof(x -> 'precommande') = 'object') then
    raise exception 'Une pièce en précommande n''est pas encore arrivée : elle ne se remet pas au comptoir'
      using errcode = 'check_violation', hint = 'precommande';
  end if;
  if not (v_devis ->> 'complet')::boolean then
    raise exception 'Un article n''est plus disponible dans la quantité demandée'
      using errcode = 'check_violation', hint = 'stock', detail = (v_devis -> 'lignes')::text;
  end if;
  if p_total_attendu_millimes is distinct from (v_devis ->> 'total_millimes')::bigint then
    raise exception 'Le total a changé : % millimes', v_devis ->> 'total_millimes'
      using errcode = 'check_violation', hint = 'total', detail = v_devis::text;
  end if;

  insert into public.commandes (
    boutique_id, cle_idempotence, origine, canal, saisie_par, client_id, statut, mode_paiement, statut_paiement, mode_livraison, sur_place,
    contact_nom, contact_telephone, contact_email,
    livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
    sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes, transporteur, note_interne)
  values (
    p_boutique_id, p_cle_idempotence, 'manuelle', p_canal, auth.uid(), v_client.id, 'recue', 'cod', 'en_attente',
    case when v_mode = 'comptoir' then 'retrait' else v_mode end, v_mode = 'comptoir',
    v_nom, v_tel, v_email,
    v_ligne1, v_ligne2, v_ville, v_gouv, v_cp, coalesce(v_devis -> 'zone' ->> 'nom_fr', v_devis -> 'zone' ->> 'nom_ar'),
    (v_devis ->> 'sous_total_millimes')::bigint, (v_devis ->> 'frais_livraison_millimes')::bigint,
    (v_devis ->> 'remise_millimes')::bigint, (v_devis ->> 'total_millimes')::bigint,
    case when v_mode = 'domicile' then nullif(btrim(private.reglage(p_boutique_id, 'livraison.transporteur') #>> '{}'), '') end,
    v_note)
  returning * into v_commande;

  -- Les lignes figent nom, libellé, référence et prix ; le trigger réserve le stock.
  insert into public.commande_lignes
    (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku,
     prix_unitaire_millimes, quantite, total_ligne_millimes, lot_id, lot_nom, remise_lot_millimes,
     precommande, precommande_arrivage_id)
  select p_boutique_id, v_commande.id, (l ->> 'variante_id')::uuid, l ->> 'produit_nom', l ->> 'variante_libelle',
         l ->> 'sku', (l ->> 'prix_unitaire_millimes')::bigint, (l ->> 'quantite')::integer,
         (l ->> 'total_ligne_millimes')::bigint, (l ->> 'lot_id')::uuid, l ->> 'lot',
         coalesce((l ->> 'remise_lot_millimes')::bigint, 0),
         coalesce(jsonb_typeof(l -> 'precommande') = 'object', false), (l #>> '{precommande,arrivage_id}')::uuid
  from jsonb_array_elements(v_devis -> 'lignes') l;

  -- Confirmée avec le client pendant l'échange : elle part en préparation.
  -- Au comptoir : confirmée, prête, remise et payée, d'un geste (chaque étape
  -- au journal, la facture SkanFact et son encaissement comme d'habitude).
  if coalesce(p_confirmee, false) or v_mode = 'comptoir' then
    update public.commandes set statut = 'confirmee'
     where boutique_id = p_boutique_id and id = v_commande.id
    returning * into v_commande;
  end if;
  if v_mode = 'comptoir' then
    update public.commandes set statut = 'expediee'
     where boutique_id = p_boutique_id and id = v_commande.id;
    update public.commandes set statut = 'livree', statut_paiement = 'paye'
     where boutique_id = p_boutique_id and id = v_commande.id
    returning * into v_commande;
  end if;

  return jsonb_build_object('numero', v_commande.numero, 'statut', v_commande.statut, 'sur_place', v_commande.sur_place,
                            'total_millimes', v_commande.total_millimes, 'rejouee', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_chiffrer_saisie(p_boutique_id uuid, p_telephone text, p_lignes jsonb, p_livraison jsonb, p_ajustements jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tel       text;
  v_client_id uuid;
begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  v_tel := private.telephone_tunisien(p_telephone);
  if v_tel is not null then
    v_client_id := private.fiche_du_numero(p_boutique_id, v_tel);
  end if;
  return private.chiffre_saisie(p_boutique_id, v_client_id, p_lignes, p_livraison, p_ajustements);
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_saisie_client(p_boutique_id uuid, p_telephone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tel    text;
  v_client public.clients;
begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  v_tel := private.telephone_tunisien(p_telephone);
  if v_tel is null then
    return null;
  end if;
  select * into v_client from public.clients c
   where c.boutique_id = p_boutique_id and c.id = private.fiche_du_numero(p_boutique_id, v_tel);
  if not found then
    return jsonb_build_object('telephone', v_tel, 'connu', false);
  end if;
  return jsonb_build_object(
    'connu', true, 'id', v_client.id, 'nom', v_client.nom, 'telephone', v_tel, 'email', v_client.email,
    'compte', v_client.user_id is not null, 'nb_commandes', v_client.nb_commandes, 'nb_refus', v_client.nb_refus,
    'niveau_risque', v_client.niveau_risque, 'depuis', v_client.created_at,
    'note', nullif(btrim(coalesce(v_client.note_interne, '')), ''),
    'vigilance', case when v_client.niveau_risque <> 'normal' then (
      select jsonb_build_object('motif', ja.apres ->> 'motif', 'le', ja.at,
                                'auteur', (select u.email from auth.users u where u.id = ja.acteur))
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id and ja.action = 'clients.confiance' and ja.cible = v_client.id::text
         and ja.apres ->> 'niveau' = v_client.niveau_risque
       order by ja.at desc, ja.id desc limit 1) end,
    'pro', (select cp.raison_sociale from public.comptes_pro cp
             where cp.boutique_id = p_boutique_id and cp.client_id = v_client.id and cp.statut = 'valide'
               and private.comptes_pro_actif(p_boutique_id) and v_client.niveau_risque <> 'bloque'),
    'adresse', (select jsonb_build_object('ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville,
                                          'gouvernorat', c.livraison_gouvernorat, 'code_postal', c.livraison_code_postal)
                  from public.commandes c
                 where c.boutique_id = p_boutique_id and c.mode_livraison = 'domicile'
                   and (c.client_id = v_client.id or c.contact_telephone = v_tel)
                 order by c.created_at desc limit 1));
end;
$function$;

-- Plus rien ne l'appelle (ni la vitrine, ni le backoffice, ni le serveur) :
-- elle écrasait le numéro de la fiche du compte, même prouvé par SMS.
revoke execute on function public.inscrire_client(uuid, text, text, text) from public, anon, authenticated, service_role;
comment on function public.inscrire_client(uuid, text, text, text) is
  'Ancienne inscription d''un acheteur (avant l''espace client). Fermée à l''API depuis l''audit du 07/12 : elle écrasait le numéro de la fiche, même prouvé par SMS. La fiche se crée à la commande (passer_commande), au profil (modifier_mon_profil) ou par la connexion SMS (rattacher_mon_client).';


-- ---------------------------------------------------------------------
-- 2. La RLS dit ce que disent les fonctions
-- ---------------------------------------------------------------------
-- Les boutiques de l'appelant dont il peut ouvrir le fichier clients (et les
-- devis) : toutes, sauf celles qui l'ont restreint au rôle Préparation
-- (private.fichier_clients_ferme, migration …_preparation_restreinte). Une
-- liste lue une fois par requête, pas une fonction appelée à chaque ligne.
create function private.mes_boutiques_fichier_clients()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.b from private.mes_boutiques() as b(b) where not private.fichier_clients_ferme(b.b);
$$;
comment on function private.mes_boutiques_fichier_clients() is
  'Pour les policies : les boutiques de l''appelant dont il lit les clients et les devis (toutes, sauf si la boutique ferme son fichier clients au rôle Préparation et qu''il n''y est que préparateur).';
revoke execute on function private.mes_boutiques_fichier_clients() from public, anon, service_role;
grant  execute on function private.mes_boutiques_fichier_clients() to authenticated;

-- Pour les rôles connectés seulement : le visiteur n'a jamais d'équipe (et
-- n'exécute, dans private, que ce dont ses propres policies ont besoin).
alter policy "clients: l'équipe lit ceux de sa boutique" on public.clients
  to authenticated using (boutique_id in (select private.mes_boutiques_fichier_clients()));
alter policy "adresses: l'équipe lit celles de sa boutique" on public.adresses
  to authenticated using (boutique_id in (select private.mes_boutiques_fichier_clients()));
alter policy "devis: l'équipe lit ceux de sa boutique" on public.devis
  to authenticated using (boutique_id in (select private.mes_boutiques_fichier_clients()));
alter policy "devis_lignes: l'équipe lit celles de sa boutique" on public.devis_lignes
  to authenticated using (boutique_id in (select private.mes_boutiques_fichier_clients()));
alter policy "comptes_pro: l'équipe lit ceux de sa boutique" on public.comptes_pro
  to authenticated using (boutique_id in (select private.mes_boutiques_fichier_clients()));
alter policy "prix_pro: l'équipe lit ceux de sa boutique" on public.prix_pro
  to authenticated using (boutique_id in (select private.mes_boutiques_fichier_clients()));
alter policy "fidélité : l'équipe lit" on public.fidelite_bons
  to authenticated using (boutique_id in (select private.mes_boutiques_fichier_clients()));

-- Les fournisseurs : la direction, comme gestion_fournisseurs (achats_exige).
alter policy "fournisseurs : l'équipe lit" on public.fournisseurs
  using (boutique_id in (select private.mes_boutiques('{proprietaire,admin}')));
alter policy "fournisseurs : l'équipe lit" on public.fournisseurs rename to "fournisseurs : la direction lit";


-- ---------------------------------------------------------------------
-- 3. Les réglages s'écrivent par gestion_enregistrer_reglages, et par elle
--    seule (l'équipe les lit toujours en direct)
-- ---------------------------------------------------------------------
drop policy "reglages: la gestion ajoute" on public.reglages;
drop policy "reglages: la gestion modifie" on public.reglages;
drop policy "reglages: la gestion revient au défaut" on public.reglages;


-- ---------------------------------------------------------------------
-- 4. Le récapitulatif du panier dit le stock comme la vitrine
-- ---------------------------------------------------------------------
-- quantite_disponible, ligne par ligne : au seuil d'alerte ou en dessous, le
-- vrai reste (la vitrine dit déjà « Plus que 2 ») ; au-dessus, la quantité
-- demandée, plafonnée à 999 comme le « assez » de la vitrine (migration
-- …_stock_public_assez). Une précommande garde sa limite d'arrivage, une
-- pièce indisponible son zéro.
create function private.devis_stock_public(p_boutique_id uuid, p_devis jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when jsonb_typeof(p_devis -> 'lignes') <> 'array' then p_devis
    else p_devis || jsonb_build_object('lignes', (
      select coalesce(jsonb_agg(
               case when v.id is null or jsonb_typeof(x.l -> 'precommande') = 'object'
                         or coalesce((x.l ->> 'quantite_disponible')::integer, 0) = 0
                    then x.l
                    else x.l || jsonb_build_object('quantite_disponible',
                           least((x.l ->> 'quantite')::integer,
                                 case when v.stock_public >= 50 and not v.stock_faible then 999 else v.stock_public end))
               end order by x.n), '[]'::jsonb)
        from jsonb_array_elements(p_devis -> 'lignes') with ordinality as x(l, n)
        left join public.variantes v on v.boutique_id = p_boutique_id and v.id = (x.l ->> 'variante_id')::uuid))
  end;
$$;
revoke execute on function private.devis_stock_public(uuid, jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.devis_commande(p_boutique_id uuid, p_lignes jsonb, p_gouvernorat text DEFAULT NULL::text, p_mode text DEFAULT NULL::text, p_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_client uuid;
  v_tel    text;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found', hint = 'boutique';
  end if;
  if coalesce(p_mode, 'domicile') not in ('domicile', 'retrait') then
    raise exception 'Mode de livraison inconnu' using errcode = 'check_violation', hint = 'adresse';
  end if;
  -- « Une fois par client » : ici, le compte connecté et son numéro ; un
  -- invité l'apprend à la commande, par le numéro qu'il donne.
  if private.code_saisi(p_code) is not null and auth.uid() is not null then
    select cl.id, cl.telephone into v_client, v_tel
      from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid();
    v_tel := coalesce(v_tel, private.telephone_tunisien((select u.phone from auth.users u where u.id = auth.uid())));
  end if;
  -- Ce qui reste, dit comme la vitrine le dit (migration …_audit_donnees) : exact au seuil d'alerte
  -- ou en dessous, jamais au-dessus. Le panier, lui, reste chiffré sur le vrai stock (« complet »).
  return private.devis_stock_public(p_boutique_id, private.applique_code(p_boutique_id,
           private.chiffre_commande(p_boutique_id, p_lignes, nullif(btrim(p_gouvernorat), ''), coalesce(p_mode = 'retrait', false)),
           p_code, v_client, v_tel));
end;
$function$;


-- ---------------------------------------------------------------------
-- 5. Les adresses de l'équipe SkanEcom ne sortent plus vers les boutiques
-- ---------------------------------------------------------------------
create function public.ticket_destinataires_skanecom()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.ticket_adresses_skanecom();
$$;
comment on function public.ticket_destinataires_skanecom() is
  'Les adresses de l''équipe SkanEcom à prévenir d''un ticket ouvert ou d''une réponse d''une boutique. Pour le serveur seul (clé service_role) : un membre de boutique ne les lit jamais.';
revoke execute on function public.ticket_destinataires_skanecom() from public, anon, authenticated;
grant  execute on function public.ticket_destinataires_skanecom() to service_role;

CREATE OR REPLACE FUNCTION public.gestion_ouvrir_ticket(p_boutique_id uuid, p_sujet text, p_categorie text, p_texte text, p_bloquant boolean DEFAULT false, p_page text DEFAULT NULL::text, p_capture text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sujet text := nullif(regexp_replace(btrim(coalesce(p_sujet, '')), '\s+', ' ', 'g'), '');
  v_texte text := private.ticket_texte(p_texte);
  v_cat   text := coalesce(nullif(p_categorie, ''), 'probleme');
  v_page  text := nullif(left(btrim(coalesce(p_page, '')), 300), '');
  v_capture text;
  v_t     plateforme.tickets;
begin
  perform private.ticket_exige_membre(p_boutique_id);
  if v_cat not in ('probleme', 'question', 'idee', 'abonnement') then
    raise exception 'Catégorie inconnue' using errcode = 'check_violation', hint = 'categorie';
  end if;
  if v_cat = 'abonnement' and not private.ticket_direction(p_boutique_id) then
    raise exception 'L''abonnement se discute avec le propriétaire ou l''administrateur de la boutique'
      using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  if v_sujet is null or char_length(v_sujet) < 3 then
    raise exception 'Dites en quelques mots de quoi il s''agit' using errcode = 'check_violation', hint = 'sujet';
  end if;
  if char_length(v_sujet) > 140 then
    raise exception 'Le sujet tient en une ligne (140 caractères au plus) : le détail va dans le message'
      using errcode = 'check_violation', hint = 'sujet';
  end if;
  if v_texte is null or char_length(v_texte) < 10 then
    raise exception 'Décrivez ce qui se passe : ce que vous faisiez, ce que vous attendiez, ce que vous voyez'
      using errcode = 'check_violation', hint = 'texte';
  end if;
  if char_length(v_texte) > 4000 then
    raise exception 'Message trop long (4 000 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;
  if (select count(*) from plateforme.tickets t
       where t.boutique_id = p_boutique_id and t.origine = 'boutique' and t.ouvert_le > clock_timestamp() - interval '1 hour') >= 8 then
    raise exception 'Beaucoup de tickets en une heure : ajoutez plutôt un message à un ticket déjà ouvert'
      using errcode = 'check_violation', hint = 'trop';
  end if;
  v_capture := private.ticket_capture(p_boutique_id, p_capture);
  if v_page is not null and v_page !~ '^/' then
    v_page := null;
  end if;

  insert into plateforme.tickets (boutique_id, sujet, categorie, bloquant, page, ouvert_par, vu_boutique_le)
  values (p_boutique_id, v_sujet, v_cat, coalesce(p_bloquant, false) and v_cat = 'probleme', v_page, auth.uid(), clock_timestamp())
  returning * into v_t;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte, capture)
  values (v_t.id, 'boutique', auth.uid(), v_texte, v_capture);
  perform private.console_trace(auth.uid(), p_boutique_id, 'ticket.ouvrir', 'n° ' || v_t.numero || ' · ' || v_sujet, null,
    jsonb_build_object('numero', v_t.numero, 'categorie', v_cat, 'bloquant', v_t.bloquant));
  return jsonb_build_object('numero', v_t.numero, 'bloquant', v_t.bloquant,
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = p_boutique_id),
    'auteur', private.nom_affiche(auth.uid()));
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_repondre_ticket(p_boutique_id uuid, p_numero integer, p_texte text, p_capture text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_t       plateforme.tickets;
  v_texte   text := private.ticket_texte(p_texte);
  v_capture text;
  v_etat    text;
begin
  perform private.ticket_exige_membre(p_boutique_id);
  v_t := private.ticket_de(p_boutique_id, p_numero);
  v_capture := private.ticket_capture(p_boutique_id, p_capture);
  if v_texte is null and v_capture is null then
    raise exception 'Écrivez votre message' using errcode = 'check_violation', hint = 'texte';
  end if;
  if char_length(v_texte) > 4000 then
    raise exception 'Message trop long (4 000 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;
  if (select count(*) from plateforme.ticket_messages m
       where m.ticket_id = v_t.id and m.cote = 'boutique' and m.cree_le > clock_timestamp() - interval '1 hour') >= 30 then
    raise exception 'Beaucoup de messages en une heure : SkanEcom a bien reçu les précédents'
      using errcode = 'check_violation', hint = 'trop';
  end if;
  v_etat := case when v_t.etat in ('resolu', 'attente') then case when v_t.pris_par is null then 'ouvert' else 'en_cours' end else v_t.etat end;
  if v_t.etat = 'resolu' then
    insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement) values (v_t.id, 'boutique', auth.uid(), 'rouvert');
    perform private.console_trace(auth.uid(), p_boutique_id, 'ticket.rouvrir', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
      jsonb_build_object('numero', v_t.numero));
  end if;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte, capture, cree_le)
  values (v_t.id, 'boutique', auth.uid(), v_texte, v_capture, clock_timestamp());
  update plateforme.tickets
     set etat = v_etat, resolu_le = null, dernier_le = clock_timestamp(), dernier_cote = 'boutique', vu_boutique_le = clock_timestamp()
   where id = v_t.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'ticket.repondre', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
    jsonb_build_object('numero', v_t.numero));
  return jsonb_build_object('numero', v_t.numero, 'sujet', v_t.sujet, 'bloquant', v_t.bloquant, 'rouvert', v_t.etat = 'resolu',
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = p_boutique_id),
    'auteur', private.nom_affiche(auth.uid()));
end;
$function$;


-- ---------------------------------------------------------------------
-- 6. L'IP du journal : celle que le serveur transmet, jamais celle qu'un
--    membre écrit dans son propre appel
-- ---------------------------------------------------------------------
create function private.ip_console()
returns inet
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Seul le serveur (clé service_role, dans le jeton signé) pose x-console-ip
  -- (lib/console/service.ts) ; un membre peut ajouter n'importe quel en-tête.
  if auth.role() is distinct from 'service_role' then
    return null;
  end if;
  return nullif(current_setting('request.headers', true)::jsonb ->> 'x-console-ip', '')::inet;
exception when others then
  return null;  -- une IP illisible ne doit jamais empêcher la trace
end;
$$;
comment on function private.ip_console() is
  'L''adresse IP transmise par le serveur dans l''en-tête x-console-ip, si l''appel vient bien de lui (rôle service_role) ; sinon rien.';
revoke execute on function private.ip_console() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.console_trace(p_acteur uuid, p_boutique_id uuid, p_action text, p_cible text, p_avant jsonb, p_apres jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into plateforme.journal_audit (acteur, boutique_id, action, cible, avant, apres, ip)
  values (p_acteur, p_boutique_id, p_action, p_cible, p_avant, p_apres, private.ip_console());
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_accepter_conditions(p_boutique_id uuid, p_version integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_version integer := private.conditions_en_vigueur();
  v_qui text;
  v_ip inet;
begin
  if not exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid()
                                                     and m.actif and m.role = 'proprietaire') then
    raise exception 'Seul le propriétaire de la boutique accepte les conditions, au nom de son entreprise'
      using errcode = 'insufficient_privilege', hint = 'proprietaire';
  end if;
  if v_version is null or p_version is distinct from v_version then
    raise exception 'Ces conditions ne sont plus celles en vigueur : rechargez la page pour lire la dernière version'
      using errcode = 'check_violation', hint = 'version';
  end if;
  select coalesce(u.email, 'propriétaire') into v_qui from auth.users u where u.id = auth.uid();
  v_ip := private.ip_console();
  insert into plateforme.conditions_acceptations (boutique_id, version, user_id, qui, au_nom_de, ip)
  values (p_boutique_id, v_version, auth.uid(), v_qui, private.conditions_au_nom_de(p_boutique_id), v_ip)
  on conflict (boutique_id, version) do nothing;
  if found then
    perform private.console_trace(auth.uid(), p_boutique_id, 'boutique.conditions_acceptees', 'version ' || v_version,
      null, jsonb_build_object('version', v_version, 'au_nom_de', private.conditions_au_nom_de(p_boutique_id)));
  end if;
  return public.gestion_conditions_etat(p_boutique_id);
end;
$function$;
