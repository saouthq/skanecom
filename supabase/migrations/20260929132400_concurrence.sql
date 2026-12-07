-- =====================================================================
-- SkanEcom · la base sous la concurrence (07/12)
-- =====================================================================
-- Les tests pgTAP tournent dans une seule session : aucun ne prouvait qu'une
-- course est gagnée par un seul. outils/concurrence.sh lance de VRAIES
-- sessions simultanées — K connexions qui partent ensemble derrière une
-- barrière, chacune jouant l'API comme PostgREST (authenticator, rôle,
-- request.jwt.claims, request.headers) — et vérifie les invariants, vingt
-- fois par course. Dernière pièce, précommande, double clic, onglets, codes
-- promo, avoirs, gestes de l'équipe, devis, Konnect, stock, numérotation,
-- files d'e-mails : tenaient. Cinq points ne tenaient pas :
--
-- 1. LE FORMULAIRE DE CONTACT — cinq demandes par heure et par visiteur,
--    soixante par boutique : les deux comptes se faisaient AVANT le verrou,
--    pris seulement pour le rang. Huit demandes simultanées d'un même
--    visiteur passaient toutes les huit ; une boutique à 57 en recevait 65.
--    Le verrou de la boutique se prend désormais avant de compter.
-- 2. LA FIDÉLITÉ — deux commandes d'un même client livrées en même temps
--    calculaient chacune le cumul sans voir l'autre : le bon n'était jamais
--    donné (deux fois 67 TND pour un palier de 100), ou la seconde
--    livraison échouait (« duplicate key » sur le palier, et tout un lot
--    avec elle). Le calcul se fait sous un verrou par client — et la
--    livraison en lot verrouille d'abord toutes ses commandes : tenant ce
--    verrou en attendant une commande qu'un collègue livrait à l'unité, elle
--    s'interbloquait avec lui (vu par la course « fidelite_lot »).
-- 3. LA MÊME CLÉ, DEUX NUMÉROS — passer_commande se verrouille par numéro :
--    deux envois de la même clé avec deux numéros (le client corrige son
--    numéro et renvoie) se croisaient, et le second tombait sur l'unicité
--    brute (23505, sans indice) au lieu de « Cette clé appartient à une
--    autre commande » (indice « cle »). Un verrou par clé, d'abord.
-- 4. LA LETTRE — deux inscriptions simultanées de la même adresse : aucune
--    ne la trouvait, les deux l'inséraient, la seconde tombait sur
--    l'unicité brute (23505) et l'e-mail renvoyé n'était pas compté ; une
--    rafale de visiteurs différents dépassait les cent de l'heure. Une
--    inscription à la fois par boutique.
-- 5. LE PREMIER DEVIS D'UN COMPTE, DE DEUX ONGLETS — la fiche client
--    naissait deux fois : la seconde demande tombait sur l'unicité brute.
--    La fiche se crée « on conflict do nothing », puis se relit.
--
-- Les fonctions sont reprises telles qu'elles sont (…_audit_abus,
-- …_demandes_contact, …_fidelite, …_gestes_groupes, …_verification_email) ; ce qui change
-- est signalé « Concurrence (07/12) ». Droits et commentaires inchangés
-- (create or replace les garde).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Le formulaire de contact : le verrou avant les limites
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.contact_envoyer(p_boutique_id uuid, p_nom text, p_telephone text, p_email text, p_sujet text, p_message text, p_produit text, p_page text, p_empreinte text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_nom       text := nullif(regexp_replace(btrim(coalesce(p_nom, '')), '\s+', ' ', 'g'), '');
  v_tel_brut  text := nullif(btrim(coalesce(p_telephone, '')), '');
  v_tel       text;
  v_email     text := lower(nullif(btrim(coalesce(p_email, '')), ''));
  v_sujet     text := nullif(btrim(coalesce(p_sujet, '')), '');
  v_message   text := nullif(btrim(coalesce(p_message, '')), '');
  v_page      text := left(nullif(btrim(coalesce(p_page, '')), ''), 300);
  v_empreinte bytea := case when nullif(btrim(coalesce(p_empreinte, '')), '') is not null
                            then sha256(convert_to(p_boutique_id::text || p_empreinte, 'UTF8')) end;
  v_sujets    text[];
  v_produit_slug text;
  v_produit_nom  text;
  v_rang      integer;
  v_numero    text;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    raise exception 'Boutique introuvable' using errcode = 'check_violation', hint = 'boutique';
  end if;
  if not coalesce((private.reglage(p_boutique_id, 'vitrine.formulaire_contact'))::boolean, false) then
    raise exception 'Cette boutique ne prend pas de demande par formulaire : écrivez-lui ou appelez-la'
      using errcode = 'check_violation', hint = 'reglage';
  end if;
  if v_nom is null or char_length(v_nom) < 2 then
    raise exception 'Votre nom, s''il vous plaît' using errcode = 'check_violation', hint = 'nom';
  end if;
  if char_length(v_nom) > 80 then
    raise exception 'Votre nom : 80 caractères au plus' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_tel_brut is not null then
    v_tel := private.telephone_contact(v_tel_brut);
    if v_tel is null then
      raise exception 'Ce numéro est illisible : huit chiffres en Tunisie, ou +33…, +49… depuis l''étranger'
        using errcode = 'check_violation', hint = 'telephone';
    end if;
  end if;
  if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Cette adresse e-mail est illisible : vérifiez-la' using errcode = 'check_violation', hint = 'email';
  end if;
  if v_tel is null and v_email is null then
    raise exception 'Laissez un numéro ou une adresse e-mail : c''est par là qu''on vous répondra'
      using errcode = 'check_violation', hint = 'telephone';
  end if;
  if v_message is null or char_length(v_message) < 10 then
    raise exception 'Dites-nous en un peu plus (dix caractères au moins)' using errcode = 'check_violation', hint = 'message';
  end if;
  if char_length(v_message) > 2000 then
    raise exception 'Message trop long (2 000 caractères au plus)' using errcode = 'check_violation', hint = 'message';
  end if;
  -- L'objet : l'un des choix de la boutique, rien d'autre.
  if v_sujet is not null then
    v_sujets := array(select btrim(l) from regexp_split_to_table(coalesce(private.reglage(p_boutique_id, 'vitrine.contact_sujets') #>> '{}', ''), '\n') l
                       where btrim(l) <> '');
    if not v_sujet = any (v_sujets) then
      raise exception 'Choisissez l''objet de votre demande dans la liste' using errcode = 'check_violation', hint = 'sujet';
    end if;
  end if;
  if v_page is not null and v_page !~ '^/' then
    v_page := null;
  end if;

  -- Concurrence (07/12) : une demande à la fois par boutique, AVANT de compter. Le verrou
  -- n'était pris que pour le rang, après les deux limites : huit demandes simultanées d'un
  -- même visiteur passaient toutes les huit (cinq par heure attendues).
  perform pg_advisory_xact_lock(hashtextextended('demandes_contact:' || p_boutique_id::text, 0));

  -- Ce que le temps efface : les empreintes de plus de deux jours, les
  -- demandes traitées depuis plus d'un an.
  update public.demandes_contact d set empreinte = null
   where d.boutique_id = p_boutique_id and d.empreinte is not null and d.created_at < now() - interval '2 days';
  delete from public.demandes_contact d
   where d.boutique_id = p_boutique_id and d.statut = 'traitee' and d.traitee_at < now() - interval '1 year';

  if v_empreinte is not null and (select count(*) from public.demandes_contact d
       where d.boutique_id = p_boutique_id and d.empreinte = v_empreinte and d.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Plusieurs demandes sont déjà parties d''ici : la boutique vous répond, ou réessayez dans une heure'
      using errcode = 'check_violation', hint = 'essais';
  end if;
  if (select count(*) from public.demandes_contact d
       where d.boutique_id = p_boutique_id and d.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Beaucoup de demandes en ce moment : réessayez dans une heure, ou écrivez-lui sur WhatsApp'
      using errcode = 'check_violation', hint = 'essais';
  end if;

  -- La fiche d'où elle écrit, si elle existe et se montre.
  if p_produit is not null and p_produit ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(p_produit) <= 120 then
    select p.slug, p.nom_fr into v_produit_slug, v_produit_nom from public.produits p
     where p.boutique_id = p_boutique_id and p.slug = p_produit and p.publie;
  end if;

  select coalesce(max(d.rang), 0) + 1 into v_rang from public.demandes_contact d where d.boutique_id = p_boutique_id;
  v_numero := 'DEM-' || lpad(v_rang::text, 5, '0');
  insert into public.demandes_contact (boutique_id, rang, numero, nom, telephone, email, sujet, message,
                                       produit_slug, produit_nom, page, empreinte)
  values (p_boutique_id, v_rang, v_numero, v_nom, v_tel, v_email, v_sujet, v_message,
          v_produit_slug, v_produit_nom, v_page, v_empreinte);

  return jsonb_build_object(
    'numero', v_numero,
    'produit', v_produit_nom,
    'equipe', coalesce((
      select jsonb_agg(distinct u.email)
        from plateforme.membres m join auth.users u on u.id = m.user_id
       where m.boutique_id = p_boutique_id and m.actif and m.role in ('proprietaire', 'admin') and u.email is not null), '[]'::jsonb));
end;
$function$;


-- ---------------------------------------------------------------------
-- 2. La fidélité : un client à la fois
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.fidelite_suivre()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r        record;
  v_paliers integer;
  v_faits   integer;
  v_code    text;
  v_id      uuid;
begin
  if new.statut <> 'livree' or old.statut = 'livree' or new.client_id is null then
    return new;
  end if;
  select * into r from private.fidelite_reglages(new.boutique_id);
  if not r.actif then
    return new;
  end if;
  -- Concurrence (07/12) : deux commandes du même client livrées en même temps calculaient
  -- chacune le cumul sans voir l'autre — le bon n'était jamais donné (deux fois 67 TND pour
  -- un palier de 100), ou la seconde livraison échouait sur le palier déjà pris (« duplicate
  -- key », et tout un lot avec elle). L'une après l'autre : la seconde voit la première.
  perform pg_advisory_xact_lock(hashtextextended('fidelite:' || new.boutique_id::text || ':' || new.client_id::text, 0));
  v_paliers := (private.fidelite_cumul(new.boutique_id, new.client_id) / r.palier)::integer;
  select coalesce(max(b.palier), 0) into v_faits from public.fidelite_bons b
   where b.boutique_id = new.boutique_id and b.client_id = new.client_id;
  -- Un bon au plus par livraison : allumer la fidélité ne déverse pas d'un coup les paliers d'un client
  -- de longue date ; il reçoit le bon du palier atteint, le suivant au palier d'après.
  if v_faits < v_paliers then
    v_faits := v_paliers;
    loop
      v_code := 'MERCI-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
      exit when not exists (select 1 from public.codes_promo p where p.boutique_id = new.boutique_id and p.code = v_code);
    end loop;
    insert into public.codes_promo (boutique_id, code, type, valeur, debut, fin, limite_utilisations, une_fois_par_client, note)
    values (new.boutique_id, v_code, 'pourcentage', r.remise, now(), now() + interval '90 days', 1, true,
            left('Fidélité · ' || coalesce(new.contact_nom, 'client') || ' · palier ' || v_faits, 200))
    returning id into v_id;
    insert into public.fidelite_bons (boutique_id, client_id, palier, code_promo_id) values (new.boutique_id, new.client_id, v_faits, v_id);
  end if;
  return new;
end;
$function$;


-- ---------------------------------------------------------------------
-- 2 bis. La livraison en lot : les commandes d'abord, la fidélité ensuite
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestion_livrer_lot(p_boutique_id uuid, p_numeros text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_numeros  text[];
  v_numero   text;
  v_commande public.commandes;
  v_faites   text[] := '{}';
  v_ignorees text[] := '{}';
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur}');
  v_numeros := private.numeros_du_lot(p_numeros);
  -- Concurrence (07/12) : toutes les commandes du lot verrouillées d'abord, dans l'ordre des
  -- numéros, AVANT la première livraison. Une livraison prend le verrou de fidélité de son
  -- client (ci-dessus) : un lot qui le tenait en attendant une commande qu'un collègue livrait
  -- à l'unité (lui-même en attente de ce verrou) s'interbloquait.
  perform 1 from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = any (v_numeros)
   order by c.numero
   for update;
  foreach v_numero in array v_numeros loop
    select * into v_commande from public.commandes c
     where c.boutique_id = p_boutique_id and c.numero = v_numero
     for update;
    if not found or v_commande.statut <> 'expediee' or v_commande.mode_livraison <> 'domicile' then
      v_ignorees := v_ignorees || v_numero;
      continue;
    end if;
    update public.commandes
       set statut = 'livree',
           statut_paiement = case when v_commande.mode_paiement = 'cod' then 'paye' else v_commande.statut_paiement end
     where boutique_id = p_boutique_id and id = v_commande.id;
    v_faites := v_faites || v_numero;
  end loop;
  return jsonb_build_object('faites', to_jsonb(v_faites), 'ignorees', to_jsonb(v_ignorees));
end;
$function$;


-- ---------------------------------------------------------------------
-- 3. passer_commande : la clé avant le numéro
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.passer_commande(p_boutique_id uuid, p_cle_idempotence text, p_lignes jsonb, p_contact jsonb, p_livraison jsonb, p_total_attendu_millimes bigint, p_note text DEFAULT NULL::text, p_code text DEFAULT NULL::text, p_passage text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid       uuid := auth.uid();
  v_contact   jsonb := case when jsonb_typeof(p_contact) = 'object' then p_contact else '{}'::jsonb end;
  v_adresse   jsonb := case when jsonb_typeof(p_livraison) = 'object' then p_livraison else '{}'::jsonb end;
  v_nom       text;
  v_tel       text;
  v_email     text;
  v_ligne1    text;
  v_ligne2    text;
  v_ville     text;
  v_gouv      text;
  v_cp        text;
  v_mode      text;
  v_note      text := nullif(btrim(p_note), '');
  v_systeme   text := current_setting('skanecom.geste_systeme', true);
  v_existante public.commandes;
  v_client    public.clients;
  v_max       integer;
  v_devis     jsonb;
  v_commande  public.commandes;
  v_jeton     text := private.nouveau_jeton();
  v_code_id   uuid;
  v_passage   private.passages_commande;
  v_plafond   integer;
  v_article   text;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found', hint = 'boutique';
  end if;
  if p_cle_idempotence is null or p_cle_idempotence !~ '^[A-Za-z0-9-]{16,100}$' then
    raise exception 'Clé d''idempotence invalide' using errcode = 'check_violation', hint = 'cle';
  end if;

  -- Audit du 07/12 : par l'API, le passage remis par le serveur de la vitrine
  -- (public.commande_passage, après Turnstile) ; sans lui, rien ne part. Un
  -- passage ne sert qu'une fois, dans les dix minutes, pour sa boutique.
  -- Sauf l'acceptation d'un devis (public.accepter_devis pose skanecom.devis_id
  -- avant d'appeler ici) : réservée au client connecté titulaire du devis,
  -- elle ne passe pas par le tunnel. PostgREST ne laisse poser aucun réglage
  -- de ce nom à un appelant.
  if p_passage is not null
     or (private.appel_api() and nullif(current_setting('skanecom.devis_id', true), '') is null) then
    select * into v_passage from private.passages_commande p
     where p.jeton_hash = sha256(convert_to(coalesce(p_passage, ''), 'UTF8'))
       and p.boutique_id = p_boutique_id and p.servi_le is null and p.cree_le > now() - interval '10 minutes'
     for update;
    if not found then
      raise exception 'La commande n''a pas pu partir : rechargez la page, puis réessayez'
        using errcode = 'insufficient_privilege', hint = 'passage';
    end if;
  end if;

  v_tel := private.telephone_tunisien(v_contact ->> 'telephone');
  if v_tel is null then
    raise exception 'Numéro de téléphone tunisien attendu (8 chiffres)' using errcode = 'check_violation', hint = 'contact';
  end if;

  -- Concurrence (07/12) : une clé à la fois, avant le numéro. Deux envois de la même clé avec
  -- deux numéros (le client corrige son numéro et renvoie) ne prenaient pas le même verrou :
  -- le second tombait sur l'unicité brute (23505, sans indice) au lieu du refus « cle ».
  perform pg_advisory_xact_lock(hashtextextended('cle:' || p_boutique_id::text || ':' || p_cle_idempotence, 0));

  -- Une commande à la fois par boutique et par numéro : deux envois
  -- simultanés de la même commande ne se croisent pas, et la limite des
  -- commandes en attente tient sous la concurrence.
  perform pg_advisory_xact_lock(hashtextextended('commande:' || p_boutique_id::text || ':' || v_tel, 0));

  -- Rejeu (double clic, réseau coupé pendant la réponse) : la même clé rend
  -- la même commande, avec un nouveau jeton de suivi.
  select * into v_existante from public.commandes c
   where c.boutique_id = p_boutique_id and c.cle_idempotence = p_cle_idempotence;
  if found then
    if v_existante.contact_telephone is distinct from v_tel then
      raise exception 'Cette clé appartient à une autre commande' using errcode = 'unique_violation', hint = 'cle';
    end if;
    update public.commandes set jeton_suivi_hash = sha256(convert_to(v_jeton, 'UTF8'))
     where boutique_id = p_boutique_id and id = v_existante.id;
    return jsonb_build_object('numero', v_existante.numero, 'jeton', v_jeton, 'statut', v_existante.statut,
                              'total_millimes', v_existante.total_millimes, 'rejouee', true);
  end if;

  -- Audit du 07/12 : les commandes d'un même visiteur dans l'heure (réglage
  -- commande.max_par_visiteur) ; un rejeu, plus haut, ne compte pas.
  perform private.exige_visiteur(p_boutique_id, 'commande', v_passage.empreinte,
    greatest(0, coalesce((private.reglage(p_boutique_id, 'commande.max_par_visiteur') #>> '{}')::integer, 10)),
    'Plusieurs commandes sont déjà parties d''ici dans l''heure : réessayez plus tard, ou appelez la boutique');

  -- Contact et adresse
  v_nom    := nullif(btrim(v_contact ->> 'nom'), '');
  v_email  := nullif(lower(btrim(v_contact ->> 'email')), '');
  v_ligne1 := nullif(btrim(v_adresse ->> 'ligne1'), '');
  v_ligne2 := nullif(btrim(v_adresse ->> 'ligne2'), '');
  v_ville  := nullif(btrim(v_adresse ->> 'ville'), '');
  v_gouv   := nullif(btrim(v_adresse ->> 'gouvernorat'), '');
  v_cp     := nullif(btrim(v_adresse ->> 'code_postal'), '');

  if v_nom is null or char_length(v_nom) not between 2 and 80 then
    raise exception 'Indiquez le nom du destinataire' using errcode = 'check_violation', hint = 'contact';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Adresse e-mail illisible' using errcode = 'check_violation', hint = 'contact';
  end if;
  -- Livraison à domicile (une adresse), ou retrait en magasin (aucune :
  -- l'acheteur vient au magasin ; le chiffrage vérifie que la boutique le
  -- propose).
  v_mode := coalesce(nullif(btrim(v_adresse ->> 'mode'), ''), 'domicile');
  if v_mode not in ('domicile', 'retrait') then
    raise exception 'Mode de livraison inconnu' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_mode = 'retrait' then
    v_ligne1 := null; v_ligne2 := null; v_ville := null; v_gouv := null; v_cp := null;
  else
    if v_ligne1 is null or char_length(v_ligne1) not between 3 and 200 or char_length(coalesce(v_ligne2, '')) > 200 then
      raise exception 'Indiquez l''adresse de livraison' using errcode = 'check_violation', hint = 'adresse';
    end if;
    if v_ville is null or char_length(v_ville) not between 2 and 80 then
      raise exception 'Indiquez la ville ou la délégation' using errcode = 'check_violation', hint = 'adresse';
    end if;
    if v_gouv is null then
      raise exception 'Choisissez le gouvernorat' using errcode = 'check_violation', hint = 'adresse';
    end if;
    if v_cp is not null and v_cp !~ '^[0-9]{4}$' then
      raise exception 'Le code postal compte 4 chiffres' using errcode = 'check_violation', hint = 'adresse';
    end if;
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'La note compte 500 caractères au plus' using errcode = 'check_violation', hint = 'contact';
  end if;

  -- Paiement : à la livraison, ou en ligne seul quand Konnect est prêt (…_konnect) ;
  -- l'application ouvre ensuite le paiement chez Konnect.
  if not coalesce((private.reglage(p_boutique_id, 'paiement.cod_actif'))::boolean, true)
     and not private.konnect_pret(p_boutique_id) then
    raise exception 'Aucun mode de paiement n''est ouvert dans cette boutique' using errcode = 'check_violation', hint = 'paiement';
  end if;

  -- Compte obligatoire (réglage, oui par défaut) ou commande en invité.
  if v_uid is null and coalesce((private.reglage(p_boutique_id, 'compte.obligatoire'))::boolean, true) then
    raise exception 'Connectez-vous pour commander' using errcode = 'insufficient_privilege', hint = 'compte';
  end if;

  -- L'accord explicite de l'acheteur (migration 15).
  if (v_contact -> 'accepte_conditions') is distinct from 'true'::jsonb then
    raise exception 'Acceptez les conditions de vente et la politique de confidentialité pour commander'
      using errcode = 'check_violation', hint = 'conditions';
  end if;

  perform set_config('skanecom.geste_systeme', 'on', true);

  -- La fiche client de la boutique : celle du compte, ou celle du numéro
  -- pour un invité (la boutique voit l'historique d'un numéro, pas celui
  -- d'une personne qu'elle ne connaît pas).
  if v_uid is not null then
    insert into public.clients as c (boutique_id, user_id, nom, telephone, email)
    values (p_boutique_id, v_uid, v_nom,
            coalesce(private.telephone_tunisien((select u.phone from auth.users u where u.id = v_uid)), v_tel),
            v_email)
    on conflict (boutique_id, user_id) do update
      set nom = coalesce(c.nom, excluded.nom), email = coalesce(c.email, excluded.email)
    returning c.* into v_client;
  else
    select * into v_client from public.clients c
     where c.boutique_id = p_boutique_id and c.user_id is null and c.telephone = v_tel
     order by c.created_at
     limit 1;
    if not found then
      insert into public.clients (boutique_id, nom, telephone, email)
      values (p_boutique_id, v_nom, v_tel, v_email)
      returning * into v_client;
    end if;
  end if;

  if v_client.niveau_risque = 'bloque' or exists (
    select 1 from public.clients c
    where c.boutique_id = p_boutique_id and c.telephone = v_tel and c.niveau_risque = 'bloque'
  ) then
    raise exception 'Ce numéro ne peut pas commander en ligne : contactez la boutique'
      using errcode = 'insufficient_privilege', hint = 'bloque';
  end if;

  v_max := greatest(0, coalesce((private.reglage(p_boutique_id, 'commande.max_en_attente') #>> '{}')::integer, 3));
  if v_max > 0 and (
    select count(*) from public.commandes c
    where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue')
      and (c.contact_telephone = v_tel or c.client_id = v_client.id)
  ) >= v_max then
    raise exception 'Ce numéro a déjà % commandes en attente de confirmation', v_max
      using errcode = 'check_violation', hint = 'en_attente';
  end if;

  -- Les variantes, verrouillées dans un ordre stable (pas d'interblocage
  -- entre deux paniers), puis le chiffrage sur l'état verrouillé.
  perform 1 from public.variantes v
   where v.boutique_id = p_boutique_id
     and v.id in (select d.variante_id from private.lignes_panier(p_lignes) d)
   order by v.id
   for update;

  -- Audit du 07/12 : les plafonds de la boutique, par article et par
  -- commande (réglages commande.max_par_article, commande.max_pieces). Le
  -- minimum de commande d'une déclinaison passe toujours.
  v_plafond := least(999, greatest(0, coalesce((private.reglage(p_boutique_id, 'commande.max_par_article') #>> '{}')::integer, 999)));
  if v_plafond > 0 then
    select coalesce(p.nom_fr, 'cet article') into v_article
      from private.lignes_panier(p_lignes) d
      join public.variantes v on v.boutique_id = p_boutique_id and v.id = d.variante_id
      left join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
     where d.quantite > greatest(v_plafond, v.quantite_min)
     order by d.variante_id
     limit 1;
    if v_article is not null then
      raise exception 'Au plus % pièces de « % » par commande en ligne : pour davantage, appelez la boutique',
        private.nombre_lisible(v_plafond), v_article using errcode = 'check_violation', hint = 'quantite';
    end if;
  end if;
  v_plafond := greatest(0, coalesce((private.reglage(p_boutique_id, 'commande.max_pieces') #>> '{}')::integer, 2000));
  if v_plafond > 0 and (select sum(d.quantite) from private.lignes_panier(p_lignes) d) > v_plafond then
    raise exception 'Au plus % pièces par commande en ligne : pour davantage, appelez la boutique',
      private.nombre_lisible(v_plafond) using errcode = 'check_violation', hint = 'quantite';
  end if;

  -- Le code promo (module promotions), verrouillé le temps de compter ses
  -- utilisations : deux commandes simultanées ne dépassent pas sa limite.
  if private.code_saisi(p_code) is not null then
    select c.id into v_code_id from public.codes_promo c
     where c.boutique_id = p_boutique_id and c.code = private.code_saisi(p_code);
    if v_code_id is not null then
      perform pg_advisory_xact_lock(hashtextextended('code_promo:' || v_code_id::text, 0));
    end if;
  end if;

  v_devis := private.applique_code(p_boutique_id,
               private.chiffre_commande(p_boutique_id, p_lignes, v_gouv, v_mode = 'retrait'),
               p_code, v_client.id, v_tel);

  if not (v_devis ->> 'complet')::boolean then
    raise exception 'Un article n''est plus disponible dans la quantité demandée'
      using errcode = 'check_violation', hint = 'stock', detail = (v_devis -> 'lignes')::text;
  end if;
  -- Un code que l'acheteur a vu appliqué et qui ne l'est plus (sa limite
  -- atteinte entre-temps, déjà servi pour ce numéro) : on le lui dit, plutôt
  -- que « le total a changé ». Vu refusé, il commande sans lui.
  if jsonb_typeof(v_devis -> 'code') = 'object' and not (v_devis #>> '{code,applique}')::boolean
     and p_total_attendu_millimes is distinct from (v_devis ->> 'total_millimes')::bigint then
    raise exception '%', private.message_code(v_devis -> 'code')
      using errcode = 'check_violation', hint = 'code', detail = (v_devis -> 'code')::text;
  end if;
  if p_total_attendu_millimes is distinct from (v_devis ->> 'total_millimes')::bigint then
    raise exception 'Le total a changé : % millimes', v_devis ->> 'total_millimes'
      using errcode = 'check_violation', hint = 'total', detail = v_devis::text;
  end if;

  insert into public.commandes (
    boutique_id, cle_idempotence, origine, client_id, statut, mode_paiement, statut_paiement, mode_livraison,
    contact_nom, contact_telephone, contact_email,
    livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
    sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes, code_promo_id, code_promo,
    transporteur, note_client, jeton_suivi_hash, conditions_acceptees)
  values (
    p_boutique_id, p_cle_idempotence, 'vitrine', v_client.id, 'recue', 'cod', 'en_attente', v_mode,
    v_nom, v_tel, v_email,
    v_ligne1, v_ligne2, v_ville, v_gouv, v_cp, coalesce(v_devis -> 'zone' ->> 'nom_fr', v_devis -> 'zone' ->> 'nom_ar'),
    (v_devis ->> 'sous_total_millimes')::bigint, (v_devis ->> 'frais_livraison_millimes')::bigint,
    (v_devis ->> 'remise_millimes')::bigint, (v_devis ->> 'total_millimes')::bigint,
    case when (v_devis #>> '{code,applique}')::boolean then v_code_id end,
    case when (v_devis #>> '{code,applique}')::boolean then v_devis #>> '{code,code}' end,
    case when v_mode = 'domicile' then nullif(btrim(private.reglage(p_boutique_id, 'livraison.transporteur') #>> '{}'), '') end, v_note,
    sha256(convert_to(v_jeton, 'UTF8')),
    jsonb_build_object('le', now(), 'modele', private.modele_legal(),
                       'retractation_jours', (private.reglage(p_boutique_id, 'legal.retractation_jours') #>> '{}')::integer,
                       'retour_frais', private.reglage(p_boutique_id, 'legal.retour_frais') #>> '{}'))
  returning * into v_commande;

  -- Audit du 07/12 : le passage a servi ; la commande compte pour son visiteur.
  if v_passage.jeton_hash is not null then
    update private.passages_commande set servi_le = now() where jeton_hash = v_passage.jeton_hash;
    if v_passage.empreinte is not null then
      insert into private.visiteurs_gestes (boutique_id, geste, empreinte) values (p_boutique_id, 'commande', v_passage.empreinte);
    end if;
  end if;

  -- Les lignes figent nom, libellé, référence et prix ; le trigger réserve
  -- le stock (déjà verrouillé : il ne peut plus manquer).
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

  -- Le carnet d'adresses du compte : la prochaine commande la propose.
  if v_uid is not null and v_mode = 'domicile' and not exists (
    select 1 from public.adresses a
    where a.boutique_id = p_boutique_id and a.client_id = v_client.id
      and a.ligne1 = v_ligne1 and a.ville = v_ville and a.gouvernorat_code = v_gouv
  ) then
    insert into public.adresses (boutique_id, client_id, nom_destinataire, telephone, ligne1, ligne2, ville,
                                 gouvernorat_code, code_postal, par_defaut)
    values (p_boutique_id, v_client.id, v_nom, v_tel, v_ligne1, v_ligne2, v_ville, v_gouv, v_cp,
            not exists (select 1 from public.adresses a
                        where a.boutique_id = p_boutique_id and a.client_id = v_client.id and a.par_defaut));
  end if;

  -- Confirmation automatique (réglage) : la commande passe seule en confirmée.
  if private.reglage(p_boutique_id, 'commande.mode_confirmation') #>> '{}' = 'automatique' then
    update public.commandes set statut = 'confirmee'
     where boutique_id = p_boutique_id and id = v_commande.id
    returning * into v_commande;
  end if;

  perform set_config('skanecom.geste_systeme', coalesce(v_systeme, ''), true);

  return jsonb_build_object('numero', v_commande.numero, 'jeton', v_jeton, 'statut', v_commande.statut,
                            'total_millimes', v_commande.total_millimes, 'rejouee', false);
end;
$function$;


-- ---------------------------------------------------------------------
-- 4. La lettre : une inscription à la fois par boutique
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lettre_inscrire(p_boutique_id uuid, p_email text, p_consentement text, p_page text, p_empreinte text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text := lower(nullif(btrim(coalesce(p_email, '')), ''));
  v_texte text := nullif(btrim(coalesce(p_consentement, '')), '');
  v_page  text := left(nullif(btrim(coalesce(p_page, '')), ''), 300);
  v_empreinte bytea := private.empreinte_visiteur(p_boutique_id, p_empreinte);
  v_jeton text;
  v_a     record;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    raise exception 'Boutique introuvable' using errcode = 'check_violation', hint = 'boutique';
  end if;
  if not coalesce((private.reglage(p_boutique_id, 'vitrine.lettre'))::boolean, false) then
    raise exception 'Cette boutique n''a pas de lettre d''information' using errcode = 'check_violation', hint = 'reglage';
  end if;
  if v_email is null or char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Cette adresse e-mail est illisible : vérifiez-la' using errcode = 'check_violation', hint = 'email';
  end if;
  if v_texte is null or char_length(v_texte) not between 10 and 600 then
    raise exception 'Cochez la case pour accepter de recevoir la lettre' using errcode = 'check_violation', hint = 'consentement';
  end if;
  if v_page is not null and v_page !~ '^/' then
    v_page := null;
  end if;

  -- Les demandes jamais confirmées s'effacent au bout de sept jours.
  delete from public.lettre_abonnes a
   where a.boutique_id = p_boutique_id and a.statut = 'a_confirmer' and a.demande_le < now() - interval '7 days';

  -- Audit du 07/12 : cinq inscriptions par heure depuis une même connexion
  -- (comme le formulaire de contact) ; au-delà, ce n'est plus quelqu'un qui
  -- s'inscrit, c'est quelqu'un qui en inscrit d'autres.
  perform private.exige_visiteur(p_boutique_id, 'lettre', v_empreinte, 5,
    'Plusieurs inscriptions sont déjà parties d''ici : regardez dans votre boîte, ou réessayez dans une heure');
  if v_empreinte is not null then
    insert into private.visiteurs_gestes (boutique_id, geste, empreinte) values (p_boutique_id, 'lettre', v_empreinte);
  end if;

  -- Concurrence (07/12) : une inscription à la fois par boutique, avant de compter les cent de
  -- l'heure et de chercher l'adresse. Deux envois simultanés de la même adresse ne la
  -- trouvaient ni l'un ni l'autre : le second tombait sur l'unicité brute (23505) et l'e-mail
  -- renvoyé n'était pas compté ; une rafale de visiteurs différents dépassait les cent.
  perform pg_advisory_xact_lock(hashtextextended('lettre:' || p_boutique_id::text, 0));

  if (select count(*) from public.lettre_abonnes a
       where a.boutique_id = p_boutique_id and a.demande_le > now() - interval '1 hour') >= 100 then
    raise exception 'Beaucoup d''inscriptions en ce moment : réessayez dans une heure' using errcode = 'check_violation', hint = 'essais';
  end if;

  select * into v_a from public.lettre_abonnes a
   where a.boutique_id = p_boutique_id and a.email = v_email
   for update;

  if found and v_a.statut = 'inscrit' then
    if v_a.rappel_le > now() - interval '1 day' then
      return jsonb_build_object('etat', 'deja', 'courriel', false);
    end if;
    update public.lettre_abonnes a set rappel_le = now() where a.id = v_a.id;
    return jsonb_build_object('etat', 'deja', 'courriel', true);
  end if;

  v_jeton := private.nouveau_jeton();
  if found then
    -- Une demande en attente : un nouveau lien (l'ancien ne sert plus),
    -- trois par jour au plus.
    if v_a.demande_le > now() - interval '1 day' and v_a.envois >= 3 then
      raise exception 'Trois e-mails de confirmation sont déjà partis aujourd''hui : regardez dans vos courriers indésirables, ou réessayez demain'
        using errcode = 'check_violation', hint = 'essais';
    end if;
    update public.lettre_abonnes a
       set jeton_hash = sha256(convert_to(v_jeton, 'UTF8')), consentement = v_texte, page = v_page,
           envois = case when a.demande_le > now() - interval '1 day' then a.envois + 1 else 1 end,
           demande_le = case when a.demande_le > now() - interval '1 day' then a.demande_le else now() end
     where a.id = v_a.id;
  else
    insert into public.lettre_abonnes (boutique_id, email, jeton_hash, consentement, page)
    values (p_boutique_id, v_email, sha256(convert_to(v_jeton, 'UTF8')), v_texte, v_page);
  end if;
  return jsonb_build_object('etat', 'a_confirmer', 'jeton', v_jeton);
end;
$function$;


-- ---------------------------------------------------------------------
-- 5. Le premier devis d'un compte : sa fiche naît une fois
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.demander_devis(p_boutique_id uuid, p_lignes jsonb, p_message text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  v_tel     text;
  v_client  public.clients;
  v_rang    integer;
  v_numero  text;
  v_id      uuid;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour demander un devis' using errcode = 'insufficient_privilege', hint = 'compte';
  end if;
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active')
     or not private.devis_actif(p_boutique_id) then
    raise exception 'Cette boutique ne fait pas de devis en ligne' using errcode = 'check_violation', hint = 'module';
  end if;
  if char_length(coalesce(v_message, '')) > 1000 then
    raise exception 'Message trop long (1 000 caractères au plus)' using errcode = 'check_violation', hint = 'message';
  end if;
  -- Le panier : lu comme celui d'une commande (lignes, quantités, doublons).
  perform 1 from private.lignes_panier(p_lignes);
  if exists (select 1 from private.lignes_panier(p_lignes) d
              left join public.variantes v on v.boutique_id = p_boutique_id and v.id = d.variante_id and v.actif
              left join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id and p.publie
             where p.id is null) then
    raise exception 'Un article n''est plus en vente : retirez-le du panier' using errcode = 'check_violation', hint = 'panier';
  end if;

  -- Un compte ouvert par e-mail sans fiche : son numéro d'abord
  -- (public.renseigner_telephone).
  v_tel := private.telephone_tunisien((select u.phone from auth.users u where u.id = v_uid));
  select * into v_client from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v_uid;
  if not found then
    if v_tel is null then
      raise exception 'Indiquez votre numéro de téléphone : la boutique vous rappelle sur ce numéro'
        using errcode = 'check_violation', hint = 'telephone';
    end if;
    -- Concurrence (07/12) : deux premières demandes du compte (deux onglets) créaient chacune
    -- sa fiche ; la seconde tombait sur l'unicité brute (23505). La fiche naît une fois.
    insert into public.clients (boutique_id, user_id, telephone) values (p_boutique_id, v_uid, v_tel)
    on conflict (boutique_id, user_id) do nothing;
    select * into v_client from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v_uid;
  end if;
  if v_client.niveau_risque = 'bloque' then
    raise exception 'Ce compte ne peut pas demander de devis en ligne : contactez la boutique'
      using errcode = 'insufficient_privilege', hint = 'bloque';
  end if;

  -- Deux demandes simultanées de la même boutique prennent chacune leur rang.
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for no key update;
  if (select count(*) from public.devis d
       where d.boutique_id = p_boutique_id and d.client_id = v_client.id and d.statut in ('demande', 'envoye')
         and private.statut_devis(d.statut, d.valide_jusqu_au) <> 'expire') >= 3 then
    raise exception 'Trois devis sont déjà en cours : la boutique vous répond' using errcode = 'check_violation', hint = 'trop';
  end if;

  select coalesce(max(d.rang), 0) + 1 into v_rang from public.devis d where d.boutique_id = p_boutique_id;
  v_numero := 'DEV-' || lpad(v_rang::text, 5, '0');
  insert into public.devis (boutique_id, rang, numero, client_id, message)
  values (p_boutique_id, v_rang, v_numero, v_client.id, v_message)
  returning id into v_id;

  insert into public.devis_lignes (boutique_id, devis_id, variante_id, position, quantite,
                                   produit_nom, variante_libelle, sku, prix_catalogue_millimes)
  select p_boutique_id, v_id, v.id, row_number() over (order by coalesce(p.nom_fr, p.nom_ar), v.position, v.sku)::integer,
         d.quantite, coalesce(p.nom_fr, p.nom_ar), private.libelle_variante(p_boutique_id, p.id, v.options), v.sku, v.prix_millimes
    from private.lignes_panier(p_lignes) d
    join public.variantes v on v.boutique_id = p_boutique_id and v.id = d.variante_id
    join public.produits  p on p.boutique_id = v.boutique_id and p.id = v.produit_id;

  return jsonb_build_object('numero', v_numero);
end;
$function$;
