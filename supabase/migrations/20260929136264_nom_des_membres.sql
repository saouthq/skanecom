-- =====================================================================
-- LE NOM DE CHACUN, DONNÉ PAR SON PATRON (alpha, mourad N012)
--
-- Un geste se signe du nom que la personne a écrit dans « Mon compte ». Mourad
-- l'a fait ; ses employés, jamais : « rim@khelil-materiaux.test » signe la
-- feuille d'inventaire, les versements, les comptes pro, un mois après. Aucun
-- endroit ne permettait au patron de dire comment elle s'appelle.
--
-- Chaque membre porte donc un nom, dans sa boutique : donné à l'invitation ou
-- dans la liste de l'équipe. Le nom que la personne se donne elle-même passe
-- toujours devant ; et ce qu'écrit une boutique ne se lit que chez elle.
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

alter table plateforme.membres add column nom text check (char_length(nom) between 2 and 60 and nom !~ '[<>@]' and nom !~* 'https?:');
comment on column plateforme.membres.nom is 'Comment la boutique l''appelle ; plateforme.profils (le nom que la personne se donne) passe devant.';

-- Partout où un geste est signé dans une boutique.
select pg_temp.retouche('private.nom_dans_boutique(uuid, uuid)',
$a$    (select p.nom from plateforme.profils p where p.user_id = p_user_id),$a$,
$b$    (select p.nom from plateforme.profils p where p.user_id = p_user_id),
    (select m.nom from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = p_user_id),$b$);
select pg_temp.retouche('public.gestion_noms_equipe(uuid)',
$a$coalesce(p.nom, private.masquer_adresse(u.email::text))$a$, $b$coalesce(p.nom, m.nom, private.masquer_adresse(u.email::text))$b$,
$a$       and (p.nom is not null or (v_demo$a$, $b$       and (p.nom is not null or m.nom is not null or (v_demo$b$);
-- Hors d'une boutique (la console), son nom si une seule l'emploie : ce qu'en dit un patron ne se lit pas chez un autre.
select pg_temp.retouche('private.nom_affiche(uuid)',
$a$  select coalesce((select p.nom from plateforme.profils p where p.user_id = p_user_id),$a$,
$b$  select coalesce((select p.nom from plateforme.profils p where p.user_id = p_user_id),
                  (select min(m.nom) from plateforme.membres m where m.user_id = p_user_id having count(*) = 1),$b$);

-- L'équipe : son nom, et s'il vient d'elle (la boutique ne le change pas alors).
select pg_temp.retouche('public.gestion_equipe(uuid)',
$a$             'role', m.role, 'actif', m.actif,$a$,
$b$             'nom', coalesce((select p.nom from plateforme.profils p where p.user_id = m.user_id), m.nom),
             'nom_choisi', exists (select 1 from plateforme.profils p where p.user_id = m.user_id and p.nom is not null),
             'role', m.role, 'actif', m.actif,$b$);
select pg_temp.retouche('public.console_equipe(uuid)',
$a$           'role', m.role,
$a$, $b$           'nom', coalesce((select p.nom from plateforme.profils p where p.user_id = m.user_id), m.nom),
           'nom_choisi', exists (select 1 from plateforme.profils p where p.user_id = m.user_id and p.nom is not null),
           'role', m.role,
$b$);

-- Vide : on l'enlève, et son adresse signe de nouveau.
create function private.equipe_nommer(p_acteur uuid, p_boutique_id uuid, p_user_id uuid, p_nom text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_nom   text := nullif(regexp_replace(btrim(coalesce(p_nom, '')), '\s+', ' ', 'g'), '');
  v_avant text;
begin
  if char_length(v_nom) < 2 or char_length(v_nom) > 60 then
    raise exception 'Son nom : entre 2 et 60 caractères' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_nom ~ '[<>@]' or v_nom ~* 'https?:' then
    raise exception 'Son nom : des lettres seulement, pas d''adresse' using errcode = 'check_violation', hint = 'nom';
  end if;
  select m.nom into v_avant from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = p_user_id for update;
  if not found then
    raise exception 'Ce compte ne fait pas partie de l''équipe' using errcode = 'no_data_found', hint = 'membre_inconnu';
  end if;
  if v_avant is distinct from v_nom then
    update plateforme.membres m set nom = v_nom where m.boutique_id = p_boutique_id and m.user_id = p_user_id;
    perform private.console_trace(p_acteur, p_boutique_id, 'equipe.nommer', (select u.email::text from auth.users u where u.id = p_user_id),
      jsonb_build_object('nom', v_avant), jsonb_build_object('nom', v_nom));
  end if;
  return v_nom;
end;
$$;
create function public.gestion_nommer_membre(p_boutique_id uuid, p_user_id uuid, p_nom text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire}');
  return private.equipe_nommer(auth.uid(), p_boutique_id, p_user_id, p_nom);
end;
$$;
create function public.console_nommer_membre(p_acteur uuid, p_boutique_id uuid, p_user_id uuid, p_nom text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.equipe_nommer(p_acteur, p_boutique_id, p_user_id, p_nom);
end;
$$;
revoke execute on function private.equipe_nommer(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.gestion_nommer_membre(uuid, uuid, text) from public, anon;
grant execute on function public.gestion_nommer_membre(uuid, uuid, text) to authenticated;
revoke execute on function public.console_nommer_membre(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.console_nommer_membre(uuid, uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
