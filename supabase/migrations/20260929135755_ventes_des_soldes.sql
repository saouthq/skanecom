-- =====================================================================
-- Ce qu'une période de soldes a vendu (alpha, Nadia N100). « Promotion
-- d'hiver : 5 pièces, 417,900 » : dedans, l'échange d'une robe déjà comptée,
-- la robe envoyée pour remplacer la cassée, et les colis refusés. Nadia en
-- avait vendu trois, pour 252,000.
--
-- Une pièce vendue est une pièce que le client a gardée : ni refusée, ni
-- rapportée contre de l'argent. Un échange ne vend rien de plus : la pièce
-- d'origine reste la vente, à son prix, et la commande d'échange n'en est pas
-- une. La même règle pour les ventes d'un code promo et d'un pack, où un colis
-- refusé comptait aussi. (Le nombre d'utilisations d'un code ne bouge pas : un
-- colis refusé l'a bien consommé, c'est ce que compte sa limite.)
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

select pg_temp.retouche('public.gestion_soldes(uuid)',
  $a$          select coalesce(sum(cl.quantite), 0) as pieces, coalesce(sum(cl.total_ligne_millimes), 0) as montant
            from public.commande_lignes cl
            join public.commandes o on o.boutique_id = cl.boutique_id and o.id = cl.commande_id
           where cl.boutique_id = s.boutique_id and o.statut <> 'annulee'$a$,
  $b$          select coalesce(sum(cl.quantite - rt.rendues), 0) as pieces,
                 coalesce(sum(round(cl.total_ligne_millimes::numeric * (cl.quantite - rt.rendues) / nullif(cl.quantite, 0))), 0)::bigint as montant
            from public.commande_lignes cl
            join public.commandes o on o.boutique_id = cl.boutique_id and o.id = cl.commande_id
            -- Rapportées et remboursées ; contre une autre pièce (« echange »), la vente reste.
            cross join lateral (select coalesce(sum(t.quantite), 0)::integer as rendues
                                  from public.commande_retours t
                                  left join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id
                                 where t.boutique_id = cl.boutique_id and t.ligne_id = cl.id and coalesce(x.mode, '') <> 'echange') rt
           where cl.boutique_id = s.boutique_id and o.statut not in ('annulee', 'refusee') and o.echange_de is null$b$);

select pg_temp.retouche('public.gestion_codes_promo(uuid)',
  $a$coalesce(sum(o.remise_millimes) filter (where o.statut <> 'annulee'), 0) as remises$a$,
  $b$coalesce(sum(o.remise_millimes) filter (where o.statut not in ('annulee', 'refusee')), 0) as remises$b$,
  $a$coalesce(sum(o.total_millimes)  filter (where o.statut <> 'annulee'), 0) as ventes$a$,
  $b$coalesce(sum(o.total_millimes - o.rembourse_millimes) filter (where o.statut not in ('annulee', 'refusee')), 0) as ventes$b$);

select pg_temp.retouche('public.gestion_lots(uuid)',
  $a$-- Ses ventes : les commandes (sauf annulées) dont une ligne l'a pris.$a$,
  $b$-- Ses ventes : les commandes (ni annulées, ni refusées) dont une ligne l'a pris.$b$,
  $a$cl.lot_id = l.id and c.statut <> 'annulee'),$a$,
  $b$cl.lot_id = l.id and c.statut not in ('annulee', 'refusee')),$b$,
  $a$cl.lot_id = l.id and c.statut <> 'annulee'))$a$,
  $b$cl.lot_id = l.id and c.statut not in ('annulee', 'refusee')))$b$);
