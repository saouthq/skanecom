-- =====================================================================
-- SkanEcom — LES MOUVEMENTS DU MÉTIER (revue du module stock, 02/12/2026)
-- =====================================================================
--
-- Le stock ne connaissait que trois gestes : réception, inventaire, casse.
-- Un commerçant en fait d'autres tous les jours.
--
-- 1. LES MOTIFS. Entrée : le retour d'un client. Sorties : perte ou vol,
--    défectueux (mis de côté, invendable), retour au fournisseur, échantillon
--    ou usage interne. Chacun a son nom au journal — une fausse « casse » ou
--    une fausse « réception » n'est plus nécessaire.
--
-- 2. LE RETOUR D'UN CLIENT, APRÈS LIVRAISON. Sur une commande livrée, la
--    boutique dit quelles pièces reviennent, pourquoi, et si elles sont
--    remises en vente. Remise en vente : le stock remonte, au journal, lié à
--    la commande. Pas remise (abîmée) : on le note, le stock ne bouge pas.
--    Une pièce ne revient pas deux fois. Les ventes des 60 jours en sont
--    diminuées (une pièce rapportée n'est pas vendue).
--    Le remboursement ou l'échange restent l'affaire de la boutique (SAV,
--    encaissements) : ici on tient le stock.
--
-- 3. LE COLIS REFUSÉ QUI NE REVIENT PAS. Perdu ou détruit par le livreur :
--    « Colis perdu » le sort de la liste d'attente sans rien remettre en
--    stock (avant : il y restait à vie, ou il fallait un faux retour).
--
-- 4. LES COMMANDES QUI BLOQUENT DU STOCK. Une commande ni confirmée ni
--    annulée depuis plus de trois jours retient ses pièces : le tableau du
--    stock les montre, pour trancher.

alter type public.motif_mouvement_stock add value if not exists 'retour_client';
alter type public.motif_mouvement_stock add value if not exists 'perte';
alter type public.motif_mouvement_stock add value if not exists 'defectueux';
alter type public.motif_mouvement_stock add value if not exists 'retour_fournisseur';
alter type public.motif_mouvement_stock add value if not exists 'interne';

-- Le mouvement de base : il accepte les motifs du métier, et vérifie leur sens (une « réception »
-- négative passait ; une sortie ne peut pas ajouter de pièces).
create or replace function public.mouvement_stock(p_boutique_id uuid, p_variante_id uuid, p_delta integer, p_motif public.motif_mouvement_stock, p_commentaire text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock    integer;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
begin
  if not (private.est_membre(p_boutique_id, '{proprietaire,admin,preparateur}')
          or auth.role() = 'service_role') then
    raise exception 'Mouvement de stock refusé : rôle insuffisant dans cette boutique'
      using errcode = 'insufficient_privilege';
  end if;
  if p_motif::text not in ('reception', 'correction', 'casse', 'retour_client', 'perte', 'defectueux', 'retour_fournisseur', 'interne') then
    raise exception 'Le motif % est réservé aux commandes', p_motif
      using errcode = 'check_violation';
  end if;
  if p_delta is null or p_delta = 0
     or (p_motif::text in ('reception', 'retour_client') and p_delta < 0)
     or (p_motif::text in ('casse', 'perte', 'defectueux', 'retour_fournisseur', 'interne') and p_delta > 0) then
    raise exception 'Quantité invalide pour ce mouvement' using errcode = 'check_violation', hint = 'quantite';
  end if;

  perform set_config('skanecom.ecriture_stock', 'on', true);
  update public.variantes
     set stock = stock + p_delta
   where boutique_id = p_boutique_id and id = p_variante_id
  returning stock into v_stock;
  perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);

  if v_stock is null then
    raise exception 'Variante introuvable dans cette boutique' using errcode = 'no_data_found';
  end if;

  insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire, auteur_id)
  values (p_boutique_id, p_variante_id, p_delta, v_stock, p_motif, p_commentaire, auth.uid());

  -- Une hausse sert d'abord les précommandes (après son mouvement au journal).
  if p_delta > 0 then
    v_stock := private.servir_precommandes(p_boutique_id, p_variante_id);
  end if;
  return v_stock;
