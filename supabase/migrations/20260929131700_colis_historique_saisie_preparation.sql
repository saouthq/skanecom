-- =====================================================================
-- SkanEcom · Le colis à l'historique, la saisie pendant la préparation
-- (parcours complémentaires du 05/12)
--  1. Le colis créé chez le transporteur (public.gestion_noter_colis) ne
--     laissait aucune trace dans l'historique de la commande : seuls le
--     suivi et la référence étaient notés. Il s'y écrit maintenant, comme
--     une modification ou un changement d'adresse (X → X), avec son auteur :
--     « Colis créé chez <transporteur> : suivi <numéro> ».
--  2. « Défaire » ne voyait pas ce colis : une commande confirmée dont le
--     colis existe déjà chez le transporteur se laissait remettre « à
--     confirmer ». Le colis est maintenant un engagement pris après la
--     confirmation (private.geste_a_defaire).
--  3. « Saisir une commande » exigeait une boutique ouverte et répondait
--     « Boutique introuvable » à une boutique en préparation. Pendant la
--     préparation, seule la vitrine attend son ouverture : le commerçant
--     vend déjà au téléphone, sur Instagram ou au magasin. La saisie y est
--     acceptée. Une boutique suspendue ou fermée la refuse, en le disant
--     (les commandes en cours y restent à traiter).
-- =====================================================================

create or replace function public.gestion_noter_colis(p_boutique_id uuid, p_numero text, p_transporteur text, p_reference text, p_suivi text, p_etiquette text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  update public.commandes c
     set colis_reference = left(p_reference, 80),
         colis_etiquette = case when p_etiquette ~ '^https?://' then p_etiquette end,
         transporteur = coalesce(nullif(btrim(p_transporteur), ''), c.transporteur),
         numero_suivi = coalesce(nullif(btrim(p_suivi), ''), c.numero_suivi)
   where c.boutique_id = p_boutique_id and c.numero = p_numero and c.statut = 'confirmee'
  returning c.* into v_c;
  if not found then
    raise exception 'Cette commande n''est plus à préparer' using errcode = 'check_violation', hint = 'etat';
  end if;
  -- L'historique le garde : si la commande est annulée ensuite, le colis chez le transporteur se lit encore.
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
          left('Colis créé chez ' || coalesce(v_c.transporteur, 'le transporteur')
               || coalesce(' : suivi ' || nullif(btrim(v_c.numero_suivi), ''), ' : référence ' || nullif(btrim(v_c.colis_reference), ''), ''), 500),
          private.auteur());
end;
$$;

revoke execute on function public.gestion_noter_colis(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.gestion_noter_colis(uuid, text, text, text, text, text) to authenticated;

create or replace function private.geste_a_defaire(p_boutique_id uuid, p_commande public.commandes)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e        public.commande_evenements;
  v_raison text;
begin
  select * into e from public.commande_evenements ev
   where ev.boutique_id = p_boutique_id and ev.commande_id = p_commande.id
     -- (une modification, une note, un retour annulé : X → X, pas un geste à défaire ni qui le cache)
     and ev.statut_avant is distinct from ev.statut_apres
   -- À la même heure (deux gestes d'une même transaction), celui qui a mené au statut actuel.
   order by ev.created_at desc, (ev.statut_apres = p_commande.statut) desc, ev.id desc limit 1;
  if e.id is null or e.statut_avant is null or e.statut_apres is distinct from p_commande.statut
     or not ((e.statut_avant::text, e.statut_apres::text) in
             (('recue', 'confirmee'), ('a_arbitrer', 'confirmee'), ('confirmee', 'expediee'), ('expediee', 'livree'), ('expediee', 'refusee'))) then
    return jsonb_build_object('possible', false);
  end if;

  if e.created_at < now() - interval '24 hours' then
    v_raison := 'Plus de 24 heures sont passées depuis ce geste.';
  elsif exists (select 1 from public.versement_commandes vc
                  join public.versements v on v.boutique_id = vc.boutique_id and v.id = vc.versement_id
                 where vc.boutique_id = p_boutique_id and vc.commande_id = p_commande.id and v.annule_le is null) then
    v_raison := 'Elle est rapprochée d''un versement du livreur : annulez d''abord ce versement.';
  elsif exists (select 1 from public.commande_retours r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id)
     or exists (select 1 from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id) then
    v_raison := 'Un retour du client est enregistré sur cette commande.';
  elsif exists (select 1 from public.skanfact_envois s
                 where s.boutique_id = p_boutique_id and s.commande_id = p_commande.id and s.etat = 'fait' and s.cree_le >= e.created_at) then
    v_raison := 'SkanFact a déjà reçu ce que ce geste a envoyé (facture, paiement ou avoir).';
  elsif p_commande.colis_perdu_le is not null and p_commande.colis_perdu_le >= e.created_at then
    v_raison := 'Le colis a été déclaré perdu depuis.';
  -- Confirmée, puis son colis créé chez le transporteur (gestion_noter_colis) : il ne se crée qu'à cette étape.
  elsif e.statut_apres = 'confirmee' and p_commande.colis_reference is not null then
    v_raison := 'Son colis est déjà créé chez le transporteur.';
  elsif e.statut_apres = 'livree' and exists (
          select 1 from public.fidelite_bons b
            join public.commandes k on k.boutique_id = b.boutique_id and k.code_promo_id = b.code_promo_id
           where b.boutique_id = p_boutique_id and b.client_id = p_commande.client_id and b.cree_le >= e.created_at) then
    v_raison := 'Le bon de fidélité gagné par cette livraison a déjà servi.';
  elsif e.statut_apres = 'refusee' and exists (
          select 1 from (select m.variante_id, sum(m.delta) as q from public.stock_mouvements m
                          where m.boutique_id = p_boutique_id and m.commande_id = p_commande.id
                            and m.motif = 'retour_refus' and m.created_at >= e.created_at group by m.variante_id) r
            join public.variantes v on v.boutique_id = p_boutique_id and v.id = r.variante_id
           where v.stock < r.q) then
    v_raison := 'Des pièces revenues avec ce refus sont déjà revendues.';
  end if;

  return jsonb_build_object('possible', v_raison is null, 'raison', v_raison,
    'de', e.statut_apres, 'vers', e.statut_avant, 'le', e.created_at,
    'jusqu_a', e.created_at + interval '24 hours', 'auteur', e.auteur_id);
end;
$$;

revoke execute on function private.geste_a_defaire(uuid, public.commandes) from public, anon, authenticated;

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

  -- Le client du numéro (son compte d'abord), sinon une fiche neuve.
  perform pg_advisory_xact_lock(hashtextextended('commande:' || p_boutique_id::text || ':' || v_tel, 0));
  select * into v_client from public.clients c
   where c.boutique_id = p_boutique_id and c.telephone = v_tel
   order by (c.user_id is not null) desc, c.created_at
   limit 1;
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

revoke execute on function public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint) from public, anon;
grant  execute on function public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint) to authenticated;
