-- =====================================================================
-- SkanEcom — La vue sur toutes les démonstrations, et l'adresse de chaque vitrine
-- =====================================================================
-- 1. Un compte marqué « toutes_demos » (app_metadata, posé par la plateforme,
--    jamais par l'utilisateur) est propriétaire de TOUTES les boutiques de
--    démonstration : celles qui existent, et chacune à sa création (ou quand
--    une boutique devient démonstration). Jamais d'une vraie boutique : seule
--    une démonstration l'y ajoute. C'est le compte de prospection de
--    SkanEcom ; le compte qu'on donne à un prospect, lui, ne voit que les
--    démos qu'on lui ouvre.
-- 2. public.mes_vitrines() : l'adresse principale de chaque boutique du
--    membre connecté — « Voir la vitrine » sur l'écran « Vos boutiques ».
-- =====================================================================

create or replace function private.rattacher_aux_demonstrations(p_boutique_id uuid default null, p_user_id uuid default null)
returns integer
language sql
security definer
set search_path = ''
as $$
  with ajout as (
    insert into plateforme.membres (boutique_id, user_id, role, actif)
    select b.id, u.id, 'proprietaire', true
      from plateforme.boutiques b
      cross join auth.users u
     where b.demonstration
       and (p_boutique_id is null or b.id = p_boutique_id)
       and (p_user_id is null or u.id = p_user_id)
       and coalesce(u.raw_app_meta_data ->> 'toutes_demos', '') = 'true'
    on conflict (boutique_id, user_id) do update set actif = true
    returning 1
  )
  select count(*)::integer from ajout;
$$;

comment on function private.rattacher_aux_demonstrations(uuid, uuid) is
  'Rend les comptes marqués toutes_demos (app_metadata) propriétaires des boutiques de démonstration — toutes, ou celle donnée ; pour un compte donné, ou tous.';

revoke execute on function private.rattacher_aux_demonstrations(uuid, uuid) from public, anon, authenticated;

create or replace function private.boutique_demonstration_rattache()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.demonstration and (tg_op = 'INSERT' or not old.demonstration) then
    perform private.rattacher_aux_demonstrations(new.id, null);
  end if;
  return null;
end;
$$;

drop trigger if exists boutiques_demonstration_rattache on plateforme.boutiques;
create trigger boutiques_demonstration_rattache
  after insert or update of demonstration on plateforme.boutiques
  for each row execute function private.boutique_demonstration_rattache();

-- Celles qui existent déjà (sans effet tant qu'aucun compte n'est marqué).
select private.rattacher_aux_demonstrations();

create or replace function public.mes_vitrines()
returns table (boutique_id uuid, hote text)
language sql
stable
security definer
set search_path = ''
as $$
  select d.boutique_id, d.hote
    from plateforme.domaines d
   where d.principal
     and exists (select 1 from plateforme.membres m
                  where m.boutique_id = d.boutique_id and m.user_id = auth.uid() and m.actif);
$$;

comment on function public.mes_vitrines() is
  'L''adresse principale de chaque boutique dont l''utilisateur connecté est membre : « Voir la vitrine » sur le choix des boutiques.';

revoke execute on function public.mes_vitrines() from public, anon;
grant  execute on function public.mes_vitrines() to authenticated, service_role;
