-- =====================================================================
-- SkanEcom — UN MAGASIN À LA FOIS (alpha, Mourad, N045 et N047)
-- =====================================================================
--
-- OUVRIR GABÈS SANS FERMER SFAX. « En ouvrant Gabès au retrait, l'écran me propose
-- l'adresse de Sfax ; une fois Gabès enregistré, la vitrine dit "à Gabès" tout court :
-- Sfax n'est plus proposé, et personne ne me l'a dit. » L'adresse des réglages est celle
-- d'un de ses lieux : en ouvrant le premier magasin, on dit duquel (`garder`), et il s'ouvre
-- avec, dans le même geste. Sinon, la réponse nomme l'adresse qui ne sert plus.
--
-- LE STOCK DE SON MAGASIN. « Tarek ne tient que Gabès ; son écran lui dit 105 046 pièces et
-- 5 072 790 TND, le stock de toute l'entreprise. » Les chiffres du stock (l'aperçu, tout le
-- stock, « à réassortir » d'Aujourd'hui) se lisent pour un lieu : le sien, quand on ne
-- travaille qu'à un ; celui qu'on choisit, pour la direction. Un article compte dans un lieu
-- dès qu'il y a été rangé une fois : ce que Gabès n'a jamais tenu n'y est pas « en rupture ».
-- Les quantités des autres lieux se lisent toujours, article par article : « on l'a à Sfax ».
--
-- Sans deux lieux nommés, rien ne change.

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;


-- ---------------------------------------------------------------------
-- Ouvrir un magasin au retrait
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_regler_retrait_lieu(uuid, uuid, boolean, jsonb)',
  $a$  v_venir     integer;
begin$a$,
  $b$  v_venir     integer;
  -- L'adresse des réglages, si c'est encore là que les clients retirent (aucun lieu ouvert).
  v_ancienne  jsonb := case when private.magasins_ouverts(p_boutique_id) is null then private.magasin(p_boutique_id) end;
  v_garder    uuid := case when v_r ->> 'garder' ~ '^[0-9a-f-]{36}$' then (v_r ->> 'garder')::uuid end;
  v_garde     text;
