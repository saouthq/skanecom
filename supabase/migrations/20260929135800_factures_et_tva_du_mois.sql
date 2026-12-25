-- =====================================================================
-- Des factures du mois à la TVA du mois, au millime (alpha, Mourad N077)
-- =====================================================================
-- Sonia, la comptable, lit 8 092,500 au journal des factures et 6 625,000
-- dans la TVA pour les mêmes clients. Les deux sont justes : une facture est
-- datée du jour où elle est faite, la TVA du jour où la vente est livrée.
-- Rien ne le disait ; elle pouvait déclarer deux fois 79,113.
--
-- L'écran fait maintenant le rapprochement à sa place. On part du total des
-- factures, on retire ce qui compte dans la TVA d'un autre mois et ce qui
-- n'est pas encore livré, on ajoute ce qui est livré ce mois-ci sans facture
-- du mois : on arrive au total de la page « TVA du mois », au millime. Les
-- lignes sont des différences exactes : aucune n'est « le reste ».
--
-- Le tableur des factures dit, pour chaque document, le jour qui le fait
-- entrer dans la TVA : la livraison, ou le remboursement pour un avoir.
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

-- Chaque document et le fait qu'il porte : la vente livrée, ou le remboursement (null : rien de tel, pour l'instant).
-- C'est ce fait, et non la date du document, que la TVA du mois regarde (private.tva_journal).
create function private.factures_et_tva(p_boutique_id uuid)
returns table (facture_id uuid, emise_le timestamptz, commande_id uuid, retour boolean, tva_le timestamptz, sans_vente boolean, ttc bigint, tva bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id, f.emise_le, c.id, f.remboursement_id is not null, case when c.statut = 'livree' then coalesce(r.created_at, c.livree_at) end,
         c.statut in ('annulee', 'refusee'), s.signe * f.total_millimes, s.signe * (f.total_millimes - f.ht_millimes)
    from public.factures f
    cross join lateral (select case f.genre when 'avoir' then -1 else 1 end as signe) s
    left join public.commande_remboursements r on r.boutique_id = f.boutique_id and r.id = f.remboursement_id
    -- (l'argent rendu sur un échange peut corriger la facture de la vente d'origine : c'est la commande du remboursement qui compte)
    join public.commandes c on c.boutique_id = f.boutique_id and c.id = coalesce(r.commande_id, f.commande_id)
   where f.boutique_id = p_boutique_id;
$$;
revoke execute on function private.factures_et_tva(uuid) from public, anon, authenticated, service_role;

-- Le rapprochement : { ttc, tva } de la TVA du mois, et les lignes qui y mènent depuis le total des factures.
-- Null : la boutique ne compte pas de TVA ce mois-là.
create function private.rapprochement_tva(p_boutique_id uuid, p_mois date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_du    date := date_trunc('month', p_mois)::date;
  v_au    date := (date_trunc('month', p_mois) + interval '1 month')::date - 1;
  v_debut timestamptz;
  v_fin   timestamptz;
begin
  select b.v_debut, b.v_fin into v_debut, v_fin from private.bornes_periode(v_du, v_au) b;
  return (
    with j as materialized (select * from private.tva_journal(p_boutique_id, v_du, v_au, null)),
    d as materialized (
      select x.*, x.emise_le >= v_debut and x.emise_le < v_fin as du_mois, coalesce(x.tva_le >= v_debut and x.tva_le < v_fin, false) as compte_ici
        from private.factures_et_tva(p_boutique_id) x
       where (x.emise_le >= v_debut and x.emise_le < v_fin) or (x.tva_le >= v_debut and x.tva_le < v_fin)
    ), doc as (
      -- Une facture annulée et refaite dans le mois ne se montre pas : ses deux documents s'annulent.
      select d.*, f.numero, k.numero as commande, not coalesce((case f.genre when 'facture' then a.total_millimes = f.total_millimes and a.emise_le >= v_debut and a.emise_le < v_fin
                                                                  else f.remboursement_id is null and o.total_millimes = f.total_millimes and o.emise_le >= v_debut and o.emise_le < v_fin end), false) as montre
        from d join public.factures f on f.boutique_id = p_boutique_id and f.id = d.facture_id
        join public.commandes k on k.boutique_id = p_boutique_id and k.id = f.commande_id
        left join public.factures a on a.boutique_id = p_boutique_id and a.id = f.annulee_par
        left join public.factures o on o.boutique_id = p_boutique_id and o.id = f.origine_id
    ), ecarts as (
      -- Faites ce mois-ci, comptées un autre mois, ou pas encore : elles sortent.
      select case when doc.tva_le is not null then 'autre_mois' when doc.sans_vente then 'annulees' else 'pas_livrees' end as genre,
             to_char(doc.tva_le at time zone 'Africa/Tunis', 'YYYY-MM') as mois, - doc.ttc as ttc, - doc.tva as tva, doc.commande, case when doc.montre then doc.numero end as numero, doc.emise_le
        from doc where doc.du_mois and not doc.compte_ici
      union all
      -- Comptées ce mois-ci, faites un autre : elles entrent.
      select 'faites_ailleurs', to_char(doc.emise_le at time zone 'Africa/Tunis', 'YYYY-MM'), doc.ttc, doc.tva, doc.commande, doc.numero, doc.emise_le
        from doc where doc.compte_ici and not doc.du_mois
      union all
      -- Ce que la TVA compte et qu'aucun document ne porte.
      select x.genre, null, x.ttc, x.tva, x.commande, null, null
        from (select c.numero as commande, e.ttc, e.tva,
                     case when e.retour and exists (select 1 from public.commande_remboursements r join private.avoirs_a_faire(p_boutique_id) m on m.remboursement_id = r.id
                                                     where r.boutique_id = p_boutique_id and r.commande_id = e.commande_id and r.created_at = e.le) then 'avoirs_a_faire'
                          when exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = e.commande_id and s.genre = 'facture' and s.etat = 'fait') then 'skanfact'
                          when e.retour or private.facture_en_cours(p_boutique_id, e.commande_id) is null then 'sans_facture'
                          -- Un taux corrigé depuis la facture, un échange dont l'ancienne pièce a payé la livraison.
                          else 'autres' end as genre
                from (select u.commande_id, u.retour, u.le, sum(u.ttc)::bigint as ttc, sum(u.tva)::bigint as tva
                        from (select j.commande_id, j.retour, j.le, j.ttc, coalesce(j.ttc - j.ht, 0) as tva from j
                              union all
                              select d.commande_id, d.retour, d.tva_le, - d.ttc, - d.tva from d where d.compte_ici) u
                       group by u.commande_id, u.retour, u.le) e
                join public.commandes c on c.boutique_id = p_boutique_id and c.id = e.commande_id
               where e.ttc <> 0 or e.tva <> 0) x
      union all
      -- Sans taux de TVA : vendus, facturés peut-être, mais hors de la déclaration.
      select 'sans_taux', null, - j.ttc, 0, c.numero, null, null from j join public.commandes c on c.boutique_id = p_boutique_id and c.id = j.commande_id where j.taux is null
    ), lignes as (
      select e.genre, e.mois, sum(e.ttc)::bigint as ttc, sum(e.tva)::bigint as tva, count(distinct e.commande) as commandes,
             coalesce(jsonb_agg(distinct jsonb_build_object('numero', e.numero, 'commande', e.commande)) filter (where e.numero is not null or e.genre = 'autres'), '[]'::jsonb) as documents
        from ecarts e group by e.genre, e.mois
    )
    select case when exists (select 1 from j where j.taux is not null) or exists (select 1 from d where d.tva <> 0) then jsonb_build_object(
      'ttc', (select coalesce(sum(j.ttc), 0) from j where j.taux is not null),
      'tva', (select coalesce(sum(j.ttc - j.ht), 0) from j where j.taux is not null),
      'lignes', (select coalesce(jsonb_agg(jsonb_build_object('genre', l.genre, 'mois', l.mois, 'ttc', l.ttc, 'tva', l.tva, 'commandes', l.commandes, 'documents', l.documents)
                                           order by array_position('{autre_mois,pas_livrees,annulees,faites_ailleurs,sans_facture,skanfact,avoirs_a_faire,autres,sans_taux}'::text[], l.genre), l.mois), '[]'::jsonb)
                   from lignes l where l.ttc <> 0 or l.tva <> 0)) end);
end;
$$;
revoke execute on function private.rapprochement_tva(uuid, date) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_factures(uuid, date, text, integer, integer)',
  $a$      'mois', (select coalesce(jsonb_agg(to_char(m.m, 'YYYY-MM') order by m.m desc)$a$,
  $b$      -- D'ici à la TVA du mois : pour un mois entier, sur la première page.
      'rapprochement', case when p_mois is not null and v_mot is null and coalesce(p_decalage, 0) = 0 and exists (select 1 from toutes) then private.rapprochement_tva(p_boutique_id, p_mois) end,
      'mois', (select coalesce(jsonb_agg(to_char(m.m, 'YYYY-MM') order by m.m desc)$b$);

select pg_temp.retouche('public.gestion_export_factures(uuid, date, date)',
  $a$'motif', f.motif)
$a$, $b$'motif', f.motif,
           'tva_le', (select (x.tva_le at time zone 'Africa/Tunis')::date from tva x where x.facture_id = f.id))
$b$,
  $a$  select coalesce(jsonb_agg($a$, $b$  with tva as materialized (select x.facture_id, x.tva_le from private.factures_et_tva(p_boutique_id) x)
  select coalesce(jsonb_agg($b$);

-- La page « TVA du mois » y mène, quand le mois a des factures.
select pg_temp.retouche('public.gestion_tva_periode(uuid, date, date, uuid)',
  $a$      'skanfact', private.skanfact_actif(p_boutique_id)$a$,
  $b$      'factures', exists (select 1 from public.factures f, private.bornes_periode(p_du, p_au) b where f.boutique_id = p_boutique_id and f.emise_le >= b.v_debut and f.emise_le < b.v_fin),
      'skanfact', private.skanfact_actif(p_boutique_id)$b$);
