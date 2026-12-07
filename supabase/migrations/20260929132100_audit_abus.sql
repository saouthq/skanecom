-- =====================================================================
-- SkanEcom · audit de sécurité du 07/12 : les abus de la vitrine et du regard
-- =====================================================================
-- 1. PASSER COMMANDE (routes.md, constat 3) — la commande réserve le stock,
--    et rien ne la freinait : ni limite par visiteur, ni anti-robots. Un
--    robot vidait le catalogue en trois commandes par compte.
--      · Un PASSAGE (public.commande_passage, ouverte au seul serveur) : le
--        serveur de la vitrine en demande un après avoir vérifié Turnstile,
--        avec l'empreinte du visiteur (son adresse IP signée par une clé du
--        serveur, comme public.contact_envoyer : jamais l'adresse elle-même).
--        Par l'API, passer_commande exige ce passage : appeler la fonction
--        en direct (clé publique, /rest/v1/rpc/passer_commande) ne contourne
--        plus ni l'anti-robots ni la limite. Un passage sert une fois, dans
--        les dix minutes.
--      · Une limite par visiteur et par boutique : réglage
--        commande.max_par_visiteur, 10 commandes par heure (0 = sans limite).
--        Une box ou un réseau mobile se partagent : la valeur reste large.
--      · Des plafonds de quantité, réglables : commande.max_par_article (999,
--        la limite technique d'une ligne) et commande.max_pieces (2 000 par
--        commande). Une quincaillerie vend 500 vis à l'unité (jeu de démo :
--        800 en stock, par 20 au moins) : les valeurs par défaut ne gênent
--        aucun vrai client ; une boutique de valises les baisse. Le minimum
--        de commande d'une déclinaison passe toujours.
-- 2. LA LETTRE (routes.md, constat 5) — l'inscription servait à bombarder
--    des boîtes : l'empreinte du visiteur, cinq inscriptions par heure et
--    par boutique (comme le formulaire de contact) ; Turnstile côté serveur.
-- 4. LE REGARD DE L'ÉQUIPE (sessions.md, constat 9) — le jeton qui montre la
--    vitrine derrière la page d'attente : réservé au propriétaire et à
--    l'administrateur, et renouvelé quand un membre quitte l'équipe, perd
--    son accès ou n'est plus propriétaire ni administrateur. Ceux remis
--    jusqu'ici (à n'importe quel rôle) sont renouvelés dès maintenant.
-- (Le point 3, les messages des pages de connexion, est dans l'application.)
-- =====================================================================


-- ---------------------------------------------------------------------
-- Les réglages de la boutique
-- ---------------------------------------------------------------------
insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('commande.max_par_visiteur', 'entier', null, '10', 'commande', null, false,
     'Commandes par heure depuis une même connexion',
     'Au-delà, une même connexion (l''adresse internet du visiteur, dont la base ne garde qu''une empreinte) ne commande plus pendant une heure. Une box ou un réseau mobile peuvent être partagés : restez large. 0 = sans limite.', 4),
  ('commande.max_par_article', 'entier', null, '999', 'commande', null, false,
     'Pièces par article dans une commande',
     'Au-delà, la commande en ligne est refusée : le client vous appelle. Le minimum de commande d''un article passe toujours. 0 = la limite technique, 999.', 4),
  ('commande.max_pieces', 'entier', null, '2000', 'commande', null, false,
     'Pièces par commande',
     'Le total des pièces d''une commande en ligne. Au-delà, elle est refusée : le client vous appelle. 0 = sans plafond.', 4);


-- ---------------------------------------------------------------------
-- Ce que la base retient d'un visiteur : une empreinte, un jour au plus
-- ---------------------------------------------------------------------
create table private.visiteurs_gestes (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  geste       text not null check (geste in ('commande', 'lettre')),
  empreinte   bytea not null,
  le          timestamptz not null default now()
);
create index visiteurs_gestes_idx on private.visiteurs_gestes (boutique_id, geste, empreinte, le);
revoke all on private.visiteurs_gestes from public, anon, authenticated;
comment on table private.visiteurs_gestes is
  'Les gestes comptés d''un visiteur (commande passée, inscription à la lettre) : l''empreinte de son adresse IP, signée par le serveur puis hachée avec la boutique. Effacés au bout d''un jour.';

-- L'empreinte reçue du serveur, propre à la boutique (comme public.contact_envoyer).
create function private.empreinte_visiteur(p_boutique_id uuid, p_empreinte text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select case when nullif(btrim(coalesce(p_empreinte, '')), '') is not null
              then sha256(convert_to(p_boutique_id::text || p_empreinte, 'UTF8')) end
$$;
revoke execute on function private.empreinte_visiteur(uuid, text) from public, anon, authenticated;

-- Le visiteur a-t-il encore droit à ce geste dans l'heure ? Sinon : refus (indice « essais »).
-- Deux appels simultanés du même visiteur passent l'un après l'autre.
create function private.exige_visiteur(p_boutique_id uuid, p_geste text, p_empreinte bytea, p_max integer, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.visiteurs_gestes g
   where g.boutique_id = p_boutique_id and g.geste = p_geste and g.le < now() - interval '1 day';
  if p_empreinte is null or coalesce(p_max, 0) <= 0 then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('visiteur:' || p_geste || ':' || encode(p_empreinte, 'hex'), 0));
  if (select count(*) from private.visiteurs_gestes g
       where g.boutique_id = p_boutique_id and g.geste = p_geste and g.empreinte = p_empreinte
         and g.le > now() - interval '1 hour') >= p_max then
    raise exception '%', p_message using errcode = 'check_violation', hint = 'essais';
  end if;
end;
$$;
revoke execute on function private.exige_visiteur(uuid, text, bytea, integer, text) from public, anon, authenticated;

-- Un appel par l'API (PostgREST se connecte en « authenticator » et pose
-- request.headers) — par opposition au serveur de base lui-même (postgres :
-- les tests, les outils).
create function private.appel_api()
returns boolean
language sql
stable
set search_path = ''
as $$
  select session_user::text = 'authenticator' or coalesce(current_setting('request.headers', true), '') <> ''
$$;
revoke execute on function private.appel_api() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 1. Le passage d'une commande
-- ---------------------------------------------------------------------
create table private.passages_commande (
  jeton_hash  bytea primary key,
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  empreinte   bytea,
  cree_le     timestamptz not null default now(),
  servi_le    timestamptz
);
create index passages_commande_boutique_idx on private.passages_commande (boutique_id, cree_le);
revoke all on private.passages_commande from public, anon, authenticated;
comment on table private.passages_commande is
  'Les passages remis par le serveur de la vitrine (public.commande_passage) : l''empreinte du jeton, celle du visiteur. Sans passage, passer_commande refuse un appel venu de l''API. Effacés au bout d''une heure.';

create function public.commande_passage(p_boutique_id uuid, p_empreinte text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_empreinte bytea := private.empreinte_visiteur(p_boutique_id, p_empreinte);
  v_jeton     text := private.nouveau_jeton();
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found', hint = 'boutique';
  end if;
  delete from private.passages_commande p where p.boutique_id = p_boutique_id and p.cree_le < now() - interval '1 hour';
  -- La limite par visiteur se compte dans passer_commande, sous verrou et
  -- après le rejeu : une commande renvoyée (réponse perdue) n'est jamais
  -- refusée parce qu'elle a déjà compté.
  insert into private.passages_commande (jeton_hash, boutique_id, empreinte)
  values (sha256(convert_to(v_jeton, 'UTF8')), p_boutique_id, v_empreinte);
  return v_jeton;
end;
$$;
revoke execute on function public.commande_passage(uuid, text) from public, anon, authenticated;
grant  execute on function public.commande_passage(uuid, text) to service_role;
comment on function public.commande_passage(uuid, text) is
  'Le serveur de la vitrine (après Turnstile) : un passage à usage unique pour passer_commande, valable dix minutes, qui porte l''empreinte du visiteur (passer_commande y compte ses commandes de l''heure, commande.max_par_visiteur).';


-- « 2 000 » : un nombre à la française dans un message (espace fine insécable).
create function private.nombre_lisible(p_n bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(p_n::text, '(\d)(?=(\d{3})+$)', E'\\1\u202F', 'g')
$$;
revoke execute on function private.nombre_lisible(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- passer_commande : le passage, la limite par visiteur, les plafonds
-- (reprise de …_konnect ; ce qui change est signalé « audit du 07/12 »)
-- ---------------------------------------------------------------------
drop function public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text);
create function public.passer_commande(p_boutique_id uuid, p_cle_idempotence text, p_lignes jsonb, p_contact jsonb, p_livraison jsonb, p_total_attendu_millimes bigint, p_note text DEFAULT NULL::text, p_code text DEFAULT NULL::text, p_passage text DEFAULT NULL::text)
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

comment on function public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text) is
  'Crée une commande de la vitrine en paiement à la livraison, livrée à domicile ou à retirer en magasin (livraison.mode), avec le code promo tapé (module promotions). Tout est relu et recalculé en base ; refus avec un indice (HINT) lisible par la vitrine. Exige l''accord de l''acheteur aux conditions (contact.accepte_conditions) et le garde sur la commande. Par l''API, exige le passage remis par le serveur de la vitrine (public.commande_passage) ; limite les commandes d''un même visiteur (commande.max_par_visiteur) et les quantités (commande.max_par_article, commande.max_pieces). Rend le numéro et un jeton de suivi (montré une fois).';
revoke execute on function public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text) from public;
grant  execute on function public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text) to anon, authenticated, service_role;


