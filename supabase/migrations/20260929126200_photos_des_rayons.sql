-- ============================================================================
-- LA PHOTO D'UN RAYON, D'OFFICE — celle d'un de ses produits
--
-- Une boutique toute neuve (son catalogue importé, ses photos déposées)
-- montrait à l'accueil des tuiles de rayons « photo à venir » : la photo
-- d'un rayon ne venait que du backoffice (Rayons), un par un. Un rayon sans
-- photo prend désormais celle du premier produit en vitrine de sa branche
-- (lui, puis ses sous-rayons) : les produits mis en avant d'abord. La photo
-- que le commerçant pose lui-même garde toujours la main.
-- ============================================================================

create function private.photos_des_rayons(p_cadre jsonb, p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_cadre is null or jsonb_typeof(p_cadre -> 'categories') is distinct from 'array' then p_cadre
    else jsonb_set(p_cadre, '{categories}', coalesce((
      select jsonb_agg(
        case when nullif(c.valeur ->> 'image_chemin', '') is not null then c.valeur
        else c.valeur || jsonb_build_object('image_chemin', (
          with recursive branche as (
            select (c.valeur ->> 'id')::uuid as id
            union all
            select k.id from public.categories k join branche b on k.parent_id = b.id where k.boutique_id = p_boutique_id
          )
          select i.chemin
            from public.produits p
            join public.produit_images i on i.boutique_id = p.boutique_id and i.produit_id = p.id
           where p.boutique_id = p_boutique_id and p.publie and p.categorie_id in (select id from branche)
           order by p.mis_en_avant desc, p.position, p.nom_fr, i.position
           limit 1))
        end order by c.rang)
      from jsonb_array_elements(p_cadre -> 'categories') with ordinality as c(valeur, rang)), '[]'::jsonb))
  end;
$$;
revoke execute on function private.photos_des_rayons(jsonb, uuid) from public, anon, authenticated;

create or replace function public.boutique_publique(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.photos_des_rayons(private.cadre_boutique(b.id), b.id) || jsonb_build_object('demonstration', b.demonstration)
    from plateforme.boutiques b where b.slug = p_slug and b.statut = 'active';
$$;
