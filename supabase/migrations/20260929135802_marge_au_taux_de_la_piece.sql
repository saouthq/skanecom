-- =====================================================================
-- Un retour quitte la marge au taux de sa pièce (alpha, Mourad N087)
-- =====================================================================
-- Mongi rapporte 259,000 à 19 % et 139,000 à 7 % : 347,554 hors taxe. La TVA
-- du mois et l'avoir le disent ; la marge, elle, retirait 354,077, le taux
-- moyen de toute sa commande : 6,523 de trop sur janvier. Refait exprès sur
-- un mètre ruban à 7 % : 11,226 retirés au lieu de 11,682.
--
-- La marge prend maintenant le hors taxe de chaque remboursement là où la TVA
-- le prend (private.tva_retours). Même prorata, même défaut, pour les pièces
-- dont on ne connaît pas le prix d'achat : une pièce sans prix d'achat, rendue,
-- retirait de la marge une part de celles qui en ont un. Un remboursement suit
-- donc ses pièces ; sans pièce (un geste), il se partage sur la commande.
-- Et quand tout est rendu, il ne reste rien : pas même un millime d'arrondi.
-- =====================================================================

create or replace function private.marges_mois(p_boutique_id uuid, p_debut date)
returns table (mois date, ventes bigint, couvertes bigint, base bigint, sans_tva bigint, cout bigint, commandes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with defaut as (
    select private.tva_defaut(p_boutique_id) as tva, p_debut::timestamp at time zone 'Africa/Tunis' as debut
  ), c as (
    -- Livrées depuis le début, ou d'avant mais rapportées depuis.
    select k.id, k.echange_de is not null as echange, private.mois_tunis(k.livree_at) as mois,
           -- Une remise baisse la vente. Pour un échange, elle vaut les pièces rendues : elles ont déjà
           -- été vendues avec la commande d'origine. Un avoir est un paiement.
           k.remise_millimes - private.regle_par_avoir(k) as remise, private.rembourse_sans_date(k) as sans_date,
           k.echange_credit_millimes as credit
      from public.commandes k, defaut d
     where k.boutique_id = p_boutique_id and k.statut = 'livree'
       and (k.livree_at >= d.debut
            or exists (select 1 from public.commande_remboursements x where x.boutique_id = k.boutique_id and x.commande_id = k.id and x.created_at >= d.debut)
            or exists (select 1 from public.commande_retours r where r.boutique_id = k.boutique_id and r.commande_id = k.id and coalesce(r.arrivee_le, r.created_at) >= d.debut))
  ), l as (
    select c.id, cl.id as ligne_id, cl.total_ligne_millimes as total, k.cout_unitaire_millimes as cout_unite, cl.quantite,
           private.tva_ligne(cl.boutique_id, cl.tva, cl.variante_id, d.tva) as tva
      from c
      cross join defaut d
      join public.commande_lignes cl on cl.boutique_id = p_boutique_id and cl.commande_id = c.id
      left join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
  ), o as (
    -- La base de la marge : le hors taxe de chaque ligne au taux connu, son TTC sinon.
    select c.id, c.echange, c.mois, c.remise, c.sans_date, sum(l.total) as ventes, sum(l.total) + c.credit as plafond,
           coalesce(sum(l.total) filter (where l.cout_unite is not null), 0) as couvertes,
           coalesce(sum(private.ht_de(l.total, l.tva)) filter (where l.cout_unite is not null), 0) as base,
           sum(private.ht_de(l.total, l.tva)) as ht,
           count(*) filter (where l.cout_unite is not null and l.tva is null) as sans_tva,
           coalesce(sum(l.cout_unite * l.quantite), 0) as cout
      from c join l on l.id = c.id
     group by c.id, c.echange, c.mois, c.remise, c.sans_date, c.credit
  ), rendus as (
    -- Le hors taxe d'un dinar rendu, celui de la TVA du mois (un article sans taux : son TTC).
    select t.remboursement_id, sum(coalesce(t.ht, t.ttc))::numeric / nullif(sum(t.ttc), 0) as hors_taxe
      from private.tva_retours(p_boutique_id, array(select distinct x.commande_id from public.commande_remboursements x join o on o.id = x.commande_id
                                                     where x.boutique_id = p_boutique_id and x.montant_millimes > 0)) t
     group by t.remboursement_id
  ), pieces as (
    -- Et la part dont le prix d'achat est connu : celle de ses pièces ; à défaut, des pièces déjà revenues ce jour-là.
    select x.id, coalesce(sum(z.valeur) filter (where l.cout_unite is not null), 0) / nullif(sum(z.valeur), 0) as couverte,
           coalesce(sum(z.valeur * private.ht_de(l.total, l.tva) / l.total) filter (where l.cout_unite is not null), 0) / nullif(sum(z.valeur * private.ht_de(l.total, l.tva) / l.total), 0) as couverte_ht
      from public.commande_remboursements x
      join o on o.id = x.commande_id
      cross join lateral (
        select r.ligne_id, r.quantite, (r.remboursement_id = x.id or (x.echange_id is not null and r.remboursement_id in (
                 select e.id from public.commande_remboursements e where e.boutique_id = p_boutique_id and e.echange_id = x.echange_id))) is true as a_lui
          from public.commande_retours r where r.boutique_id = p_boutique_id and r.commande_id = x.commande_id and (r.remboursement_id = x.id or r.created_at <= x.created_at)) r
      join l on l.ligne_id = r.ligne_id and l.total > 0
      cross join lateral (select l.total::numeric * r.quantite / l.quantite as valeur) z
     where x.boutique_id = p_boutique_id and x.montant_millimes > 0
       and (r.a_lui or not exists (select 1 from public.commande_retours q where q.boutique_id = p_boutique_id and q.commande_id = x.commande_id
                                    and (q.remboursement_id = x.id or (x.echange_id is not null and q.remboursement_id in (
                                          select e.id from public.commande_remboursements e where e.boutique_id = p_boutique_id and e.echange_id = x.echange_id)))))
     group by x.id
  ), moins as (
    -- Ce qui sort des ventes, dans l'ordre : la remise et le remboursé sans date avec la vente, puis
    -- chaque remboursement à sa date. Les frais de livraison rendus n'en font pas partie : on ne
    -- retire jamais plus que ce qui a été vendu (pièces rendues en échange comprises : elles aussi
    -- se remboursent, si la commande d'échange revient à son tour).
    select o.id, o.mois, null::timestamptz as le, null::uuid as rendu, o.remise + o.sans_date as montant from o where o.remise + o.sans_date > 0
    union all
    select o.id, greatest(o.mois, private.mois_tunis(x.created_at)), x.created_at, x.id, x.montant_millimes
      from o join public.commande_remboursements x on x.boutique_id = p_boutique_id and x.commande_id = o.id
  ), cumul as (
    select m.id, m.mois, m.le, m.rendu, o.plafond, o.plafond * o.couvertes / o.ventes as plafond_couvertes, o.plafond * o.base / o.ventes as plafond_base,
           least(o.plafond, sum(m.montant) over w) as apres,
           least(o.plafond, coalesce(sum(m.montant) over (partition by m.id order by m.le nulls first, m.rendu rows between unbounded preceding and 1 preceding), 0)) as avant,
           -- D'un dinar qui sort : ce qui a un prix d'achat connu, et son hors taxe.
           coalesce(p.couverte, o.couvertes::numeric / o.ventes) as couverte,
           case when h.hors_taxe is null then o.base::numeric / o.ventes else h.hors_taxe * coalesce(p.couverte_ht, o.base::numeric / nullif(o.ht, 0), 0) end as hors_taxe
      from moins m join o on o.id = m.id
      left join rendus h on h.remboursement_id = m.rendu
      left join pieces p on p.id = m.rendu
     where o.ventes > 0
    window w as (partition by m.id order by m.le nulls first, m.rendu rows unbounded preceding)
  ), sortis as (
    -- En cumul, pour que rien ne se perde à l'arrondi : tout rendu, il ne reste rien.
    select u.*, case when u.apres >= u.plafond then u.plafond_couvertes else least(u.plafond_couvertes, sum((u.apres - u.avant) * u.couverte) over w) end as couvertes,
           case when u.apres >= u.plafond then u.plafond_base else least(u.plafond_base, sum((u.apres - u.avant) * u.hors_taxe) over w) end as base
      from cumul u
    window w as (partition by u.id order by u.le nulls first, u.rendu rows unbounded preceding)
  ), mouvements as (
    select o.mois, o.ventes, o.couvertes, o.base, o.sans_tva, o.cout, case when o.echange then 0 else 1 end as commandes from o
    union all
    select s.mois, s.avant - s.apres, round(coalesce(lag(s.couvertes) over w, 0)) - round(s.couvertes), round(coalesce(lag(s.base) over w, 0)) - round(s.base), 0, 0, 0
      from sortis s window w as (partition by s.id order by s.le nulls first, s.rendu)
    union all
    -- Une pièce revenue au stock ne coûte plus rien (…_argent_vrai).
    select greatest(c.mois, private.mois_tunis(coalesce(r.arrivee_le, r.created_at))), 0, 0, 0, 0, - l.cout_unite * r.quantite, 0
      from public.commande_retours r join l on l.ligne_id = r.ligne_id join c on c.id = l.id
     where r.boutique_id = p_boutique_id and r.remis_en_stock and l.cout_unite is not null
  )
  select v.mois, sum(v.ventes)::bigint, sum(v.couvertes)::bigint, sum(v.base)::bigint, sum(v.sans_tva)::bigint, sum(v.cout)::bigint, sum(v.commandes)::bigint
    from mouvements v where v.mois >= p_debut group by v.mois;
$$;
