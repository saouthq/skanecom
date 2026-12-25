-- =====================================================================
-- CE QU'UNE PROMOTION A VENDU : commandé d'un côté, livré de l'autre
-- (alpha, Nadia N100, deuxième matin).
--
-- « 8 pièces vendues · 619,900 » : à la main, Nadia trouvait 260,000 de
-- vraiment livrés et payés, et 202 encore chez le livreur. Un colis parti
-- n'est pas vendu : il peut revenir. L'écran dit donc deux chiffres, avec les
-- mots du tableau de bord : ce qui est commandé, et là-dedans ce qui est livré.
--
-- Les mêmes règles partout, soldes, codes et packs :
--   · ni les commandes annulées, ni les colis refusés ;
--   · ni ce que le client a rendu contre de l'argent ;
--   · un échange ne vend rien de plus, et la vente d'origine reste tant que
--     le client a une pièce à la place (`private.pieces_rendues`).
-- Les packs écartaient les refus, mais pas les retours : trois articles
-- rendus et remboursés restaient « 1 commande, 20,000 offerts ». La remise
-- d'un code aussi restait entière quand tout était revenu.
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- La part d'une commande livrée que le client a gardée, en argent : 1, tout ; 0, tout est revenu.
create function private.part_gardee(p_boutique_id uuid, p_commande_id uuid)
returns numeric
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  return coalesce((
    select sum(l.total_ligne_millimes::numeric * (l.quantite - private.pieces_rendues(l.boutique_id, l.id)) / nullif(l.quantite, 0)) / nullif(sum(l.total_ligne_millimes), 0)
      from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = p_commande_id), 1);
end;
$$;
revoke execute on function private.part_gardee(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_soldes(uuid)',
  $a$               'en_route', ventes.pieces_route, 'en_route_millimes', ventes.montant_route)$a$,
  $b$               'en_route', ventes.pieces_route, 'en_route_millimes', ventes.montant_route,
               'livrees', ventes.pieces - ventes.pieces_route, 'livrees_millimes', ventes.montant - ventes.montant_route)$b$);

select pg_temp.retouche('public.gestion_codes_promo(uuid)',
  $a$             coalesce(sum(o.remise_millimes) filter (where o.statut not in ('annulee', 'refusee')), 0) as remises,$a$,
  $b$             -- Ce que le client a gardé ; tout rendu, il n'y a ni vente ni remise. La livraison offerte, elle, l'a été.
             (count(o.id) filter (where o.statut not in ('annulee', 'refusee') and g.part > 0))::integer as commandees,
             (count(o.id) filter (where o.statut = 'livree' and g.part > 0))::integer                    as livrees,
             coalesce(sum(case when c.type = 'livraison' then o.remise_millimes else round(o.remise_millimes * g.part) end)
                        filter (where o.statut not in ('annulee', 'refusee')), 0)::bigint as remises,$b$,
  $a$             coalesce(sum(o.total_millimes)  filter (where o.statut = 'livree'), 0)   as encaisse,$a$,
  $b$             coalesce(sum(o.total_millimes - o.rembourse_millimes - private.rendu_apres_echange(o.boutique_id, o.id))
                        filter (where o.statut = 'livree'), 0) as encaisse,$b$,
  $a$        left join public.commandes o on o.boutique_id = c.boutique_id and o.code_promo_id = c.id
$a$, $b$        left join public.commandes o on o.boutique_id = c.boutique_id and o.code_promo_id = c.id
        cross join lateral (select case when o.statut = 'livree' then private.part_gardee(o.boutique_id, o.id) else 1 end as part offset 0) g
$b$,
  $a$s.ventes, s.encaisse, s.derniere, s.a_servi,$a$, $b$s.ventes, s.encaisse, s.derniere, s.a_servi, s.commandees, s.livrees,$b$,
  $a$        'ventes_millimes',  coalesce(sum(l.ventes), 0)),$a$,
  $b$        'ventes_millimes',  coalesce(sum(l.ventes), 0),
        'commandees',       coalesce(sum(l.commandees), 0),
        'livrees',          coalesce(sum(l.livrees), 0),
        'encaisse_millimes', coalesce(sum(l.encaisse), 0)),$b$,
  $a$        'encaisse_millimes', l.encaisse,$a$,
  $b$        'commandees', l.commandees, 'livrees', l.livrees, 'encaisse_millimes', l.encaisse,$b$);

select pg_temp.retouche('public.gestion_lots(uuid)',
  $a$               -- Ses ventes : les commandes (ni annulées, ni refusées) dont une ligne l'a pris.
               'commandes', (select count(distinct cl.commande_id)::integer
                               from public.commande_lignes cl
                               join public.commandes c on c.boutique_id = cl.boutique_id and c.id = cl.commande_id
                              where cl.boutique_id = l.boutique_id and cl.lot_id = l.id and c.statut not in ('annulee', 'refusee')),
               'remises_millimes', (select coalesce(sum(cl.remise_lot_millimes), 0)
                                      from public.commande_lignes cl
                                      join public.commandes c on c.boutique_id = cl.boutique_id and c.id = cl.commande_id
                                     where cl.boutique_id = l.boutique_id and cl.lot_id = l.id and c.statut not in ('annulee', 'refusee')))
$a$, $b$               'commandes', ventes.commandees, 'livrees', ventes.livrees,
               'ventes_millimes', ventes.montant, 'livrees_millimes', ventes.livre, 'remises_millimes', ventes.remises)
$b$,
  $a$        from public.lots l where l.boutique_id = p_boutique_id), '[]'::jsonb),$a$,
  $b$        from public.lots l
        -- Ses ventes : ce que les clients en ont gardé, ni annulé, ni refusé, ni rendu (la règle des soldes, …_commandees_et_livrees).
        cross join lateral (
          select (count(distinct cl.commande_id) filter (where g.part > 0))::integer as commandees,
                 (count(distinct cl.commande_id) filter (where g.part > 0 and c.statut = 'livree'))::integer as livrees,
                 coalesce(sum(round(cl.total_ligne_millimes * g.part)), 0)::bigint as montant,
                 coalesce(sum(round(cl.total_ligne_millimes * g.part)) filter (where c.statut = 'livree'), 0)::bigint as livre,
                 coalesce(sum(round(cl.remise_lot_millimes * g.part)), 0)::bigint as remises
            from public.commande_lignes cl
            join public.commandes c on c.boutique_id = cl.boutique_id and c.id = cl.commande_id
            cross join lateral (select case when c.statut = 'livree' then (cl.quantite - private.pieces_rendues(cl.boutique_id, cl.id))::numeric / nullif(cl.quantite, 0) else 1 end as part offset 0) g
           where cl.boutique_id = l.boutique_id and cl.lot_id = l.id and c.statut not in ('annulee', 'refusee') and c.echange_de is null
        ) ventes
       where l.boutique_id = p_boutique_id), '[]'::jsonb),$b$);
