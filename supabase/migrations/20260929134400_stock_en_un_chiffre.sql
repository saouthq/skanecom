-- =====================================================================
-- Le stock se tape comme on le compte
--
-- Une commerçante de l'alpha (23/12, au téléphone) : quatre pièces par
-- taille à la création, alors qu'elle a 2 S, 4 M et 3 L. Pour corriger le
-- S, il fallait ouvrir « Mouvement de stock », deviner « Inventaire »
-- (« Réception » est coché d'office : son 2 s'est ajouté), et recommencer
-- pour chaque taille. Et « Dupliquer » rendait une copie à zéro pièce :
-- refaire l'article était plus rapide.
--
-- · gestion_stock_a_corriger : ce qu'il doit y avoir sur l'étagère, taille
--   par taille (et lieu par lieu) : la fiche le montre dans des cases, et
--   le chiffre retapé passe par l'inventaire, qui fait le mouvement.
-- · gestion_copier_stock : la copie d'un article reçoit, si on le demande,
--   le même nombre de pièces ; un mouvement par taille, au journal. Une
--   copie qui a déjà bougé n'est plus touchée : redemander ne double rien.
-- =====================================================================

create function public.gestion_stock_a_corriger(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lieux boolean := coalesce((private.reglage(p_boutique_id, 'stock.lieux') #>> '{}')::boolean, false)
                     and exists (select 1 from public.lieux_stock l where l.boutique_id = p_boutique_id);
begin
  perform private.catalogue_exige(p_boutique_id);
  if not exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id) then
    return '[]'::jsonb;
  end if;
  if v_lieux then
    return coalesce((
      with res as (select * from private.stock_reserve_lieux(p_boutique_id))
      select jsonb_agg(jsonb_build_object(
               'variante_id', v.id, 'lieu_id', l.id, 'lieu', l.nom,
               'etagere', coalesce(s.quantite, 0) + coalesce(r.reserve, 0), 'promis', coalesce(r.reserve, 0))
             order by l.position, l.created_at, v.position, v.sku)
        from public.variantes v
        cross join public.lieux_stock l
        left join public.stock_lieux s on s.boutique_id = v.boutique_id and s.lieu_id = l.id and s.variante_id = v.id
        left join res r on r.variante_id = v.id and r.lieu_id = l.id
       where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id and l.boutique_id = p_boutique_id), '[]'::jsonb);
  end if;
  return coalesce((
    with res as (select * from private.stock_reserve(p_boutique_id))
    select jsonb_agg(jsonb_build_object(
             'variante_id', v.id, 'lieu_id', null, 'lieu', null,
             'etagere', v.stock + coalesce(r.reserve, 0), 'promis', coalesce(r.reserve, 0))
           order by v.position, v.sku)
      from public.variantes v
      left join res r on r.variante_id = v.id
     where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id), '[]'::jsonb);
end;
$$;

create function public.gestion_copier_stock(p_boutique_id uuid, p_de uuid, p_vers uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nom    text;
  v_pieces integer := 0;
  e record;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select coalesce(p.nom_fr, p.nom_ar) into v_nom from public.produits p where p.boutique_id = p_boutique_id and p.id = p_de;
  if v_nom is null or not exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = p_vers) then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;
  if p_de = p_vers or exists (
       select 1 from public.stock_mouvements m
         join public.variantes v on v.boutique_id = m.boutique_id and v.id = m.variante_id
        where m.boutique_id = p_boutique_id and v.produit_id = p_vers) then
    return 0;
  end if;
  for e in
    select b.id, a.stock
      from public.variantes a
      join public.variantes b on b.boutique_id = a.boutique_id and b.produit_id = p_vers and b.options = a.options
     where a.boutique_id = p_boutique_id and a.produit_id = p_de and a.stock > 0
     order by b.position
  loop
    perform public.gestion_mouvement_stock(p_boutique_id, e.id, 'reception', e.stock, left('Stock de départ, repris de « ' || v_nom || ' »', 300));
    v_pieces := v_pieces + e.stock;
  end loop;
  return v_pieces;
end;
$$;

revoke all on function public.gestion_stock_a_corriger(uuid, uuid) from public, anon;
revoke all on function public.gestion_copier_stock(uuid, uuid, uuid) from public, anon;
grant execute on function public.gestion_stock_a_corriger(uuid, uuid) to authenticated, service_role;
grant execute on function public.gestion_copier_stock(uuid, uuid, uuid) to authenticated, service_role;
