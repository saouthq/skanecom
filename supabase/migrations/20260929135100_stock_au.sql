-- =====================================================================
-- SkanEcom — LE STOCK À UNE DATE : CE QUE LE COMPTABLE DEMANDE AU 31 DÉCEMBRE
-- =====================================================================
--
-- Alpha, mourad N068. Le backoffice sait ce qu'il y a maintenant ; l'inventaire de fin d'année,
-- lui, se demande en janvier, au soir du 31 décembre : quelles pièces, combien, et pour quelle
-- valeur d'achat hors taxe.
--
-- On part du stock d'aujourd'hui et on remonte le journal : chaque mouvement d'après se défait
-- (tout mouvement passe par le journal, …_stock). Les pièces du commerçant, ce soir-là :
--   · à vendre ;
--   · promises : vendues, mais encore sur l'étagère (leur commande n'était pas partie) ;
--   · en livraison : parties, pas encore remises au client — payées à la livraison, elles sont
--     toujours à lui. Un colis perdu ne l'est plus.
-- Leur prix : le dernier prix d'achat connu ce jour-là (arrivage reçu, ou vente qui l'a figé), à
-- défaut celui d'aujourd'hui.

create function private.stock_au(p_boutique_id uuid, p_fin timestamptz, p_lieu uuid)
returns table (variante_id uuid, a_vendre integer, promises integer, en_livraison integer, achat bigint, achat_date boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with mvt as (
    -- Les pièces d'un seul lieu, ou de toute la boutique.
    select m.id, m.variante_id, m.commande_id, m.created_at, case when p_lieu is null then m.delta else ml.delta end as delta
      from public.stock_mouvements m
      left join public.stock_mouvement_lieux ml on p_lieu is not null and ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id and ml.lieu_id = p_lieu
     where m.boutique_id = p_boutique_id
  ), depuis as (
    select m.variante_id, sum(m.delta)::integer as n from mvt m where m.created_at >= p_fin group by 1
  ), dehors as (
    -- Ce qu'une commande tenait ce soir-là : sorti du stock à vendre, pas encore vendu pour de bon.
    select m.variante_id,
           - sum(m.delta) filter (where c.expediee_at is null or c.expediee_at >= p_fin) as promises,
           - sum(m.delta) filter (where c.expediee_at < p_fin) as en_livraison
      from mvt m
      join public.commandes c on c.boutique_id = p_boutique_id and c.id = m.commande_id
     where m.created_at < p_fin and c.created_at < p_fin
       and (c.cloturee_at is null or c.cloturee_at >= p_fin) and (c.colis_perdu_le is null or c.colis_perdu_le >= p_fin)
     group by 1
  ), prix as (
    -- Le dernier prix d'achat connu avant cette date.
    select distinct on (x.variante_id) x.variante_id, x.prix
      from (select ap.variante_id, ap.prix_achat_millimes as prix, a.recu_le as le
              from public.arrivage_prix ap join public.arrivages a on a.boutique_id = ap.boutique_id and a.id = ap.arrivage_id
             where ap.boutique_id = p_boutique_id and a.recu_le < p_fin
            union all
            select l.variante_id, k.cout_unitaire_millimes, l.created_at
              from public.couts_lignes k join public.commande_lignes l on l.boutique_id = k.boutique_id and l.id = k.ligne_id
             where k.boutique_id = p_boutique_id and l.created_at < p_fin and l.variante_id is not null) x
     order by x.variante_id, x.le desc
  )
  select v.id,
         greatest(0, case when p_lieu is null then v.stock else coalesce(sl.quantite, 0) end - coalesce(d.n, 0))::integer,
         greatest(0, coalesce(o.promises, 0))::integer, greatest(0, coalesce(o.en_livraison, 0))::integer,
         case when cv.updated_at < p_fin then cv.prix_achat_millimes else coalesce(prix.prix, cv.prix_achat_millimes) end,
         cv.updated_at < p_fin or prix.prix is not null
    from public.variantes v
    left join public.stock_lieux sl on sl.boutique_id = v.boutique_id and sl.variante_id = v.id and sl.lieu_id = p_lieu
    left join depuis d on d.variante_id = v.id
    left join dehors o on o.variante_id = v.id
    left join prix on prix.variante_id = v.id
    left join public.couts_variantes cv on cv.boutique_id = v.boutique_id and cv.variante_id = v.id
   where v.boutique_id = p_boutique_id;
$$;

-- Le jour demandé, vérifié : l'instant où il finit, à Tunis (aujourd'hui : maintenant).
create function private.fin_du_jour(p_le date)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_le is null or p_le > (now() at time zone 'Africa/Tunis')::date or p_le < date '2000-01-01' then
    raise exception 'Choisissez un jour passé, ou aujourd''hui' using errcode = 'check_violation', hint = 'date';
  end if;
  return (p_le + 1)::timestamp at time zone 'Africa/Tunis';
end;
$$;

