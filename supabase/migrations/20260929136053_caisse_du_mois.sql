-- =====================================================================
-- La caisse d'un magasin, par jour et par mois (alpha, Mourad N093).
--
-- Mourad tient deux magasins. L'écran lui disait la caisse de ce soir, celle
-- d'hier, et un total « sur 30 jours » : pas un jour passé, pas un mois, pas
-- de tableur. Janvier, il l'a compté à la main : Sfax 10,300 en espèces ;
-- Gabès 48,500 en espèces et 297,900 par carte.
-- Et ce total oubliait de l'argent : il suivait les ventes, pas la caisse.
-- 1,900 rendus à Karim le 18 janvier sur une vente du 4 n'en étaient pas
-- ôtés (329,300 affichés, 327,400 entrés).
--
-- Désormais une seule source, private.caisse_jours : ce qui est entré et
-- sorti de chaque caisse, jour par jour. La caisse du soir, celle du
-- vendeur, les trente jours, le mois et son tableur en sont tous des
-- sommes : ils ne peuvent plus se contredire.
-- =====================================================================

-- L'argent de chaque caisse, jour par jour. p_lieu : un magasin ; p_auteur : ce qu'une personne a encaissé et rendu.
-- Une ligne par jour et par magasin où il s'est passé quelque chose ; sans magasin (une seule caisse, un vieux
-- remboursement), lieu_id est null.
create function private.caisse_jours(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid default null, p_auteur uuid default null)
returns table (jour date, lieu_id uuid, especes bigint, carte bigint, cheque bigint, virement bigint, reglements bigint, rendu bigint, carte_rendue bigint, ventes integer, retraits integer)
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
    select m.jour, m.lieu,
           coalesce(sum(m.montant) filter (where m.quoi = 'especes'), 0)::bigint, coalesce(sum(m.montant) filter (where m.quoi = 'carte'), 0)::bigint,
           coalesce(sum(m.montant) filter (where m.quoi = 'cheque'), 0)::bigint, coalesce(sum(m.montant) filter (where m.quoi = 'virement'), 0)::bigint,
           coalesce(sum(m.montant) filter (where m.quoi = 'reglement'), 0)::bigint, coalesce(sum(m.montant) filter (where m.quoi = 'rendu'), 0)::bigint,
           coalesce(sum(m.montant) filter (where m.quoi = 'carte_rendue'), 0)::bigint,
           coalesce(sum(m.vente), 0)::integer, coalesce(sum(m.retrait), 0)::integer
      from (
        -- Vendu au comptoir ou retiré, le jour où le client est reparti avec.
        select (c.livree_at at time zone 'Africa/Tunis')::date as jour, c.lieu_id as lieu, coalesce(c.paye_par, 'especes') as quoi, c.total_millimes as montant,
               case when c.sur_place and c.echange_de is null then 1 end as vente, case when not c.sur_place and c.echange_de is null then 1 end as retrait
          from public.commandes c
         where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu)
           and c.mode_livraison = 'retrait' and c.statut = 'livree' and c.mode_paiement = 'cod' and c.livree_at >= v_debut and c.livree_at < v_fin
           and case when p_auteur is null then true else private.encaissee_par(c.boutique_id, c.id) = p_auteur end
        union all
        -- Les espèces d'un client professionnel qui règle plus tard : à la caisse du lieu de sa commande.
        select r.recu_le, c.lieu_id, 'reglement', r.montant_millimes, null, null
          from public.reglements r left join public.commandes c on c.boutique_id = r.boutique_id and c.numero = r.numeros[1]
         where r.boutique_id = p_boutique_id and r.moyen = 'especes' and r.annule_le is null and r.recu_le between p_du and p_au
           and (p_lieu is null or c.lieu_id = p_lieu) and (p_auteur is null or r.auteur_id = p_auteur)
        union all
        -- Rendu à un client, le jour où l'argent est sorti ; le jour de la vente n'y change rien.
        select coalesce(r.sortie_le, (r.created_at at time zone 'Africa/Tunis')::date), r.caisse_id, 'rendu', r.montant_millimes - r.deduit_millimes, null, null
          from public.commande_remboursements r
         where r.boutique_id = p_boutique_id and r.de_la_caisse and (p_lieu is null or r.caisse_id = p_lieu) and (p_auteur is null or r.auteur_id = p_auteur)
           and coalesce(r.sortie_le, (r.created_at at time zone 'Africa/Tunis')::date) between p_du and p_au
        union all
        -- Revenu sur une carte : au magasin où l'échange s'est fait, sinon à celui de la vente (…_carte_dans_les_deux_sens).
        select (r.created_at at time zone 'Africa/Tunis')::date, coalesce(e.lieu_id, c.lieu_id), 'carte_rendue', r.montant_millimes - r.deduit_millimes, null, null
          from public.commande_remboursements r
          join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
          left join public.commandes e on e.boutique_id = r.boutique_id and e.id = r.echange_id and e.mode_livraison = 'retrait'
         where r.boutique_id = p_boutique_id and r.mode = 'carte' and (p_lieu is null or coalesce(e.lieu_id, c.lieu_id) = p_lieu) and (p_auteur is null or r.auteur_id = p_auteur)
           and r.created_at >= v_debut and r.created_at < v_fin
      ) m
     group by m.jour, m.lieu;