-- ---------------------------------------------------------------------
-- Les bornes des nouveaux réglages (reprise de …_controles_legaux)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestion_enregistrer_reglages(p_boutique_id uuid, p_valeurs jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cle   text;
  v_val   jsonb;
  v_def   plateforme.reglages_catalogue;
  v_avant jsonb;
  v_av    jsonb := '{}'::jsonb;
  v_ap    jsonb := '{}'::jsonb;
  v_n     integer := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_valeurs is null or jsonb_typeof(p_valeurs) <> 'object' then
    raise exception 'Réglages illisibles' using errcode = 'check_violation', hint = 'valeurs';
  end if;
  -- Deux enregistrements simultanés de la même boutique passent l'un après l'autre.
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for no key update;

  for v_cle, v_val in select * from jsonb_each(p_valeurs) loop
    select * into v_def from plateforme.reglages_catalogue c where c.cle = v_cle;
    if not found or not v_def.modifiable_boutique then
      raise exception 'Réglage non modifiable depuis la boutique : %', v_cle using errcode = 'check_violation', hint = 'cle';
    end if;
    if v_def.module is not null and not exists (
         select 1 from plateforme.modules_actifs ma
          where ma.boutique_id = p_boutique_id and ma.module = v_def.module and ma.actif) then
      raise exception 'Le réglage % dépend d''un module que la boutique n''a pas', v_cle using errcode = 'check_violation', hint = 'module';
    end if;
    -- Bornes de bon sens (le type, lui, est vérifié par private.valide_reglage).
    if v_def.type_valeur = 'entier' and jsonb_typeof(v_val) = 'number' and (
         (v_val #>> '{}')::numeric < 0
         or (v_cle = 'commande.max_en_attente' and (v_val #>> '{}')::numeric > 50)
         or (v_cle = 'commande.max_par_visiteur' and (v_val #>> '{}')::numeric > 1000)
         or (v_cle = 'commande.max_par_article' and (v_val #>> '{}')::numeric > 999)
         or (v_cle = 'commande.max_pieces' and (v_val #>> '{}')::numeric > 49950)
         or (v_cle like '%millimes' and (v_val #>> '{}')::numeric > 100000000)) then
      raise exception 'Valeur hors limites pour %', v_def.libelle_fr using errcode = 'check_violation', hint = 'limite';
    end if;
    if v_cle in ('contact.whatsapp', 'contact.telephone') and jsonb_typeof(v_val) = 'string'
       and v_val #>> '{}' <> '' and v_val #>> '{}' !~ '^[0-9]{8,15}$' then
      raise exception 'Numéro invalide pour % : chiffres seulement, indicatif compris (exemple : 21612345678)', v_def.libelle_fr
        using errcode = 'check_violation', hint = 'numero';
    end if;

    -- L'identité légale part sur les pages publiques : le même contrôle qu'au tunnel (revue de Luna n° 2, P4).
    if v_cle = 'legal.matricule_fiscal' and jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') <> ''
       and (char_length(v_val #>> '{}') > 30
            or regexp_replace(upper(v_val #>> '{}'), '[^A-Z0-9]', '', 'g') !~ '^[0-9]{7,8}[A-Z][A-Z0-9]{0,8}$') then
      raise exception 'Le matricule fiscal : sept chiffres et une lettre, puis le reste (par exemple 1234567A/M/000)'
        using errcode = 'check_violation', hint = 'legal';
    end if;
    if v_cle = 'legal.identifiant_rne' and jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') <> ''
       and regexp_replace(upper(v_val #>> '{}'), '[^A-Z0-9]', '', 'g') !~ '^[0-9]{7,8}[A-Z]$' then
      raise exception 'L''identifiant RNE : sept chiffres et une lettre (par exemple 1234567A), tel qu''il figure sur l''extrait du registre'
        using errcode = 'check_violation', hint = 'legal';
    end if;
    if v_cle = 'legal.email' and jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') <> ''
       and btrim(v_val #>> '{}') !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
      raise exception 'L''adresse électronique légale est illisible (par exemple contact@maboutique.tn)'
        using errcode = 'check_violation', hint = 'legal';
    end if;

    v_avant := coalesce((select r.valeur from public.reglages r where r.boutique_id = p_boutique_id and r.cle = v_cle), v_def.defaut);
    if v_avant = v_val then
      continue;
    end if;
    if v_val = v_def.defaut then
      delete from public.reglages where boutique_id = p_boutique_id and cle = v_cle;
    else
      insert into public.reglages (boutique_id, cle, valeur) values (p_boutique_id, v_cle, v_val)
      on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
    end if;
    v_av := v_av || jsonb_build_object(v_cle, v_avant);
    v_ap := v_ap || jsonb_build_object(v_cle, v_val);
    v_n := v_n + 1;
  end loop;

  -- Au moins une façon de payer : sans elle, plus personne ne peut commander.
  if not coalesce((private.reglage(p_boutique_id, 'paiement.cod_actif'))::boolean, true)
     and not (coalesce((private.reglage(p_boutique_id, 'paiement.konnect_actif'))::boolean, false)
              and exists (select 1 from plateforme.modules_actifs ma
                           where ma.boutique_id = p_boutique_id and ma.module = 'paiement_en_ligne' and ma.actif)) then
    raise exception 'Il faut au moins un moyen de paiement : gardez le paiement à la livraison'
      using errcode = 'check_violation', hint = 'paiement';
  end if;

  if v_n > 0 then
    perform private.console_trace(auth.uid(), p_boutique_id, 'reglages.modifier', null, v_av, v_ap);
  end if;
  return v_n;
end;
$function$;


-- ---------------------------------------------------------------------
-- 2. La lettre : l'empreinte du visiteur (reprise de …_lettre_information)
-- ---------------------------------------------------------------------
drop function public.lettre_inscrire(uuid, text, text, text);
create function public.lettre_inscrire(p_boutique_id uuid, p_email text, p_consentement text, p_page text, p_empreinte text DEFAULT NULL::text)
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

revoke execute on function public.lettre_inscrire(uuid, text, text, text, text) from public, anon, authenticated;
grant  execute on function public.lettre_inscrire(uuid, text, text, text, text) to service_role;
comment on function public.lettre_inscrire(uuid, text, text, text, text) is
  'Le serveur de la vitrine (après Turnstile) : inscrit une adresse à la lettre, à confirmer par le lien envoyé (le jeton est rendu au serveur, jamais au navigateur). Cinq inscriptions par heure et par empreinte de visiteur, cent par heure et par boutique, trois e-mails par jour et par adresse.';


-- ---------------------------------------------------------------------
-- 4. Le regard de l'équipe (reprise de …_regard_equipe)
-- ---------------------------------------------------------------------
create or replace function public.gestion_jeton_regard(p_boutique_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jeton uuid;
begin
  -- Audit du 07/12 : le propriétaire et l'administrateur seulement (ceux qui ouvrent l'Apparence).
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  insert into private.jetons_regard as r (boutique_id) values (p_boutique_id)
    on conflict (boutique_id) do update set jeton = gen_random_uuid(), cree_le = now()
      where r.cree_le < now() - interval '30 days'
  returning r.jeton into v_jeton;
  if v_jeton is null then
    select r.jeton into v_jeton from private.jetons_regard r where r.boutique_id = p_boutique_id;
  end if;
  return v_jeton;
end;
$$;
revoke execute on function public.gestion_jeton_regard(uuid) from public, anon;
grant  execute on function public.gestion_jeton_regard(uuid) to authenticated;

-- Un membre qui part, perd son accès ou n'est plus propriétaire ni
-- administrateur : le jeton tombe ; le prochain demandé est neuf.
create function private.regard_renouvele()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.jetons_regard r where r.boutique_id = old.boutique_id;
  return null;
end;
$$;
revoke execute on function private.regard_renouvele() from public, anon, authenticated;

create trigger membres_regard_depart
  after delete on plateforme.membres
  for each row execute function private.regard_renouvele();
create trigger membres_regard_acces
  after update of actif, role on plateforme.membres
  for each row
  when ((old.actif and not new.actif)
        or (old.role in ('proprietaire', 'admin') and new.role not in ('proprietaire', 'admin')))
  execute function private.regard_renouvele();

-- Remis jusqu'ici à n'importe quel rôle : tous renouvelés.
delete from private.jetons_regard;
