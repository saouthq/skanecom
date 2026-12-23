-- =====================================================================
-- SkanEcom · le mois en argent, et le livré compté le jour où il est remis
-- (bêta, Slim S029 et S035)
-- =====================================================================
-- « Combien j'ai gagné en janvier ? » : les marges, les livraisons, ce que
-- garde le livreur et la TVA étaient sur quatre écrans, une demi-heure et
-- une feuille pour les réunir. public.gestion_bilan_mois les met en lignes.
--
-- « Ma semaine » disait 56 dinars livrés quand 354 l'avaient été : le livré
-- ne comptait que les commandes PASSÉES dans la semaine, et il faut trois
-- jours pour livrer. Il se compte maintenant au jour de la remise, comme
-- l'objectif du mois ; le reste du tableau suit toujours les commandes
-- passées sur la période.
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

select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$and c.created_at >= p_depuis and (p_jusqua is null or c.created_at < p_jusqua)$a$,
  $b$and c.livree_at >= p_depuis and (p_jusqua is null or c.livree_at < p_jusqua)$b$);

-- Ce qui a été remis au client entre deux moments : les commandes, et leur argent (retours déduits).
create function private.remis_entre(p_boutique_id uuid, p_depuis timestamptz, p_jusqua timestamptz, p_lieu uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'nombre', count(*) filter (where c.echange_de is null),
           'montant_millimes', coalesce(sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes), 0)::bigint)
    from public.commandes c
   where c.boutique_id = p_boutique_id and c.statut = 'livree' and (p_lieu is null or c.lieu_id = p_lieu)
     and c.livree_at >= p_depuis and (p_jusqua is null or c.livree_at < p_jusqua);
$$;
revoke execute on function private.remis_entre(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_tableau_de_bord(uuid, integer, uuid)',
  $a$      'lieux', private.choix_lieux(p_boutique_id),
$a$,
  $b$      'remis', jsonb_build_object('courante', private.remis_entre(p_boutique_id, v_debut, null, p_lieu), 'precedente', private.remis_entre(p_boutique_id, v_avant, v_debut, p_lieu)),
      'lieux', private.choix_lieux(p_boutique_id),
$b$,
  $a$                   coalesce(sum(p.total_millimes + p.par_avoir - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as encaisse
              from periode p where p.tranche = 'courante' and p.lieu_id = x.id) n$a$,
  $b$                   (private.remis_entre(p_boutique_id, v_debut, null, x.id) ->> 'montant_millimes')::bigint as encaisse
              from periode p where p.tranche = 'courante' and p.lieu_id = x.id) n$b$,
  $a$                  from periode p join public.commande_lignes l on l.boutique_id = p.boutique_id and l.commande_id = p.id$a$,
  $b$                  from public.commandes p join public.commande_lignes l on l.boutique_id = p.boutique_id and l.commande_id = p.id$b$,
  $a$                 where p.tranche = 'courante' and p.statut = 'livree'
                 group by 1 having$a$,
  $b$                 where p.boutique_id = p_boutique_id and p.statut = 'livree' and p.livree_at >= v_debut and (p_lieu is null or p.lieu_id = p_lieu)
                 group by 1 having$b$);