end;
$$;

create or replace function public.gestion_mouvement_stock(
  p_boutique_id uuid,
  p_variante_id uuid,
  p_mode        text,
  p_quantite    integer,
  p_commentaire text default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_stock   integer;
  v_reserve integer := 0;
  v_delta   integer;
  v_note    text := nullif(btrim(coalesce(p_commentaire, '')), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  if p_mode is null or p_mode not in ('reception', 'retour_client', 'inventaire', 'casse', 'perte', 'defectueux', 'retour_fournisseur', 'interne') then
    raise exception 'Mouvement inconnu : %', p_mode using errcode = 'check_violation', hint = 'mode';
  end if;
  if p_quantite is null or p_quantite < 0 or p_quantite > 100000
     or (p_mode <> 'inventaire' and p_quantite = 0) then
    raise exception 'Quantité invalide' using errcode = 'check_violation', hint = 'quantite';
  end if;
  if length(coalesce(v_note, '')) > 300 then
    raise exception 'Commentaire trop long' using errcode = 'check_violation', hint = 'commentaire';
  end if;

  select v.stock into v_stock from public.variantes v
   where v.boutique_id = p_boutique_id and v.id = p_variante_id for update;
  if not found then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;

  if p_mode = 'inventaire' then
    -- Ce qu'on compte est sur l'étagère : le stock à vendre en est le reste, une fois ôté le réservé.
    select coalesce((select r.reserve from private.stock_reserve(p_boutique_id) r where r.variante_id = p_variante_id), 0) into v_reserve;
    v_delta := greatest(p_quantite - v_reserve, 0) - v_stock;
  else
    v_delta := case when p_mode in ('reception', 'retour_client') then p_quantite else -p_quantite end;
  end if;
  if v_delta = 0 then
    return v_stock;  -- l'inventaire confirme le stock : rien à journaliser
  end if;
  if v_stock + v_delta < 0 then
    raise exception 'Il ne reste que % pièce(s) : impossible d''en retirer %', v_stock, -v_delta
      using errcode = 'check_violation', hint = 'stock';
  end if;

  return public.mouvement_stock(p_boutique_id, p_variante_id, v_delta,
    (case p_mode when 'inventaire' then 'correction' else p_mode end)::public.motif_mouvement_stock,
    coalesce(v_note, case p_mode when 'inventaire' then 'Inventaire' when 'casse' then 'Casse' when 'perte' then 'Perte ou vol'
                                   when 'defectueux' then 'Défectueux' when 'retour_fournisseur' then 'Retour au fournisseur'
                                   when 'interne' then 'Échantillon ou usage interne' when 'retour_client' then 'Retour d''un client'
                                   else 'Réception' end)
      || case when p_mode = 'inventaire' and v_reserve > 0
              then format(' (%s sur l''étagère, dont %s promise%s à des commandes)', p_quantite, v_reserve, case when v_reserve > 1 then 's' else '' end)
              else '' end);
end;
$$;


-- ---------------------------------------------------------------------
-- Le retour d'un client
-- ---------------------------------------------------------------------
create table public.commande_retours (
  id              uuid primary key default gen_random_uuid(),
  boutique_id     uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id     uuid not null,
  ligne_id        uuid not null,
  variante_id     uuid,
  quantite        integer not null constraint commande_retours_quantite check (quantite between 1 and 999),
  remis_en_stock  boolean not null,
  raison          text not null constraint commande_retours_raison check (raison in ('taille', 'defaut', 'erreur', 'avis', 'autre')),
  note            text constraint commande_retours_note check (note is null or char_length(note) <= 300),
  auteur_id       uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (boutique_id, id),
  foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade,
  foreign key (boutique_id, ligne_id) references public.commande_lignes (boutique_id, id) on delete cascade,
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete set null (variante_id)
);
create index commande_retours_commande_idx on public.commande_retours (boutique_id, commande_id);
create index commande_retours_ligne_idx on public.commande_retours (boutique_id, ligne_id);
comment on table public.commande_retours is
  'Les pièces qu''un client rapporte après livraison : la ligne de commande, la quantité, la raison, et si la pièce est remise en vente (le stock remonte alors, au journal).';

create trigger commande_retours_boutique_immuable before update of boutique_id on public.commande_retours
  for each row execute function private.boutique_immuable();
alter table public.commande_retours enable row level security;
create policy "commande_retours: l'équipe lit ceux de sa boutique"
  on public.commande_retours for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.commande_retours from anon, authenticated;
grant select on public.commande_retours to authenticated;

-- Ce qui peut revenir d'une commande livrée, et ce qui est déjà revenu.
create function public.gestion_retours_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ligne_id', l.id, 'nom', l.produit_nom, 'libelle', l.variante_libelle, 'sku', l.sku, 'quantite', l.quantite,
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
       where rt.boutique_id = p_boutique_id and rt.commande_id = v_c.id), '[]'::jsonb));
