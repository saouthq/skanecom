-- =====================================================================
-- SkanEcom — LE STOCK DIT JUSTE (revue du module stock, 02/12/2026)
-- =====================================================================
--
-- La revue du module a trouvé des chiffres faux. Cette migration les corrige,
-- sans changer une seule écriture de stock (le journal reste la vérité).
--
-- 1. LE RÉSERVÉ. variantes.stock est ce qu'on peut encore VENDRE : il baisse
--    dès qu'une commande est posée. Mais la pièce reste sur l'étagère jusqu'à
--    l'expédition. private.stock_reserve donne, par déclinaison, les pièces
--    promises à des commandes pas encore parties (à arbitrer, reçues,
--    confirmées ; une précommande non servie n'a rien pris).
--    Sur l'étagère = stock + réservé.
--
-- 2. L'INVENTAIRE COMPTE L'ÉTAGÈRE. On tape ce qu'on voit ; la base compare à
--    (stock + réservé) et non au seul stock. Avant : 10 pièces en rayon dont 2
--    promises, la base disait 8, on tapait 10 → +2 → deux pièces vendues deux
--    fois. Même règle pour « Mouvement de stock → Inventaire » sur la fiche.
--    Une vente posée pendant le comptage ne fausse plus rien (elle déplace une
--    pièce du stock vers le réservé, l'étagère ne bouge pas). Un compte plus
--    petit que le réservé met le stock à zéro et le dit : une pièce promise
--    manque.
--
-- 3. LES VENTES SONT NETTES. « Vendus en 60 jours » comptait les mouvements
--    « vente » : une commande annulée ou refusée restait vendue, une commande
--    modifiée comptait ses pièces à chaque modification. On compte désormais
--    les lignes des commandes ni annulées ni refusées.
--
-- 4. LA QUANTITÉ PROPOSÉE DIT POURQUOI. Trois besoins, le plus grand gagne :
--    45 jours de ventes, repasser au-dessus du seuil d'alerte, servir les
--    clients qui attendent. La ligne porte sa raison. Ce qui est DÉJÀ COMMANDÉ
--    (arrivages annoncés) est déduit : une référence couverte par un arrivage
--    quitte « À commander » et se compte à part.
--
-- 5. CE QUI DORT : en stock depuis sa dernière réception il y a plus de 60
--    jours, sans une vente depuis. Un article réassorti hier ne « dort » plus ;
--    un catalogue trop jeune le dit (« trop tôt ») au lieu d'afficher zéro.
--
-- 6. LE STOCK HORS VENTE se voit : une déclinaison désactivée ou un produit
--    retiré de la vitrine qui garde des pièces apparaît au tableau et à
--    l'inventaire.

create function private.stock_reserve(p_boutique_id uuid)
returns table (variante_id uuid, reserve integer)
language sql
stable
security definer
set search_path = ''
as $$
  select l.variante_id, sum(l.quantite)::integer
    from public.commande_lignes l
    join public.commandes c on c.boutique_id = l.boutique_id and c.id = l.commande_id
   where l.boutique_id = p_boutique_id and l.variante_id is not null
     and c.statut in ('a_arbitrer', 'recue', 'confirmee')
     and not (l.precommande and l.precommande_servie_le is null)
   group by l.variante_id
$$;
revoke execute on function private.stock_reserve(uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Le mouvement d'une déclinaison : « inventaire » compte l'étagère
-- ---------------------------------------------------------------------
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
  if p_mode is null or p_mode not in ('reception', 'inventaire', 'casse') then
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
    v_delta := case p_mode when 'reception' then p_quantite else -p_quantite end;
  end if;
  if v_delta = 0 then
    return v_stock;  -- l'inventaire confirme le stock : rien à journaliser
  end if;
  if v_stock + v_delta < 0 then
    raise exception 'Il ne reste que % pièce(s) : impossible d''en retirer %', v_stock, -v_delta
      using errcode = 'check_violation', hint = 'stock';
  end if;

  return public.mouvement_stock(p_boutique_id, p_variante_id, v_delta,
    (case p_mode when 'reception' then 'reception' when 'casse' then 'casse' else 'correction' end)::public.motif_mouvement_stock,
    coalesce(v_note, case p_mode when 'inventaire' then 'Inventaire' when 'casse' then 'Casse' else 'Réception' end)
      || case when p_mode = 'inventaire' and v_reserve > 0
              then format(' (%s sur l''étagère, dont %s promise%s à des commandes)', p_quantite, v_reserve, case when v_reserve > 1 then 's' else '' end)
              else '' end);
end;
$$;


-- ---------------------------------------------------------------------
-- Un comptage : {"<variante_id>": 12, …}, ce qu'il y a SUR L'ÉTAGÈRE
-- ---------------------------------------------------------------------
create or replace function public.gestion_inventaire(p_boutique_id uuid, p_comptes jsonb, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e record;
  v_avant     integer;
  v_reserve   integer;
  v_compte    integer;
  v_ecarts    integer := 0;
  v_confirmes integer := 0;
  v_pieces    integer := 0;
  v_manquent  jsonb := '[]'::jsonb;
  v_note text := coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Inventaire');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  if p_comptes is null or jsonb_typeof(p_comptes) <> 'object' then
    raise exception 'Comptage illisible' using errcode = 'invalid_parameter_value';
  end if;
  for e in select * from jsonb_each_text(p_comptes) where btrim(coalesce(value, '')) <> '' loop
    if e.value !~ '^\s*[0-9]{1,6}\s*$' then
      raise exception 'Quantité invalide : %', e.value using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_compte := btrim(e.value)::integer;
    select v.stock into v_avant from public.variantes v where v.boutique_id = p_boutique_id and v.id = e.key::uuid;
    if not found then
      raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
    end if;
    select coalesce((select r.reserve from private.stock_reserve(p_boutique_id) r where r.variante_id = e.key::uuid), 0) into v_reserve;
    if v_compte = v_avant + v_reserve then
      v_confirmes := v_confirmes + 1;
    else
      perform public.gestion_mouvement_stock(p_boutique_id, e.key::uuid, 'inventaire', v_compte, v_note);
      v_ecarts := v_ecarts + 1;
      v_pieces := v_pieces + (greatest(v_compte - v_reserve, 0) - v_avant);
      -- Moins sur l'étagère que de pièces promises : une commande en cours ne pourra pas partir entière.
      if v_compte < v_reserve then
        v_manquent := v_manquent || jsonb_build_object(
          'variante_id', e.key, 'manque', v_reserve - v_compte,
          'sku', (select v.sku from public.variantes v where v.boutique_id = p_boutique_id and v.id = e.key::uuid));
      end if;
    end if;
  end loop;
  return jsonb_build_object('ecarts', v_ecarts, 'confirmes', v_confirmes, 'pieces', v_pieces, 'manquent', v_manquent);
end;
$$;


-- ---------------------------------------------------------------------
-- Ce qu'on compte : les déclinaisons d'un rayon, avec leur réservé ;
-- celles hors vente qui gardent des pièces en sont aussi.
-- ---------------------------------------------------------------------
create or replace function public.gestion_inventaire_liste(p_boutique_id uuid, p_rayon uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((
    with recursive r as (
      select c.id from public.categories c where c.boutique_id = p_boutique_id and c.id = p_rayon
      union
      select c.id from public.categories c join r on c.parent_id = r.id where c.boutique_id = p_boutique_id
    ),
    res as (select * from private.stock_reserve(p_boutique_id))
    select jsonb_agg(jsonb_build_object(
             'variante_id', v.id, 'produit_id', p.id, 'nom', coalesce(p.nom_fr, p.nom_ar),
             'libelle', private.libelle_variante(v.boutique_id, v.produit_id, v.options), 'sku', v.sku, 'stock', v.stock,
             'reserve', coalesce(res.reserve, 0), 'hors_vente', not v.actif,
             'rayon', (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p.boutique_id and c.id = p.categorie_id),
             'photo', coalesce(v.image_chemin, (select i.chemin from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position limit 1)))
           order by coalesce(p.nom_fr, p.nom_ar), v.position, v.sku)
      from public.variantes v
      join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
      left join res on res.variante_id = v.id
     where v.boutique_id = p_boutique_id and (v.actif or v.stock > 0 or coalesce(res.reserve, 0) > 0)
       and (p_rayon is null or p.categorie_id in (select id from r))
  ), '[]'::jsonb);
end;
$$;


-- ---------------------------------------------------------------------
-- Le tableau du stock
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
             coalesce(sum(l.quantite) filter (where c.created_at >= v_depuis), 0)::int as vendus,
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
         where c.boutique_id = p_boutique_id and c.statut = 'refusee' and not c.stock_reintegre), '[]'::jsonb),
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
