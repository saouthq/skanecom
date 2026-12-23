-- =====================================================================
-- SkanEcom — DE QUOI DÉCLARER LA TVA DU MOIS (alpha, Mourad, N053 et N054)
-- =====================================================================
--
-- « Sonia sort les fichiers : pas de taux, pas de HT, pas le nom de la société ni son
-- matricule ; une vente dont 4,900 ont été rendus y est à 15,500 ; la vente au comptoir
-- est notée "Paiement à la livraison". Il lui faut de quoi faire la déclaration du mois. »
--
-- LA RÈGLE, une seule, pour l'écran, les exports et le reçu :
--   · une vente compte le jour où elle est livrée, retirée ou remise au comptoir ;
--     annulée ou refusée, jamais ;
--   · la remise se partage entre les articles au prorata de leur prix, au millime près
--     (comme la facture SkanFact), la livraison a son taux ;
--   · le HT d'un taux est l'arrondi de tout ce que la commande porte à ce taux ; la TVA est
--     le reste : HT + TVA font toujours exactement ce que le client a payé. Ligne à ligne, le
--     HT est la différence de deux cumuls arrondis : la colonne s'additionne juste ;
--   · un retour compte le jour où l'argent est rendu, en moins, aux taux des pièces rendues ;
--     un montant qui n'est pas leur prix se partage entre leurs taux ;
--   · payer avec un avoir, c'est payer : l'avoir a déjà été déduit le jour du retour, la vente
--     qu'il règle compte en entier (sinon la même somme sortirait deux fois) ;
--   · un article sans taux ne se devine pas : il est compté à part, et l'écran le dit.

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
-- Ce qu'une vente porte, taux par taux
-- ---------------------------------------------------------------------
-- La part d'une commande réglée avec un avoir (le code donné au retour d'une autre commande).
create function private.regle_par_avoir(p_c public.commandes)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_c.code_promo_id is not null and exists (select 1 from public.codes_promo p where p.boutique_id = p_c.boutique_id and p.id = p_c.code_promo_id and p.avoir)
              then p_c.remise_millimes else 0 end;
$$;

-- Une ligne par article (ligne_id) et une pour la livraison (ligne_id vide) : ce que le client en a payé, remise
-- partagée ; son taux (null : inconnu) ; son HT (null : taux inconnu).
create function private.tva_ventes(p_boutique_id uuid, p_commandes uuid[])
returns table (commande_id uuid, ligne_id uuid, taux smallint, ttc bigint, ht bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select k.id, k.frais_livraison_millimes as frais, k.remise_millimes - private.regle_par_avoir(k) as remise
      from public.commandes k where k.boutique_id = p_boutique_id and k.id = any (p_commandes)
  ), d as (
    select private.tva_defaut(p_boutique_id) as articles, private.tva_livraison(p_boutique_id) as livraison
  ), l as (
    select x.commande_id, x.id, x.total_ligne_millimes as total, coalesce(x.tva, p.tva, d.articles) as taux, c.remise,
           row_number() over (partition by x.commande_id order by x.created_at, x.produit_nom, x.variante_libelle, x.id) as rang,
           sum(x.total_ligne_millimes) over (partition by x.commande_id) as somme
      from public.commande_lignes x
      join c on c.id = x.commande_id
      cross join d
      left join public.variantes v on v.boutique_id = x.boutique_id and v.id = x.variante_id
      left join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
     where x.boutique_id = p_boutique_id
  ), p as (
    -- La remise au prorata ; les millimes qui restent vont aux plus grandes parts perdues.
    select l.*, case when l.somme > 0 then least(l.remise, l.somme) * l.total / l.somme else 0 end as exact from l
  ), q as (
    select p.*, floor(p.exact) as part,
           row_number() over (partition by p.commande_id order by p.exact - floor(p.exact) desc, p.total desc, p.rang) as tour,
           least(p.remise, p.somme) - sum(floor(p.exact)) over (partition by p.commande_id) as manque
      from p
  ), n as (
    select q.commande_id, q.id as ligne_id, q.taux, (q.total - q.part - case when q.tour <= q.manque then 1 else 0 end)::bigint as ttc, q.rang from q
    union all
    select c.id, null, d.livraison, c.frais, 1000000 from c cross join d where c.frais > 0
  ), s as (
    select n.*, sum(n.ttc) over (partition by n.commande_id, n.taux order by n.rang) as cumul from n
  )
  select s.commande_id, s.ligne_id, s.taux, s.ttc,
         case when s.taux is not null then (round(s.cumul * 100 / (100 + s.taux)) - round((s.cumul - s.ttc) * 100 / (100 + s.taux)))::bigint end
    from s;
