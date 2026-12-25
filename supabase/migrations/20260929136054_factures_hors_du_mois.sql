-- =====================================================================
-- Des factures datées du mois, qui ne sont pas dans la TVA du mois : la page
-- et son tableur le disent (alpha, Nadia N110).
--
-- FA-0001 (338, dont 53,966 de TVA) et FA-0004 (13, dont 2,076) sont datées
-- du 18 janvier. Leurs colis n'étaient pas livrés en janvier : la TVA de
-- janvier ne les compte pas, et rien ne le disait à Nadia ni à son
-- comptable. La page des factures avait bien son rapprochement (Mourad
-- N077) ; celle qu'on ouvre pour déclarer, non.
--
-- On ne tranche pas la règle fiscale. On dit les faits : lesquelles, combien,
-- et quand elles compteront ici ; la question, elle, est pour le comptable.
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

-- Les documents faits dans la période que la TVA de la période ne compte pas : `pas_livree` (elle comptera le jour de la
-- livraison), `autre_mois` (livrée ou rendue avant, ou après), `annulee` (elle ne comptera jamais). Une facture et
-- l'avoir qui l'annule en entier dans la même période s'effacent l'un l'autre. Un avoir est en moins.
create function private.factures_hors_periode(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid)
returns table (numero text, genre text, commande text, client text, emise_le timestamptz, ttc bigint, tva bigint, tva_le timestamptz, pourquoi text)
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
    select f.numero, f.genre::text, f.contenu #>> '{commande,numero}', f.contenu #>> '{client,nom}', f.emise_le, x.ttc, x.tva, x.tva_le,
           case when x.tva_le is not null then 'autre_mois' when x.sans_vente then 'annulee' else 'pas_livree' end
      from private.factures_et_tva(p_boutique_id) x
      join public.factures f on f.boutique_id = p_boutique_id and f.id = x.facture_id
      join public.commandes c on c.boutique_id = p_boutique_id and c.id = x.commande_id
      left join public.factures a on a.boutique_id = p_boutique_id and a.id = f.annulee_par
      left join public.factures o on o.boutique_id = p_boutique_id and o.id = f.origine_id
     where x.emise_le >= v_debut and x.emise_le < v_fin and not coalesce(x.tva_le >= v_debut and x.tva_le < v_fin, false)
       and x.tva <> 0 and (p_lieu is null or c.lieu_id = p_lieu)
       and not coalesce(case when f.genre = 'facture' then a.total_millimes = f.total_millimes and a.emise_le >= v_debut and a.emise_le < v_fin
                             else f.remboursement_id is null and o.total_millimes = f.total_millimes and o.emise_le >= v_debut and o.emise_le < v_fin end, false)
     order by f.emise_le, f.rang;
end;
$$;
revoke execute on function private.factures_hors_periode(uuid, date, date, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_tva_periode(uuid,date,date,uuid)',
  $a$      'factures', exists (select 1$a$,
  $b$      'hors_du_mois', (select case when count(*) > 0 then jsonb_build_object('nombre', count(*), 'ttc', sum(h.ttc), 'tva', sum(h.tva),
                         'documents', jsonb_agg(jsonb_build_object('numero', h.numero, 'genre', h.genre, 'commande', h.commande, 'client', h.client, 'emise_le', h.emise_le,
                                                                  'ttc', h.ttc, 'tva', h.tva, 'tva_le', h.tva_le, 'pourquoi', h.pourquoi) order by h.emise_le, h.numero)) end
                         from private.factures_hors_periode(p_boutique_id, p_du, p_au, p_lieu) h),
      'factures', exists (select 1$b$);

-- Dans le tableur, après les ventes et les retours : leurs montants ont leurs colonnes à eux, la somme de « Montant de
-- TVA » reste celle de l'écran.
select pg_temp.retouche('public.gestion_export_tva(uuid,date,date,uuid)',
  $a$    join public.commandes c on c.boutique_id = p_boutique_id and c.id = j.commande_id;
$a$,
  $b$    join public.commandes c on c.boutique_id = p_boutique_id and c.id = j.commande_id;
  v_lignes := v_lignes || coalesce((
    select jsonb_agg(jsonb_build_object('date', h.emise_le, 'nature', h.genre || '_hors', 'numero', h.commande, 'nom', h.client, 'facture', h.numero,
                                        'hors_ttc', h.ttc, 'hors_tva', h.tva, 'compte_le', (h.tva_le at time zone 'Africa/Tunis')::date, 'pourquoi', h.pourquoi)
                     || (select private.societe_de(c) || case when private.choix_lieux(p_boutique_id) is not null then jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id)) else '{}'::jsonb end
                           from public.commandes c where c.boutique_id = p_boutique_id and c.numero = h.commande) order by h.emise_le, h.numero)
      from private.factures_hors_periode(p_boutique_id, p_du, p_au, p_lieu) h), '[]'::jsonb);
$b$);

-- Le tableur des factures laissait vide le jour d'une facture pas encore livrée : il dit pourquoi.
select pg_temp.retouche('public.gestion_export_factures(uuid,date,date)',
  $a$select x.facture_id, x.tva_le from$a$, $b$select x.facture_id, x.tva_le, x.sans_vente from$b$,
  $a$'tva_le', (select (x.tva_le at time zone 'Africa/Tunis')::date from tva x where x.facture_id = f.id))$a$,
  $b$'tva_le', (select (x.tva_le at time zone 'Africa/Tunis')::date from tva x where x.facture_id = f.id),
           'pourquoi', (select case when x.tva_le is not null then null when x.sans_vente then 'annulee' else 'pas_livree' end from tva x where x.facture_id = f.id))$b$);

notify pgrst, 'reload schema';
