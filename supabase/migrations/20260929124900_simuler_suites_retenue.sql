-- =====================================================================
-- LA DÉMO : LA RETENUE DU LIVREUR NE DÉPASSE JAMAIS CE QU'IL DOIT (30/11)
-- =====================================================================
-- private.simuler_suites retenait, une fois sur cinq, 3 TND par colis sur
-- le versement simulé. Sur des colis à moins de 3 TND, le versement
-- devenait négatif (la contrainte versements_recu_millimes_check le
-- refusait) : un échec au hasard du tirage. La retenue ne s'applique plus
-- que si le montant dû la dépasse.
-- =====================================================================

create or replace function private.simuler_suites(p_boutique_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_aujourd date := (now() at time zone 'Africa/Tunis')::date;
  v_lundi date := date_trunc('week', (now() at time zone 'Africa/Tunis'))::date;
  v_premiere timestamptz;
  g record;
  v_id uuid;
  v_recu bigint;
  v_n integer := 0;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration) then
    raise exception 'Les suites simulées sont réservées aux boutiques de démonstration.' using errcode = '42501';
  end if;
  if exists (select 1 from public.versements v where v.boutique_id = p_boutique_id) then
    return jsonb_build_object('versements', 0, 'deja', true);
  end if;

  -- Le stock, daté comme il s'est passé.
  update public.stock_mouvements m
     set created_at = case when m.delta < 0 then c.created_at
                           else coalesce(c.cloturee_at, c.updated_at, c.created_at) end
    from public.commandes c
   where m.boutique_id = p_boutique_id and c.boutique_id = p_boutique_id and c.id = m.commande_id;
  select min(c.created_at) into v_premiere from public.commandes c where c.boutique_id = p_boutique_id;
  if v_premiere is not null then
    update public.stock_mouvements m
       set created_at = v_premiere - interval '1 day' - make_interval(mins => floor(random() * 300)::integer)
     where m.boutique_id = p_boutique_id and m.commande_id is null and m.motif = 'reception' and m.created_at > v_premiere;
  end if;

  -- Les versements : par livreur et par semaine de livraison, avant la semaine en cours.
  for g in
    select (array_agg(nullif(btrim(c.transporteur), '') order by c.livree_at))[1] as transporteur,
           date_trunc('week', c.livree_at at time zone 'Africa/Tunis')::date as semaine,
           array_agg(c.id order by c.livree_at) as ids,
           array_agg(c.numero order by c.livree_at) as numeros,
           sum(c.total_millimes)::bigint as attendu
      from public.commandes c
     where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.mode_paiement = 'cod'
       and c.mode_livraison = 'domicile' and c.livree_at is not null
       and (c.livree_at at time zone 'Africa/Tunis')::date < v_lundi
     group by private.cle_transporteur(c.transporteur), 2
     order by 2
  loop
    -- Le versement arrive en milieu de semaine suivante : pas encore là, la semaine reste à recevoir.
    continue when g.semaine + 9 > v_aujourd;
    -- Une fois sur cinq, le livreur retient ses frais : 3 TND par colis.
    -- Une fois sur cinq, le livreur retient ses frais (3 TND le colis) — jamais plus que ce qu'il doit :
    -- un colis de 2 TND donnait un versement négatif (CI du 30/11, au hasard d'un tirage).
    v_recu := greatest(0, g.attendu - case when random() < 0.2 and g.attendu > 3000 * cardinality(g.ids) then 3000 * cardinality(g.ids) else 0 end);
    insert into public.versements (boutique_id, transporteur, recu_le, attendu_millimes, recu_millimes, reference, numeros, created_at)
    values (p_boutique_id, g.transporteur, least(g.semaine + 9 + floor(random() * 3)::integer, v_aujourd),
            g.attendu, v_recu,
            case when random() < 0.5 then 'VIR-' else 'BRD-' end || to_char(g.semaine, 'YYMMDD') || '-' || lpad(floor(random() * 1000)::text, 3, '0'),
            g.numeros, least(g.semaine + 9, v_aujourd)::timestamptz + interval '10 hours')
    returning id into v_id;
    insert into public.versement_commandes (boutique_id, versement_id, commande_id, montant_millimes)
    select p_boutique_id, v_id, c.id, c.total_millimes
      from public.commandes c where c.boutique_id = p_boutique_id and c.id = any (g.ids);
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('versements', v_n);
end;
$$;
