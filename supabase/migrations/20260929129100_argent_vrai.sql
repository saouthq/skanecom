-- =====================================================================
-- SkanEcom · la vérité de l'argent (revue de Luna n° 2, P1 et P2, 03/12)
-- =====================================================================
-- P1 — Un retour client ne touchait pas l'argent : « Le client rapporte une
-- pièce » remettait la pièce en stock, mais le tableau de bord, les marges
-- et la fiche du client gardaient la vente entière. Le commerçant croyait
-- avoir gagné ce qu'il venait de rendre.
--   · Le retour dit maintenant ce qui a été rendu au client : un montant et
--     son mode (espèces, virement, avoir ; ou rien : échange, rien rendu).
--     Il s'inscrit à part (commande_remboursements, l'historique) et sur la
--     commande (commandes.rembourse_millimes, le total déjà rendu).
--   · Partout où le livré se compte (tableau de bord, période précise,
--     objectif du mois, Aujourd'hui, fiche et liste des clients, fidélité,
--     console), il se compte NET de ce qui a été rendu. Les marges sortent
--     le remboursé des ventes, et le coût des pièces revenues en stock.
--
-- P2 — « Encaissé » voulait dire deux choses : livré (le livreur a l'argent)
-- et reçu (il l'a reversé). Le tableau de bord et une période précise
-- rendent maintenant la ventilation du livré (private.argent_livre) :
--   livré = reçu + chez les livreurs + retenu par les livreurs
-- (le remboursé déjà déduit du livré et du reçu). Le retenu d'une commande :
-- sa part de l'écart du versement qui l'a couverte, au prorata.
-- =====================================================================

alter table public.commandes
  add column rembourse_millimes bigint not null default 0
  constraint commandes_rembourse_positif check (rembourse_millimes >= 0);
comment on column public.commandes.rembourse_millimes is
  'Ce qui a été rendu au client après la livraison (retours) — déduit du livré partout.';

create table public.commande_remboursements (
  id                uuid primary key default gen_random_uuid(),
  boutique_id       uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id       uuid not null,
  montant_millimes  bigint not null check (montant_millimes >= 0 and montant_millimes <= 100000000000),
  mode              text not null check (mode in ('especes', 'virement', 'avoir', 'echange', 'aucun')),
  -- Rien d'argent sans mode qui en rend ; rien de rendu pour un échange.
  constraint remboursement_coherent check ((mode in ('especes', 'virement', 'avoir')) = (montant_millimes > 0)),
  auteur_id         uuid,
  created_at        timestamptz not null default now(),
  foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade,
  unique (boutique_id, id)
);
create index commande_remboursements_commande on public.commande_remboursements (boutique_id, commande_id);
create trigger commande_remboursements_boutique_immuable before update of boutique_id on public.commande_remboursements
  for each row execute function private.boutique_immuable();
-- Comme les retours : l'équipe lit ceux de sa boutique ; seule la fonction du retour écrit.
alter table public.commande_remboursements enable row level security;
create policy "commande_remboursements: l'équipe lit ceux de sa boutique"
  on public.commande_remboursements for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.commande_remboursements from anon, authenticated;

-- ---------------------------------------------------------------------
-- Le livré d'une période, ventilé (P2)
-- ---------------------------------------------------------------------
create function private.argent_livre(p_boutique_id uuid, p_depuis timestamptz, p_jusqua timestamptz)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with livrees as (
    select c.id, c.total_millimes, c.rembourse_millimes,
           -- Un colis payé à la remise, au livreur : l'argent passe par lui (comme Encaissements).
           (c.mode_paiement = 'cod' and c.mode_livraison = 'domicile') as par_livreur,
           v.versee, v.retenu
      from public.commandes c
      left join lateral (
        select true as versee,
               vc.montant_millimes - round(vc.montant_millimes * vs.recu_millimes::numeric / nullif(vs.attendu_millimes, 0))::bigint as retenu
          from public.versement_commandes vc
          join public.versements vs on vs.boutique_id = vc.boutique_id and vs.id = vc.versement_id and vs.annule_le is null
         where vc.boutique_id = c.boutique_id and vc.commande_id = c.id
         limit 1) v on true
     where c.boutique_id = p_boutique_id and c.statut = 'livree'
       and c.created_at >= p_depuis and (p_jusqua is null or c.created_at < p_jusqua)
  ), t as (
    select coalesce(sum(l.total_millimes - l.rembourse_millimes), 0) as livre,
           coalesce(sum(l.total_millimes) filter (where l.par_livreur and l.versee is null), 0) as chez_livreurs,
           coalesce(sum(coalesce(l.retenu, 0)) filter (where l.par_livreur and l.versee), 0) as retenu,
           coalesce(sum(l.rembourse_millimes), 0) as rembourse
      from livrees l
  )
  select jsonb_build_object(
           'livre_millimes', t.livre,
           'recu_millimes', t.livre - t.chez_livreurs - t.retenu,
           'chez_livreurs_millimes', t.chez_livreurs,
           'retenu_millimes', t.retenu,
           'rembourse_millimes', t.rembourse)
    from t;
$$;
revoke all on function private.argent_livre(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Le retour d'un client : ce qui lui est rendu (P1)
-- ---------------------------------------------------------------------
drop function public.gestion_retour_client(uuid, text, jsonb, text, text);

create function public.gestion_retour_client(
  p_boutique_id uuid, p_numero text, p_lignes jsonb, p_raison text, p_note text default null,
  p_rembourse_millimes bigint default 0, p_mode text default 'aucun'
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_c        public.commandes;
  e          jsonb;
  v_l        public.commande_lignes;
  v_q        integer;
  v_deja     integer;
  v_remettre boolean;
  v_stock    integer;
  v_pieces   integer := 0;
  v_remises  integer := 0;
  v_rendu    bigint := coalesce(p_rembourse_millimes, 0);
  v_mode     text := coalesce(nullif(btrim(p_mode), ''), case when coalesce(p_rembourse_millimes, 0) > 0 then null else 'aucun' end);
  v_note     text := nullif(btrim(coalesce(p_note, '')), '');
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur}', 'livree');
  if p_raison is null or p_raison not in ('taille', 'defaut', 'erreur', 'avis', 'autre') then
    raise exception 'Dites pourquoi la pièce revient' using errcode = 'check_violation', hint = 'raison';
  end if;
  if length(coalesce(v_note, '')) > 300 then
    raise exception 'Note trop longue' using errcode = 'check_violation', hint = 'note';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Aucune pièce choisie' using errcode = 'check_violation', hint = 'lignes';
  end if;
  -- Ce qui est rendu : un montant pour les espèces, le virement, l'avoir ; rien pour un échange.
  if v_mode is null or v_mode not in ('especes', 'virement', 'avoir', 'echange', 'aucun') then
    raise exception 'Dites comment le client est remboursé' using errcode = 'check_violation', hint = 'mode';
  end if;
  if v_rendu < 0 then
    raise exception 'Le montant rendu est invalide' using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_mode in ('especes', 'virement', 'avoir') and v_rendu = 0 then
    raise exception 'Indiquez le montant rendu au client' using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_mode in ('echange', 'aucun') then v_rendu := 0; end if;
  if v_rendu > v_c.total_millimes - v_c.rembourse_millimes then
    raise exception 'On ne rend pas plus que la commande : % TND au plus',
      to_char((v_c.total_millimes - v_c.rembourse_millimes) / 1000.0, 'FM999999990.000')
      using errcode = 'check_violation', hint = 'montant';
  end if;

  for e in select x from jsonb_array_elements(p_lignes) x loop
    v_q := (e ->> 'quantite')::integer;
    if v_q is null or v_q <= 0 then continue; end if;
    select * into v_l from public.commande_lignes l
     where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.id = (e ->> 'ligne_id')::uuid for update;
    if not found then
      raise exception 'Cette ligne n''est pas dans la commande' using errcode = 'no_data_found', hint = 'ligne';
    end if;
    select coalesce(sum(rt.quantite), 0) into v_deja from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.ligne_id = v_l.id;
    if v_q > v_l.quantite - v_deja then
      raise exception '« % » : % pièce(s) au plus peu(ven)t encore revenir', v_l.produit_nom, v_l.quantite - v_deja
        using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_remettre := coalesce((e ->> 'remettre')::boolean, false) and v_l.variante_id is not null;

    insert into public.commande_retours (boutique_id, commande_id, ligne_id, variante_id, quantite, remis_en_stock, raison, note, auteur_id)
    values (p_boutique_id, v_c.id, v_l.id, v_l.variante_id, v_q, v_remettre, p_raison, v_note, private.auteur());
    v_pieces := v_pieces + v_q;

    if v_remettre then
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock + v_q
       where boutique_id = p_boutique_id and id = v_l.variante_id
      returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, v_l.variante_id, v_q, v_stock, 'retour_client', v_c.id,
              'Commande ' || v_c.numero || ' — retour du client' || coalesce(' : ' || v_note, ''), private.auteur());
      perform private.servir_precommandes(p_boutique_id, v_l.variante_id);
      v_remises := v_remises + v_q;
    end if;
  end loop;

  if v_pieces = 0 then
    raise exception 'Aucune pièce choisie' using errcode = 'check_violation', hint = 'lignes';
  end if;

  -- Ce qui est rendu : à l'historique, et déduit du livré de la commande.
  insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, auteur_id)
  values (p_boutique_id, v_c.id, v_rendu, v_mode, private.auteur());
  if v_rendu > 0 then
    update public.commandes set rembourse_millimes = rembourse_millimes + v_rendu
     where boutique_id = p_boutique_id and id = v_c.id;
  end if;

  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_client', v_c.numero, null,
    jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'raison', p_raison, 'rembourse_millimes', v_rendu, 'mode', v_mode));
  return jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'rembourse_millimes', v_rendu, 'mode', v_mode);
