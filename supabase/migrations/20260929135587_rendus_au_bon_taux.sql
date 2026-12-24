-- =====================================================================
-- SkanEcom · l'argent rendu, au taux de la pièce qui revient
-- =====================================================================
-- La TVA du mois (…_tva_du_mois) cherchait les pièces d'un remboursement sur
-- sa seule commande. Un échange les partage entre deux ventes :
--
--   · une pièce échangée sans écart, puis rapportée : l'argent rendu n'avait
--     plus de taux, et la boutique gardait la TVA d'une vente toute rendue ;
--   · l'écart rendu d'un échange se partageait entre tous les articles de la
--     commande, même ceux que le client a gardés ;
--   · un millime de trop (la proposition du formulaire arrondissait à la pièce)
--     changeait de taux tout le remboursement.
--
-- Chaque remboursement est d'abord partagé entre les ventes qu'il défait, puis
-- entre leurs taux : celui des pièces revenues, jamais plus que ce qui a été
-- vendu à ce taux. La facture simple (…_facture_simple) lit le même calcul :
-- ses avoirs et la TVA du mois disent le même millime. Les mois passés d'une
-- boutique qui a échangé puis remboursé peuvent donc changer un peu.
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

-- ---------------------------------------------------------------------
-- 1. Vente par vente
-- ---------------------------------------------------------------------
-- L'argent rendu, vente par vente. Une pièce échangée puis rapportée : l'échange n'a coûté que l'écart, le reste avait
-- payé la vente d'origine. Les remboursements passent dans l'ordre : l'écart d'abord, puis ce qui avait payé l'ancienne
-- pièce remonte à la vente d'avant, et la livraison de l'échange en dernier : la pièce rapportée seule ne la rend pas.
-- Ce partage ne regarde pas les factures : les faire plus tôt, plus tard, les annuler ou les refaire ne change jamais
-- la part de chacune, et le même argent n'a pas deux avoirs.
-- p_sauf : comme si ce remboursement n'avait pas eu lieu (le défaire change-t-il la part des autres ?).
create function private.parts_rendues(p_boutique_id uuid, p_commande_id uuid, p_sauf uuid default null)
returns table (remboursement_id uuid, le timestamptz, part bigint, report bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_ecart bigint;  -- un échange : ce que ses pièces ont coûté en plus
begin
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id;
  if not found then return; end if;
  if v_c.echange_de is not null then
    v_ecart := greatest(0, v_c.total_millimes - v_c.frais_livraison_millimes + private.regle_par_avoir(v_c));
  end if;
  return query
    with entrees as (
      select r.id, r.created_at as quand, r.montant_millimes::bigint as m
        from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = p_commande_id and r.montant_millimes > 0
           and r.id is distinct from p_sauf
      union all
      select x.remboursement_id, x.le, x.report
        from public.commandes e cross join lateral private.parts_rendues(p_boutique_id, e.id, p_sauf) x
       where e.boutique_id = p_boutique_id and e.echange_de = p_commande_id and x.report > 0
    ), cumul as (select e.*, (sum(e.m) over (order by e.quand, e.id))::bigint as c from entrees e),
    -- Sur tout ce qui est rendu jusque-là, ce qui revient à cette vente : une différence de cumuls.
    parts as (select c.id, c.quand, c.m, case when v_ecart is null then c.m else
                       least(c.c, v_ecart) + greatest(0, c.c - v_ecart - v_c.echange_credit_millimes)
                     - least(c.c - c.m, v_ecart) - greatest(0, c.c - c.m - v_ecart - v_c.echange_credit_millimes) end as p from cumul c)
    select x.id, x.quand, x.p, x.m - x.p from parts x;
end;
$$;
revoke execute on function private.parts_rendues(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Taux par taux
-- ---------------------------------------------------------------------
-- Un montant partagé entre des taux ({ taux : millimes }, '' : sans taux) : selon des poids, sans dépasser la place de
-- chacun. Ce qui déborde va aux autres, au prorata de la place qu'il leur reste. Tout est plein : le reste est sans taux.
create function private.repartit(p_montant bigint, p_poids jsonb, p_places jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_pris  jsonb := '{}';
  v_poids jsonb := coalesce(p_poids, '{}');
  v_place jsonb := coalesce(p_places, '{}');  -- ce qu'il reste à chacun
  v_reste bigint := p_montant;
  v_tour  jsonb;
begin
  -- Un tour au moins remplit un taux, ou finit : quelques-uns suffisent toujours.
  for i in 1 .. 12 loop
    exit when v_reste <= 0;
    if not exists (select 1 from jsonb_each_text(v_poids) w where w.value::bigint > 0 and coalesce((v_place ->> w.key)::bigint, 0) > 0) then
      v_poids := v_place;
      exit when not exists (select 1 from jsonb_each_text(v_place) q where q.value::bigint > 0);
    end if;
    with ouverts as (
      select w.key as cle, w.value::numeric as poids, (v_place ->> w.key)::bigint as place
        from jsonb_each_text(v_poids) w where w.value::bigint > 0 and coalesce((v_place ->> w.key)::bigint, 0) > 0
    ), exacts as (select o.*, v_reste * o.poids / sum(o.poids) over () as exact from ouverts o),
    -- Les millimes qui restent vont aux plus grandes parts perdues.
    rangs as (select e.*, floor(e.exact)::bigint as bas, row_number() over (order by e.exact - floor(e.exact) desc, e.poids desc, e.cle) as tour,
                     v_reste - sum(floor(e.exact)) over () as manque from exacts e)
    select jsonb_object_agg(r.cle, least(r.place, r.bas + case when r.tour <= r.manque then 1 else 0 end)) into v_tour from rangs r;
    v_pris  := v_pris  || (select jsonb_object_agg(t.key, coalesce((v_pris ->> t.key)::bigint, 0) + t.value::bigint) from jsonb_each_text(v_tour) t);
    v_place := v_place || (select jsonb_object_agg(t.key, (v_place ->> t.key)::bigint - t.value::bigint) from jsonb_each_text(v_tour) t);
    v_reste := v_reste - (select sum(t.value::bigint) from jsonb_each_text(v_tour) t);
  end loop;
  if v_reste > 0 then
    v_pris := v_pris || jsonb_build_object('', coalesce((v_pris ->> '')::bigint, 0) + v_reste);
  end if;
  return v_pris;
end;
$$;
revoke execute on function private.repartit(bigint, jsonb, jsonb) from public, anon, authenticated, service_role;

-- Ce que chaque remboursement a repris à UNE vente : sa part (parts_rendues), aux taux des pièces de cette vente qu'il
-- concerne (rapportées, ou parties dans l'échange d'où il vient). Le hors taxe est une différence de cumuls : une fois
-- tout rendu, il ne reste rien de la vente, au millime.
create function private.rendus_de(p_boutique_id uuid, p_commande_id uuid)
returns table (remboursement_id uuid, le timestamptz, taux smallint, ttc bigint, ht bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  x         record;
  t         record;
  v_frais   bigint;
  v_lignes  jsonb;  -- la vente, ligne par ligne : [{ ligne, taux, ttc }]
  v_vendu   jsonb;  -- { taux : vendu }
  v_place   jsonb;  -- { taux : pas encore rendu }
  v_poids   jsonb;  -- { taux : ce que valent les pièces de ce remboursement }
  v_valeur  bigint;
  v_echange uuid;
  v_avant   bigint;
  v_livraison text := coalesce(private.tva_livraison(p_boutique_id)::text, '');
begin
  for x in
    select p.remboursement_id as id, p.le, p.part, r.commande_id, r.echange_id
      from private.parts_rendues(p_boutique_id, p_commande_id) p
      join public.commande_remboursements r on r.boutique_id = p_boutique_id and r.id = p.remboursement_id
     where p.part > 0 order by p.le, p.remboursement_id
  loop
    if v_lignes is null then
      select c.frais_livraison_millimes into v_frais from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id;
      select coalesce(jsonb_agg(jsonb_build_object('ligne', n.ligne_id, 'taux', coalesce(n.taux::text, ''), 'ttc', n.ttc)), '[]') into v_lignes
        from private.tva_ventes(p_boutique_id, array[p_commande_id]) n;
      select coalesce(jsonb_object_agg(y.taux, y.v), '{}') into v_vendu
        from (select n.taux, sum(n.ttc)::bigint as v from jsonb_to_recordset(v_lignes) n(taux text, ttc bigint) group by n.taux) y;
      v_place := v_vendu;
    end if;
    -- D'un échange : l'écart rendu le jour même, ou un remboursement de la pièce échangée, remonté jusqu'ici. Lequel ?
    v_echange := x.echange_id;
    if x.commande_id <> p_commande_id then
      with recursive h as (
        select q.id, q.echange_de from public.commandes q where q.boutique_id = p_boutique_id and q.id = x.commande_id
        union
        select q.id, q.echange_de from h join public.commandes q on q.boutique_id = p_boutique_id and q.id = h.echange_de
      )
      select h.id into v_echange from h where h.echange_de = p_commande_id;
    end if;
    -- Ses pièces, au millime : la n-ième pièce d'une ligne coûte sa part entière de la ligne.
    select coalesce(jsonb_object_agg(y.taux, y.v), '{}'), coalesce(sum(y.v), 0) into v_poids, v_valeur
      from (select n.taux, sum(private.prix_des_pieces(n.ttc, l.quantite, a.deja + z.q) - private.prix_des_pieces(n.ttc, l.quantite, a.deja))::bigint as v
              from (select rt.ligne_id, sum(rt.quantite)::integer as q, min(rt.created_at) as quand, array_agg(rt.id) as retours
                      from public.commande_retours rt
                     where rt.boutique_id = p_boutique_id and rt.commande_id = p_commande_id
                       and (rt.remboursement_id = x.id or (v_echange is not null and rt.remboursement_id in (
                              select e.id from public.commande_remboursements e where e.boutique_id = p_boutique_id and e.echange_id = v_echange))
                            -- L'écart d'un échange annulé depuis : ses pièces ont suivi l'autre remboursement, nées du même geste.
                            or (v_echange is null and rt.created_at = x.le and not exists (
                              select 1 from public.commande_retours q where q.boutique_id = p_boutique_id and q.remboursement_id = x.id)))
                     group by rt.ligne_id) z
              join jsonb_to_recordset(v_lignes) n(ligne uuid, taux text, ttc bigint) on n.ligne = z.ligne_id
              join public.commande_lignes l on l.boutique_id = p_boutique_id and l.id = z.ligne_id
              cross join lateral (select coalesce(sum(d.quantite), 0)::integer as deja from public.commande_retours d
                                   where d.boutique_id = p_boutique_id and d.ligne_id = z.ligne_id and d.id <> all (z.retours) and d.created_at < z.quand) a
             group by n.taux) y;
    if v_valeur > 0 and v_frais > 0 and x.part = v_valeur + v_frais then
      -- Les pièces et la livraison, ensemble.
      v_poids := v_poids || jsonb_build_object(v_livraison, coalesce((v_poids ->> v_livraison)::bigint, 0) + v_frais);
    elsif v_valeur = 0 then
      -- Un geste : les pièces déjà revenues ce jour-là ; à défaut, toute la commande.
      -- (une pièce rapportée le mois suivant ne change pas la TVA d'un mois passé)
      select coalesce(jsonb_object_agg(y.taux, y.v), '{}') into v_poids
        from (select n.taux, sum(n.ttc)::bigint as v
                from (select n.*, exists (select 1 from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.ligne_id = n.ligne and rt.created_at <= x.le) as revenue,
                             exists (select 1 from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.commande_id = p_commande_id and rt.created_at <= x.le) as des_retours
                        from jsonb_to_recordset(v_lignes) n(ligne uuid, taux text, ttc bigint) where n.ligne is not null) n
               where n.revenue or not n.des_retours group by n.taux) y;
    end if;
    for t in select e.key as cle, e.value::bigint as v from jsonb_each_text(private.repartit(x.part, v_poids, v_place)) e where e.value::bigint > 0 order by e.key loop
      v_avant := coalesce((v_vendu ->> t.cle)::bigint, 0) - coalesce((v_place ->> t.cle)::bigint, 0);
      v_place := v_place || jsonb_build_object(t.cle, coalesce((v_place ->> t.cle)::bigint, 0) - t.v);
      remboursement_id := x.id; le := x.le; taux := nullif(t.cle, '')::smallint; ttc := t.v;
      ht := case when t.cle <> '' then (round((v_avant + t.v) * 100.0 / (100 + taux)) - round(v_avant * 100.0 / (100 + taux)))::bigint end;
      return next;
    end loop;
  end loop;
end;
$$;
revoke execute on function private.rendus_de(uuid, uuid) from public, anon, authenticated, service_role;

-- La TVA du mois : l'argent rendu sur ces commandes, chaque part au taux de la vente qu'elle défait.
create or replace function private.tva_retours(p_boutique_id uuid, p_commandes uuid[])
returns table (remboursement_id uuid, commande_id uuid, le timestamptz, mode text, taux smallint, ttc bigint, ht bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive ventes as (
    select c.id, c.echange_de from public.commandes c where c.boutique_id = p_boutique_id and c.id = any (p_commandes)
    union
    select o.id, o.echange_de from ventes v join public.commandes o on o.boutique_id = p_boutique_id and o.id = v.echange_de
  )
  select r.id, r.commande_id, r.created_at, r.mode, x.taux, sum(x.ttc)::bigint, sum(x.ht)::bigint
    from ventes v
    cross join lateral private.rendus_de(p_boutique_id, v.id) x
    join public.commande_remboursements r on r.boutique_id = p_boutique_id and r.id = x.remboursement_id
   where r.commande_id = any (p_commandes)
   group by r.id, x.taux
   order by r.commande_id, r.created_at, r.id, x.taux;
$$;

-- ---------------------------------------------------------------------
-- 3. Ce qu'on propose de rendre : la part entière de la ligne, partout la même
-- ---------------------------------------------------------------------
-- Ce que chaque ligne vaut pour le client, remise déduite ; n pièces en prennent leur part entière (private.prix_des_pieces) :
-- deux pièces à 23,333 en tout se proposaient à 23,334. Une pièce reçue en échange vaut l'écart et l'ancienne pièce
-- (private.part_payee), pas l'écart seul que porte sa facture. Le formulaire de la commande, le SAV et le compte du
-- client lisent cette valeur-là.
create function private.valeurs_des_lignes(p_c public.commandes)
returns table (ligne_id uuid, valeur bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, case when p_c.echange_de is null then coalesce(n.ttc, 0)
                    -- Une différence de cumuls : toutes rendues, elles font ce qu'il a donné, au millime.
                    else (round(l.cumul * p.part) - round((l.cumul - l.total) * p.part))::bigint end
    from (select x.id, x.total_ligne_millimes as total, sum(x.total_ligne_millimes) over (order by x.created_at, x.id) as cumul
            from public.commande_lignes x where x.boutique_id = p_c.boutique_id and x.commande_id = p_c.id) l
    cross join (select private.part_payee(p_c) as part) p
    left join private.tva_ventes(p_c.boutique_id, array[p_c.id]) n on n.ligne_id = l.id;
$$;
revoke execute on function private.valeurs_des_lignes(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_retours_commande(uuid, text)',
  $a$               'retournees', coalesce($a$,
  $b$               'valeur_millimes', coalesce((select x.valeur from private.valeurs_des_lignes(v_c) x where x.ligne_id = l.id), 0),
               'retournees', coalesce($b$);
select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$                 'max_millimes', greatest($a$,
  $b$                 'quantite', l.quantite,
                 'valeur_millimes', coalesce((select x.valeur from private.valeurs_des_lignes(v_c) x where x.ligne_id = l.id), 0),
                 'max_millimes', greatest($b$);
-- L'échange aussi : il arrondissait à part, et une vente toute rendue finissait un millime sous zéro.
select pg_temp.retouche('private.chiffre_echange(public.commandes, jsonb, jsonb, boolean, boolean, boolean, boolean)',
  $a$  v_part     numeric := private.part_payee(p_c);
$a$, '',
  $a$cl.quantite as livrees, cl.total_ligne_millimes, d.quantite, d.remettre$a$,
  $b$cl.quantite as livrees, d.quantite, d.remettre,
           (select w.valeur from private.valeurs_des_lignes(p_c) w where w.ligne_id = cl.id) as valeur$b$,
  $a$    v_total := (round(l.total_ligne_millimes * v_part * (v_deja + l.quantite) / l.livrees) - round(l.total_ligne_millimes * v_part * v_deja / l.livrees))::bigint;$a$,
  $b$    v_total := private.prix_des_pieces(l.valeur, l.livrees, v_deja + l.quantite) - private.prix_des_pieces(l.valeur, l.livrees, v_deja);$b$);
-- Dans son compte, pour se rétracter : ce qu'il a payé de chaque ligne. L'écran le calculait, et comptait l'avoir comme une remise.
select pg_temp.retouche('private.compte_de_commande(public.commandes)',
  $a$    'code_promo', p_c.code_promo,$a$,
  $b$    'valeurs', case when p_c.statut = 'livree' and not p_c.sur_place then (select jsonb_object_agg(x.ligne_id, x.valeur) from private.valeurs_des_lignes(p_c) x) end,
    'code_promo', p_c.code_promo,$b$);
