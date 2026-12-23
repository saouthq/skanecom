-- =====================================================================
-- « RELEVER MAINTENANT » — Google Search Console se relève une fois par
-- jour, à l'heure de la file. Un commerçant qui vient d'ajouter SkanEcom à
-- sa propriété attendait donc jusqu'au lendemain pour savoir s'il avait
-- bien fait. Il peut désormais le demander, une boutique à la fois.
--
-- Garde : un relevé en cours, ou fini depuis moins d'un quart d'heure, ne
-- se refait pas (Google compte ses lectures) ; deux minutes seulement si le
-- dernier essai n'a rien trouvé, le temps de corriger chez Google.
-- =====================================================================

-- Ce que la file donne d'une boutique à relever : la même fiche pour le tour de l'heure et pour la demande.
create function private.search_console_a_relever(p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'slug', b.slug, 'nom', b.nom, 'hote', g.hote,
             'propriete_forcee', nullif(btrim(coalesce(private.reglage(b.id, 'seo.search_console_propriete') #>> '{}', '')), ''),
             'propriete', e.propriete,
             'dernier_jour', (select max(j.jour) from public.search_console_jours j where j.boutique_id = b.id),
             'fiches', coalesce((select jsonb_agg(jsonb_build_object('slug', f.slug, 'nom', f.nom) order by f.created_at desc, f.slug)
                                   from (select p.slug, coalesce(p.nom_fr, p.nom_ar) as nom, p.created_at
                                           from public.produits p
                                          where p.boutique_id = b.id and p.publie
                                          order by p.created_at desc, p.slug limit 3) f), '[]'::jsonb))
           order by b.nom)
      from plateforme.boutiques b
      join private.search_console_eligibles() g on g.boutique_id = b.id
      join public.search_console_etats e on e.boutique_id = b.id
     where b.id = any(p_ids)), '[]'::jsonb);
$$;
revoke execute on function private.search_console_a_relever(uuid[]) from public, anon, authenticated;

create or replace function public.search_console_prendre(p_limite integer default 2)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  with choix as (
    select d.boutique_id
      from private.search_console_dues() d
      left join public.search_console_etats e on e.boutique_id = d.boutique_id
     where not d.pris
     order by e.essai_le nulls first, d.boutique_id
     limit least(greatest(coalesce(p_limite, 2), 1), 20)
  ), pris as (
    insert into public.search_console_etats as s (boutique_id, pris_le)
    select c.boutique_id, now() from choix c
    on conflict (boutique_id) do update set pris_le = now()
      where s.pris_le is null or s.pris_le < now() - interval '15 minutes'
    returning s.boutique_id
  )
  select array_agg(p.boutique_id) into v_ids from pris p;
  return private.search_console_a_relever(v_ids);
end;
$$;

-- Une boutique, demandée par son équipe ou par la console (le serveur a vérifié qui demande).
create function public.search_console_prendre_une(p_boutique_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e        public.search_console_etats;
  v_libre  timestamptz;
begin
  if not exists (select 1 from private.search_console_eligibles() g where g.boutique_id = p_boutique_id) then
    raise exception 'Google ne référence pas cette boutique : il n''y a rien à relever'
      using errcode = 'check_violation', hint = 'eligible';
  end if;
  insert into public.search_console_etats (boutique_id) values (p_boutique_id) on conflict (boutique_id) do nothing;
  select * into e from public.search_console_etats s where s.boutique_id = p_boutique_id for update;
  v_libre := greatest(e.pris_le + interval '15 minutes',
                      e.essai_le + case when e.etat = 'reliee' then interval '15 minutes' else interval '2 minutes' end);
  if v_libre > now() then
    raise exception '%', case when e.pris_le + interval '15 minutes' > now() then 'Un relevé est en cours : ses chiffres arrivent dans un instant'
                              else format('Le relevé vient d''être fait : on peut le refaire dans %s min', greatest(1, ceil(extract(epoch from v_libre - now()) / 60)::integer)) end
      using errcode = 'check_violation', hint = 'attente';
  end if;
  update public.search_console_etats s set pris_le = now() where s.boutique_id = p_boutique_id;
  return private.search_console_a_relever(array[p_boutique_id]) -> 0;
end;
$$;
revoke execute on function public.search_console_prendre_une(uuid) from public, anon, authenticated;
grant  execute on function public.search_console_prendre_une(uuid) to service_role;
