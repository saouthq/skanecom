-- =====================================================================
-- LE REGARD DE L'ÉQUIPE — voir sa vitrine derrière la page d'attente
--
-- Une boutique « ouverte pour son équipe seulement » montre à ses
-- visiteurs la page « Ouverture prochaine ». Son équipe, elle, doit voir
-- la vitrine. Jusqu'ici la page d'attente ne laissait passer que le jeton
-- d'un BROUILLON de l'éditeur : sans brouillon (rien changé encore),
-- l'équipe voyait elle aussi la page d'attente.
--
-- Ici : un jeton de regard par boutique, remis aux seuls membres de son
-- équipe (public.gestion_jeton_regard), que la page d'attente laisse
-- passer (public.maintenance_apercu). Il ne montre rien de plus que la
-- vitrine publiée ; il se renouvelle tous les trente jours.
-- =====================================================================

create table private.jetons_regard (
  boutique_id uuid primary key references plateforme.boutiques (id) on delete cascade,
  jeton       uuid not null default gen_random_uuid(),
  cree_le     timestamptz not null default now()
);
revoke all on private.jetons_regard from public, anon, authenticated;

create function public.gestion_jeton_regard(p_boutique_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jeton uuid;
begin
  perform private.catalogue_exige(p_boutique_id);
  insert into private.jetons_regard as r (boutique_id) values (p_boutique_id)
    on conflict (boutique_id) do update set jeton = gen_random_uuid(), cree_le = now()
      where r.cree_le < now() - interval '30 days'
  returning r.jeton into v_jeton;
  if v_jeton is null then
    select r.jeton into v_jeton from private.jetons_regard r where r.boutique_id = p_boutique_id;
  end if;
  return v_jeton;
end;
$$;
revoke execute on function public.gestion_jeton_regard(uuid) from public, anon;
grant  execute on function public.gestion_jeton_regard(uuid) to authenticated;

-- La page d'attente laisse passer : le jeton d'un brouillon (comme avant), ou le jeton de regard.
create or replace function public.maintenance_apercu(p_slug text, p_jeton uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.themes_brouillons t join plateforme.boutiques b on b.id = t.boutique_id
                  where b.slug = p_slug and t.jeton = p_jeton)
      or exists (select 1 from private.jetons_regard r join plateforme.boutiques b on b.id = r.boutique_id
                  where b.slug = p_slug and r.jeton = p_jeton)
$$;