end;
$$;
revoke execute on function private.caisse_jours(uuid, date, date, uuid, uuid) from public, anon, authenticated, service_role;

-- La caisse d'un soir : la somme de son jour.
create or replace function private.caisse_tenue_par(p_boutique_id uuid, p_lieu uuid, p_jour date, p_auteur uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('especes', x.especes, 'carte', x.carte, 'cheque', x.cheque, 'virement', x.virement,
                            'reglements', x.reglements, 'rendu', x.rendu, 'dans_la_caisse', x.especes + x.reglements - x.rendu)
         || case when x.carte_rendue > 0 then jsonb_build_object('carte_rendue', x.carte_rendue) else '{}'::jsonb end
    from (select coalesce(sum(j.especes), 0)::bigint as especes, coalesce(sum(j.carte), 0)::bigint as carte, coalesce(sum(j.cheque), 0)::bigint as cheque,
                 coalesce(sum(j.virement), 0)::bigint as virement, coalesce(sum(j.reglements), 0)::bigint as reglements, coalesce(sum(j.rendu), 0)::bigint as rendu,
                 coalesce(sum(j.carte_rendue), 0)::bigint as carte_rendue
            from private.caisse_jours(p_boutique_id, p_jour, p_jour, p_lieu, p_auteur) j) x;
$$;

-- Trente jours : tout ce qui est entré au magasin moins tout ce qui en est ressorti, en espèces ou sur une carte.
create or replace function private.au_magasin(p_boutique_id uuid, p_lieu uuid, p_depuis date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with places as (
    select l.id, l.nom, l.retrait, l.position, l.created_at from public.lieux_stock l
     where private.choix_lieux(p_boutique_id) is not null and l.boutique_id = p_boutique_id and (p_lieu is null or l.id = p_lieu)
    union all
    select null, null, false, 0, now() where private.choix_lieux(p_boutique_id) is null
  ), j as materialized (
    select k.*, k.especes + k.carte + k.cheque + k.virement + k.reglements - k.rendu - k.carte_rendue as entre
      from private.caisse_jours(p_boutique_id, p_depuis, p_depuis + 29, p_lieu) k
  )
  select jsonb_agg(jsonb_build_object('id', l.id, 'nom', l.nom, 'ventes', n.ventes, 'retraits', n.retraits,
                                      'jour_millimes', n.jour, 'trente_millimes', n.trente,
                                      'caisse', private.caisse_du_jour(p_boutique_id, l.id, p_depuis + 29), 'hier', private.caisse_du_jour(p_boutique_id, l.id, p_depuis + 28))
                   order by l.position, l.created_at)
    from places l
    cross join lateral (
      select coalesce(sum(j.ventes), 0)::int as ventes, coalesce(sum(j.retraits), 0)::int as retraits, count(*) as jours,
             coalesce(sum(j.entre) filter (where j.jour = p_depuis + 29), 0)::bigint as jour, coalesce(sum(j.entre), 0)::bigint as trente
        from j where l.id is null or j.lieu_id = l.id) n
   where l.retrait or n.jours > 0;
$$;

-- Le mois d'une caisse : ses jours, et la somme de chaque magasin. La direction et la comptabilité ; la lecture regarde.
create function public.gestion_caisse_periode(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');
  return (
    with j as (select * from private.caisse_jours(p_boutique_id, p_du, p_au, p_lieu)),
    l as (select x.id, x.nom, x.position, x.created_at from public.lieux_stock x where x.boutique_id = p_boutique_id and private.choix_lieux(p_boutique_id) is not null)
    select jsonb_build_object('du', p_du, 'au', p_au, 'lieux', private.choix_lieux(p_boutique_id),
      -- Une seule caisse : « nom » est null, l'écran ne parle pas de magasin.
      'caisses', coalesce((select jsonb_agg(x.c order by x.position nulls last, x.created_at) from (
          select l.position, l.created_at, jsonb_build_object('id', l.id, 'nom', l.nom, 'especes', sum(j.especes), 'reglements', sum(j.reglements), 'rendu', sum(j.rendu),
                                    'dans_la_caisse', sum(j.especes + j.reglements - j.rendu), 'carte', sum(j.carte), 'carte_rendue', sum(j.carte_rendue),
                                    'cheque', sum(j.cheque), 'virement', sum(j.virement), 'ventes', sum(j.ventes), 'retraits', sum(j.retraits)) as c
            from j left join l on l.id = j.lieu_id group by l.id, l.nom, l.position, l.created_at) x), '[]'::jsonb),
      'jours', coalesce((select jsonb_agg(x.c order by x.jour, x.position nulls last, x.created_at) from (
          select j.jour, l.position, l.created_at, jsonb_build_object('jour', j.jour, 'id', l.id, 'nom', l.nom, 'especes', sum(j.especes), 'reglements', sum(j.reglements), 'rendu', sum(j.rendu),
                                    'dans_la_caisse', sum(j.especes + j.reglements - j.rendu), 'carte', sum(j.carte), 'carte_rendue', sum(j.carte_rendue),
                                    'cheque', sum(j.cheque), 'virement', sum(j.virement)) as c
            from j left join l on l.id = j.lieu_id group by j.jour, l.id, l.nom, l.position, l.created_at) x), '[]'::jsonb)));
end;
$$;

-- Le même, dans un tableur : une ligne par jour et par magasin. La somme de chaque colonne est celle de l'écran.
create function public.gestion_export_caisse(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lignes jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  select coalesce(jsonb_agg(case when x.l ->> 'nom' is null then x.l - '{id,nom}'::text[] else (x.l - '{id,nom}'::text[]) || jsonb_build_object('lieu', x.l -> 'nom') end
                            || jsonb_build_object('reglements', nullif((x.l ->> 'reglements')::bigint, 0), 'carte_rendue', nullif((x.l ->> 'carte_rendue')::bigint, 0),
                                                  'cheque', nullif((x.l ->> 'cheque')::bigint, 0), 'virement', nullif((x.l ->> 'virement')::bigint, 0)) order by x.n), '[]'::jsonb) into v_lignes
    from jsonb_array_elements(public.gestion_caisse_periode(p_boutique_id, p_du, p_au, p_lieu) -> 'jours') with ordinality x(l, n);
  perform private.console_trace(auth.uid(), p_boutique_id, 'export.caisse', null, null, jsonb_build_object('lignes', jsonb_array_length(v_lignes), 'du', p_du, 'au', p_au));
  return v_lignes;
end;
$$;

revoke execute on function public.gestion_caisse_periode(uuid, date, date, uuid), public.gestion_export_caisse(uuid, date, date, uuid) from public, anon;
grant execute on function public.gestion_caisse_periode(uuid, date, date, uuid), public.gestion_export_caisse(uuid, date, date, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