$$;

-- Ce que les remboursements ont rendu, taux par taux (montants positifs), chacun à sa date.
create function private.tva_retours(p_boutique_id uuid, p_commandes uuid[])
returns table (remboursement_id uuid, commande_id uuid, le timestamptz, mode text, taux smallint, ttc bigint, ht bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r         record;
  t         record;
  v_parts   jsonb;        -- { taux : ce que valent les pièces rendues, au prix payé } ; '?' : taux inconnu
  v_valeur  bigint;
  v_frais   bigint;
  v_tliv    smallint := private.tva_livraison(p_boutique_id);
  v_cumuls  jsonb := '{}';  -- { taux : déjà rendu sur cette commande } : le HT rendu, lui aussi, est une différence de cumuls
  v_courante uuid;
  v_reste   bigint;
  v_avant   bigint;
begin
  for r in
    select x.id, x.commande_id, x.created_at, x.mode, x.montant_millimes as montant, k.frais_livraison_millimes as frais
      from public.commande_remboursements x join public.commandes k on k.boutique_id = x.boutique_id and k.id = x.commande_id
     where x.boutique_id = p_boutique_id and x.commande_id = any (p_commandes) and x.montant_millimes > 0
     order by x.commande_id, x.created_at, x.id
  loop
    if v_courante is distinct from r.commande_id then
      v_courante := r.commande_id;
      v_cumuls := '{}';
    end if;
    -- Les pièces de ce retour, au millime : la n-ième pièce d'une ligne coûte sa part entière de la ligne.
    select coalesce(jsonb_object_agg(y.cle, y.v), '{}'), coalesce(sum(y.v), 0) into v_parts, v_valeur
      from (select coalesce(n.taux::text, '?') as cle, sum(private.prix_des_pieces(n.ttc, l.quantite, a.deja + rt.q) - private.prix_des_pieces(n.ttc, l.quantite, a.deja)) as v
              from (select z.ligne_id, sum(z.quantite)::integer as q from public.commande_retours z
                     where z.boutique_id = p_boutique_id and z.remboursement_id = r.id group by z.ligne_id) rt
              join private.tva_ventes(p_boutique_id, array[r.commande_id]) n on n.ligne_id = rt.ligne_id
              join public.commande_lignes l on l.boutique_id = p_boutique_id and l.id = rt.ligne_id
              cross join lateral (select coalesce(sum(z.quantite), 0)::integer as deja from public.commande_retours z
                                   where z.boutique_id = p_boutique_id and z.ligne_id = rt.ligne_id and z.remboursement_id is distinct from r.id and z.created_at < r.created_at) a
             group by 1) y;
    if v_valeur > 0 and r.frais > 0 and v_valeur + r.frais = r.montant then
      -- Les pièces et la livraison, ensemble.
      v_parts := v_parts || jsonb_build_object(coalesce(v_tliv::text, '?'), coalesce((v_parts ->> coalesce(v_tliv::text, '?'))::bigint, 0) + r.frais);
    elsif v_valeur <> r.montant then
      -- Un geste, une retenue : le montant rendu, partagé entre les taux des pièces (à défaut, de toute la commande).
      if v_valeur = 0 then
        select coalesce(jsonb_object_agg(y.cle, y.v), '{}'), coalesce(sum(y.v), 0) into v_parts, v_valeur
          from (select coalesce(n.taux::text, '?') as cle, sum(n.ttc) as v from private.tva_ventes(p_boutique_id, array[r.commande_id]) n
                 where n.ligne_id is not null group by 1 having sum(n.ttc) > 0) y;
      end if;
      select coalesce(jsonb_object_agg(y.cle, floor(r.montant * y.v / v_valeur)), '{}') into v_parts
        from (select e.key as cle, e.value::numeric as v from jsonb_each_text(v_parts) e where v_valeur > 0) y;
      v_reste := r.montant - coalesce((select sum(e.value::bigint) from jsonb_each_text(v_parts) e), 0);
      if v_parts = '{}' then
        v_parts := jsonb_build_object('?', r.montant);
      elsif v_reste > 0 then
        v_parts := (select v_parts || jsonb_build_object(e.key, e.value::bigint + v_reste) from jsonb_each_text(v_parts) e order by e.value::bigint desc, e.key limit 1);
      end if;
    end if;
    for t in select e.key as cle, e.value::bigint as v from jsonb_each_text(v_parts) e where e.value::bigint > 0 order by e.key loop
      v_avant := coalesce((v_cumuls ->> t.cle)::bigint, 0);
      v_cumuls := v_cumuls || jsonb_build_object(t.cle, v_avant + t.v);
      remboursement_id := r.id; commande_id := r.commande_id; le := r.created_at; mode := r.mode;
      taux := nullif(t.cle, '?')::smallint; ttc := t.v;
      ht := case when t.cle <> '?' then (round((v_avant + t.v) * 100.0 / (100 + taux)) - round(v_avant * 100.0 / (100 + taux)))::bigint end;
      return next;
    end loop;
  end loop;
end;
$$;

-- Les n premières pièces d'une ligne payée `p_total` pour `p_quantite` : la division en millimes ne tombe pas toujours
-- juste, les dernières pièces portent les millimes de plus ; toutes ensemble font exactement la ligne.
create function private.prix_des_pieces(p_total bigint, p_quantite integer, p_n integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select p_n * (p_total / p_quantite) + greatest(0, p_n - (p_quantite - p_total % p_quantite));
$$;
revoke execute on function private.regle_par_avoir(public.commandes), private.tva_ventes(uuid, uuid[]), private.tva_retours(uuid, uuid[]), private.prix_des_pieces(bigint, integer, integer)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- La période : les ventes, les retours, taux par taux
-- ---------------------------------------------------------------------
-- Le journal de TVA : une ligne par commande et par taux ; un retour, une ligne en moins à la date où l'argent est rendu.
create function private.tva_journal(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid)
returns table (le timestamptz, commande_id uuid, retour boolean, mode text, taux smallint, ttc bigint, ht bigint, livraison_ttc bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_debut timestamptz;
  v_fin   timestamptz;
begin
  select b.v_debut, b.v_fin into v_debut, v_fin from private.bornes_periode(p_du, p_au) b;
  return query
    with ventes as (
      select c.id, c.livree_at from public.commandes c
       where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.livree_at >= v_debut and c.livree_at < v_fin and (p_lieu is null or c.lieu_id = p_lieu)
    )
    select v.livree_at, v.id, false, null::text, t.taux, sum(t.ttc)::bigint, sum(t.ht)::bigint, coalesce(sum(t.ttc) filter (where t.ligne_id is null), 0)::bigint
      from private.tva_ventes(p_boutique_id, array(select w.id from ventes w)) t join ventes v on v.id = t.commande_id
     group by v.livree_at, v.id, t.taux
    union all
    select t.le, t.commande_id, true, t.mode, t.taux, -t.ttc, -t.ht, 0::bigint
      from private.tva_retours(p_boutique_id, array(
             select distinct x.commande_id from public.commande_remboursements x join public.commandes c on c.boutique_id = x.boutique_id and c.id = x.commande_id
              where x.boutique_id = p_boutique_id and x.created_at >= v_debut and x.created_at < v_fin and x.montant_millimes > 0
                and c.statut = 'livree' and (p_lieu is null or c.lieu_id = p_lieu))) t
     where t.le >= v_debut and t.le < v_fin;
end;
$$;
revoke execute on function private.tva_journal(uuid, date, date, uuid) from public, anon, authenticated;

create function public.gestion_tva_periode(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');
  return (
    with j as (select * from private.tva_journal(p_boutique_id, p_du, p_au, p_lieu)),
    x as (
      select j.taux, coalesce(sum(j.ht) filter (where not j.retour), 0)::bigint as ventes_ht, coalesce(sum(j.ttc) filter (where not j.retour), 0)::bigint as ventes_ttc,
             coalesce(-sum(j.ht) filter (where j.retour), 0)::bigint as retours_ht, coalesce(-sum(j.ttc) filter (where j.retour), 0)::bigint as retours_ttc
        from j group by j.taux
    )
    select jsonb_build_object(
      'du', p_du, 'au', p_au, 'lieux', private.choix_lieux(p_boutique_id),
      'ventes', (select count(distinct j.commande_id) from j where not j.retour),
      'retours', (select count(distinct (j.commande_id, j.le)) from j where j.retour),
      -- Du plus fort au plus faible ; le HT et la TVA d'un taux font toujours son TTC.
      'taux', coalesce((select jsonb_agg(jsonb_build_object('taux', x.taux,
                 'ventes_ht', x.ventes_ht, 'ventes_tva', x.ventes_ttc - x.ventes_ht, 'ventes_ttc', x.ventes_ttc,
                 'retours_ht', x.retours_ht, 'retours_tva', x.retours_ttc - x.retours_ht, 'retours_ttc', x.retours_ttc,
                 'ht', x.ventes_ht - x.retours_ht, 'tva', x.ventes_ttc - x.ventes_ht - x.retours_ttc + x.retours_ht, 'ttc', x.ventes_ttc - x.retours_ttc)
                 order by x.taux desc) from x where x.taux is not null), '[]'::jsonb),
      'total', (select jsonb_build_object('ht', coalesce(sum(x.ventes_ht - x.retours_ht), 0), 'tva', coalesce(sum(x.ventes_ttc - x.ventes_ht - x.retours_ttc + x.retours_ht), 0),
                                          'ttc', coalesce(sum(x.ventes_ttc - x.retours_ttc), 0), 'ventes_ttc', coalesce(sum(x.ventes_ttc), 0), 'retours_ttc', coalesce(sum(x.retours_ttc), 0))
                  from x where x.taux is not null),
      -- Sans taux : ni HT ni TVA ; le montant, pour qu'il ne se perde pas.
      'sans_taux', (select jsonb_build_object('ventes_ttc', x.ventes_ttc, 'retours_ttc', x.retours_ttc) from x where x.taux is null),
      'livraison', jsonb_build_object('taux', private.tva_livraison(p_boutique_id), 'ttc', coalesce((select sum(j.livraison_ttc) from j), 0)),
      -- Réglé avec un avoir : ces ventes comptent en entier, l'avoir a été déduit le jour du retour.
      'par_avoir', coalesce((select sum(private.regle_par_avoir(c)) from public.commandes c where c.boutique_id = p_boutique_id and c.id in (select j.commande_id from j where not j.retour)), 0),
      'skanfact', private.skanfact_actif(p_boutique_id)));
end;
$$;
revoke execute on function public.gestion_tva_periode(uuid, date, date, uuid) from public, anon;
grant  execute on function public.gestion_tva_periode(uuid, date, date, uuid) to authenticated, service_role;

-- La société et le matricule d'une commande : ceux de sa facture, sinon le compte pro validé du client.
create function private.societe_de(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('societe', coalesce(p_c.facturation ->> 'raison_sociale', cp.raison_sociale), 'matricule', coalesce(p_c.facturation ->> 'matricule_fiscal', cp.matricule_fiscal))
    from (select 1) un left join public.comptes_pro cp on cp.boutique_id = p_c.boutique_id and cp.client_id = p_c.client_id and cp.statut = 'valide';
$$;
revoke execute on function private.societe_de(public.commandes) from public, anon, authenticated;

-- Le détail, ligne à ligne, pour le tableur : la somme de ses colonnes est celle de l'écran.
create function public.gestion_export_tva(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lignes jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  select coalesce(jsonb_agg(jsonb_build_object(
           'date', j.le, 'nature', case when j.retour then 'retour' else 'vente' end, 'numero', c.numero, 'nom', c.contact_nom,
           'taux', j.taux, 'ht', j.ht, 'tva', j.ttc - j.ht, 'ttc', j.ttc,
           'paiement', case when j.retour then j.mode else private.paiement_lisible(c) end)
         || private.societe_de(c)
         || case when private.choix_lieux(p_boutique_id) is not null then jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id)) else '{}'::jsonb end
         order by j.le, c.numero, j.retour, j.taux desc nulls last), '[]'::jsonb) into v_lignes
    from private.tva_journal(p_boutique_id, p_du, p_au, p_lieu) j
    join public.commandes c on c.boutique_id = p_boutique_id and c.id = j.commande_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'export.tva', null, null, jsonb_build_object('lignes', jsonb_array_length(v_lignes), 'du', p_du, 'au', p_au));
  return v_lignes;
end;
$$;

-- Comment une commande se paie : « cod » ne dit pas où. Au comptoir, au retrait, au livreur.
create function private.paiement_lisible(p_c public.commandes)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_c.sur_place then 'comptoir' when p_c.mode_paiement = 'cod' and p_c.mode_livraison = 'retrait' then 'retrait' else p_c.mode_paiement::text end;
$$;
revoke execute on function private.paiement_lisible(public.commandes) from public, anon, authenticated;
revoke execute on function public.gestion_export_tva(uuid, date, date, uuid) from public, anon;
grant  execute on function public.gestion_export_tva(uuid, date, date, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Les commandes et les articles vendus, complétés
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  -- Le statut et le paiement se disent autrement au comptoir et au retrait : les colonnes le savent.
  $a$               'paiement', c.mode_paiement, 'statut_paiement', c.statut_paiement,$a$,
  $b$               'sur_place', c.sur_place,
               'paiement', private.paiement_lisible(c), 'statut_paiement', c.statut_paiement,
               'rendu', nullif(c.rembourse_millimes, 0), 'rendu_le', r.le, 'reste', case when c.rembourse_millimes > 0 then c.total_millimes - c.rembourse_millimes end,
               'ht', t.ht, 'tva', t.ttc - t.ht, 'sans_taux', nullif(t.sans_taux, 0),
               'base_19', t.base_19, 'tva_19', t.tva_19, 'base_13', t.base_13, 'tva_13', t.tva_13, 'base_7', t.base_7, 'tva_7', t.tva_7, 'base_0', t.base_0,$b$,
  $a$             || case when v_lieux then jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id)) else '{}'::jsonb end
             order by c.created_at), '[]'::jsonb) into v_lignes
        from public.commandes c
        left join public.gouvernorats g on g.code = c.livraison_gouvernorat$a$,
  $b$             || private.societe_de(c)
             || case when v_lieux then jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id)) else '{}'::jsonb end
             order by c.created_at), '[]'::jsonb) into v_lignes
        from public.commandes c
        left join public.gouvernorats g on g.code = c.livraison_gouvernorat
        left join (select x.commande_id, max(x.created_at) as le from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.montant_millimes > 0 group by 1) r on r.commande_id = c.id
        left join (select y.commande_id, sum(y.ht)::bigint as ht, (sum(y.ttc) filter (where y.taux is not null))::bigint as ttc, (sum(y.ttc) filter (where y.taux is null))::bigint as sans_taux,
                          (sum(y.ht) filter (where y.taux = 19))::bigint as base_19, (sum(y.ttc - y.ht) filter (where y.taux = 19))::bigint as tva_19,
                          (sum(y.ht) filter (where y.taux = 13))::bigint as base_13, (sum(y.ttc - y.ht) filter (where y.taux = 13))::bigint as tva_13,
                          (sum(y.ht) filter (where y.taux = 7))::bigint as base_7, (sum(y.ttc - y.ht) filter (where y.taux = 7))::bigint as tva_7,
                          (sum(y.ht) filter (where y.taux = 0))::bigint as base_0
                     from private.tva_ventes(p_boutique_id, array(select k.id from public.commandes k where k.boutique_id = p_boutique_id)) y group by 1) t on t.commande_id = c.id$b$,
  $a$               'quantite', l.quantite, 'prix_unitaire', l.prix_unitaire_millimes, 'total', l.total_ligne_millimes)
             order by c.created_at, l.created_at), '[]'::jsonb) into v_lignes
        from public.commande_lignes l
        join public.commandes c on c.boutique_id = l.boutique_id and c.id = l.commande_id$a$,
  $b$               'quantite', l.quantite, 'prix_unitaire', l.prix_unitaire_millimes, 'total', l.total_ligne_millimes,
               'mode_livraison', c.mode_livraison, 'sur_place', c.sur_place,
               -- Ce que le client a payé pour la ligne, sa part de remise déduite ; au bon taux.
               'net', t.ttc, 'taux', t.taux, 'ht', t.ht, 'tva', t.ttc - t.ht, 'rendues', nullif(rt.n, 0), 'paiement', private.paiement_lisible(c))
             || private.societe_de(c)
             || case when v_lieux then jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id)) else '{}'::jsonb end
             order by c.created_at, l.created_at), '[]'::jsonb) into v_lignes
        from public.commande_lignes l
        join public.commandes c on c.boutique_id = l.boutique_id and c.id = l.commande_id
        left join private.tva_ventes(p_boutique_id, array(select k.id from public.commandes k where k.boutique_id = p_boutique_id)) t on t.ligne_id = l.id
        left join (select z.ligne_id, sum(z.quantite) as n from public.commande_retours z where z.boutique_id = p_boutique_id group by 1) rt on rt.ligne_id = l.id$b$);