end;
$function$;

revoke execute on function public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text) from public, anon;
grant  execute on function public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- La fiche de la commande : la valeur des pièces, ce qui a déjà été rendu
-- ---------------------------------------------------------------------
create or replace function public.gestion_retours_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id);
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero;
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found', hint = 'commande';
  end if;
  return jsonb_build_object(
    'possible', v_c.statut = 'livree',
    'total_millimes', v_c.total_millimes,
    'rembourse_millimes', v_c.rembourse_millimes,
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ligne_id', l.id, 'nom', l.produit_nom, 'libelle', l.variante_libelle, 'sku', l.sku, 'quantite', l.quantite,
               -- Le prix payé d'une pièce (remises de la ligne comprises) : ce que le formulaire propose de rendre.
               'prix_unitaire_millimes', case when l.quantite > 0 then round(l.total_ligne_millimes::numeric / l.quantite)::bigint else 0 end,
               'retournees', coalesce((select sum(rt.quantite) from public.commande_retours rt where rt.boutique_id = l.boutique_id and rt.ligne_id = l.id), 0)::int,
               -- Une fiche supprimée depuis : la pièce peut revenir, pas être remise en vente.
               'en_catalogue', l.variante_id is not null)
             order by l.created_at, l.id)
        from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id), '[]'::jsonb),
    'retours', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom', l.produit_nom, 'libelle', l.variante_libelle, 'quantite', rt.quantite, 'remis_en_stock', rt.remis_en_stock,
               'raison', rt.raison, 'note', rt.note, 'le', rt.created_at,
               'auteur', (select coalesce(u.raw_user_meta_data ->> 'nom', u.email) from auth.users u where u.id = rt.auteur_id))
             order by rt.created_at)
        from public.commande_retours rt join public.commande_lignes l on l.id = rt.ligne_id
       where rt.boutique_id = p_boutique_id and rt.commande_id = v_c.id), '[]'::jsonb),
    'remboursements', coalesce((
      select jsonb_agg(jsonb_build_object('montant_millimes', r.montant_millimes, 'mode', r.mode, 'le', r.created_at,
               'auteur', (select coalesce(u.raw_user_meta_data ->> 'nom', u.email) from auth.users u where u.id = r.auteur_id))
             order by r.created_at)
        from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = v_c.id), '[]'::jsonb));
