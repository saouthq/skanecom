-- =====================================================================
-- L'accueil parle encore d'une promotion finie (alpha, Nadia N104, Leïla
-- N076, console N114). « −20 % sur les robes, jusqu'au 31 janvier inclus »
-- est resté en grand huit jours après la fin, tous les prix revenus : une
-- publicité fausse, au nom de la commerçante.
--
-- Chaque bloc de l'accueil peut porter un DERNIER JOUR (`jusquau`,
-- AAAA-MM-JJ, ce jour-là compris, heure de Tunis), chaque bannière aussi.
-- Passé ce jour, la vitrine ne le montre plus (src/lib/theme.ts,
-- sectionsDuJour) et le bloc suivant prend sa place. L'ouverture, elle, ne
-- laisse jamais un trou : elle garde ce qu'elle dira ENSUITE (`apres` : ses
-- textes, son lien, sa photo) ; sans rien, le nom de la boutique.
-- L'annonce en tête du site a le même dernier jour (vitrine.annonce_jusquau).
--
-- Sans date, rien ne change : aucun bloc existant n'en a.
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- Un jour écrit AAAA-MM-JJ, et qui existe (pas de 31 février).
create function private.jour_ecrit(p_jour text)
returns date
language plpgsql
immutable
security definer
set search_path = ''
as $$
begin
  if p_jour is null or p_jour !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return p_jour::date;
exception when datetime_field_overflow or invalid_datetime_format then
  return null;
end;
$$;
revoke execute on function private.jour_ecrit(text) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.valide_sections(uuid, jsonb)',
  $a$'points', 'produit', 'diapos')) then
      raise exception 'themes.sections : section invalide %', s using errcode = 'check_violation';
    end if;$a$,
  $b$'points', 'produit', 'diapos', 'jusquau', 'apres')) then
      raise exception 'themes.sections : section invalide %', s using errcode = 'check_violation';
    end if;
    -- Le dernier jour où le bloc s'affiche.
    if s ? 'jusquau' and private.jour_ecrit(s ->> 'jusquau') is null then
      raise exception 'themes.sections : dernier jour illisible %', s -> 'jusquau' using errcode = 'check_violation';
    end if;
    -- Ce que l'ouverture dira ensuite : ses textes, son lien, sa photo.
    if s ? 'apres' then
      if (s ->> 'type') <> 'hero' or not s ? 'jusquau' or jsonb_typeof(s -> 'apres') <> 'object'
         or exists (select 1 from jsonb_object_keys(s -> 'apres') k where k not in ('textes', 'lien', 'image')) then
        raise exception 'themes.sections : la suite d''un bloc ne se règle que sur l''ouverture, avec un dernier jour' using errcode = 'check_violation';
      end if;
      perform private.valide_sections(p_boutique_id, jsonb_build_array((s -> 'apres') || '{"type": "hero"}'));
    end if;$b$,
  $a$where k not in ('image', 'textes', 'lien')) then
          raise exception 'themes.sections : diapo invalide %', d using errcode = 'check_violation';
        end if;$a$,
  $b$where k not in ('image', 'textes', 'lien', 'jusquau')) then
          raise exception 'themes.sections : diapo invalide %', d using errcode = 'check_violation';
        end if;
        if d ? 'jusquau' and ((s ->> 'type') <> 'bannieres' or private.jour_ecrit(d ->> 'jusquau') is null) then
          raise exception 'themes.sections : dernier jour illisible %', d -> 'jusquau' using errcode = 'check_violation';
        end if;$b$);

-- La photo gardée pour la suite sert encore : on ne l'efface pas du dépôt.
select pg_temp.retouche('private.photos_sections(jsonb)',
  $a$      select v.c from s, lateral (values (s.x -> 'image' ->> 'chemin'), (s.x -> 'image' ->> 'chemin_portrait')) v(c)
$a$,
  $b$      select v.c from s, lateral (values (s.x -> 'image' ->> 'chemin'), (s.x -> 'image' ->> 'chemin_portrait'),
                                          (s.x #>> '{apres,image,chemin}'), (s.x #>> '{apres,image,chemin_portrait}')) v(c)
$b$);

-- L'annonce en tête du site, elle aussi, jusqu'à un jour.
insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('vitrine.annonce_jusquau', 'texte', null, '""', 'vitrine', null, true, 'Dernier jour de l''annonce',
   'L''annonce s''efface d''elle-même le lendemain (une promotion, un horaire de fête). Vide : elle reste tant que vous ne la retirez pas.', 46);

create function private.valide_reglages_annonce_jusquau()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text := btrim(coalesce(new.valeur #>> '{}', ''));
begin
  if v <> '' and private.jour_ecrit(v) is null then
    raise exception 'Dernier jour de l''annonce illisible' using errcode = 'check_violation', hint = 'date';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_annonce_jusquau() from public, anon, authenticated, service_role;
create trigger reglages_valide_annonce_jusquau before insert or update on public.reglages
  for each row when (new.cle = 'vitrine.annonce_jusquau') execute function private.valide_reglages_annonce_jusquau();

select pg_temp.retouche('private.reglages_editeur()',
  $a$select array['vitrine.annonce', $a$, $b$select array['vitrine.annonce', 'vitrine.annonce_jusquau', $b$);

-- Les fichiers qu'un thème emploie (la console n'efface que les autres) : ceux des bannières et de la suite aussi.
create or replace function private.fichiers_theme(p_theme public.themes)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct x.c) filter (where x.c is not null), '{}')
    from (
      select unnest(array[p_theme.logo_chemin, p_theme.monogramme_chemin, p_theme.favicon_chemin]) as c
      union all
      select private.photos_sections(p_theme.sections)
    ) x;
$$;
