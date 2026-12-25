-- =====================================================================
-- LE PRIX QUE CHACUN AURAIT PAYÉ (suite de …135879 ; console N110 et N111)
--
-- La commande passée pendant un mauvais import de prix se disait à « ce prix,
-- ou moins ». C'était croire qu'un code promo baisse le prix de l'article : il
-- baisse le total de la commande. En dessous du prix du fichier, il y a le
-- client pro à son prix pro, le prix par quantité, le devis : des prix justes,
-- que la commande accusait à tort (« 100,000 au lieu de 120,000 : appelez
-- votre client »). Et ce qui manquait se comptait au prix public, même pour
-- un pro qui aurait payé moins.
--
-- On refait donc le calcul de la caisse (private.chiffre_sans_lots), deux
-- fois : au prix du fichier, c'est ce qu'elle a payé ; au prix d'avant, c'est
-- ce qu'elle aurait payé. Le prix pro cassé par le fichier compte aussi.
--
-- Le moment du prix est celui de la LIGNE : une commande modifiée se recompte
-- au prix du jour (gestion_modifier_commande), et une commande de la veille,
-- modifiée pendant l'erreur, l'a prise elle aussi.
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

-- Le prix d'une pièce, comme à la caisse : le prix pro pour un pro (jamais plus cher que le prix public), puis le prix
-- par quantité s'il est moins cher. p_pro, p_palier : null quand il n'y en a pas.
create or replace function private.prix_de_ligne(p_prix bigint, p_pro bigint, p_palier integer, p_palier_prix bigint, p_quantite integer)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_piece bigint := least(coalesce(p_pro, p_prix), p_prix);
begin
  if p_palier is null then
    return v_piece;
  end if;
  return least(v_piece, round(round(p_palier_prix::numeric * p_quantite / p_palier) / p_quantite)::bigint);
end;
$$;
revoke execute on function private.prix_de_ligne(bigint, bigint, integer, bigint, integer) from public, anon, authenticated, service_role;

-- Les lignes de commande dont le prix vient d'un import, et ce qu'elles auraient coûté sans lui : passées, ou recomptées,
-- entre son application et son annulation (ou maintenant). Un pack et un devis ont leur propre prix : jamais ici.
create or replace function private.import_lignes(p_import_id uuid, p_commande_id uuid default null)
returns table (ligne_id uuid, commande_id uuid, numero text, statut public.statut_commande, le timestamptz, article text, quantite integer, paye bigint, normal bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_i    plateforme.imports;
  v_pros boolean;
begin
  select * into v_i from plateforme.imports i where i.id = p_import_id;
  if v_i.applique_le is null then
    return;
  end if;
  v_pros := private.comptes_pro_actif(v_i.boutique_id);
  return query
  -- (d'abord les commandes de ce temps-là, souvent quelques-unes ; puis leur trace, par sa clé : un fichier peut toucher
  --  des milliers d'articles)
  with l as materialized (
    select l.id, l.variante_id, l.quantite, l.prix_unitaire_millimes, l.created_at, c.id as commande_id, c.client_id, c.numero, c.statut, c.created_at as le,
           l.produit_nom || coalesce(' · ' || nullif(l.variante_libelle, ''), '') as article
      from public.commandes c join public.commande_lignes l on l.boutique_id = c.boutique_id and l.commande_id = c.id and l.lot_id is null and l.variante_id is not null
     where c.boutique_id = v_i.boutique_id and (p_commande_id is null or c.id = p_commande_id) and c.statut not in ('annulee', 'refusee')
       and (c.created_at between v_i.applique_le and coalesce(v_i.annule_le, now()) or l.created_at between v_i.applique_le and coalesce(v_i.annule_le, now()))
       and not exists (select 1 from public.devis d where d.boutique_id = c.boutique_id and d.commande_id = c.id)
  )
  select l.id, l.commande_id, l.numero, l.statut, l.le, l.article, l.quantite, l.prix_unitaire_millimes, n.normal
    from l
   cross join lateral (select x.avant, x.apres from plateforme.import_traces x
                        where x.import_id = p_import_id and x.genre = 'variante' and x.objet_id = l.variante_id and not x.cree and (x.avant ? 'prix' or x.avant ? 'pro') limit 1) t
   cross join lateral (select x.id, x.produit_id, x.prix_millimes from public.variantes x where x.boutique_id = v_i.boutique_id and x.id = l.variante_id limit 1) v
    left join public.prix_pro pp on v_pros and pp.boutique_id = v_i.boutique_id and pp.variante_id = v.id
    left join lateral (select q.quantite, q.prix_millimes from public.prix_quantite q
                        where q.boutique_id = v_i.boutique_id and q.produit_id = v.produit_id and q.quantite <= l.quantite
                        order by q.quantite desc limit 1) pal on true
   cross join lateral (select v_pros and exists (select 1 from public.comptes_pro cp where cp.boutique_id = v_i.boutique_id and cp.client_id = l.client_id and cp.statut = 'valide'
                                                    and coalesce(cp.decide_le, cp.demande_le) <= l.created_at) as oui) pro
   cross join lateral (select coalesce((t.avant ->> 'prix')::bigint, v.prix_millimes) as avant, coalesce((t.apres ->> 'prix')::bigint, v.prix_millimes) as apres,
                              case when pro.oui then case when t.avant ? 'pro' then (t.avant ->> 'pro')::bigint else pp.prix_millimes end end as pro_avant,
                              case when pro.oui then case when t.apres ? 'pro' then (t.apres ->> 'pro')::bigint else pp.prix_millimes end end as pro_apres) p
   cross join lateral (select private.prix_de_ligne(p.avant, p.pro_avant, pal.quantite, pal.prix_millimes, l.quantite) as normal,
                              private.prix_de_ligne(p.apres, p.pro_apres, pal.quantite, pal.prix_millimes, l.quantite) as net,
                              private.prix_de_ligne(p.apres, p.pro_apres, null, null, l.quantite) as piece) n
   where l.prix_unitaire_millimes in (n.net, n.piece) and l.prix_unitaire_millimes <> n.normal;
end;
$$;
revoke execute on function private.import_lignes(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function private.import_commandes(p_import_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.le)
      from (select l.commande_id as id, l.numero, l.statut, l.le, sum((l.normal - l.paye) * l.quantite)::bigint as manque
              from private.import_lignes(p_import_id) l group by 1, 2, 3, 4) x), '[]'::jsonb);
end;
$$;

-- Un import en place dont les prix sont normaux n'a pas de « commandes à ces prix » à dire : vendre au nouveau prix est
-- ce qu'on lui demandait (une hausse de tarif s'affichait en alerte). Seulement annulé, ou s'il a fait tomber des prix.
select pg_temp.retouche('private.import_lire(uuid)',
  $a$case when i.statut in ('applique', 'annule') then private.import_commandes(i.id) end$a$,
  $b$case when i.statut = 'annule' then private.import_commandes(i.id) end$b$);