end;
$function$;

-- ---------------------------------------------------------------------
-- Le livré, net de ce qui a été rendu, partout où il se compte
-- ---------------------------------------------------------------------
-- Le livré du mois (objectif) : net des remboursements.
CREATE OR REPLACE FUNCTION private.livre_du_mois(p_boutique_id uuid, p_mois date)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0)::bigint
    from public.commandes c
   where c.boutique_id = p_boutique_id and c.statut = 'livree'
     and c.livree_at >= (p_mois::timestamp at time zone 'Africa/Tunis')
     and c.livree_at <  (((p_mois + interval '1 month')::date)::timestamp at time zone 'Africa/Tunis')
$function$;

-- Le cumul de fidélité d'un client : ce qu'il a vraiment gardé.
CREATE OR REPLACE FUNCTION private.fidelite_cumul(p_boutique_id uuid, p_client_id uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0)::bigint from public.commandes c
   where c.boutique_id = p_boutique_id and c.client_id = p_client_id and c.statut = 'livree';
$function$;

-- Aujourd'hui : le livré du jour, net des remboursements.
CREATE OR REPLACE FUNCTION public.gestion_aujourdhui(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_jour      date := (now() at time zone 'Africa/Tunis')::date;
  v_debut     timestamptz := (v_jour::timestamp) at time zone 'Africa/Tunis';
  v_direction boolean;
begin
  perform private.catalogue_exige(p_boutique_id);
  v_direction := private.est_membre(p_boutique_id, '{proprietaire,admin,lecture}');

  return jsonb_build_object(
    'jour', v_jour,
    'direction', v_direction,

    -- Ce qui attend un geste : le compte, et depuis quand.
    'commandes', (
      select jsonb_build_object(
        'a_confirmer',  count(*) filter (where c.statut in ('a_arbitrer', 'recue')),
        -- Le dernier appel n'a pas abouti : injoignable, ou « rappeler ».
        'a_rappeler',   count(*) filter (where c.statut = 'recue' and (
                          select k.resultat from public.confirmations k
                           where k.boutique_id = c.boutique_id and k.commande_id = c.id
                           order by k.created_at desc limit 1) in ('injoignable', 'rappeler')),
        'attente_depuis', min(c.created_at) filter (where c.statut in ('a_arbitrer', 'recue')),
        'a_preparer',   count(*) filter (where c.statut = 'confirmee' and not c.en_attente_arrivage),
        'precommandes', count(*) filter (where c.en_attente_arrivage),
        'en_livraison', count(*) filter (where c.statut = 'expediee' and c.mode_livraison = 'domicile'),
        -- En route depuis plus de cinq jours : à suivre avec le transporteur.
        'en_retard',    count(*) filter (where c.statut = 'expediee' and c.mode_livraison = 'domicile'
                                           and c.expediee_at < now() - interval '5 days'),
        'retraits_prets', count(*) filter (where c.statut = 'expediee' and c.mode_livraison = 'retrait'))
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')),

    -- La journée (depuis minuit, heure de Tunis).
    'journee', (
      select jsonb_build_object(
        'recues',   count(*) filter (where c.created_at >= v_debut and c.statut <> 'a_arbitrer'),
        'livrees',  count(*) filter (where c.statut = 'livree' and c.livree_at >= v_debut),
        'refusees', count(*) filter (where c.statut = 'refusee' and c.cloturee_at >= v_debut),
        'recues_millimes',  case when v_direction then coalesce(sum(c.total_millimes)
                              filter (where c.created_at >= v_debut and c.statut not in ('a_arbitrer', 'annulee')), 0) end,
        'livrees_millimes', case when v_direction then coalesce(sum(c.total_millimes - c.rembourse_millimes)
                              filter (where c.statut = 'livree' and c.livree_at >= v_debut), 0) end)
        from public.commandes c
       where c.boutique_id = p_boutique_id
         and (c.created_at >= v_debut or c.livree_at >= v_debut or c.cloturee_at >= v_debut)),

    -- Ce que les modules actifs demandent (null : module absent).
    'modules', jsonb_build_object(
      'sav',         case when private.sav_actif(p_boutique_id) then
                       (select count(*) from public.sav_demandes s where s.boutique_id = p_boutique_id and s.statut = 'nouvelle') end,
      'devis',       case when private.devis_actif(p_boutique_id) then
                       (select count(*) from public.devis d where d.boutique_id = p_boutique_id and d.statut = 'demande') end,
      'avis',        case when private.avis_actif(p_boutique_id) then
                       (select count(*) from public.avis a where a.boutique_id = p_boutique_id and a.statut = 'en_attente') end,
      'comptes_pro', case when private.comptes_pro_actif(p_boutique_id) then
                       (select count(*) from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.statut = 'demande') end),

    -- Les pièces en vente épuisées ou sous leur seuil d'alerte ; les six
    -- plus urgentes (épuisées d'abord, puis le moins de stock).
    'stock', (
      with pieces as (
        select v.id, v.sku, v.stock, v.seuil_alerte_stock, p.id as produit_id, coalesce(p.nom_fr, p.nom_ar) as produit,
               private.libelle_variante(p_boutique_id, p.id, v.options) as declinaison
          from public.variantes v
          join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id and p.publie
         where v.boutique_id = p_boutique_id and v.actif and v.stock <= v.seuil_alerte_stock)
      select jsonb_build_object(
        'ruptures', (select count(*) from pieces where stock <= 0),
        'bas',      (select count(*) from pieces where stock > 0),
        'pieces',   coalesce((select jsonb_agg(jsonb_build_object(
                                 'produit_id', x.produit_id, 'produit', x.produit, 'declinaison', x.declinaison,
                                 'sku', x.sku, 'stock', x.stock, 'seuil', x.seuil_alerte_stock) order by x.stock, x.produit, x.sku)
                                from (select * from pieces order by stock, produit, sku limit 6) x), '[]'::jsonb)))
  );
end;
$function$;

-- La liste des clients : ce que chacun a laissé, remboursements déduits.
CREATE OR REPLACE FUNCTION public.gestion_liste_clients(p_boutique_id uuid, p_filtre text DEFAULT 'tous'::text, p_recherche text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q      text := nullif(btrim(coalesce(p_recherche, '')), '');
  v_chiffres text := nullif(regexp_replace(coalesce(p_recherche, ''), '\D', '', 'g'), '');
  v_res    jsonb;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_filtre is null or p_filtre not in ('tous', 'fideles', 'refus', 'surveilles', 'bloques') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;

  with base as (
    select cl.*,
           (select count(*) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id and c.statut = 'livree') as livrees,
           (select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0) from public.commandes c
             where c.boutique_id = cl.boutique_id and c.client_id = cl.id and c.statut = 'livree') as encaisse,
           (select max(c.created_at) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id) as derniere
      from public.clients cl
     where cl.boutique_id = p_boutique_id
       and (v_q is null
            or public.sans_accents(cl.nom) ilike '%' || public.sans_accents(v_q) || '%'
            or cl.email ilike '%' || v_q || '%'
            or (v_chiffres is not null and length(v_chiffres) >= 3
                and regexp_replace(cl.telephone, '\D', '', 'g') like '%' || v_chiffres || '%'))
  ),
  filtre as (
    select * from base b
     where case p_filtre
             when 'fideles'    then b.livrees >= 2
             when 'refus'      then b.nb_refus > 0
             when 'surveilles' then b.niveau_risque = 'surveille'
             when 'bloques'    then b.niveau_risque = 'bloque'
             else true end
  )
  select jsonb_build_object(
    'filtre', p_filtre,
    'total', (select count(*) from filtre),
    'compteurs', (select jsonb_build_object(
        'tous', count(*),
        'fideles', count(*) filter (where b.livrees >= 2),
        'refus', count(*) filter (where b.nb_refus > 0),
        'surveilles', count(*) filter (where b.niveau_risque = 'surveille'),
        'bloques', count(*) filter (where b.niveau_risque = 'bloque'))
      from base b),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'nom', f.nom, 'telephone', f.telephone, 'email', f.email, 'compte', f.user_id is not null,
               'nb_commandes', f.nb_commandes, 'nb_refus', f.nb_refus, 'livrees', f.livrees, 'encaisse', f.encaisse,
               'niveau_risque', f.niveau_risque, 'derniere_commande', f.derniere, 'depuis', f.created_at)
             order by f.derniere desc nulls last, f.created_at desc)
        from (select * from filtre order by derniere desc nulls last, created_at desc
              limit greatest(1, least(coalesce(p_limite, 50), 200)) offset greatest(0, coalesce(p_decalage, 0))) f), '[]'::jsonb)
  ) into v_res;
  return v_res;