begin$b$,
  -- Fermé : dire ce que les clients voient maintenant (l'adresse des réglages, ou plus rien).
  $a$    return jsonb_build_object('nom', v_l.nom, 'ouvert', false);$a$,
  $b$    return jsonb_build_object('nom', v_l.nom, 'ouvert', false,
      'reste', case when private.magasins_ouverts(p_boutique_id) is null then
                 (select (m ->> 'adresse') || ', ' || (m ->> 'ville') from private.magasin(p_boutique_id) m) end);$b$,
  $a$  return jsonb_build_object('nom', v_l.nom, 'ouvert', true, 'ville', v_ville);$a$,
  $b$  -- L'adresse des réglages était celle d'un autre lieu : il s'ouvre avec, elle ne se perd pas.
  if v_ancienne is not null and v_garder is not null and v_garder <> p_lieu_id then
    update public.lieux_stock x set
      retrait = true, adresse = coalesce(x.adresse, v_ancienne ->> 'adresse'), ville = coalesce(x.ville, v_ancienne ->> 'ville'),
      horaires = coalesce(x.horaires, nullif(btrim(v_ancienne ->> 'horaires'), '')),
      delai_heures = coalesce((v_ancienne ->> 'delai_heures')::smallint, x.delai_heures),
      delai_transfert_heures = greatest(x.delai_transfert_heures, coalesce((v_ancienne ->> 'delai_heures')::smallint, x.delai_heures))
     where x.boutique_id = p_boutique_id and x.id = v_garder
    returning x.nom into v_garde;
    if v_garde is null then
      raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
    end if;
    perform private.console_trace(auth.uid(), p_boutique_id, 'lieu.retrait_ouvert', v_garde, null, jsonb_build_object('adresse', v_ancienne ->> 'adresse', 'ville', v_ancienne ->> 'ville'));
  end if;
  return jsonb_build_object('nom', v_l.nom, 'ouvert', true, 'ville', v_ville, 'aussi', v_garde,
    -- (elle n'est reprise par aucun lieu : elle n'est plus proposée, et l'écran le dit)
    'ne_sert_plus', case when v_ancienne is not null and v_garde is null and lower(btrim(v_ancienne ->> 'adresse')) <> lower(v_adresse)
                         then (v_ancienne ->> 'adresse') || ', ' || (v_ancienne ->> 'ville') end);$b$);


-- ---------------------------------------------------------------------
-- L'aperçu du stock, pour un lieu
-- ---------------------------------------------------------------------
-- Le lieu qu'on regarde : le sien ; celui qu'on demande, s'il est de la boutique ; null, tous.
create function private.lieu_regarde(p_boutique_id uuid, p_lieu uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.choix_lieux(p_boutique_id) is not null then
    coalesce(private.mon_lieu(p_boutique_id), (select x.id from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu)) end;
$$;
revoke execute on function private.lieu_regarde(uuid, uuid) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_stock_tableau(uuid)',
  'gestion_stock_tableau(p_boutique_id uuid)', 'gestion_stock_tableau(p_boutique_id uuid, p_lieu uuid DEFAULT NULL::uuid)',
  $a$  v_depuis timestamptz := now() - interval '60 days';$a$,
  $b$  v_depuis timestamptz := now() - interval '60 days';
  v_lieu   uuid := private.lieu_regarde(p_boutique_id, p_lieu);$b$,
  $a$      select v.id, v.produit_id, v.sku, v.stock, v.seuil_alerte_stock as seuil, v.prix_millimes,$a$,
  $b$      -- (pour un lieu : ses pièces, et ce que les autres ont ; seulement ce qu'il a déjà tenu)
      select v.id, v.produit_id, v.sku, case when v_lieu is null then v.stock else sl.quantite end as stock,
             case when v_lieu is not null then v.stock - sl.quantite end as ailleurs, v.seuil_alerte_stock as seuil, v.prix_millimes,$b$,
  $a$        from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
       where v.boutique_id = p_boutique_id
    ),$a$,
  $b$        from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        left join public.stock_lieux sl on sl.boutique_id = v.boutique_id and sl.variante_id = v.id and sl.lieu_id = v_lieu
       where v.boutique_id = p_boutique_id and (v_lieu is null or sl.variante_id is not null)
    ),$b$,
  $a$and l.variante_id is not null and c.statut not in ('annulee', 'refusee')$a$,
  $b$and l.variante_id is not null and c.statut not in ('annulee', 'refusee') and (v_lieu is null or c.lieu_id = v_lieu)$b$,
  -- Les clients qui attendent un retour attendent le stock en ligne ; un arrivage entre au lieu qui les reçoit.
  $a$       where a.boutique_id = p_boutique_id and a.statut in ('attend', 'a_prevenir') group by a.variante_id$a$,
  $b$       where a.boutique_id = p_boutique_id and v_lieu is null and a.statut in ('attend', 'a_prevenir') group by a.variante_id$b$,
  $a$       where al.boutique_id = p_boutique_id and a.statut = 'attendu'$a$,
  $b$       where al.boutique_id = p_boutique_id and a.statut = 'attendu'
         and (v_lieu is null or exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_lieu and x.recoit_les_arrivages))$b$,
  $a$    res as (select * from private.stock_reserve(p_boutique_id)),$a$,
  $b$    res as (select r.variante_id, r.reserve from private.stock_reserve(p_boutique_id) r where v_lieu is null
            union all
            select r.variante_id, r.reserve from private.stock_reserve_lieux(p_boutique_id) r where r.lieu_id = v_lieu),$b$,
  $a$    select jsonb_build_object(
      'chiffres', ($a$,
  $b$    select jsonb_build_object(
      -- Le lieu regardé (null : toute la boutique), et ceux qu'on peut choisir (null : le sien seul, ou pas deux lieux).
      'lieu', (select jsonb_build_object('id', x.id, 'nom', x.nom) from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_lieu),
      'lieux', case when private.mon_lieu(p_boutique_id) is null then private.choix_lieux(p_boutique_id) end,
      'chiffres', ($b$,
  $a$                 'stock', stock, 'seuil', seuil, 'vendus', vendus, 'attendent', attendent, 'attendu', attendu,$a$,
  $b$                 'stock', stock, 'ailleurs', ailleurs, 'seuil', seuil, 'vendus', vendus, 'attendent', attendent, 'attendu', attendu,$b$,
  $a$c.statut = 'refusee' and private.a_ma_portee(c.boutique_id, c.lieu_id) and not c.stock_reintegre$a$,
  $b$c.statut = 'refusee' and private.a_ma_portee(c.boutique_id, c.lieu_id) and (v_lieu is null or c.lieu_id = v_lieu) and not c.stock_reintegre$b$,
  $a$c.statut in ('a_arbitrer', 'recue') and private.a_ma_portee(c.boutique_id, c.lieu_id) and c.created_at$a$,
  $b$c.statut in ('a_arbitrer', 'recue') and private.a_ma_portee(c.boutique_id, c.lieu_id) and (v_lieu is null or c.lieu_id = v_lieu) and c.created_at$b$);
drop function public.gestion_stock_tableau(uuid);
revoke execute on function public.gestion_stock_tableau(uuid, uuid) from public, anon;
grant  execute on function public.gestion_stock_tableau(uuid, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Tout le stock, pour un lieu
-- ---------------------------------------------------------------------
-- Tous les articles restent là (on cherche ce que l'autre magasin a) ; les totaux, les ruptures, les alertes et la
-- valeur sont ceux du lieu.
select pg_temp.retouche('public.gestion_etat_stock(uuid, text, uuid, text, integer, integer)',
  'p_decalage integer DEFAULT 0)', 'p_decalage integer DEFAULT 0, p_lieu uuid DEFAULT NULL::uuid)',
  $a$  v_q text := nullif(btrim(coalesce(p_recherche, '')), '');$a$,
  $b$  v_q text := nullif(btrim(coalesce(p_recherche, '')), '');
  v_lieu uuid := private.lieu_regarde(p_boutique_id, p_lieu);$b$,
  $a$    res as (select * from private.stock_reserve(p_boutique_id)),$a$,
  $b$    res as (select r.variante_id, r.reserve from private.stock_reserve(p_boutique_id) r where v_lieu is null
            union all
            select r.variante_id, r.reserve from private.stock_reserve_lieux(p_boutique_id) r where r.lieu_id = v_lieu),$b$,
  $a$       where al.boutique_id = p_boutique_id and a.statut = 'attendu'$a$,
  $b$       where al.boutique_id = p_boutique_id and a.statut = 'attendu'
         and (v_lieu is null or exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_lieu and x.recoit_les_arrivages))$b$,
  $a$      select v.id, v.produit_id, v.sku, v.code_barres, v.stock, v.seuil_alerte_stock as seuil,$a$,
  $b$      select v.id, v.produit_id, v.sku, v.code_barres, case when v_lieu is null then v.stock else coalesce(sl.quantite, 0) end as stock,
             v_lieu is null or sl.variante_id is not null as tenu, v.seuil_alerte_stock as seuil,$b$,
  $a$        left join attendu on attendu.variante_id = v.id$a$,
  $b$        left join attendu on attendu.variante_id = v.id
        left join public.stock_lieux sl on sl.boutique_id = v.boutique_id and sl.variante_id = v.id and sl.lieu_id = v_lieu$b$,
  $a$bool_or(v.actif and v.stock = 0) as rupture$a$, $b$bool_or(v.actif and v.tenu and v.stock = 0) as rupture$b$,
  $a$      'total',   (select count(*) from retenus)::int,$a$,
  $b$      'lieu', (select jsonb_build_object('id', x.id, 'nom', x.nom) from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_lieu),
      'total',   (select count(*) from retenus)::int,$b$,
  $a$'attendu', v.attendu, 'seuil', v.seuil, 'actif', v.actif,$a$,
  $b$'attendu', v.attendu, 'seuil', v.seuil, 'actif', v.actif, 'tenu', v.tenu,$b$);
drop function public.gestion_etat_stock(uuid, text, uuid, text, integer, integer);
revoke execute on function public.gestion_etat_stock(uuid, text, uuid, text, integer, integer, uuid) from public, anon;
grant  execute on function public.gestion_etat_stock(uuid, text, uuid, text, integer, integer, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Aujourd'hui : « Stock à réassortir » de son magasin
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  'select v.id, v.sku, v.stock, v.seuil_alerte_stock,', 'select v.id, v.sku, case when v_mien is null then v.stock else sl.quantite end as stock, v.seuil_alerte_stock,',
  'where v_catalogue and v.boutique_id = p_boutique_id and v.actif and v.stock <= v.seuil_alerte_stock',
  E'left join public.stock_lieux sl on sl.boutique_id = v.boutique_id and sl.variante_id = v.id and sl.lieu_id = v_mien\n'
  || E'         where v_catalogue and v.boutique_id = p_boutique_id and v.actif and case when v_mien is null then v.stock else sl.quantite end <= v.seuil_alerte_stock');