end;
$$;

-- Le retour : [{"ligne_id": "…", "quantite": 1, "remettre": true}], une raison pour le tout.
create function public.gestion_retour_client(p_boutique_id uuid, p_numero text, p_lignes jsonb, p_raison text, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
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
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_client', v_c.numero, null,
    jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'raison', p_raison));
  return jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises);
end;
$$;
comment on function public.gestion_retour_client(uuid, text, jsonb, text, text) is
  'Le retour d''un client sur une commande livrée (propriétaire, administrateur, confirmation, préparation) : les pièces qui reviennent, la raison, et pour chacune si elle est remise en vente (le stock remonte, au journal, lié à la commande). Une pièce ne revient pas deux fois.';

revoke execute on function public.gestion_retours_commande(uuid, text) from public, anon;
revoke execute on function public.gestion_retour_client(uuid, text, jsonb, text, text) from public, anon;
grant  execute on function public.gestion_retours_commande(uuid, text) to authenticated, service_role;
grant  execute on function public.gestion_retour_client(uuid, text, jsonb, text, text) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Le colis refusé qui ne reviendra pas
-- ---------------------------------------------------------------------
alter table public.commandes add column colis_perdu_le timestamptz;
comment on column public.commandes.colis_perdu_le is
  'Le colis d''une commande refusée ne reviendra pas (perdu, détruit) : la boutique l''a constaté ce jour-là ; son stock n''est pas remis.';

create function public.gestion_colis_perdu(p_boutique_id uuid, p_numero text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande public.commandes;
begin
  v_commande := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin}', 'refusee');
  if v_commande.stock_reintegre then
    raise exception 'Le stock de cette commande est déjà revenu' using errcode = 'check_violation', hint = 'change';
  end if;
  if v_commande.colis_perdu_le is not null then
    return;
  end if;
  update public.commandes set colis_perdu_le = now() where boutique_id = p_boutique_id and id = v_commande.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.colis_perdu', v_commande.numero, null, null);
end;
$$;
comment on function public.gestion_colis_perdu(uuid, text) is
  'Le colis d''une commande refusée ne reviendra pas (propriétaire, administrateur) : il quitte la liste des colis attendus, son stock n''est pas remis.';