end;
$function$;

-- La fiche d'un client : son encaissé, net, et ce qui lui a été rendu.
CREATE OR REPLACE FUNCTION public.gestion_client(p_boutique_id uuid, p_cle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cl public.clients;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_cle ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v_cl from public.clients c where c.boutique_id = p_boutique_id and c.id = p_cle::uuid;
  elsif regexp_replace(coalesce(p_cle, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$' then
    select * into v_cl from public.clients c
     where c.boutique_id = p_boutique_id
       and right(regexp_replace(c.telephone, '\D', '', 'g'), 8) = right(regexp_replace(p_cle, '\D', '', 'g'), 8)
     order by c.user_id is not null desc, c.nb_commandes desc, c.created_at
     limit 1;
  end if;
  if v_cl.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_cl.id, 'nom', v_cl.nom, 'telephone', v_cl.telephone, 'email', v_cl.email, 'compte', v_cl.user_id is not null,
    'nb_commandes', v_cl.nb_commandes, 'nb_refus', v_cl.nb_refus, 'niveau_risque', v_cl.niveau_risque,
    'note_interne', v_cl.note_interne, 'depuis', v_cl.created_at, 'version', v_cl.updated_at,
    'chiffres', (select jsonb_build_object(
        'livrees', count(*) filter (where c.statut = 'livree'),
        'refusees', count(*) filter (where c.statut = 'refusee'),
        'annulees', count(*) filter (where c.statut = 'annulee'),
        'en_cours', count(*) filter (where c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')),
        'encaisse', coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where c.statut = 'livree'), 0),
        'rembourse', coalesce(sum(c.rembourse_millimes) filter (where c.statut = 'livree'), 0))
      from public.commandes c where c.boutique_id = p_boutique_id and c.client_id = v_cl.id),
    'commandes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'numero', c.numero, 'statut', c.statut, 'cree_le', c.created_at, 'total_millimes', c.total_millimes,
               'refus_origine', c.refus_origine, 'ville', c.livraison_ville,
               'articles', (select coalesce(sum(l.quantite), 0) from public.commande_lignes l
                             where l.boutique_id = c.boutique_id and l.commande_id = c.id))
             order by c.created_at desc)
        from (select * from public.commandes c
               where c.boutique_id = p_boutique_id and c.client_id = v_cl.id
               order by c.created_at desc limit 50) c), '[]'::jsonb),
    'adresses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom', a.nom_destinataire, 'telephone', a.telephone, 'ligne1', a.ligne1, 'ligne2', a.ligne2,
               'ville', a.ville, 'gouvernorat', coalesce(g.nom_fr, a.gouvernorat_code), 'code_postal', a.code_postal,
               'par_defaut', a.par_defaut)
             order by a.par_defaut desc, a.updated_at desc)
        from public.adresses a
        left join public.gouvernorats g on g.code = a.gouvernorat_code
       where a.boutique_id = p_boutique_id and a.client_id = v_cl.id), '[]'::jsonb),
    -- Les adresses de livraison des commandes (un client en invité n'a pas de carnet).
    'livraisons', coalesce((
      select jsonb_agg(x order by x ->> 'derniere' desc) from (
        select jsonb_build_object('ligne1', c.livraison_ligne1, 'ville', c.livraison_ville,
                                  'gouvernorat', coalesce(g.nom_fr, c.livraison_gouvernorat),
                                  'fois', count(*), 'derniere', max(c.created_at)) as x
          from public.commandes c
          left join public.gouvernorats g on g.code = c.livraison_gouvernorat
         where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and c.livraison_ligne1 is not null
         group by c.livraison_ligne1, c.livraison_ville, coalesce(g.nom_fr, c.livraison_gouvernorat)
         order by max(c.created_at) desc limit 5) l), '[]'::jsonb),
    'journal', coalesce((
      select jsonb_agg(jsonb_build_object('le', ja.at, 'avant', ja.avant, 'apres', ja.apres,
                                          'auteur', (select u.email from auth.users u where u.id = ja.acteur))
             order by ja.at desc)
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id and ja.action = 'clients.confiance' and ja.cible = v_cl.id::text), '[]'::jsonb)
  );
