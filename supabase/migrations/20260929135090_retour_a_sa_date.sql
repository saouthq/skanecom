-- =====================================================================
-- SkanEcom — UN RETOUR COMPTE LE MOIS OÙ IL EST FAIT
-- =====================================================================
--
-- Alpha, mourad N069. Le 4 janvier, un client rapporte une pièce vendue en décembre : la marge
-- et le livré de DÉCEMBRE baissaient. Le mois était pourtant fini, relu, donné au comptable ; et
-- la TVA du mois, elle, comptait déjà ce retour en janvier. Deux pages, deux vérités.
--
-- LA RÈGLE, la même que la TVA (private.tva_retours) : une vente compte le mois où elle est
-- livrée, un remboursement le mois où il est fait, le prix d'achat d'une pièce revenue au stock
-- le mois où elle revient. Un mois fini ne bouge plus.
-- (Le tableau de bord garde la sienne : « les commandes de la période, et ce qu'elles sont
-- devenues ».)
--
-- AU PASSAGE, LES REMISES. Les marges comptaient une vente à son prix d'avant code promo : 25 %
-- de remise accordés, et la marge ne le voyait pas. Une remise accordée baisse maintenant la vente ;
-- un avoir n'en est pas une (private.regle_par_avoir : le client a payé avec).

create index commande_remboursements_le on public.commande_remboursements (boutique_id, created_at);
create index commande_retours_le on public.commande_retours (boutique_id, created_at);

-- Les remboursements d'une commande d'avant leur journal (…_argent_vrai) n'ont pas de date : ils
-- restent au mois de la livraison.
create function private.rembourse_sans_date(p_c public.commandes)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_c.rembourse_millimes = 0 then 0 else
           greatest(0, p_c.rembourse_millimes - coalesce((select sum(x.montant_millimes) from public.commande_remboursements x
                                                            where x.boutique_id = p_c.boutique_id and x.commande_id = p_c.id), 0))::bigint end;
$$;

create or replace function private.livre_du_mois(p_boutique_id uuid, p_mois date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  with b as (
    select p_mois::timestamp at time zone 'Africa/Tunis' as debut,
           ((p_mois + interval '1 month')::date)::timestamp at time zone 'Africa/Tunis' as fin
  )
  select (
    coalesce((select sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - private.rembourse_sans_date(c))
                from public.commandes c, b
               where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.livree_at >= b.debut and c.livree_at < b.fin), 0)
    -- Rendu ce mois-ci, quel que soit le mois de la vente (jamais avant elle).
    - coalesce((select sum(x.montant_millimes)
                  from public.commande_remboursements x
                  join public.commandes c on c.boutique_id = x.boutique_id and c.id = x.commande_id and c.statut = 'livree', b
                 where x.boutique_id = p_boutique_id
                   and greatest(x.created_at, c.livree_at) >= b.debut and greatest(x.created_at, c.livree_at) < b.fin), 0))::bigint;
$$;

-- ---------------------------------------------------------------------
-- La marge, mois par mois : des mouvements datés (ventes, remboursements, pièces revenues)
-- ---------------------------------------------------------------------
create function private.marges_mois(p_boutique_id uuid, p_debut date)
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
           count(*) filter (where l.cout_unite is not null and l.tva is null) as sans_tva,
           coalesce(sum(l.cout_unite * l.quantite), 0) as cout
      from c join l on l.id = c.id
     group by c.id, c.echange, c.mois, c.remise, c.sans_date, c.credit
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
    select m.mois, o.ventes, o.couvertes, o.base,
           least(o.plafond, sum(m.montant) over w) as apres,
           least(o.plafond, coalesce(sum(m.montant) over (partition by m.id order by m.le nulls first, m.rendu rows between unbounded preceding and 1 preceding), 0)) as avant
      from moins m join o on o.id = m.id
     where o.ventes > 0
    window w as (partition by m.id order by m.le nulls first, m.rendu rows unbounded preceding)
  ), mouvements as (
    select o.mois, o.ventes, o.couvertes, o.base, o.sans_tva, o.cout, case when o.echange then 0 else 1 end as commandes from o
    union all
    -- Au prorata de la part dont le prix d'achat est connu.
    select u.mois, u.avant - u.apres,
           round(u.avant * u.couvertes / u.ventes) - round(u.apres * u.couvertes / u.ventes),
           round(u.avant * u.base / u.ventes) - round(u.apres * u.base / u.ventes), 0, 0, 0 from cumul u
    union all
    -- Une pièce revenue au stock ne coûte plus rien (…_argent_vrai).
    select greatest(c.mois, private.mois_tunis(coalesce(r.arrivee_le, r.created_at))), 0, 0, 0, 0, - l.cout_unite * r.quantite, 0
      from public.commande_retours r join l on l.ligne_id = r.ligne_id join c on c.id = l.id
     where r.boutique_id = p_boutique_id and r.remis_en_stock and l.cout_unite is not null
  )
  select v.mois, sum(v.ventes)::bigint, sum(v.couvertes)::bigint, sum(v.base)::bigint, sum(v.sans_tva)::bigint, sum(v.cout)::bigint, sum(v.commandes)::bigint
    from mouvements v where v.mois >= p_debut group by v.mois;
