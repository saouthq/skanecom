-- =====================================================================
-- SkanEcom · la relecture du 05/12, avant le premier commerçant
-- =====================================================================
-- Ce que la relecture du code a trouvé de vrai, corrigé en base :
--   · la rétractation suit le délai de la boutique (legal.retractation_jours,
--     jours ouvrables), plus la marge de « Mon compte » — pas un mois fixe ;
--   · la dernière déclinaison en vente d'un produit en vitrine ne se supprime
--     pas (la règle valait déjà pour « hors vente ») ;
--   · un retour client après un SAV « Remboursé » n'envoie pas un second avoir
--     à SkanFact (le SAV a déjà le sien) ;
--   · une commande déjà facturée, ou issue d'un devis (prix négociés), ou dont
--     une ligne n'est plus au catalogue, ne se modifie plus (articles, adresse) :
--     la modifier changeait la facture ou les prix en silence ;
--   · le montant proposé au retour tient compte de la remise de la commande ;
--   · la note interne : une page ouverte avant la note d'un collègue ne
--     l'écrase plus (elle le dit).
-- =====================================================================

create function private.fin_retractation(p_boutique_id uuid, p_livree timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  with jours as (
    select greatest(10, least(60, coalesce((private.reglage(p_boutique_id, 'legal.retractation_jours') #>> '{}')::integer, 10))) as n
  ), ouvrables as (
    select d, row_number() over (order by d) as rang
      from generate_series((p_livree at time zone 'Africa/Tunis')::date + 1, (p_livree at time zone 'Africa/Tunis')::date + 120, interval '1 day') as g(d)
     where extract(isodow from d) <> 7
       and to_char(d, 'MM-DD') not in ('01-01', '03-20', '04-09', '05-01', '07-25', '08-13', '10-15', '12-17')
  )
  select ((select o.d from ouvrables o, jours j where o.rang = j.n)::date + 3 + 1)::timestamp at time zone 'Africa/Tunis'
$$;
revoke execute on function private.fin_retractation(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.demander_retractation(p_boutique_id uuid, p_numero text, p_message text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
  v_mot text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'raison', 'anonyme'); end if;
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero
     and c.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
   for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if v_c.retractation_demandee_le is not null then return jsonb_build_object('ok', true, 'deja', true); end if;
  if v_c.statut <> 'livree' or v_c.sur_place or v_c.livree_at is null then
    return jsonb_build_object('ok', false, 'raison', 'pas_livree');
  end if;
  -- Le délai de la boutique (legal.retractation_jours, jours ouvrables : ni dimanche ni jour férié
  -- fixe), plus la marge que la vitrine montre (trois jours), comme « Mon compte » le calcule.
  if now() > private.fin_retractation(p_boutique_id, v_c.livree_at) then return jsonb_build_object('ok', false, 'raison', 'delai'); end if;
  update public.commandes set retractation_demandee_le = now(), retractation_message = left(v_mot, 500)
   where boutique_id = p_boutique_id and id = v_c.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.gestion_supprimer_declinaison(p_boutique_id uuid, p_variante_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_v       public.variantes;
  v_nom     text;
  v_libelle text;
  v_n       integer;
  v_liste   text;
  v_fichier text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_v from public.variantes x where x.boutique_id = p_boutique_id and x.id = p_variante_id for update;
  if not found then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  if (select count(*) from public.variantes x where x.boutique_id = p_boutique_id and x.produit_id = v_v.produit_id) <= 1 then
    raise exception 'C''est la seule déclinaison de ce produit : un produit en garde toujours une. Pour tout retirer, supprimez le produit'
      using errcode = 'check_violation', hint = 'retenu';
  end if;
  v_libelle := coalesce(nullif(private.libelle_variante(p_boutique_id, v_v.produit_id, v_v.options), ''), v_v.sku, 'la déclinaison');
  select coalesce(p.nom_fr, p.nom_ar, p.slug) into v_nom from public.produits p where p.boutique_id = p_boutique_id and p.id = v_v.produit_id;

  -- Une commande en cours : son annulation ou son refus doit pouvoir rendre la pièce au stock.
  select count(*), string_agg(x.numero, ', ') into v_n, v_liste
    from (select distinct c.numero
            from public.commandes c
            join public.commande_lignes l on l.boutique_id = c.boutique_id and l.commande_id = c.id
           where c.boutique_id = p_boutique_id and l.variante_id = p_variante_id
             and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')
           order by c.numero desc limit 3) x;
  if v_n > 0 then
    raise exception '« % » est dans % en cours (%) : attendez qu''elle soit livrée ou annulée, ou décochez seulement « En vente »',
      v_libelle, case when v_n > 1 then 'des commandes' else 'une commande' end, v_liste
      using errcode = 'check_violation', hint = 'retenu';
  end if;
  -- (puis : un produit en vitrine garde une déclinaison en vente)
  if v_v.actif
     and exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = v_v.produit_id and p.publie)
     and not exists (select 1 from public.variantes x where x.boutique_id = p_boutique_id and x.produit_id = v_v.produit_id
                     and x.actif and x.id <> v_v.id) then
    raise exception 'C''est la dernière déclinaison en vente : retirez d''abord le produit de la vitrine'
      using errcode = 'check_violation', hint = 'dernier';
  end if;
  select count(*), string_agg(x.numero, ', ') into v_n, v_liste
    from (select distinct d.numero
            from public.devis d
            join public.devis_lignes l on l.boutique_id = d.boutique_id and l.devis_id = d.id
           where d.boutique_id = p_boutique_id and l.variante_id = p_variante_id
             and private.statut_devis(d.statut, d.valide_jusqu_au) in ('demande', 'envoye')
           order by d.numero desc limit 3) x;
  if v_n > 0 then
    raise exception '« % » est dans un devis en cours (%) : répondez-y ou annulez-le d''abord', v_libelle, v_liste
      using errcode = 'check_violation', hint = 'retenu';
  end if;

  delete from public.variantes x where x.boutique_id = p_boutique_id and x.id = p_variante_id;

  -- Sa photo quitte le dépôt si plus rien ne la montre.
  if v_v.image_chemin is not null
     and not exists (select 1 from public.produit_images i where i.chemin = v_v.image_chemin)
     and not exists (select 1 from public.variantes x where x.image_chemin = v_v.image_chemin)
     and not exists (select 1 from public.categories k where k.image_chemin = v_v.image_chemin)
     and not exists (select 1 from public.themes t where position(v_v.image_chemin in t.sections::text) > 0)
     and not exists (select 1 from public.themes_brouillons b where position(v_v.image_chemin in b.contenu::text) > 0) then
    v_fichier := v_v.image_chemin;
  end if;

  perform private.console_trace(auth.uid(), p_boutique_id, 'declinaison.supprimer', v_nom || ' · ' || v_libelle,
    jsonb_build_object('produit', v_v.produit_id, 'sku', v_v.sku, 'stock', v_v.stock, 'prix', v_v.prix_millimes), null);
  return jsonb_build_object('produit', v_nom, 'libelle', v_libelle, 'stock', v_v.stock,
    'fichiers', case when v_fichier is null then '[]'::jsonb else jsonb_build_array(v_fichier) end);
end;
$$;

create or replace function public.gestion_retour_client(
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
  v_remb     uuid;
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

  -- Ce qui est rendu, d'abord : les pièces de ce retour s'y rattachent (l'avoir SkanFact les reprend).
  insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, auteur_id)
  values (p_boutique_id, v_c.id, v_rendu, v_mode, private.auteur())
  returning id into v_remb;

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

    insert into public.commande_retours (boutique_id, commande_id, ligne_id, variante_id, quantite, remis_en_stock, raison, note, auteur_id, remboursement_id)
    values (p_boutique_id, v_c.id, v_l.id, v_l.variante_id, v_q, v_remettre, p_raison, v_note, private.auteur(), v_remb);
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

  -- Ce qui est rendu : déduit du livré de la commande.
  if v_rendu > 0 then
    update public.commandes set rembourse_millimes = rembourse_millimes + v_rendu
     where boutique_id = p_boutique_id and id = v_c.id;
  end if;

  -- L'avoir chez SkanFact (revue de Luna, doc. 6, S2) : de l'argent rendu sur une
  -- commande facturée part en avoir, les pièces rendues et le remboursement.
  -- Un échange, ou rien de rendu : la vente tient, pas d'avoir.
  -- (un SAV résolu « Remboursé » a déjà mis son avoir en file pour cette commande : il porte
  --  l'argent rendu ; un second avoir le compterait deux fois chez SkanFact.)
  if v_rendu > 0 and private.skanfact_actif(p_boutique_id)
     and not exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
                      and s.genre = 'retour' and s.cle like 'sav-%' and s.etat <> 'annule')
     and exists (select 1 from public.skanfact_envois f
                   join plateforme.skanfact_connexions c on c.boutique_id = f.boutique_id and c.entreprise = f.entreprise
                  where f.boutique_id = p_boutique_id and f.commande_id = v_c.id and f.genre = 'facture' and f.etat <> 'annule') then
    perform private.skanfact_mettre(p_boutique_id, v_c.id, 'retour', 'retour-' || v_remb::text, null, 'Articles rapportés par le client');
    update public.skanfact_envois set remboursement_id = v_remb
     where boutique_id = p_boutique_id and commande_id = v_c.id and genre = 'retour' and cle = 'retour-' || v_remb::text;
  end if;

  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_client', v_c.numero, null,
    jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'raison', p_raison, 'rembourse_millimes', v_rendu, 'mode', v_mode));
  return jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'rembourse_millimes', v_rendu, 'mode', v_mode);
end;
$function$;

create or replace function public.gestion_modifier_commande(
  p_boutique_id uuid, p_numero text, p_lignes jsonb, p_simuler boolean default true, p_total_attendu bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c        public.commandes;
  v_l        record;
  v_stock    integer;
  v_devis    jsonb;
  v_frais    bigint;
  v_remise   bigint;
  v_total    bigint;
  v_avant    text;
  v_apres    text;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_res      jsonb;
  v_msg      text;
  v_detail   text;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    raise exception 'Modifier une commande revient à qui la confirme' using errcode = 'insufficient_privilege';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero for update;
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found';
  end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then
    return jsonb_build_object('ok', false, 'raison', 'partie');
  end if;
  if v_c.mode_paiement <> 'cod' or v_c.statut_paiement = 'paye' then
    return jsonb_build_object('ok', false, 'raison', 'payee');
  end if;
  if v_c.code_promo_id is not null then
    return jsonb_build_object('ok', false, 'raison', 'code_promo');
  end if;
  if exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
              and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null)) then
    return jsonb_build_object('ok', false, 'raison', 'facturee');
  end if;
  if exists (select 1 from public.devis d where d.boutique_id = p_boutique_id and d.commande_id = v_c.id) then
    return jsonb_build_object('ok', false, 'raison', 'devis');
  end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is null) then
    return jsonb_build_object('ok', false, 'raison', 'ligne_retiree');
  end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.precommande) then
    return jsonb_build_object('ok', false, 'raison', 'precommande');
  end if;
  if jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    return jsonb_build_object('ok', false, 'raison', 'vide');
  end if;

  select string_agg(l.quantite || ' × ' || l.produit_nom || coalesce(' (' || nullif(l.variante_libelle, '') || ')', ''), ', ' order by l.created_at)
    into v_avant from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;

  begin
    -- Le stock des lignes d'avant revient, puis elles s'effacent.
    for v_l in
      select l.variante_id, l.quantite from public.commande_lignes l
       where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null
       order by l.variante_id
    loop
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock + v_l.quantite
       where boutique_id = p_boutique_id and id = v_l.variante_id
      returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, v_l.variante_id, v_l.quantite, v_stock, 'annulation', v_c.id, 'Commande ' || v_c.numero || ' — modifiée', private.auteur());
    end loop;
    delete from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;

    -- Le nouveau chiffrage : le même que la vitrine (aux prix pro du client s'il en a).
    perform 1 from public.variantes v
     where v.boutique_id = p_boutique_id and v.id in (select d.variante_id from private.lignes_panier(p_lignes) d)
     order by v.id for update;
    perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
    v_devis := private.chiffre_commande(p_boutique_id, p_lignes,
                 case when v_c.mode_livraison = 'domicile' then v_c.livraison_gouvernorat end, v_c.mode_livraison = 'retrait');
    perform set_config('skanecom.saisie_client', '', true);
    if not coalesce((v_devis ->> 'complet')::boolean, false) then
      raise exception 'stock' using errcode = 'P0001', detail = (v_devis -> 'lignes')::text;
    end if;

    -- Une livraison offerte le reste ; au comptoir, aucuns frais ; la remise de la saisie, plafonnée.
    v_frais := case when v_c.sur_place or v_c.frais_livraison_millimes = 0 then 0 else (v_devis ->> 'frais_livraison_millimes')::bigint end;
    v_remise := least(v_c.remise_millimes, (v_devis ->> 'sous_total_millimes')::bigint);
    v_total := (v_devis ->> 'sous_total_millimes')::bigint + v_frais - v_remise;

    insert into public.commande_lignes
      (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku,
       prix_unitaire_millimes, quantite, total_ligne_millimes, lot_id, lot_nom, remise_lot_millimes, precommande, precommande_arrivage_id)
    select p_boutique_id, v_c.id, (l ->> 'variante_id')::uuid, l ->> 'produit_nom', l ->> 'variante_libelle',
           l ->> 'sku', (l ->> 'prix_unitaire_millimes')::bigint, (l ->> 'quantite')::integer,
           (l ->> 'total_ligne_millimes')::bigint, (l ->> 'lot_id')::uuid, l ->> 'lot',
           coalesce((l ->> 'remise_lot_millimes')::bigint, 0),
           coalesce(jsonb_typeof(l -> 'precommande') = 'object', false), (l #>> '{precommande,arrivage_id}')::uuid
      from jsonb_array_elements(v_devis -> 'lignes') l;

    select string_agg(l.quantite || ' × ' || l.produit_nom || coalesce(' (' || nullif(l.variante_libelle, '') || ')', ''), ', ' order by l.created_at)
      into v_apres from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;

    v_res := jsonb_build_object('ok', true,
      'lignes', (select jsonb_agg(jsonb_build_object('produit', l.produit_nom, 'libelle', l.variante_libelle, 'quantite', l.quantite,
                   'prix_unitaire_millimes', l.prix_unitaire_millimes, 'total_ligne_millimes', l.total_ligne_millimes) order by l.created_at)
                   from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id),
      'sous_total_millimes', (v_devis ->> 'sous_total_millimes')::bigint,
      'frais_livraison_millimes', v_frais, 'remise_millimes', v_remise, 'total_millimes', v_total,
      'total_avant_millimes', v_c.total_millimes, 'avant', v_avant, 'apres', v_apres);

    if p_simuler or p_total_attendu is distinct from v_total then
      -- Tout s'annule (le bloc retombe) : l'écran montre, rien n'est écrit.
      raise exception 'simulation' using errcode = 'P0001', detail = v_res::text;
    end if;

    update public.commandes
       set sous_total_millimes = (v_devis ->> 'sous_total_millimes')::bigint, frais_livraison_millimes = v_frais,
           remise_millimes = v_remise, total_millimes = v_total
     where boutique_id = p_boutique_id and id = v_c.id;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Modifiée : ' || coalesce(v_avant, '—') || ' → ' || coalesce(v_apres, '—'), private.auteur());
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    if v_msg = 'simulation' then
      -- Rien n'est écrit : le nouveau chiffrage, et si le total attendu avait changé.
      return v_detail::jsonb || jsonb_build_object('enregistree', false, 'total_change', not p_simuler);
    elsif v_msg = 'stock' then
      return jsonb_build_object('ok', false, 'raison', 'stock', 'lignes', v_detail::jsonb);
    end if;
    raise;
  end;
  return v_res || jsonb_build_object('enregistree', true);
end;
$$;

create or replace function public.gestion_modifier_livraison(
  p_boutique_id uuid, p_numero text, p_adresse jsonb, p_simuler boolean default true, p_total_attendu bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c       public.commandes;
  v_ligne1  text := nullif(btrim(coalesce(p_adresse ->> 'ligne1', '')), '');
  v_ligne2  text := nullif(btrim(coalesce(p_adresse ->> 'ligne2', '')), '');
  v_ville   text := nullif(btrim(coalesce(p_adresse ->> 'ville', '')), '');
  v_gouv    text := nullif(btrim(coalesce(p_adresse ->> 'gouvernorat', '')), '');
  v_cp      text := nullif(btrim(coalesce(p_adresse ->> 'code_postal', '')), '');
  v_lignes  jsonb;
  v_devis   jsonb;
  v_frais   bigint;
  v_total   bigint;
  v_avant   text;
  v_apres   text;
  v_zone    text;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    raise exception 'Changer l''adresse revient à qui confirme la commande' using errcode = 'insufficient_privilege';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero for update;
  if not found then raise exception 'Commande introuvable' using errcode = 'no_data_found'; end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then return jsonb_build_object('ok', false, 'raison', 'partie'); end if;
  if v_c.mode_livraison <> 'domicile' or v_c.sur_place then return jsonb_build_object('ok', false, 'raison', 'retrait'); end if;
  if v_c.mode_paiement <> 'cod' or v_c.statut_paiement = 'paye' then return jsonb_build_object('ok', false, 'raison', 'payee'); end if;
  if exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
              and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null)) then
    return jsonb_build_object('ok', false, 'raison', 'facturee');
  end if;
  if exists (select 1 from public.devis d where d.boutique_id = p_boutique_id and d.commande_id = v_c.id) then
    return jsonb_build_object('ok', false, 'raison', 'devis');
  end if;

  if v_ligne1 is null or v_ville is null or v_gouv is null then return jsonb_build_object('ok', false, 'raison', 'incomplete'); end if;
  if char_length(v_ligne1) > 200 or char_length(coalesce(v_ligne2, '')) > 200 or char_length(v_ville) > 100 then
    return jsonb_build_object('ok', false, 'raison', 'trop_long');
  end if;
  if v_cp is not null and v_cp !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'raison', 'code_postal'); end if;
  if not exists (select 1 from public.gouvernorats g where g.code = v_gouv and g.actif) then
    return jsonb_build_object('ok', false, 'raison', 'gouvernorat');
  end if;

  -- Les frais du nouveau gouvernorat, par le calcul de la vitrine, sur les articles de la commande.
  select coalesce(jsonb_agg(jsonb_build_object('variante_id', l.variante_id, 'quantite', l.quantite)), '[]'::jsonb) into v_lignes
    from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null;
  perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
  v_devis := private.chiffre_commande(p_boutique_id, v_lignes, v_gouv, false);
  perform set_config('skanecom.saisie_client', '', true);
  if v_devis ? 'frais_livraison_millimes' is false or (v_devis ->> 'frais_livraison_millimes') is null then
    return jsonb_build_object('ok', false, 'raison', 'hors_zone');
  end if;
  v_frais := case when v_c.frais_livraison_millimes = 0 then 0 else (v_devis ->> 'frais_livraison_millimes')::bigint end;
  v_total := v_c.sous_total_millimes + v_frais - v_c.remise_millimes;
  v_zone := coalesce(v_devis -> 'zone' ->> 'nom_fr', v_devis -> 'zone' ->> 'nom_ar');

  v_avant := concat_ws(', ', v_c.livraison_ligne1, v_c.livraison_ligne2, concat_ws(' ', v_c.livraison_code_postal, v_c.livraison_ville),
                       (select g.nom_fr from public.gouvernorats g where g.code = v_c.livraison_gouvernorat));
  v_apres := concat_ws(', ', v_ligne1, v_ligne2, concat_ws(' ', v_cp, v_ville), (select g.nom_fr from public.gouvernorats g where g.code = v_gouv));

  if p_simuler or p_total_attendu is distinct from v_total then
    return jsonb_build_object('ok', true, 'enregistree', false, 'total_change', not p_simuler,
      'frais_avant_millimes', v_c.frais_livraison_millimes, 'frais_livraison_millimes', v_frais, 'zone', v_zone,
      'total_avant_millimes', v_c.total_millimes, 'total_millimes', v_total, 'avant', v_avant, 'apres', v_apres);
  end if;

  update public.commandes
     set livraison_ligne1 = v_ligne1, livraison_ligne2 = v_ligne2, livraison_ville = v_ville, livraison_gouvernorat = v_gouv,
         livraison_code_postal = v_cp, livraison_zone_nom = coalesce(v_zone, livraison_zone_nom),
         frais_livraison_millimes = v_frais, total_millimes = v_total
   where boutique_id = p_boutique_id and id = v_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Adresse changée : ' || coalesce(v_avant, '—') || ' → ' || v_apres, private.auteur());
  return jsonb_build_object('ok', true, 'enregistree', true, 'total_millimes', v_total, 'frais_livraison_millimes', v_frais);
