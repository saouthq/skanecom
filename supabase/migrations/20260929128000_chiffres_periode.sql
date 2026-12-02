-- =====================================================================
-- SkanEcom — LES CHIFFRES D'UNE PÉRIODE CHOISIE (revue du backoffice, 02/12/2026)
-- =====================================================================
--
-- Le tableau de bord lit 7, 30 ou 90 jours finissant aujourd'hui. « Le
-- comptable demande le chiffre du 1er au 15 » n'avait pas de réponse.
--
-- public.gestion_chiffres_periode rend, pour les commandes PASSÉES entre
-- deux dates (jours de Tunis, bornes comprises), ce qu'elles sont devenues :
-- reçues, livrées et encaissées, refusées, annulées, encore en cours.
-- Même convention que le tableau de bord : la date est celle de la
-- commande, pas celle de sa livraison.
--
-- public.gestion_export_commandes_periode rend les lignes de l'export des
-- commandes pour la même période (mêmes colonnes, mêmes droits, même trace).

create function private.bornes_periode(p_du date, p_au date, out v_debut timestamptz, out v_fin timestamptz)
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_du is null or p_au is null then
    raise exception 'Choisissez les deux dates de la période' using errcode = 'check_violation', hint = 'periode';
  end if;
  if p_au < p_du then
    raise exception 'La période finit avant de commencer : inversez les deux dates' using errcode = 'check_violation', hint = 'periode';
  end if;
  if p_au - p_du > 366 then
    raise exception 'Une période d''un an au plus' using errcode = 'check_violation', hint = 'periode';
  end if;
  v_debut := (p_du::timestamp) at time zone 'Africa/Tunis';
  v_fin   := ((p_au + 1)::timestamp) at time zone 'Africa/Tunis';
end;
$$;
revoke execute on function private.bornes_periode(date, date) from public, anon, authenticated;

create function public.gestion_chiffres_periode(p_boutique_id uuid, p_du date, p_au date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_debut timestamptz;
  v_fin   timestamptz;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture}');
  select b.v_debut, b.v_fin into v_debut, v_fin from private.bornes_periode(p_du, p_au) b;
  return (
    select jsonb_build_object(
      'du', p_du, 'au', p_au, 'jours', p_au - p_du + 1,
      'recues',     count(*),
      'livrees',    count(*) filter (where c.statut = 'livree'),
      'refusees',   count(*) filter (where c.statut = 'refusee'),
      'annulees',   count(*) filter (where c.statut = 'annulee'),
      'en_cours',   count(*) filter (where c.statut in ('recue', 'confirmee', 'expediee')),
      'encaisse_millimes', coalesce(sum(c.total_millimes) filter (where c.statut = 'livree'), 0),
      'en_cours_millimes', coalesce(sum(c.total_millimes) filter (where c.statut in ('recue', 'confirmee', 'expediee')), 0),
      'perdu_millimes',    coalesce(sum(c.total_millimes) filter (where c.statut = 'refusee'), 0),
      'panier_moyen_millimes', coalesce(round(avg(c.total_millimes) filter (where c.statut <> 'annulee')), 0))
      from public.commandes c
     where c.boutique_id = p_boutique_id and c.created_at >= v_debut and c.created_at < v_fin and c.statut <> 'a_arbitrer');
end;
$$;
comment on function public.gestion_chiffres_periode(uuid, date, date) is
  'Les commandes passées entre deux dates (jours de Tunis, bornes comprises) et ce qu''elles sont devenues : reçues, livrées et encaissées, refusées, annulées, en cours. Propriétaire, administrateur, lecture seule.';

create function public.gestion_export_commandes_periode(p_boutique_id uuid, p_du date, p_au date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_debut timestamptz;
  v_fin   timestamptz;
begin
  select b.v_debut, b.v_fin into v_debut, v_fin from private.bornes_periode(p_du, p_au) b;
  -- (gestion_export revérifie le rôle et trace l'export)
  return coalesce((
    select jsonb_agg(x order by x ->> 'date')
      from jsonb_array_elements(public.gestion_export(p_boutique_id, 'commandes')) x
     where (x ->> 'date')::timestamptz >= v_debut and (x ->> 'date')::timestamptz < v_fin), '[]'::jsonb);
end;
$$;
comment on function public.gestion_export_commandes_periode(uuid, date, date) is
  'L''export des commandes (propriétaire, administrateur), limité aux commandes passées entre deux dates.';

revoke execute on function public.gestion_chiffres_periode(uuid, date, date) from public, anon;
revoke execute on function public.gestion_export_commandes_periode(uuid, date, date) from public, anon;
grant  execute on function public.gestion_chiffres_periode(uuid, date, date) to authenticated;
grant  execute on function public.gestion_export_commandes_periode(uuid, date, date) to authenticated;
