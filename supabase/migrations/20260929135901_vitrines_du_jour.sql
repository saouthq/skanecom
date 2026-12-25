-- ============================================================================
-- LES VITRINES QUI CHANGENT À MINUIT — un bloc de l'accueil ou une annonce
-- dont le dernier jour était hier ne s'affiche plus (…_blocs_dates). Mais la
-- vitrine garde ses pages : le premier visiteur du matin voyait encore la
-- promotion d'hier, et c'est justement lui qui la demande (alpha, Nadia N104).
-- Le passage de l'heure lit ici les boutiques à renouveler, et vide leur garde.
--
-- Seulement dans les quatre premières heures du jour (Tunis) : un passage raté
-- se rattrape à l'heure d'après, et l'on ne vide rien le reste de la journée.
-- ============================================================================

create function public.vitrines_du_jour(p_maintenant timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ici timestamp := p_maintenant at time zone 'Africa/Tunis';
  v_hier text := (v_ici::date - 1)::text;
begin
  if extract(hour from v_ici) >= 4 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(b.slug order by b.slug)
      from plateforme.boutiques b
     where b.statut = 'active'
       and (exists (select 1 from public.themes t
                     where t.boutique_id = b.id
                       and jsonb_path_exists(t.sections, '$[*].** ? (@.jusquau == $hier)', jsonb_build_object('hier', v_hier)))
         or exists (select 1 from public.reglages r
                     where r.boutique_id = b.id and r.cle = 'vitrine.annonce_jusquau' and r.valeur = to_jsonb(v_hier)))
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.vitrines_du_jour(timestamptz) from public, anon, authenticated;
grant execute on function public.vitrines_du_jour(timestamptz) to service_role;
