-- =====================================================================
-- SkanEcom · le stock montré dit vrai, et le panier sait ce qui reste
-- (testeurs du 23/12 : N015, N001)
-- =====================================================================
-- Deux défauts vécus par les mêmes clients :
--
--   · Karim commande l'avant-dernière valise grise ; la fiche et la carte
--     affichent « Plus que 2 » pendant cinq minutes, chez lui et chez Leïla :
--     les pages de la vitrine se gardent cinq minutes, et une vente ne les
--     renouvelle pas (vider tout le cache d'une boutique à chaque vente
--     coûterait plus qu'une vente). La page demande désormais, une fois
--     affichée, le stock des seules pièces qu'elle montre :
--     public.stock_vitrine. Rien de plus n'est dit qu'avant : le stock exact
--     au seuil d'alerte ou en dessous, 999 (« assez ») au-dessus.
--
--   · Amira demande 999 valises : 188 811 TND s'affichent sans broncher, et le
--     refus n'arrive qu'à la fin, sans dire l'article ni combien il en reste.
--     L'audit du 07/12 cache le vrai stock au public (999 demandées → « il en
--     reste 37 » disait les ventes à un concurrent) ; du coup le panier n'avait
--     plus rien à dire au-dessus du seuil. public.panier_stock le dit au
--     client qui en demande TROP, et à lui seul : appelée par le serveur
--     (jamais par l'API publique), elle compte les stocks qu'elle dévoile, et
--     se tait au-delà de quarante dans l'heure pour un même visiteur (« il n'y
--     en a pas autant »). devis_commande, ouverte à tous, reste comme
--     l'audit l'a voulue.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Le stock des pièces affichées, frais
-- ---------------------------------------------------------------------
create function public.stock_vitrine(p_slug text, p_produits uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(x.produit_id, x.declinaisons), '{}'::jsonb)
    from (
      select v.produit_id,
             jsonb_object_agg(v.id, jsonb_strip_nulls(jsonb_build_object(
               'stock', s.stock,
               'faible', v.stock_faible,
               'precommande', case when s.stock < coalesce(v.quantite_min, 1) then public.precommande_vitrine(v.boutique_id, v.id) end
             ))) as declinaisons
        from plateforme.boutiques b
        join public.produits p on p.boutique_id = b.id and p.publie
        join public.variantes v on v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
       cross join lateral (
         select case when v.stock_public >= 50 and not v.stock_faible then 999 else v.stock_public end as stock) s
       where b.slug = p_slug and b.id in (select private.boutiques_visibles())
         and p.id = any (p_produits[1:60])
       group by v.produit_id
    ) x;
$$;
comment on function public.stock_vitrine(text, uuid[]) is
  'Le stock montré des pièces d''une page (soixante au plus), sans cache : { produit : { déclinaison : { stock, faible, precommande } } }. Exact au seuil d''alerte ou en dessous, 999 au-dessus, comme la vitrine.';
revoke execute on function public.stock_vitrine(text, uuid[]) from public;
grant  execute on function public.stock_vitrine(text, uuid[]) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Ce qui manque à un panier
-- ---------------------------------------------------------------------
alter table private.visiteurs_gestes drop constraint visiteurs_gestes_geste_check;
alter table private.visiteurs_gestes add constraint visiteurs_gestes_geste_check
  check (geste in ('commande', 'lettre', 'code_courriel', 'stock'));

create function public.panier_stock(p_boutique_id uuid, p_lignes jsonb, p_empreinte text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_empreinte bytea := private.empreinte_visiteur(p_boutique_id, p_empreinte);
  v_lignes    jsonb;
  v_devoiles  integer;
  v_deja      integer := 0;
  v_dit       boolean := true;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found', hint = 'boutique';
  end if;

  -- Le même chiffrage que la commande : le panier ne dit jamais autre chose qu'elle.
  select coalesce(jsonb_agg(jsonb_build_object(
           'variante_id', l.l ->> 'variante_id',
           'reste', (l.l ->> 'quantite_disponible')::integer,
           -- Au-dessus du seuil d'alerte, le vrai stock ne se dit pas à la légère.
           'cache', coalesce(v.stock_public >= 50 and not v.stock_faible and jsonb_typeof(l.l -> 'precommande') is distinct from 'object', false)
         ) order by l.n), '[]'::jsonb)
    into v_lignes
    from jsonb_array_elements(private.chiffre_commande(p_boutique_id, p_lignes, null, false) -> 'lignes') with ordinality as l(l, n)
    left join public.variantes v on v.boutique_id = p_boutique_id and v.id = (l.l ->> 'variante_id')::uuid
   where (l.l ->> 'quantite_disponible')::integer < (l.l ->> 'quantite')::integer;

  select count(*) into v_devoiles from jsonb_array_elements(v_lignes) x
   where (x ->> 'cache')::boolean and (x ->> 'reste')::integer > 0;
  if v_devoiles > 0 and v_empreinte is not null then
    delete from private.visiteurs_gestes g
     where g.boutique_id = p_boutique_id and g.geste = 'stock' and g.le < now() - interval '1 day';
    perform pg_advisory_xact_lock(hashtextextended('visiteur:stock:' || encode(v_empreinte, 'hex'), 0));
    select count(*) into v_deja from private.visiteurs_gestes g
     where g.boutique_id = p_boutique_id and g.geste = 'stock' and g.empreinte = v_empreinte and g.le > now() - interval '1 hour';
    v_dit := v_deja + v_devoiles <= 40;
    if v_dit then
      insert into private.visiteurs_gestes (boutique_id, geste, empreinte)
      select p_boutique_id, 'stock', v_empreinte from generate_series(1, v_devoiles);
    end if;
  end if;

  return (select coalesce(jsonb_agg(jsonb_build_object(
            'variante_id', x ->> 'variante_id',
            'reste', case when v_dit or not (x ->> 'cache')::boolean or (x ->> 'reste')::integer = 0 then (x ->> 'reste')::integer end)), '[]'::jsonb)
            from jsonb_array_elements(v_lignes) x);
end;
$$;
comment on function public.panier_stock(uuid, jsonb, text) is
  'Les lignes d''un panier qui dépassent ce qui reste : [{ variante_id, reste }] (0 : plus en vente ; null : moins que demandé, sans dire combien). Réservée au serveur : le stock au-dessus du seuil d''alerte n''est dit qu''à qui en demande trop, quarante fois par heure et par visiteur.';
revoke execute on function public.panier_stock(uuid, jsonb, text) from public, anon, authenticated;
grant  execute on function public.panier_stock(uuid, jsonb, text) to service_role;
