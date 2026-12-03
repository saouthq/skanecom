-- =====================================================================
-- « Sans objet » : une caractéristique qui ne concerne pas un produit
-- (revue de Luna, document 3, C11). « Compléter Puissance » proposait des
-- coffrets d'embouts, des forets, une lame de scie : rien à y écrire, et
-- ils restaient « à compléter » pour toujours. Le commerçant les marque
-- sans objet : ils sortent des produits concernés (couverture, liste à
-- compléter) ; la fiche du produit n'en dit rien.
-- =====================================================================

create table public.attribut_sans_objet (
  id          uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  attribut_id uuid not null,
  produit_id  uuid not null,
  created_at  timestamptz not null default now(),
  cree_par    uuid references auth.users (id) on delete set null,
  unique (boutique_id, id),
  unique (boutique_id, attribut_id, produit_id),
  foreign key (boutique_id, attribut_id) references public.attributs (boutique_id, id) on delete cascade,
  foreign key (boutique_id, produit_id) references public.produits (boutique_id, id) on delete cascade
);
comment on table public.attribut_sans_objet is
  'Les produits qu''une caractéristique ne concerne pas (« Sans objet ») : hors de sa couverture et de la saisie en série.';
create trigger attribut_sans_objet_boutique_immuable before update of boutique_id on public.attribut_sans_objet
  for each row execute function private.boutique_immuable();
alter table public.attribut_sans_objet enable row level security;
create policy "attribut_sans_objet : l'équipe lit ceux de sa boutique"
  on public.attribut_sans_objet for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.attribut_sans_objet from anon, authenticated;
grant select on public.attribut_sans_objet to authenticated;

create or replace function private.produits_concernes(p_boutique_id uuid, p_attribut_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive rayons as (
    select ra.categorie_id as id from public.rayon_attributs ra
     where ra.boutique_id = p_boutique_id and ra.attribut_id = p_attribut_id
    union
    select c.id from public.categories c join rayons r on c.parent_id = r.id where c.boutique_id = p_boutique_id
  )
  select p.id from public.produits p
   where p.boutique_id = p_boutique_id
     and (not exists (select 1 from public.rayon_attributs ra where ra.boutique_id = p_boutique_id and ra.attribut_id = p_attribut_id)
          or p.categorie_id in (select id from rayons))
     -- Marqué « sans objet » pour cette caractéristique : pas concerné.
     and not exists (select 1 from public.attribut_sans_objet so
                      where so.boutique_id = p_boutique_id and so.attribut_id = p_attribut_id and so.produit_id = p.id)
$$;
revoke execute on function private.produits_concernes(uuid, uuid) from public, anon, authenticated;

create function public.gestion_caracteristique_sans_objet(p_boutique_id uuid, p_attribut_id uuid, p_produits uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not exists (select 1 from public.attributs a where a.boutique_id = p_boutique_id and a.id = p_attribut_id) then
    raise exception 'Caractéristique introuvable' using errcode = 'no_data_found', hint = 'caracteristique';
  end if;
  insert into public.attribut_sans_objet (boutique_id, attribut_id, produit_id, cree_par)
  select p_boutique_id, p_attribut_id, p.id, auth.uid()
    from public.produits p
   where p.boutique_id = p_boutique_id and p.id = any (coalesce(p_produits, '{}'))
  on conflict (boutique_id, attribut_id, produit_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.gestion_caracteristique_sans_objet(uuid, uuid, uuid[]) from public, anon;
grant  execute on function public.gestion_caracteristique_sans_objet(uuid, uuid, uuid[]) to authenticated;