end;
$function$;

-- La console : le livré de la semaine, net.
CREATE OR REPLACE FUNCTION public.console_pilotage()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with bornes as (
    select (now() at time zone 'Africa/Tunis')::date as aujourdhui,
           (((now() at time zone 'Africa/Tunis')::date - 6)::timestamp at time zone 'Africa/Tunis') as debut
  ),
  jours as (
    select (b.aujourdhui - k) as jour from bornes b, generate_series(6, 0, -1) k
  )
  select coalesce(jsonb_agg(ligne order by cree_le, nom), '[]'::jsonb)
  from (
    select b.created_at as cree_le, b.nom,
      jsonb_build_object(
        'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'creee_le', b.created_at,
        'demonstration', b.demonstration,
        'hote', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal),

        -- La marque, telle que la vitrine la pose (les couleurs absentes
        -- sont celles du gabarit : l'application les complète).
        'marque', jsonb_build_object(
          'code', t.code,
          'couleurs', coalesce(t.couleurs, '{}'::jsonb),
          'logo_chemin', t.logo_chemin,
          'logo_mode', t.logo_mode,
          'logo_ratio', t.logo_ratio,
          'monogramme_chemin', t.monogramme_chemin,
          'image', (select s -> 'image' ->> 'chemin'
                      from jsonb_array_elements(coalesce(t.sections, '[]'::jsonb)) s
                     where s ->> 'type' = 'hero' and s -> 'image' ->> 'chemin' is not null
                     limit 1)),

        -- La mise en place (C6) : ce qui est fait, et la première étape qui
        -- ne l'est pas, dans l'ordre de la liste.
        'mise_en_place', (
          select jsonb_build_object(
            'faites', count(*) filter (where (e ->> 'fait')::boolean),
            'total', count(*),
            'prochaine', (array_agg(e ->> 'cle' order by n) filter (where not (e ->> 'fait')::boolean))[1])
            from jsonb_array_elements(public.console_mise_en_place(b.id) -> 'etapes') with ordinality as x(e, n)),

        -- Ce qui attend, et la semaine.
        'commandes', (
          select jsonb_build_object(
            'a_confirmer', count(*) filter (where c.statut in ('a_arbitrer', 'recue')),
            'attente_depuis', min(c.created_at) filter (where c.statut in ('a_arbitrer', 'recue')),
            'semaine', count(*) filter (where c.created_at >= bo.debut and c.statut not in ('a_arbitrer', 'annulee')),
            'encaisse_semaine', coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where c.statut = 'livree' and c.livree_at >= bo.debut), 0))
            from public.commandes c, bornes bo
           where c.boutique_id = b.id),

        -- Les commandes reçues chaque jour, du plus ancien à aujourd'hui.
        'jours', (
          select jsonb_agg(coalesce(k.n, 0) order by j.jour)
            from jours j
            left join (
              select (c.created_at at time zone 'Africa/Tunis')::date as jour, count(*) as n
                from public.commandes c, bornes bo
               where c.boutique_id = b.id and c.created_at >= bo.debut and c.statut not in ('a_arbitrer', 'annulee')
               group by 1) k on k.jour = j.jour),

        'produits', (select count(*) from public.produits p where p.boutique_id = b.id),
        'publies', (select count(*) from public.produits p where p.boutique_id = b.id and p.publie),
        'equipe', (select count(*) from plateforme.membres m where m.boutique_id = b.id and m.actif),

        -- La facturation (cadrage 06) : le client SkanFact lié, et la dernière
        -- situation lue (le retard, ce qui reste à payer), sans appeler SkanFact ;
        -- avec la plus ancienne échéance des factures qui restaient à payer :
        -- une facture qui vient d'échoir se voit sans attendre une relecture.
        'facturation', (
          select jsonb_build_object('client', l.client, 'raison_sociale', l.raison_sociale,
                                    'situation', s.situation, 'lue_le', s.lue_le,
                                    'echeance', (select min(f ->> 'echeance') from jsonb_array_elements(s.factures) f
                                                  where f ->> 'echeance' is not null),
                                    'numero', (select f ->> 'numero' from jsonb_array_elements(s.factures) f
                                                where f ->> 'echeance' is not null order by f ->> 'echeance' limit 1))
            from plateforme.facturation_liens l
            left join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
           where l.boutique_id = b.id),

        -- Un accès support ouvert (C7), le plus lointain s'il y en a deux.
        'support', (
          select jsonb_build_object('jusqua', a.expire_le, 'role', a.role)
            from plateforme.acces_support a
           where a.boutique_id = b.id and a.ferme_le is null and a.expire_le > now()
           order by a.expire_le desc
           limit 1)
      ) as ligne
    from plateforme.boutiques b
    left join public.themes t on t.boutique_id = b.id
  ) x;