$$;

create or replace function public.gestion_marges(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_debut  date := (date_trunc('month', now() at time zone 'Africa/Tunis') - interval '11 months')::date;
  v_defaut smallint := private.tva_defaut(p_boutique_id);
begin
  perform private.achats_exige(p_boutique_id);
  return jsonb_build_object(
    'tva_defaut', v_defaut,
    'mois', coalesce((
      select jsonb_agg(jsonb_build_object(
               'mois', to_char(m.mois, 'YYYY-MM'),
               'ventes', coalesce(x.ventes, 0), 'ventes_couvertes', coalesce(x.couvertes, 0), 'base', coalesce(x.base, 0),
               'sans_tva', coalesce(x.sans_tva, 0), 'cout', coalesce(x.cout, 0), 'commandes', coalesce(x.commandes, 0)) order by m.mois)
        from generate_series(v_debut, (now() at time zone 'Africa/Tunis')::date, interval '1 month') m(mois)
        left join private.marges_mois(p_boutique_id, v_debut) x on x.mois = m.mois::date), '[]'::jsonb),
    'produits', coalesce((
      select jsonb_agg(t order by (t ->> 'marge')::bigint desc)
        from (select jsonb_build_object('produit_id', l.produit_id, 'produit', max(l.produit),
                       'pieces', sum(l.quantite), 'ventes', sum(l.total), 'base', sum(l.base),
                       'sans_tva', count(*) filter (where l.tva is null),
                       'marge', sum(l.base - l.cout)) as t
                -- Une pièce rapportée n'est plus vendue ; revenue au stock, elle ne coûte plus rien (échange compris).
                from (select v.produit_id, cl.produit_nom as produit, cl.quantite - r.rendues as quantite, n.total,
                             k.cout_unitaire_millimes * (cl.quantite - r.remises) as cout, t.tva, private.ht_de(n.total, t.tva) as base
                        from public.commandes c
                        join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
                        join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
                        join public.variantes v on v.boutique_id = cl.boutique_id and v.id = cl.variante_id
                       cross join lateral (select private.tva_ligne(cl.boutique_id, cl.tva, cl.variante_id, v_defaut) as tva) t
                       cross join lateral (select coalesce(sum(x.quantite), 0)::integer as rendues, coalesce(sum(x.quantite) filter (where x.remis_en_stock), 0)::integer as remises
                                             from public.commande_retours x where x.boutique_id = cl.boutique_id and x.ligne_id = cl.id) r
                       cross join lateral (select round(cl.total_ligne_millimes * private.part_payee(c) * (cl.quantite - r.rendues) / cl.quantite)::bigint as total) n
                       where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.livree_at > now() - interval '90 days') l
               group by l.produit_id
               order by sum(l.base - l.cout) desc
               limit 10) s), '[]'::jsonb),
    'stock', (
      select jsonb_build_object(
               'valeur_achat', coalesce(sum(greatest(v.stock, 0) * c.prix_achat_millimes) filter (where c.variante_id is not null), 0),
               'valeur_vente', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes), 0),
               'valeur_vente_couverte', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes) filter (where c.variante_id is not null), 0),
               'pieces', coalesce(sum(greatest(v.stock, 0)), 0),
               'declinaisons_sans_cout', count(*) filter (where c.variante_id is null and v.stock > 0))
        from public.variantes v
        left join public.couts_variantes c on c.boutique_id = v.boutique_id and c.variante_id = v.id
       where v.boutique_id = p_boutique_id and v.actif));
end;
$$;

revoke execute on function private.rembourse_sans_date(public.commandes), private.marges_mois(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- La carte « Marge » d'une commande : la remise y compte aussi ; et le mois qui commence
-- ---------------------------------------------------------------------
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

select pg_temp.retouche('public.gestion_marge_commande(uuid, text)',
  'select round(cl.total_ligne_millimes::numeric * (cl.quantite - r.rendues) / cl.quantite)::bigint as total',
  'select round(cl.total_ligne_millimes * private.part_payee(c) * (cl.quantite - r.rendues) / cl.quantite)::bigint as total');

-- Un mois qui commence par un gros retour : le livré peut être sous zéro, pas la projection.
select pg_temp.retouche('public.gestion_objectif(uuid)',
  $a$round(v_livre::numeric / greatest(v_ecoules - 0.5, 0.5) * v_jours)::bigint$a$,
  $b$greatest(0, round(v_livre::numeric / greatest(v_ecoules - 0.5, 0.5) * v_jours))::bigint$b$);
