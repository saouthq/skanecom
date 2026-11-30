-- =====================================================================
-- LA GESTION DU STOCK, EN UN ÉCRAN (30/11)
-- =====================================================================
-- Le stock se tenait produit par produit (la fiche, ses mouvements) et
-- par la réception d'un arrivage. Il manquait la vue d'ensemble que le
-- commerçant demande le lundi matin : « qu'est-ce que je commande au
-- fournisseur ? qu'est-ce qui dort ? combien vaut ce que j'ai ? ».
--
--   · gestion_stock_tableau : les chiffres (pièces, valeur au prix de
--     vente, ruptures, stock bas), puis
--       - à commander : ce qui se vend et ne tiendra pas trois semaines
--         au rythme des 60 derniers jours (ou déjà sous son seuil
--         d'alerte), avec la quantité suggérée pour tenir 45 jours et
--         les clients qui attendent son retour ;
--         (une rupture y est toujours, en fin de liste si rien ne s'en vend) ;
--       - les colis refusés qui reviennent, stock pas encore rendu ;
--       - ce qui dort : en stock, aucune vente depuis 60 jours, le plus
--         d'argent immobilisé d'abord ;
--   · gestion_inventaire : un comptage, déclinaison par déclinaison,
--     d'un coup ; chaque écart passe au journal (« correction »), le
--     reste est confirmé sans rien écrire ;
--   · gestion_journal_stock : tous les mouvements, filtrés (motif,
--     période, recherche), les plus récents d'abord.
-- =====================================================================

create function public.gestion_stock_tableau(p_boutique_id uuid)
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
    with v as (
      select v.id, v.produit_id, v.sku, v.stock, v.seuil_alerte_stock as seuil, v.prix_millimes,
             coalesce(p.nom_fr, p.nom_ar) as nom,
             private.libelle_variante(v.boutique_id, v.produit_id, v.options) as libelle,
             (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p.boutique_id and c.id = p.categorie_id) as rayon,
             coalesce(v.image_chemin, (select i.chemin from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position limit 1)) as photo,
             -- En stock depuis : sa première entrée au journal (sinon la création du produit).
             coalesce((select min(m.created_at) from public.stock_mouvements m where m.boutique_id = v.boutique_id and m.variante_id = v.id), p.created_at) as cree_le
        from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
       where v.boutique_id = p_boutique_id and v.actif and p.publie
    ),
    ventes as (
      select m.variante_id, -sum(m.delta)::int as vendus, max(m.created_at) as derniere
        from public.stock_mouvements m
       where m.boutique_id = p_boutique_id and m.motif = 'vente' and m.created_at >= v_depuis
       group by m.variante_id
    ),
    attente as (
      select a.variante_id, count(*)::int as n from public.alertes_retour a
       where a.boutique_id = p_boutique_id and a.statut in ('attend', 'a_prevenir') group by a.variante_id
    ),
    x as (
      select v.*, coalesce(ve.vendus, 0) as vendus, ve.derniere, coalesce(at.n, 0) as attendent,
             coalesce(ve.vendus, 0) / 60.0 as par_jour
        from v left join ventes ve on ve.variante_id = v.id left join attente at on at.variante_id = v.id
    )
    select jsonb_build_object(
      'chiffres', (select jsonb_build_object(
          'references', count(*)::int,
          'pieces', coalesce(sum(stock), 0)::int,
          'valeur_millimes', coalesce(sum(stock::bigint * prix_millimes), 0)::bigint,
          'ruptures', count(*) filter (where stock = 0)::int,
          'bas', count(*) filter (where stock > 0 and stock <= seuil)::int,
          'a_commander', count(*) filter (where stock = 0 or (par_jour > 0 and stock / par_jour < 21) or (stock <= seuil and (vendus > 0 or attendent > 0)))::int,
          'dormants', count(*) filter (where stock > 0 and vendus = 0 and cree_le < v_depuis)::int)
        from x),
      'a_commander', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'variante_id', id, 'produit_id', produit_id, 'nom', nom, 'libelle', libelle, 'sku', sku, 'rayon', rayon, 'photo', photo,
                 'stock', stock, 'seuil', seuil, 'vendus', vendus, 'attendent', attendent,
                 'couverture_jours', case when par_jour > 0 then floor(stock / par_jour)::int end,
                 'suggere', greatest(1, ceil(par_jour * 45)::int - stock, seuil + 1 - stock, attendent - stock),
                 'prix_millimes', prix_millimes,
                 -- En rupture sans vente ni client qui attend : à vous de voir (pas d'urgence chiffrée).
                 'sans_vente', vendus = 0 and attendent = 0)
               order by (vendus = 0 and attendent = 0), (case when par_jour > 0 then stock / par_jour else 0 end), vendus desc, nom)
          from (select * from x
                 where stock = 0 or (par_jour > 0 and stock / par_jour < 21) or (stock <= seuil and (vendus > 0 or attendent > 0))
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
                 'derniere_vente', (select max(m.created_at) from public.stock_mouvements m
                                     where m.boutique_id = p_boutique_id and m.variante_id = q.id and m.motif = 'vente'))
               order by stock::bigint * prix_millimes desc)
          from (select * from x where stock > 0 and vendus = 0 and cree_le < v_depuis
                 order by stock::bigint * prix_millimes desc limit 30) q), '[]'::jsonb)
    ) from (select 1) un
  );