$function$;

-- La console : le chiffre des boutiques, net.
CREATE OR REPLACE FUNCTION public.console_tableau(p_acteur uuid, p_jours integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_jours   integer := case when p_jours in (7, 30, 90) then p_jours else 30 end;
  v_fin     date := (now() at time zone 'Africa/Tunis')::date;
  v_debut   date := v_fin - (v_jours - 1);
  v_d       timestamptz;
  v_f       timestamptz;
  v_pd      timestamptz;
begin
  perform private.console_exige_admin(p_acteur);
  v_d  := v_debut::timestamp at time zone 'Africa/Tunis';
  v_f  := (v_fin + 1)::timestamp at time zone 'Africa/Tunis';
  v_pd := (v_debut - v_jours)::timestamp at time zone 'Africa/Tunis';

  return jsonb_build_object(
    'jours', v_jours, 'du', v_debut, 'au', v_fin,
    'boutiques', coalesce((
      select jsonb_agg(x order by (x ->> 'chiffre')::bigint desc, x ->> 'nom') from (
        select jsonb_build_object(
          'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'demonstration', b.demonstration, 'formule', b.formule,
          'recues', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut <> 'annulee'
                       and c.created_at >= v_d and c.created_at < v_f),
          'livrees', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree'
                        and coalesce(c.livree_at, c.cloturee_at) >= v_d and coalesce(c.livree_at, c.cloturee_at) < v_f),
          'refusees', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'refusee'
                         and coalesce(c.cloturee_at, c.updated_at) >= v_d and coalesce(c.cloturee_at, c.updated_at) < v_f),
          'chiffre', (select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree'
                        and coalesce(c.livree_at, c.cloturee_at) >= v_d and coalesce(c.livree_at, c.cloturee_at) < v_f),
          'precedent', jsonb_build_object(
            'recues', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut <> 'annulee'
                         and c.created_at >= v_pd and c.created_at < v_d),
            'chiffre', (select coalesce(sum(c.total_millimes - c.rembourse_millimes), 0) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree'
                          and coalesce(c.livree_at, c.cloturee_at) >= v_pd and coalesce(c.livree_at, c.cloturee_at) < v_d))
        ) as x
        from plateforme.boutiques b) t), '[]'::jsonb),
    -- La plateforme jour par jour, sans les boutiques de démonstration.
    'serie', coalesce((
      with jours as (select generate_series(v_debut, v_fin, interval '1 day')::date as jour),
      recues as (
        select (c.created_at at time zone 'Africa/Tunis')::date as jour, count(*) as n
          from public.commandes c join plateforme.boutiques b on b.id = c.boutique_id
         where not b.demonstration and c.statut <> 'annulee' and c.created_at >= v_d and c.created_at < v_f
         group by 1),
      chiffre as (
        select (coalesce(c.livree_at, c.cloturee_at) at time zone 'Africa/Tunis')::date as jour, sum(c.total_millimes - c.rembourse_millimes) as s
          from public.commandes c join plateforme.boutiques b on b.id = c.boutique_id
         where not b.demonstration and c.statut = 'livree'
           and coalesce(c.livree_at, c.cloturee_at) >= v_d and coalesce(c.livree_at, c.cloturee_at) < v_f
         group by 1)
      select jsonb_agg(jsonb_build_object('jour', j.jour, 'recues', coalesce(r.n, 0), 'chiffre', coalesce(ch.s, 0)) order by j.jour)
        from jours j left join recues r on r.jour = j.jour left join chiffre ch on ch.jour = j.jour), '[]'::jsonb)
  );
end;
$function$;

-- Le tableau de bord, une période précise : le livré net. (Sa ventilation : plus bas.)
CREATE OR REPLACE FUNCTION public.gestion_chiffres_periode(p_boutique_id uuid, p_du date, p_au date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_debut timestamptz;
  v_fin   timestamptz;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture}');
  select b.v_debut, b.v_fin into v_debut, v_fin from private.bornes_periode(p_du, p_au) b;
  return (
    select jsonb_build_object(
      'du', p_du, 'au', p_au, 'jours', p_au - p_du + 1,
      'recues',     count(*),
      'livrees',    count(*) filter (where c.statut = 'livree'),
      'refusees',   count(*) filter (where c.statut = 'refusee'),
      'annulees',   count(*) filter (where c.statut = 'annulee'),
      'en_cours',   count(*) filter (where c.statut in ('recue', 'confirmee', 'expediee')),
      'encaisse_millimes', coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where c.statut = 'livree'), 0),
      'en_cours_millimes', coalesce(sum(c.total_millimes) filter (where c.statut in ('recue', 'confirmee', 'expediee')), 0),
      'perdu_millimes',    coalesce(sum(c.total_millimes) filter (where c.statut = 'refusee'), 0),
      'panier_moyen_millimes', coalesce(round(avg(c.total_millimes) filter (where c.statut <> 'annulee')), 0),
      'argent', private.argent_livre(p_boutique_id, v_debut, v_fin))
      from public.commandes c
     where c.boutique_id = p_boutique_id and c.created_at >= v_debut and c.created_at < v_fin and c.statut <> 'a_arbitrer');