select pg_temp.retouche('public.gestion_chiffres_periode(uuid, date, date, uuid)',
  $a$      'argent', private.argent_livre($a$,
  $b$      'remis', private.remis_entre(p_boutique_id, v_debut, v_fin, p_lieu),
      'argent', private.argent_livre($b$);

create function public.gestion_bilan_mois(p_boutique_id uuid, p_mois date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ce_mois date := date_trunc('month', now() at time zone 'Africa/Tunis')::date;
  v_mois    date := least(date_trunc('month', coalesce(p_mois, v_ce_mois))::date, v_ce_mois);
  v_suivant date := (v_mois + interval '1 month')::date;
  v_debut   timestamptz := v_mois::timestamp at time zone 'Africa/Tunis';
  v_fin     timestamptz := v_suivant::timestamp at time zone 'Africa/Tunis';
  v_achats  boolean;
  v_livre   bigint;
  v_tva     bigint;
  v_marge   record;
  v_livreurs record;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');
  -- Le prix d'achat reste à ceux qui le lisent ailleurs (gestion_achats_etat).
  v_achats := private.achats_actif(p_boutique_id) and private.est_membre(p_boutique_id, '{proprietaire,admin}');
  v_livre := private.livre_du_mois(p_boutique_id, v_mois);
  select coalesce(sum(x.ventes), 0)::bigint as ventes, coalesce(sum(x.couvertes), 0)::bigint as couvertes, coalesce(sum(x.cout), 0)::bigint as cout,
         coalesce(sum(x.commandes), 0)::integer as commandes
    into v_marge from private.marges_mois(p_boutique_id, v_mois) x where x.mois = v_mois;
  select coalesce(sum(j.ttc - j.ht) filter (where j.taux is not null), 0)::bigint into v_tva
    from private.tva_journal(p_boutique_id, v_mois, v_suivant - 1, null) j;

  -- Les colis du mois payés au livreur : ce qu'il en a gardé, ce qu'il en gardera, ce qui manque.
  select count(*)::integer as colis,
         count(*) filter (where vs.id is null)::integer as a_verser,
         count(*) filter (where vs.id is null and f.frais is null)::integer as sans_frais,
         coalesce(sum(case when vs.id is null then coalesce(f.frais, 0)
                           when vs.frais_colis_millimes is not null then private.part_versement(vs.frais_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes)
                           else vc.montant_millimes - private.part_versement(vs.recu_millimes, vs.attendu_millimes, k.avant, vc.montant_millimes) end), 0)::bigint as garde,
         coalesce(sum(case when vs.frais_colis_millimes is not null and vs.solde_le is null
                           then private.part_versement(greatest(vs.attendu_millimes - vs.frais_millimes - vs.recu_millimes, 0), vs.attendu_millimes, k.avant, vc.montant_millimes) end), 0)::bigint as manque,
         coalesce(sum(case when vs.frais_colis_millimes is not null and vs.solde_le is not null
                           then private.part_versement(greatest(vs.attendu_millimes - vs.frais_millimes - vs.recu_millimes, 0), vs.attendu_millimes, k.avant, vc.montant_millimes) end), 0)::bigint as perdu
    into v_livreurs
    from public.commandes c
    left join public.versement_commandes vc on vc.boutique_id = c.boutique_id and vc.commande_id = c.id
    left join public.versements vs on vs.boutique_id = vc.boutique_id and vs.id = vc.versement_id
    left join lateral (select coalesce(sum(x.montant_millimes), 0)::bigint as avant from public.versement_commandes x
                        where x.boutique_id = vc.boutique_id and x.versement_id = vc.versement_id and x.commande_id < vc.commande_id) k on true
    left join lateral (select private.frais_du_livreur(p_boutique_id, private.cle_transporteur(c.transporteur)) as frais where vs.id is null) f on true
   where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.mode_paiement = 'cod' and c.mode_livraison = 'domicile'
     and c.livree_at >= v_debut and c.livree_at < v_fin
     and (c.echange_de is null or c.total_millimes > 0 or private.a_remettre(c) > 0);

  return jsonb_build_object(
    'mois', to_char(v_mois, 'YYYY-MM'), 'en_cours', v_mois = v_ce_mois,
    -- Le premier mois qui a quelque chose à dire : on ne remonte pas au-delà.
    'premier', (select to_char(date_trunc('month', min(c.livree_at) at time zone 'Africa/Tunis'), 'YYYY-MM') from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'livree'),
    'commandes', v_marge.commandes,
    'ventes_millimes', v_marge.ventes, 'livraison_millimes', v_livre - v_marge.ventes, 'livre_millimes', v_livre,
    'tva_millimes', v_tva,
    'achats_millimes', case when v_achats then v_marge.cout end,
    -- La part des ventes dont on connaît le prix d'achat : le reste n'est pas déduit.
    'ventes_couvertes_millimes', case when v_achats then v_marge.couvertes end,
    'livreurs', jsonb_build_object('colis', v_livreurs.colis, 'a_verser', v_livreurs.a_verser, 'sans_frais', v_livreurs.sans_frais,
                                   'garde_millimes', v_livreurs.garde, 'manque_millimes', v_livreurs.manque, 'perdu_millimes', v_livreurs.perdu),
    'refusees', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'refusee' and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),
    'reste_millimes', v_livre - v_tva - case when v_achats then v_marge.cout else 0 end - v_livreurs.garde - v_livreurs.perdu);
end;
$$;
revoke execute on function public.gestion_bilan_mois(uuid, date) from public, anon;
grant execute on function public.gestion_bilan_mois(uuid, date) to authenticated;
comment on function public.gestion_bilan_mois(uuid, date) is
  'Un mois en argent, au jour de la livraison : ventes, livraisons, TVA, prix d''achat (à qui les lit), ce que gardent les livreurs, et ce qu''il reste. Direction, comptabilité, lecture.';
