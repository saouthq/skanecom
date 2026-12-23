-- =====================================================================
-- UNE OPTION QUI SE FERME SE DIT À LA BOUTIQUE
-- =====================================================================
-- Alpha, Nadia N084 : SkanEcom a fermé ses promotions un matin. Rien ne le
-- lui a dit ; elle l'a appris par le journal, et l'écran n'offrait aucun
-- moyen de les redemander.
--
-- « Aujourd'hui » le dit à la direction : la semaine avant la fin d'une
-- option offerte, puis la semaine qui suit une fermeture.
-- =====================================================================

create function public.gestion_options_qui_finissent(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.fermee desc, x.jusqu_au, x.libelle), '[]'::jsonb)
    from (
      select d.libelle_fr as libelle, x.jusqu_au, false as fermee
        from plateforme.droits_boutique x
        join plateforme.droits d on d.code = x.droit
       where x.boutique_id = p_boutique_id and x.accorde
         and x.jusqu_au between (now() at time zone 'Africa/Tunis')::date and (now() at time zone 'Africa/Tunis')::date + 7
      union all
      -- Le module attend son droit : retiré par SkanEcom, ou arrivé au bout de son prêt.
      select m.libelle_fr, null, true
        from plateforme.modules_actifs a
        join plateforme.modules m on m.code = a.module
       where a.boutique_id = p_boutique_id and a.attend_droit and not a.actif and a.active_le > now() - interval '7 days'
    ) x);
end;
$$;
comment on function public.gestion_options_qui_finissent(uuid) is
  'Pour la direction : les options offertes qui finissent dans la semaine (jusqu_au), et celles que SkanEcom a fermées depuis moins d''une semaine (fermee).';
revoke execute on function public.gestion_options_qui_finissent(uuid) from public, anon;
grant execute on function public.gestion_options_qui_finissent(uuid) to authenticated, service_role;