end;
$function$;

-- Le tableau de bord : le livré net. (Sa ventilation : plus bas.)
CREATE OR REPLACE FUNCTION public.gestion_tableau_de_bord(p_boutique_id uuid, p_jours integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_jours   integer := case when p_jours in (7, 30, 90) then p_jours else 30 end;
  v_aujourd date := (now() at time zone 'Africa/Tunis')::date;
  v_debut   timestamptz := ((v_aujourd - (v_jours - 1)) :: timestamp) at time zone 'Africa/Tunis';
  v_avant   timestamptz := ((v_aujourd - (2 * v_jours - 1)) :: timestamp) at time zone 'Africa/Tunis';
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture}');

  return (
    with periode as (
      select c.*, case when c.created_at >= v_debut then 'courante' else 'precedente' end as tranche
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.created_at >= v_avant and c.statut <> 'a_arbitrer'
    ), chiffres as (
      select p.tranche,
             count(*)                                                        as recues,
             count(*) filter (where p.confirmee_at is not null)              as confirmees,
             -- Confirmées à l'instant même où elles sont nées (confirmation automatique, saisie
             -- confirmée avec le client) : elles ne disent rien de la vitesse de l'équipe.
             count(*) filter (where p.confirmee_at = p.created_at)           as d_emblee,
             count(*) filter (where p.statut = 'livree')                     as livrees,
             -- Un colis livré : pas une vente remise au comptoir (rien n'a pu y être refusé).
             count(*) filter (where p.statut = 'livree' and not p.sur_place) as livres_colis,
             count(*) filter (where p.statut = 'refusee')                    as refusees,
             count(*) filter (where p.statut = 'annulee')                    as annulees,
             count(*) filter (where p.statut in ('recue', 'confirmee', 'expediee')) as en_cours,
             count(*) filter (where p.statut = 'recue')                      as a_confirmer,
             coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0)  as encaisse,
             coalesce(sum(p.total_millimes) filter (where p.statut = 'refusee'), 0) as perdu,
             coalesce(round(avg(p.total_millimes) filter (where p.statut <> 'annulee')), 0) as panier_moyen,
             percentile_cont(0.5) within group (order by extract(epoch from p.confirmee_at - p.created_at) / 60)
               filter (where p.confirmee_at is not null and p.confirmee_at <> p.created_at) as confirmation_minutes
        from periode p group by p.tranche
    ), synthese as (
      select c.tranche, jsonb_build_object(
               'recues', c.recues, 'confirmees', c.confirmees, 'livrees', c.livrees, 'refusees', c.refusees,
               'annulees', c.annulees, 'en_cours', c.en_cours, 'a_confirmer', c.a_confirmer,
               'encaisse_millimes', c.encaisse, 'perdu_millimes', c.perdu, 'panier_moyen_millimes', c.panier_moyen,
               -- Confirmées parmi les commandes tranchées (confirmées, ou annulées sans l'être).
               'taux_confirmation', case when c.recues - c.a_confirmer - c.d_emblee > 0
                                         then round((c.confirmees - c.d_emblee)::numeric / (c.recues - c.a_confirmer - c.d_emblee), 3) end,
               -- Refusées parmi les colis arrivés au bout (livrés ou refusés).
               'taux_refus', case when c.livres_colis + c.refusees > 0 then round(c.refusees::numeric / (c.livres_colis + c.refusees), 3) end,
               'confirmation_minutes', round(c.confirmation_minutes::numeric)) as j
        from chiffres c
    )
    select jsonb_build_object(
      'jours', v_jours,
      -- Le livré de la période, ventilé : reçu, chez les livreurs, retenu par eux, remboursé (…_argent_vrai).
      'argent', private.argent_livre(p_boutique_id, v_debut, null),
      'du', v_aujourd - (v_jours - 1),
      'au', v_aujourd,
      'courante', coalesce((select s.j from synthese s where s.tranche = 'courante'), '{}'::jsonb),
      'precedente', coalesce((select s.j from synthese s where s.tranche = 'precedente'), '{}'::jsonb),
      'par_jour', (
        select jsonb_agg(jsonb_build_object(
                 'jour', d.jour,
                 'recues', (select count(*) from periode p where p.tranche = 'courante' and (p.created_at at time zone 'Africa/Tunis')::date = d.jour),
                 'livrees', (select count(*) from periode p where p.tranche = 'courante' and p.statut = 'livree'
                                and (p.created_at at time zone 'Africa/Tunis')::date = d.jour))
               order by d.jour)
          from (select gs::date as jour
                  from generate_series((v_aujourd - (v_jours - 1))::timestamp, v_aujourd::timestamp, interval '1 day') gs) d),
      'refus_origines', coalesce((
        select jsonb_agg(jsonb_build_object('origine', x.origine, 'refus', x.n) order by x.n desc, x.origine)
          from (select p.refus_origine::text as origine, count(*) as n from periode p
                 where p.tranche = 'courante' and p.statut = 'refusee' group by 1) x), '[]'::jsonb),
      'gouvernorats', coalesce((
        select jsonb_agg(jsonb_build_object('code', x.code, 'nom', x.nom, 'arrivees', x.arrivees, 'refusees', x.refusees,
                                            'taux_refus', round(x.refusees::numeric / x.arrivees, 3))
                         order by x.refusees desc, x.arrivees desc, x.nom)
          from (select p.livraison_gouvernorat as code, coalesce(g.nom_fr, p.livraison_gouvernorat) as nom,
                       count(*) as arrivees, count(*) filter (where p.statut = 'refusee') as refusees
                  from periode p left join public.gouvernorats g on g.code = p.livraison_gouvernorat
                 where p.tranche = 'courante' and p.statut in ('livree', 'refusee') and p.mode_livraison = 'domicile'
                 group by 1, 2 order by 4 desc, 3 desc limit 6) x), '[]'::jsonb),
      -- D'où viennent les commandes : la vitrine, ou le canal de celles que l'équipe saisit.
      'canaux', coalesce((
        select jsonb_agg(jsonb_build_object('canal', x.canal, 'commandes', x.n, 'livrees', x.l, 'encaisse_millimes', x.e)
                         order by x.n desc, x.e desc, x.canal)
          from (select case when p.origine = 'manuelle' then p.canal else p.origine::text end as canal,
                       count(*) as n, count(*) filter (where p.statut = 'livree') as l,
                       coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as e
                  from periode p where p.tranche = 'courante' group by 1) x), '[]'::jsonb),
      'produits', coalesce((
        select jsonb_agg(jsonb_build_object('produit', x.produit, 'quantite', x.q, 'montant_millimes', x.m) order by x.q desc, x.produit)
          from (select l.produit_nom as produit, sum(l.quantite) as q, sum(l.total_ligne_millimes) as m
                  from periode p join public.commande_lignes l on l.boutique_id = p.boutique_id and l.commande_id = p.id
                 where p.tranche = 'courante' and p.statut = 'livree'
                 group by 1 order by 2 desc, 1 limit 5) x), '[]'::jsonb)
    )
  );