create or replace function private.imports_de(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(x.i order by x.created_at desc) from (
      select i.created_at, jsonb_build_object('id', i.id, 'fichier', i.fichier, 'statut', i.statut, 'origine', i.origine, 'created_at', i.created_at,
               'applique_le', i.applique_le, 'annule_le', i.annule_le, 'acteur', private.nom_affiche(coalesce(i.applique_par, i.acteur)),
               'bonnes', coalesce(i.bilan, i.rapport) -> 'bonnes', 'refusees', coalesce(i.bilan, i.rapport) -> 'refusees',
               'prix', p.prix,
               'commandes', case when i.statut = 'annule' or ((p.prix ->> 'moitie')::integer > 0 and i.applique_le > now() - interval '30 days')
                                 then jsonb_array_length(private.import_commandes(i.id)) end,
               'annulable', i.statut = 'applique' and i.applique_le > now() - interval '30 days'
                            and exists (select 1 from plateforme.import_traces t where t.import_id = i.id)) as i
        from plateforme.imports i
       cross join lateral (select case when i.statut in ('applique', 'annule') then private.import_prix(i.id) end as prix) p
       where i.boutique_id = p_boutique_id order by i.created_at desc limit 12) x), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- Une commande à un prix corrigé depuis : un import annulé (ses traces le disent), ou un zéro oublié à la main (un prix
-- tombé de moitié, sans prix barré, qui reprend au moins le double dans la semaine).
-- ---------------------------------------------------------------------
create or replace function private.lignes_prix_casse(p_boutique_id uuid, p_commande_id uuid default null)
returns table (commande_id uuid, numero text, statut public.statut_commande, article text, quantite integer, paye bigint, normal bigint, corrige_le timestamptz, fichier text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pros boolean := private.comptes_pro_actif(p_boutique_id);
begin
  return query
  select distinct on (x.ligne_id) x.commande_id, x.numero, x.statut, x.article, x.quantite, x.paye, x.normal, x.corrige_le, x.fichier
    from (
      select l.ligne_id, l.commande_id, l.numero, l.statut, l.le, l.article, l.quantite, l.paye, l.normal, i.annule_le as corrige_le, i.fichier, 1 as rang
        from plateforme.imports i cross join lateral private.import_lignes(i.id, p_commande_id) l
       where i.boutique_id = p_boutique_id and i.statut = 'annule' and i.annule_le > now() - interval '60 days'
      union all
      select l.id, c.id, c.numero, c.statut, c.created_at, l.produit_nom || coalesce(' · ' || nullif(l.variante_libelle, ''), ''), l.quantite, l.prix_unitaire_millimes, n.normal, s.created_at, null, 2
        from public.commandes c
        join public.commande_lignes l on l.boutique_id = c.boutique_id and l.commande_id = c.id and l.lot_id is null
        join public.variantes v on v.boutique_id = c.boutique_id and v.id = l.variante_id
       cross join lateral (select distinct m.le from (values (c.created_at), (l.created_at)) m(le)) m
       cross join lateral (select h.prix_avant, h.prix_apres, h.barre_apres, h.created_at from public.prix_historique h
                            where h.boutique_id = c.boutique_id and h.variante_id = l.variante_id and h.created_at <= m.le
                            order by h.created_at desc limit 1) t
       cross join lateral (select h.prix_apres, h.created_at from public.prix_historique h
                            where h.boutique_id = c.boutique_id and h.variante_id = l.variante_id and h.created_at > m.le and h.prix_apres <> t.prix_apres
                            order by h.created_at limit 1) s
        left join public.prix_pro pp on v_pros and pp.boutique_id = c.boutique_id and pp.variante_id = l.variante_id
              and exists (select 1 from public.comptes_pro cp where cp.boutique_id = c.boutique_id and cp.client_id = c.client_id and cp.statut = 'valide'
                             and coalesce(cp.decide_le, cp.demande_le) <= l.created_at)
        left join lateral (select q.quantite, q.prix_millimes from public.prix_quantite q
                            where q.boutique_id = c.boutique_id and q.produit_id = v.produit_id and q.quantite <= l.quantite
                            order by q.quantite desc limit 1) pal on true
       cross join lateral (select private.prix_de_ligne(s.prix_apres, pp.prix_millimes, pal.quantite, pal.prix_millimes, l.quantite) as normal,
                                  private.prix_de_ligne(t.prix_apres, pp.prix_millimes, pal.quantite, pal.prix_millimes, l.quantite) as net,
                                  private.prix_de_ligne(t.prix_apres, pp.prix_millimes, null, null, l.quantite) as piece) n
       where c.boutique_id = p_boutique_id and (p_commande_id is null or c.id = p_commande_id)
         and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee') and c.created_at > now() - interval '60 days'
         and t.prix_avant >= 2 * t.prix_apres and s.prix_apres >= 2 * t.prix_apres
         and (t.barre_apres is null or t.barre_apres < t.prix_avant or t.prix_apres * 5 < t.barre_apres) and s.created_at < t.created_at + interval '7 days'
         and l.prix_unitaire_millimes in (n.net, n.piece) and l.prix_unitaire_millimes < n.normal
         and not exists (select 1 from public.devis d where d.boutique_id = c.boutique_id and d.commande_id = c.id)
    ) x
   where x.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee') and x.le > now() - interval '60 days'
   order by x.ligne_id, x.rang, x.corrige_le desc;
end;
$$;

-- Ce qui manque et ce qui est payé en trop se disent à part : ensemble, l'un cachait l'autre.
create or replace function private.prix_casses(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select jsonb_build_object('n', count(distinct x.commande_id), 'manque', coalesce(sum(greatest(x.normal - x.paye, 0) * x.quantite), 0)::bigint,
                   'trop', coalesce(sum(greatest(x.paye - x.normal, 0) * x.quantite), 0)::bigint, 'numeros', to_jsonb((array_agg(distinct x.numero))[1:5]))
            from private.lignes_prix_casse(p_boutique_id) x where x.statut <> 'expediee' having count(*) > 0);
end;
$$;

-- Au Diagnostic, les commandes déjà passées à un prix effondré : celles qui ont payé la moitié, ou moins, de ce qu'elles
-- auraient payé. Un pro à son prix pro d'avant la chute n'en est pas ; un prix pro changé avec elle, si.
select pg_temp.retouche('private.chute_de_prix(uuid)',
  $a$join public.commande_lignes l on l.boutique_id = p_boutique_id and l.variante_id = t.id and l.lot_id is null and l.prix_unitaire_millimes <= t.prix_millimes
                           join public.commandes c on c.boutique_id = p_boutique_id and c.id = l.commande_id and c.created_at >= t.created_at and c.statut not in ('annulee', 'refusee')))$a$,
  $b$join public.commande_lignes l on l.boutique_id = p_boutique_id and l.variante_id = t.id and l.lot_id is null and l.prix_unitaire_millimes <= t.prix_millimes
                           join public.commandes c on c.boutique_id = p_boutique_id and c.id = l.commande_id and greatest(c.created_at, l.created_at) >= t.created_at and c.statut not in ('annulee', 'refusee')
                           left join public.prix_pro pp on pp.boutique_id = p_boutique_id and pp.variante_id = t.id and pp.prix_millimes < t.prix_millimes and pp.updated_at < t.created_at - interval '1 minute'
                                 and exists (select 1 from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = c.client_id and cp.statut = 'valide')
                          where l.prix_unitaire_millimes * 2 <= t.prix_avant and pp.id is null
                            and not exists (select 1 from public.devis d where d.boutique_id = p_boutique_id and d.commande_id = c.id)))$b$);