revoke execute on function public.gestion_colis_perdu(uuid, text) from public, anon;
grant  execute on function public.gestion_colis_perdu(uuid, text) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Le tableau du stock : ventes nettes des retours, colis perdus écartés,
-- commandes qui bloquent du stock
-- ---------------------------------------------------------------------
create or replace function public.gestion_stock_tableau(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_depuis timestamptz := now() - interval '60 days';
begin
  perform private.catalogue_exige(p_boutique_id);
  return (
    with tout as (
      select v.id, v.produit_id, v.sku, v.stock, v.seuil_alerte_stock as seuil, v.prix_millimes,
             v.actif, p.publie,
             coalesce(p.nom_fr, p.nom_ar) as nom,
             private.libelle_variante(v.boutique_id, v.produit_id, v.options) as libelle,
             (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p.boutique_id and c.id = p.categorie_id) as rayon,
             coalesce(v.image_chemin, (select i.chemin from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position limit 1)) as photo,
             -- En stock depuis : sa dernière réception (sinon sa première entrée au journal, sinon la création du produit).
             coalesce(
               (select max(m.created_at) from public.stock_mouvements m
                 where m.boutique_id = v.boutique_id and m.variante_id = v.id and m.motif = 'reception' and m.delta > 0),
               (select min(m.created_at) from public.stock_mouvements m where m.boutique_id = v.boutique_id and m.variante_id = v.id),
               p.created_at) as en_stock_depuis
        from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
       where v.boutique_id = p_boutique_id
    ),
    -- Les ventes nettes : les lignes des commandes ni annulées ni refusées.
    ventes as (
      select l.variante_id,
             -- (une pièce rapportée par le client n'est pas vendue)
             coalesce(sum(l.quantite - coalesce((select sum(rt.quantite) from public.commande_retours rt
                                                  where rt.boutique_id = l.boutique_id and rt.ligne_id = l.id), 0))
                        filter (where c.created_at >= v_depuis), 0)::int as vendus,
             max(c.created_at) as derniere
        from public.commande_lignes l
        join public.commandes c on c.boutique_id = l.boutique_id and c.id = l.commande_id
       where l.boutique_id = p_boutique_id and l.variante_id is not null and c.statut not in ('annulee', 'refusee')
       group by l.variante_id
    ),
    attente as (
      select a.variante_id, count(*)::int as n from public.alertes_retour a
       where a.boutique_id = p_boutique_id and a.statut in ('attend', 'a_prevenir') group by a.variante_id
    ),
    -- Déjà commandé au fournisseur : les arrivages annoncés, pas encore reçus.
    attendu as (
      select al.variante_id, sum(al.quantite)::int as n, min(a.date_prevue) as le
        from public.arrivage_lignes al
        join public.arrivages a on a.boutique_id = al.boutique_id and a.id = al.arrivage_id
       where al.boutique_id = p_boutique_id and a.statut = 'attendu'
       group by al.variante_id
    ),
    res as (select * from private.stock_reserve(p_boutique_id)),
    y as (
      select t.*, coalesce(ve.vendus, 0) as vendus, ve.derniere, coalesce(at.n, 0) as attendent,
             coalesce(ad.n, 0) as attendu, ad.le as attendu_le, coalesce(res.reserve, 0) as reserve,
             coalesce(ve.vendus, 0) / 60.0 as par_jour
        from tout t
        left join ventes ve on ve.variante_id = t.id
        left join attente at on at.variante_id = t.id
        left join attendu ad on ad.variante_id = t.id
        left join res on res.variante_id = t.id
    ),
    -- En vente : ce que la vitrine propose. Les trois besoins d'un réassort, ce qui est déjà commandé déduit.
    x as (
      select y.*,
             (stock = 0 or (par_jour > 0 and stock / par_jour < 21) or (stock <= seuil and (vendus > 0 or attendent > 0))) as alerte,
             ceil(par_jour * 45)::int - stock - attendu as besoin_ventes,
             seuil + 1 - stock - attendu            as besoin_seuil,
             attendent - stock - attendu            as besoin_attente
        from y where actif and publie
    ),
    z as (
      select x.*, greatest(besoin_ventes, besoin_seuil, besoin_attente) as suggere,
             case when besoin_attente >= greatest(besoin_ventes, besoin_seuil) and attendent > 0 then 'attente'
                  when besoin_ventes >= besoin_seuil and vendus > 0 then 'ventes'
                  else 'seuil' end as raison
        from x
    )
    select jsonb_build_object(
      'chiffres', (select jsonb_build_object(
          'references', count(*)::int,
          'pieces', coalesce(sum(stock), 0)::int,
          'reserve', coalesce(sum(reserve), 0)::int,
          'valeur_millimes', coalesce(sum(stock::bigint * prix_millimes), 0)::bigint,
          'ruptures', count(*) filter (where stock = 0)::int,
          'bas', count(*) filter (where stock > 0 and stock <= seuil)::int,
          'a_commander', count(*) filter (where alerte and suggere > 0)::int,
          'ruptures_a_commander', count(*) filter (where alerte and suggere > 0 and stock = 0)::int,
          'en_commande', count(*) filter (where alerte and suggere <= 0)::int,
          'dormants', count(*) filter (where stock > 0 and vendus = 0 and en_stock_depuis < v_depuis)::int,
          -- Aucune référence n'a encore soixante jours de stock : « ce qui dort » ne peut rien dire.
          'trop_tot', not exists (select 1 from z z2 where z2.stock > 0 and z2.en_stock_depuis < v_depuis))
        from z)
        || (select jsonb_build_object(
              'hors_vente_references', count(*)::int,
              'hors_vente_pieces', coalesce(sum(stock), 0)::int)
              from y where stock > 0 and not (actif and publie)),
      'a_commander', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'variante_id', id, 'produit_id', produit_id, 'nom', nom, 'libelle', libelle, 'sku', sku, 'rayon', rayon, 'photo', photo,
                 'stock', stock, 'seuil', seuil, 'vendus', vendus, 'attendent', attendent, 'attendu', attendu,
                 'couverture_jours', case when par_jour > 0 then floor(stock / par_jour)::int end,
                 'suggere', suggere, 'raison', raison,
                 'prix_millimes', prix_millimes,
                 -- En rupture sans vente ni client qui attend : à vous de voir (pas d'urgence chiffrée).
                 'sans_vente', vendus = 0 and attendent = 0)
               order by (vendus = 0 and attendent = 0), (case when par_jour > 0 then stock / par_jour else 0 end), vendus desc, nom)
          from (select * from z
                 where alerte and suggere > 0
                 order by (vendus = 0 and attendent = 0), (case when par_jour > 0 then stock / par_jour else 0 end), vendus desc
                 limit 200) q), '[]'::jsonb),
      -- Les colis refusés qui reviennent (réglage stock.retour_au_colis_revenu) : leur stock
      -- n'est pas encore rendu ; « Colis revenu » sur la commande le rend.
      'retours', coalesce((
        select jsonb_agg(jsonb_build_object('numero', c.numero, 'client', c.contact_nom, 'total_millimes', c.total_millimes,
                 'pieces', (select coalesce(sum(l.quantite), 0)::int from public.commande_lignes l where l.boutique_id = c.boutique_id and l.commande_id = c.id),
                 'le', c.cloturee_at) order by c.cloturee_at)
          from public.commandes c
         where c.boutique_id = p_boutique_id and c.statut = 'refusee' and not c.stock_reintegre and c.colis_perdu_le is null), '[]'::jsonb),
      -- Les commandes pas encore confirmées qui retiennent des pièces depuis plus de trois jours :
      -- un client injoignable bloque du stock tant qu'on ne tranche pas.
      'bloquees', coalesce((
        select jsonb_agg(jsonb_build_object('numero', c.numero, 'client', c.contact_nom, 'statut', c.statut,
                 'pieces', (select coalesce(sum(l.quantite), 0)::int from public.commande_lignes l
                             where l.boutique_id = c.boutique_id and l.commande_id = c.id and not (l.precommande and l.precommande_servie_le is null)),
                 'le', c.created_at) order by c.created_at)
          from (select * from public.commandes c
                 where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue') and c.created_at < now() - interval '3 days'
                 order by c.created_at limit 30) c), '[]'::jsonb),
      'dormants', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'variante_id', id, 'produit_id', produit_id, 'nom', nom, 'libelle', libelle, 'sku', sku, 'rayon', rayon, 'photo', photo,
                 'stock', stock, 'valeur_millimes', stock::bigint * prix_millimes,
                 'derniere_vente', derniere)
               order by stock::bigint * prix_millimes desc)
          from (select * from z where stock > 0 and vendus = 0 and en_stock_depuis < v_depuis
                 order by stock::bigint * prix_millimes desc limit 30) q), '[]'::jsonb),
      -- Du stock que la vitrine ne propose pas : une déclinaison désactivée, un produit retiré de la vitrine.
      'hors_vente', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'variante_id', id, 'produit_id', produit_id, 'nom', nom, 'libelle', libelle, 'sku', sku, 'photo', photo,
                 'stock', stock, 'valeur_millimes', stock::bigint * prix_millimes,
                 'raison', case when not publie then 'produit' else 'declinaison' end)
               order by stock::bigint * prix_millimes desc)
          from (select * from y where stock > 0 and not (actif and publie)
                 order by stock::bigint * prix_millimes desc limit 50) q), '[]'::jsonb)
    ) from (select 1) un
  );
end;
$$;