end;
$$;

-- Un comptage : {"<variante_id>": 12, …}. Chaque écart devient une correction au journal.
create function public.gestion_inventaire(p_boutique_id uuid, p_comptes jsonb, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e record;
  v_avant integer;
  v_compte integer;
  v_ecarts integer := 0;
  v_confirmes integer := 0;
  v_pieces integer := 0;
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
    if v_compte = v_avant then
      v_confirmes := v_confirmes + 1;
    else
      perform public.gestion_mouvement_stock(p_boutique_id, e.key::uuid, 'inventaire', v_compte, v_note);
      v_ecarts := v_ecarts + 1;
      v_pieces := v_pieces + (v_compte - v_avant);
    end if;
  end loop;
  return jsonb_build_object('ecarts', v_ecarts, 'confirmes', v_confirmes, 'pieces', v_pieces);
end;
$$;

-- Le journal de tout le stock, filtré ; 100 lignes par page.
create function public.gestion_journal_stock(p_boutique_id uuid, p_motif text default null, p_jours integer default 30,
                                             p_recherche text default null, p_decalage integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_recherche, '')), '');
begin
  perform private.catalogue_exige(p_boutique_id);
  return (
    with m as (
      select m.id, m.delta, m.stock_apres, m.motif::text as motif, m.commentaire, m.created_at,
             c.numero as commande, v.sku, coalesce(p.nom_fr, p.nom_ar) as nom, p.id as produit_id,
             private.libelle_variante(v.boutique_id, v.produit_id, v.options) as libelle,
             (select u.email from auth.users u where u.id = m.auteur_id) as auteur
        from public.stock_mouvements m
        join public.variantes v on v.boutique_id = m.boutique_id and v.id = m.variante_id
        join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        left join public.commandes c on c.boutique_id = m.boutique_id and c.id = m.commande_id
       where m.boutique_id = p_boutique_id
         and (p_motif is null or m.motif::text = p_motif)
         and m.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_jours, 30), 3650)))
         and (v_q is null or coalesce(p.nom_fr, p.nom_ar) ilike '%' || v_q || '%' or v.sku ilike '%' || v_q || '%' or c.numero ilike '%' || v_q || '%')
    )
    select jsonb_build_object(
      'total', (select count(*) from m)::int,
      'entrees', (select coalesce(sum(delta) filter (where delta > 0), 0) from m)::int,
      'sorties', (select coalesce(-sum(delta) filter (where delta < 0), 0) from m)::int,
      'lignes', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc)
                            from (select * from m order by created_at desc limit 100 offset greatest(0, coalesce(p_decalage, 0))) q), '[]'::jsonb))
  );
end;
$$;

-- Ce qu'on compte : les déclinaisons d'un rayon (sous-rayons compris ; aucun : tout), rangées comme en rayon.
create function public.gestion_inventaire_liste(p_boutique_id uuid, p_rayon uuid default null)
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
    )
    select jsonb_agg(jsonb_build_object(
             'variante_id', v.id, 'produit_id', p.id, 'nom', coalesce(p.nom_fr, p.nom_ar),
             'libelle', private.libelle_variante(v.boutique_id, v.produit_id, v.options), 'sku', v.sku, 'stock', v.stock,
             'rayon', (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p.boutique_id and c.id = p.categorie_id),
             'photo', coalesce(v.image_chemin, (select i.chemin from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position limit 1)))
           order by coalesce(p.nom_fr, p.nom_ar), v.position, v.sku)
      from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
     where v.boutique_id = p_boutique_id and v.actif
       and (p_rayon is null or p.categorie_id in (select id from r))
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.gestion_inventaire_liste(uuid, uuid) from public, anon;
grant  execute on function public.gestion_inventaire_liste(uuid, uuid) to authenticated, service_role;
revoke execute on function public.gestion_stock_tableau(uuid) from public, anon;
revoke execute on function public.gestion_inventaire(uuid, jsonb, text) from public, anon;
revoke execute on function public.gestion_journal_stock(uuid, text, integer, text, integer) from public, anon;
grant  execute on function public.gestion_stock_tableau(uuid) to authenticated, service_role;
grant  execute on function public.gestion_inventaire(uuid, jsonb, text) to authenticated, service_role;
grant  execute on function public.gestion_journal_stock(uuid, text, integer, text, integer) to authenticated, service_role;
