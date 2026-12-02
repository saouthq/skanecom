-- =====================================================================
-- LE NOM DES MEMBRES — jusqu'ici, un membre de l'équipe (ou de SkanEcom)
-- n'était connu que par son adresse e-mail : les historiques disaient
-- « prep2@… a préparé ». Chacun peut maintenant dire comment il s'appelle
-- (Mon compte) ; là où un nom est donné, c'est lui qu'on lit, sinon
-- l'adresse comme avant. Rien n'est demandé à personne.
-- =====================================================================

create table plateforme.profils (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  nom        text not null check (char_length(nom) between 2 and 60),
  modifie_le timestamptz not null default now()
);
alter table plateforme.profils enable row level security;
comment on table plateforme.profils is
  'Le nom qu''un membre d''équipe (boutique ou SkanEcom) s''est donné, lu à la place de son adresse e-mail.';

-- Le nom à lire pour un compte : celui qu'il s'est donné, sinon son adresse.
create function private.nom_affiche(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.nom from plateforme.profils p where p.user_id = p_user_id),
                  (select u.email::text from auth.users u where u.id = p_user_id));
$$;
revoke execute on function private.nom_affiche(uuid) from public, anon, authenticated;

create function public.mon_profil()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('nom', (select p.nom from plateforme.profils p where p.user_id = auth.uid()));
$$;

-- Dire son nom (vide : on revient à l'adresse e-mail).
create function public.mon_profil_enregistrer(p_nom text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nom text := nullif(regexp_replace(btrim(coalesce(p_nom, '')), '\s+', ' ', 'g'), '');
begin
  if auth.uid() is null then
    raise exception 'Connexion requise' using errcode = 'insufficient_privilege';
  end if;
  if v_nom is null then
    delete from plateforme.profils where user_id = auth.uid();
    return jsonb_build_object('nom', null);
  end if;
  if char_length(v_nom) < 2 or char_length(v_nom) > 60 then
    raise exception 'Votre nom : entre 2 et 60 caractères' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_nom ~ '[<>@]' or v_nom ~* 'https?:' then
    raise exception 'Votre nom : des lettres seulement, pas d''adresse' using errcode = 'check_violation', hint = 'nom';
  end if;
  insert into plateforme.profils (user_id, nom) values (auth.uid(), v_nom)
  on conflict (user_id) do update set nom = excluded.nom, modifie_le = now();
  return jsonb_build_object('nom', v_nom);
end;
$$;

-- Les noms de l'équipe d'une boutique, par adresse : les écrans qui lisent
-- une adresse dans un historique affichent le nom à sa place.
create function public.gestion_noms_equipe(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((
    select jsonb_object_agg(lower(u.email::text), p.nom)
      from plateforme.membres m
      join auth.users u on u.id = m.user_id
      join plateforme.profils p on p.user_id = m.user_id
     where m.boutique_id = p_boutique_id and u.email is not null
  ), '{}'::jsonb);
end;
$$;

revoke execute on function public.mon_profil() from public, anon;
revoke execute on function public.mon_profil_enregistrer(text) from public, anon;
revoke execute on function public.gestion_noms_equipe(uuid) from public, anon;
grant  execute on function public.mon_profil() to authenticated;
grant  execute on function public.mon_profil_enregistrer(text) to authenticated;
grant  execute on function public.gestion_noms_equipe(uuid) to authenticated;
