-- =====================================================================
-- CE QUE LES SOLDES ONT VENDU, SUITE (alpha, Nadia N100, relecture). Une
-- robe soldée échangée contre un pull, puis le pull rendu et remboursé : la
-- cliente n'a plus rien, et la robe restait « vendue ». Les retours d'un
-- échange se notent sur la commande d'échange ; la vente, elle, est sur la
-- première. On suit donc la pièce d'échange en échange, jusqu'à la dernière.
--
-- Et Nadia avait compté « vraiment livrés et payés » d'un côté, « encore en
-- route » de l'autre. L'écran dit maintenant la part qui est en route : elle
-- peut encore être refusée, et sortir des ventes.
--
-- Pour un code promo, la même suite, en argent : ce qui a été rendu sur
-- l'échange, moins ce que l'échange avait encaissé en plus.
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

-- Les pièces d'une ligne que le client n'a plus, ni elles, ni une autre à leur place.
create function private.pieces_rendues(p_boutique_id uuid, p_ligne_id uuid)
returns integer
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  t          record;
  v_rendues  integer := 0;
  v_donnees  integer;
  v_revenues integer;
begin
  for t in
    select r.quantite, coalesce(x.mode, '') as mode, x.echange_id
      from public.commande_retours r
      left join public.commande_remboursements x on x.boutique_id = r.boutique_id and x.id = r.remboursement_id
     where r.boutique_id = p_boutique_id and r.ligne_id = p_ligne_id
  loop
    if t.mode <> 'echange' then
      v_rendues := v_rendues + t.quantite;
    elsif t.echange_id is not null then
      -- Les pièces reçues à la place : la part qui est revenue à son tour. Une sur deux
      -- écharpes données contre une robe : il lui en reste une, la vente tient.
      select sum(l.quantite), sum(private.pieces_rendues(p_boutique_id, l.id)) into v_donnees, v_revenues
        from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = t.echange_id;
      v_rendues := v_rendues + coalesce(t.quantite * v_revenues / nullif(v_donnees, 0), 0);
    end if;
  end loop;
  return v_rendues;
end;
$$;
revoke execute on function private.pieces_rendues(uuid, uuid) from public, anon, authenticated, service_role;

-- L'argent rendu sur les échanges d'une commande, au-delà de ce qu'ils avaient encaissé en plus.
create function private.rendu_apres_echange(p_boutique_id uuid, p_commande_id uuid)
returns bigint
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  return coalesce((
    with recursive e as (
      select c.id, c.statut, c.total_millimes, c.rembourse_millimes from public.commandes c
       where c.boutique_id = p_boutique_id and c.echange_de = p_commande_id
      union all
      select c.id, c.statut, c.total_millimes, c.rembourse_millimes from e
        join public.commandes c on c.boutique_id = p_boutique_id and c.echange_de = e.id
    )
    select greatest(sum(e.rembourse_millimes - e.total_millimes), 0) from e where e.statut = 'livree'), 0)::bigint;
end;
$$;
revoke execute on function private.rendu_apres_echange(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_soldes(uuid)',
  $a$'vendues', ventes.pieces, 'ventes_millimes', ventes.montant)$a$,
  $b$'vendues', ventes.pieces, 'ventes_millimes', ventes.montant,
               -- Dans ces ventes, ce que le client n'a pas encore reçu.
               'en_route', ventes.pieces_route, 'en_route_millimes', ventes.montant_route)$b$,
  $a$          select coalesce(sum(cl.quantite - rt.rendues), 0) as pieces,
                 coalesce(sum(round(cl.total_ligne_millimes::numeric * (cl.quantite - rt.rendues) / nullif(cl.quantite, 0))), 0)::bigint as montant
            from$a$,
  $b$          select coalesce(sum(cl.quantite - rt.rendues), 0) as pieces,
                 coalesce(sum(round(cl.total_ligne_millimes::numeric * (cl.quantite - rt.rendues) / nullif(cl.quantite, 0))), 0)::bigint as montant,
                 coalesce(sum(cl.quantite) filter (where o.statut <> 'livree'), 0) as pieces_route,
                 coalesce(sum(cl.total_ligne_millimes) filter (where o.statut <> 'livree'), 0)::bigint as montant_route
            from$b$,
  $a$            -- Rapportées et remboursées ; contre une autre pièce (« echange »), la vente reste.
            cross join lateral (select coalesce(sum(t.quantite), 0)::integer as rendues
                                  from public.commande_retours t
                                  left join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id
                                 where t.boutique_id = cl.boutique_id and t.ligne_id = cl.id and coalesce(x.mode, '') <> 'echange') rt$a$,
  $b$            -- Rapportées et remboursées ; contre une autre pièce, la vente reste tant qu'il a cette autre pièce.
            cross join lateral (select private.pieces_rendues(cl.boutique_id, cl.id) as rendues offset 0) rt$b$);

select pg_temp.retouche('public.gestion_codes_promo(uuid)',
  $a$coalesce(sum(o.total_millimes - o.rembourse_millimes) filter (where o.statut not in ('annulee', 'refusee')), 0) as ventes$a$,
  $b$coalesce(sum(o.total_millimes - o.rembourse_millimes - case when o.statut = 'livree' then private.rendu_apres_echange(o.boutique_id, o.id) else 0 end)
                        filter (where o.statut not in ('annulee', 'refusee')), 0) as ventes$b$);
