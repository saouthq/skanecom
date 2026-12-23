-- =====================================================================
-- « Voir sur la vitrine » montre la fiche, pas la page d'attente
--
-- Alpha, 23/12 : la boutique est « ouverte pour vous seule », et pourtant
-- « Voir sur la vitrine », depuis la fiche d'un article, menait à « Chez
-- Nadia ouvre bientôt ». Le jeton de regard de l'équipe
-- (public.gestion_jeton_regard) laisse passer derrière la page d'attente,
-- mais il dure trente jours et reste au propriétaire et à l'administrateur
-- (audit du 07/12 : un ancien employé gardait la porte ouverte).
--
-- Ici, un regard de deux heures, à chacun le sien : tout membre actif le
-- reçoit en touchant « Voir sur la vitrine » ; il cesse de valoir au bout
-- de deux heures, ou dès que l'accès du membre est retiré.
-- =====================================================================

create table private.regards_membres (
  jeton       uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  expire_le   timestamptz not null default now() + interval '2 hours',
  unique (boutique_id, user_id)
);
create index regards_membres_user_idx on private.regards_membres (user_id);
revoke all on private.regards_membres from public, anon, authenticated;

create function public.gestion_regard(p_boutique_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jeton uuid;
begin
  perform private.catalogue_exige(p_boutique_id);
  -- Encore bon une heure au moins : le même (l'onglet déjà ouvert le garde) ; sinon un neuf.
  insert into private.regards_membres as r (boutique_id, user_id) values (p_boutique_id, auth.uid())
    on conflict (boutique_id, user_id) do update
      set jeton = case when r.expire_le > now() + interval '1 hour' then r.jeton else gen_random_uuid() end,
          expire_le = case when r.expire_le > now() + interval '1 hour' then r.expire_le else now() + interval '2 hours' end
  returning r.jeton into v_jeton;
  return v_jeton;
end;
$$;
comment on function public.gestion_regard(uuid) is
  'Le jeton de regard d''un membre, bon deux heures : la vitrine derrière la page d''attente, ouverte à lui seul (?apercu=<jeton>.0).';
revoke all on function public.gestion_regard(uuid) from public, anon;
grant execute on function public.gestion_regard(uuid) to authenticated;

-- La façade demande si un jeton est vrai : celui d'un brouillon, le regard de la direction, ou celui d'un membre.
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
      or exists (select 1 from private.regards_membres r
                   join plateforme.boutiques b on b.id = r.boutique_id
                   join plateforme.membres m on m.boutique_id = r.boutique_id and m.user_id = r.user_id and m.actif
                  where b.slug = p_slug and r.jeton = p_jeton and r.expire_le > now())
$$;