end;
$function$;

-- Les marges du mois : les remboursements déduits des ventes, les pièces revenues sorties du coût.
CREATE OR REPLACE FUNCTION public.gestion_marges(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_debut date := (date_trunc('month', now() at time zone 'Africa/Tunis') - interval '11 months')::date;
begin
  perform private.achats_exige(p_boutique_id);
  return jsonb_build_object(
    'mois', coalesce((
      select jsonb_agg(jsonb_build_object(
               'mois', to_char(m.mois, 'YYYY-MM'),
               'ventes', coalesce(x.ventes, 0), 'ventes_couvertes', coalesce(x.couvertes, 0),
               'cout', coalesce(x.cout, 0), 'commandes', coalesce(x.commandes, 0)) order by m.mois)
        from generate_series(v_debut, (now() at time zone 'Africa/Tunis')::date, interval '1 month') m(mois)
        left join lateral (
          -- Commande par commande : ce qui a été remboursé au client sort des ventes (au prorata de la
          -- part dont le coût est connu), et une pièce revenue en stock ne coûte plus rien (…_argent_vrai).
          select sum(o.ventes - o.rembourse) as ventes,
                 sum(o.couvertes - case when o.ventes > 0 then round(o.rembourse * o.couvertes::numeric / o.ventes) else 0 end) as couvertes,
                 sum(o.cout - o.cout_revenu) as cout,
                 count(*) as commandes
            from (select c.id, c.rembourse_millimes as rembourse,
                         sum(cl.total_ligne_millimes) as ventes,
                         coalesce(sum(cl.total_ligne_millimes) filter (where k.ligne_id is not null), 0) as couvertes,
                         sum(k.cout_unitaire_millimes * cl.quantite) as cout,
                         coalesce(sum(k.cout_unitaire_millimes * (
                           select coalesce(sum(r.quantite), 0) from public.commande_retours r
                            where r.boutique_id = cl.boutique_id and r.ligne_id = cl.id and r.remis_en_stock)), 0) as cout_revenu
                    from public.commandes c
                    join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
                    left join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
                   where c.boutique_id = p_boutique_id and c.statut = 'livree'
                     and date_trunc('month', c.livree_at at time zone 'Africa/Tunis') = m.mois
                   group by c.id, c.rembourse_millimes) o) x on true), '[]'::jsonb),
    'produits', coalesce((
      select jsonb_agg(t order by (t ->> 'marge')::bigint desc)
        from (select jsonb_build_object('produit_id', v.produit_id, 'produit', max(cl.produit_nom),
                       'pieces', sum(cl.quantite), 'ventes', sum(cl.total_ligne_millimes),
                       'marge', sum(cl.total_ligne_millimes - k.cout_unitaire_millimes * cl.quantite)) as t
                from public.commandes c
                join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
                join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
                join public.variantes v on v.boutique_id = cl.boutique_id and v.id = cl.variante_id
               where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.livree_at > now() - interval '90 days'
               group by v.produit_id
               order by sum(cl.total_ligne_millimes - k.cout_unitaire_millimes * cl.quantite) desc
               limit 10) s), '[]'::jsonb),
    'stock', (
      select jsonb_build_object(
               'valeur_achat', coalesce(sum(greatest(v.stock, 0) * c.prix_achat_millimes) filter (where c.variante_id is not null), 0),
               'valeur_vente', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes), 0),
               'valeur_vente_couverte', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes) filter (where c.variante_id is not null), 0),
               'pieces', coalesce(sum(greatest(v.stock, 0)), 0),
               'declinaisons_sans_cout', count(*) filter (where c.variante_id is null and v.stock > 0))
        from public.variantes v
        left join public.couts_variantes c on c.boutique_id = v.boutique_id and c.variante_id = v.id
       where v.boutique_id = p_boutique_id and v.actif));
end;
$function$;

notify pgrst, 'reload schema';