-- Le bilan, rayon par rayon.
create function public.gestion_stock_au(p_boutique_id uuid, p_le date, p_lieu uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lieu   uuid;
  v_fin    timestamptz;
  v_achats boolean;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  v_lieu := private.lieu_regarde(p_boutique_id, p_lieu);
  v_fin := private.fin_du_jour(p_le);
  v_achats := private.achats_actif(p_boutique_id);
  return (
    with l as (
      select s.*, s.a_vendre + s.promises + s.en_livraison as pieces, v.prix_millimes as vente, p.categorie_id
        from private.stock_au(p_boutique_id, v_fin, v_lieu) s
        join public.variantes v on v.boutique_id = p_boutique_id and v.id = s.variante_id
        join public.produits p on p.boutique_id = p_boutique_id and p.id = v.produit_id
    ), r as (
      select l.categorie_id, count(*) filter (where l.pieces > 0)::integer as versions, sum(l.pieces)::integer as pieces, sum(l.a_vendre)::integer as a_vendre,
             sum(l.promises)::integer as promises, sum(l.en_livraison)::integer as en_livraison,
             sum(l.pieces * l.achat)::bigint as achat, sum(l.pieces * l.vente)::bigint as vente,
             (count(*) filter (where l.pieces > 0 and l.achat is null))::integer as sans_prix,
             (count(*) filter (where l.pieces > 0 and l.achat is not null and not l.achat_date))::integer as prix_actuel
        from l group by 1 having sum(l.pieces) > 0
    )
    select jsonb_build_object(
      'le', p_le, 'achats', v_achats, 'lieux', private.choix_lieux(p_boutique_id),
      'lieu', (select jsonb_build_object('id', x.id, 'nom', x.nom) from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_lieu),
      -- Le premier jour du journal : avant, la boutique ne tenait pas son stock ici.
      'depuis', (select min(m.created_at at time zone 'Africa/Tunis')::date from public.stock_mouvements m where m.boutique_id = p_boutique_id),
      'versions', coalesce(sum(r.versions), 0), 'pieces', coalesce(sum(r.pieces), 0), 'a_vendre', coalesce(sum(r.a_vendre), 0), 'promises', coalesce(sum(r.promises), 0),
      'en_livraison', coalesce(sum(r.en_livraison), 0), 'valeur_achat', case when v_achats then coalesce(sum(r.achat), 0) end, 'valeur_vente', coalesce(sum(r.vente), 0),
      'sans_prix', case when v_achats then coalesce(sum(r.sans_prix), 0) end, 'prix_actuel', case when v_achats then coalesce(sum(r.prix_actuel), 0) end,
      'rayons', coalesce(jsonb_agg(jsonb_build_object(
                  'nom', coalesce((select case when c.parent_id is null then '' else (select coalesce(q.nom_fr, q.nom_ar) || ' › ' from public.categories q where q.boutique_id = c.boutique_id and q.id = c.parent_id) end
                                          || coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p_boutique_id and c.id = r.categorie_id), 'Sans rayon'),
                  'versions', r.versions, 'pieces', r.pieces, 'valeur_achat', case when v_achats then coalesce(r.achat, 0) end, 'valeur_vente', r.vente,
                  'sans_prix', case when v_achats then r.sans_prix end) order by case when v_achats then coalesce(r.achat, 0) else r.vente end desc), '[]'::jsonb)) from r);
end;
$$;
comment on function public.gestion_stock_au(uuid, date, uuid) is 'Le stock au soir d''un jour passé, rayon par rayon, au prix d''achat hors taxe connu ce jour-là (direction et comptable).';

-- Le détail, version par version, pour un tableur : tracé comme tout export.
create function public.gestion_export_stock_au(p_boutique_id uuid, p_le date, p_lieu uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lieu   uuid;
  v_fin    timestamptz;
  v_achats boolean;
  v_lignes jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  v_lieu := private.lieu_regarde(p_boutique_id, p_lieu);
  v_fin := private.fin_du_jour(p_le);
  v_achats := private.achats_actif(p_boutique_id);
  select coalesce(jsonb_agg(jsonb_build_object(
           'rayon', x.rayon, 'produit', x.nom, 'declinaison', x.libelle, 'reference', x.sku, 'code_barres', x.code_barres,
           'a_vendre', x.a_vendre, 'promises', x.promises, 'en_livraison', x.en_livraison, 'pieces', x.pieces,
           'vente', x.vente, 'valeur_vente', x.pieces * x.vente)
         || case when v_achats then jsonb_build_object('achat', x.achat, 'valeur_achat', x.pieces * x.achat) else '{}'::jsonb end
         order by x.rayon nulls last, x.nom, x.position, x.sku), '[]'::jsonb) into v_lignes
    from (select s.*, s.a_vendre + s.promises + s.en_livraison as pieces, v.sku, v.code_barres, v.position, v.prix_millimes as vente, coalesce(p.nom_fr, p.nom_ar) as nom,
                 private.libelle_variante(p_boutique_id, p.id, v.options) as libelle, coalesce(c.nom_fr, c.nom_ar) as rayon
            from private.stock_au(p_boutique_id, v_fin, v_lieu) s
            join public.variantes v on v.boutique_id = p_boutique_id and v.id = s.variante_id
            join public.produits p on p.boutique_id = p_boutique_id and p.id = v.produit_id
            left join public.categories c on c.boutique_id = p_boutique_id and c.id = p.categorie_id
           where s.a_vendre + s.promises + s.en_livraison > 0) x;
  perform private.console_trace(auth.uid(), p_boutique_id, 'export.stock_au', null, null, jsonb_build_object('lignes', jsonb_array_length(v_lignes), 'le', p_le));
  return v_lignes;
end;
$$;
comment on function public.gestion_export_stock_au(uuid, date, uuid) is 'Le détail du stock au soir d''un jour passé, une ligne par version (direction et comptable). Tracé.';

revoke execute on function private.stock_au(uuid, timestamptz, uuid), private.fin_du_jour(date) from public, anon, authenticated;
revoke execute on function public.gestion_stock_au(uuid, date, uuid), public.gestion_export_stock_au(uuid, date, uuid) from public, anon;
grant execute on function public.gestion_stock_au(uuid, date, uuid), public.gestion_export_stock_au(uuid, date, uuid) to authenticated;
