-- =====================================================================
-- Nouvelle version des conditions : un e-mail, et l'ancienne relisible
-- (alpha, console N079)
-- =====================================================================
--   · Publier une version la montrait au commerçant à sa prochaine visite :
--     qui ne se connecte pas n'en savait rien. Ses propriétaires reçoivent
--     maintenant un e-mail, une seule fois, avec ce qui change.
--   · Le point 8 promet au commerçant de pouvoir relire la version qu'il a
--     acceptée : seule celle en vigueur s'affichait.
-- =====================================================================

create table plateforme.conditions_annoncees (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  version     integer not null references plateforme.conditions_service (version),
  annoncee_le timestamptz not null default now(),
  primary key (boutique_id, version)
);
comment on table plateforme.conditions_annoncees is
  'Les versions des conditions de service déjà écrites par e-mail à chaque boutique : jamais deux fois la même.';
alter table plateforme.conditions_annoncees enable row level security;
revoke all on plateforme.conditions_annoncees from public, anon, authenticated;
grant all on plateforme.conditions_annoncees to service_role;

-- Les versions publiées avant ce jour ne s'écrivent pas après coup.
insert into plateforme.conditions_annoncees (boutique_id, version)
select b.id, c.version from plateforme.boutiques b cross join plateforme.conditions_service c where c.publie_le is not null;

-- Prend (et marque) les boutiques à prévenir de la version en vigueur : ouvertes ou en préparation, déjà là à sa
-- publication, et qui ne l'ont pas encore acceptée. Une boutique née depuis la lit à sa mise en place.
create function public.conditions_a_annoncer(p_limite integer default 10)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c        plateforme.conditions_service;
  v_prises jsonb;
begin
  select * into c from plateforme.conditions_service x where x.version = private.conditions_en_vigueur();
  if c.version is null then return '[]'::jsonb; end if;
  with dues as (
    select b.id, b.slug, b.nom from plateforme.boutiques b
     where not b.demonstration and b.statut in ('active', 'en_preparation') and b.created_at < c.publie_le
       and not exists (select 1 from plateforme.conditions_annoncees a where a.boutique_id = b.id and a.version = c.version)
       and not exists (select 1 from plateforme.conditions_acceptations a where a.boutique_id = b.id and a.version = c.version)
     order by b.slug
     limit greatest(1, least(coalesce(p_limite, 10), 50))
  ), prises as (
    insert into plateforme.conditions_annoncees (boutique_id, version) select d.id, c.version from dues d
    on conflict do nothing returning boutique_id
  )
  select jsonb_agg(jsonb_build_object('boutique_id', d.id, 'slug', d.slug, 'nom', d.nom, 'version', c.version, 'changements', c.changements,
           'courriels', to_jsonb(private.courriels_proprietaires(d.id))))
    into v_prises
    from prises p join dues d on d.id = p.boutique_id;
  return coalesce(v_prises, '[]'::jsonb);
end;
$$;
comment on function public.conditions_a_annoncer(integer) is
  'Les boutiques à prévenir par e-mail de la version en vigueur des conditions, marquées en les prenant ; public.conditions_non_annoncees les rend si l''envoi rate.';
revoke execute on function public.conditions_a_annoncer(integer) from public, anon, authenticated;
grant  execute on function public.conditions_a_annoncer(integer) to service_role;

create function public.conditions_non_annoncees(p_boutique_id uuid, p_version integer)
returns void
language sql
volatile
security definer
set search_path = ''
as $$ delete from plateforme.conditions_annoncees a where a.boutique_id = p_boutique_id and a.version = p_version $$;
revoke execute on function public.conditions_non_annoncees(uuid, integer) from public, anon, authenticated;
grant  execute on function public.conditions_non_annoncees(uuid, integer) to service_role;

-- Relire une version : celle que la boutique a acceptée, telle qu'elle l'a acceptée.
create function public.gestion_conditions_version(p_boutique_id uuid, p_version integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.est_membre(p_boutique_id) then
    raise exception 'Accès refusé' using errcode = 'insufficient_privilege';
  end if;
  return (select jsonb_build_object('version', c.version, 'titre', c.titre, 'texte', c.texte, 'publie_le', c.publie_le,
                   'qui', a.qui, 'au_nom_de', a.au_nom_de, 'le', a.accepte_le)
            from plateforme.conditions_acceptations a join plateforme.conditions_service c on c.version = a.version
           where a.boutique_id = p_boutique_id and a.version = p_version);
end;
$$;
comment on function public.gestion_conditions_version(uuid, integer) is
  'Le texte d''une version des conditions de service que la boutique a acceptée, avec son accord ; null pour une autre.';
revoke execute on function public.gestion_conditions_version(uuid, integer) from public, anon;
grant  execute on function public.gestion_conditions_version(uuid, integer) to authenticated;