end;
$$;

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
               'prix_unitaire_millimes', case when l.quantite > 0 then round(l.total_ligne_millimes::numeric / l.quantite
                 * case when v_c.sous_total_millimes > 0 and coalesce(v_c.remise_millimes, 0) > 0
                        then greatest(0, 1 - v_c.remise_millimes::numeric / v_c.sous_total_millimes) else 1 end)::bigint else 0 end,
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

drop function public.gestion_note(uuid, text, text);
create function public.gestion_note(p_boutique_id uuid, p_numero text, p_note text, p_note_avant text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande public.commandes;
begin
  if char_length(coalesce(p_note, '')) > 2000 then
    raise exception 'La note compte 2 000 caractères au plus' using errcode = 'check_violation', hint = 'motif';
  end if;
  v_commande := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur}', null);
  -- La note lue à l'ouverture de la page : quelqu'un l'a changée depuis, on ne l'écrase pas.
  if p_note_avant is not null and coalesce(v_commande.note_interne, '') is distinct from btrim(p_note_avant) then
    raise exception 'La note a été changée entre-temps par quelqu''un d''autre : relisez-la, puis enregistrez de nouveau'
      using errcode = 'check_violation', hint = 'note_changee';
  end if;
  update public.commandes set note_interne = nullif(btrim(p_note), '')
   where boutique_id = p_boutique_id and id = v_commande.id;
end;
$$;
revoke execute on function public.gestion_note(uuid, text, text, text) from public, anon;
grant  execute on function public.gestion_note(uuid, text, text, text) to authenticated, service_role;
