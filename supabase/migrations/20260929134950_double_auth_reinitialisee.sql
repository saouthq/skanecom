-- =====================================================================
-- RÉINITIALISER UNE DOUBLE AUTHENTIFICATION SANS OUVRIR LA PORTE (alpha, console N061)
-- =====================================================================
-- « J'ai perdu mon téléphone » : l'exploitant réinitialisait la double
-- authentification d'un clic. Personne n'était prévenu, rien ne lui rappelait
-- de vérifier qui appelle, et l'écran affirmait qu'une nouvelle application
-- serait demandée alors que « Plus tard » laissait entrer avec le seul mot
-- de passe. Un voleur du mot de passe n'avait qu'à téléphoner.
--
-- Exiger une nouvelle application ne suffit pas : le voleur enregistrerait
-- LA SIENNE. Il faut donc une autre preuve à la place du téléphone perdu, la
-- boîte aux lettres de la personne :
--
--   * le mot de passe actuel ne vaut plus rien. Le compte ne s'ouvre qu'avec
--     le lien envoyé à son adresse (celui de « Mot de passe oublié »), que
--     l'application envoie aussitôt, avec « ce n'est pas vous ? » ;
--   * ensuite, une nouvelle application est exigée pour de bon, à la porte et
--     par la base (private.session_membre_suffisante), quel que soit le rôle ;
--     « Plus tard » n'est plus proposé. L'exigence tombe quand la nouvelle
--     application a donné son premier code (compte_double_auth_reussie) ;
--   * l'exploitant dit qu'il a rappelé la personne lui-même (p_rappelee), et
--     la base refuse sans cela ;
--   * le geste entre au journal de CHAQUE boutique où la personne a accès : il
--     n'était qu'à celui de la plateforme.
--
-- L'exigence se range dans auth.users.raw_app_meta_data
-- (« double_auth_a_refaire »), que GoTrue rend avec la session et que la
-- personne ne peut pas changer : la porte la lit sans un appel de plus.
-- =====================================================================

create function private.double_auth_a_refaire(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users u where u.id = p_user and u.raw_app_meta_data ? 'double_auth_a_refaire')
$$;
comment on function private.double_auth_a_refaire(uuid) is
  'Vrai après une réinitialisation, jusqu''au premier code de la nouvelle application : le compte n''entre pas sans elle.';
revoke execute on function private.double_auth_a_refaire(uuid) from public, anon, authenticated;

-- Tenu de l'avoir : la même règle qu'avant (…_double_auth_boutiques), et qui vient d'être réinitialisé.
create or replace function public.double_auth_exigee_pour_moi()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.double_auth_a_refaire(auth.uid())
      or exists (
           select 1 from plateforme.membres m join plateforme.boutiques b on b.id = m.boutique_id
            where m.user_id = auth.uid() and m.actif and m.role in ('proprietaire', 'admin')
              and (b.double_auth_obligatoire or (private.double_auth_exigee_boutiques() and not b.demonstration)))
      or (private.double_auth_exigee_plateforme()
          and exists (select 1 from plateforme.administrateurs a where a.user_id = auth.uid()))
$$;

-- Une empreinte bcrypt bien formée, tirée au hasard, qu'aucun mot de passe ne donne (la base n'a pas pgcrypto) :
-- l'essai de l'ancien mot de passe répond « incorrect », comme n'importe quelle erreur.
create function private.mot_de_passe_mort()
returns text
language sql
volatile
set search_path = ''
as $$
  select '$2a$10$' || substr(h, 1, 21) || '.' || substr(h, 22, 31)
    from (select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as h) x
$$;
revoke execute on function private.mot_de_passe_mort() from public, anon, authenticated;

drop function public.console_reinitialiser_double_auth(uuid, uuid);
create function public.console_reinitialiser_double_auth(p_acteur uuid, p_user_id uuid, p_boutique_id uuid default null, p_rappelee boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email     text;
  v_facteurs  integer;
  v_boutiques uuid[];
  v_boutique  uuid;
  v_trace     jsonb;
begin
  perform private.console_exige_super_admin(p_acteur);
  if p_user_id = p_acteur then
    raise exception 'On ne réinitialise pas sa propre double authentification : un autre super-administrateur le fera'
      using errcode = 'check_violation', hint = 'soi';
  end if;
  select u.email into v_email from auth.users u where u.id = p_user_id for update;
  if v_email is null then
    raise exception 'Compte introuvable' using errcode = 'no_data_found';
  end if;
  if p_boutique_id is not null and not exists (
       select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = p_user_id) then
    raise exception 'Ce compte ne fait pas partie de l''équipe de cette boutique' using errcode = 'check_violation', hint = 'membre';
  end if;
  if p_rappelee is not true then
    raise exception 'Rappelez d''abord la personne vous-même, à un numéro que vous connaissiez déjà, et cochez que c''est fait'
      using errcode = 'check_violation', hint = 'rappel';
  end if;

  delete from auth.mfa_factors f where f.user_id = p_user_id;
  get diagnostics v_facteurs = row_count;
  -- Les codes de secours de l'ancienne application ne remplacent pas la nouvelle.
  delete from plateforme.codes_secours c where c.user_id = p_user_id;
  -- Ses sessions tombent aussi : un téléphone perdu ne reste pas connecté.
  delete from auth.sessions s where s.user_id = p_user_id;
  -- Le mot de passe d'hier ne vaut plus rien (qui appelle le connaît peut-être) : le lien envoyé à son adresse
  -- en fait choisir un autre.
  update auth.users u
     set encrypted_password = private.mot_de_passe_mort(),
         raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('double_auth_a_refaire', now())
   where u.id = p_user_id;

  v_trace := jsonb_build_object('facteurs', v_facteurs, 'rappelee', true);
  select array_agg(m.boutique_id) into v_boutiques from plateforme.membres m where m.user_id = p_user_id and m.actif;
  if v_boutiques is null then
    perform private.console_trace(p_acteur, p_boutique_id, 'administrateur.double_auth', v_email, null, v_trace);
  else
    foreach v_boutique in array v_boutiques loop
      perform private.console_trace(p_acteur, v_boutique, 'administrateur.double_auth', v_email, null, v_trace);
    end loop;
  end if;

  return jsonb_build_object(
    'email', v_email, 'facteurs', v_facteurs,
    -- Les autres propriétaires de ses boutiques : prévenus aussi. Si c'est un voleur qui a appelé, quelqu'un le voit.
    'prevenir', coalesce((
      select jsonb_agg(distinct u.email)
        from plateforme.membres moi
        join plateforme.membres autre on autre.boutique_id = moi.boutique_id and autre.actif and autre.role = 'proprietaire' and autre.user_id <> p_user_id
        join auth.users u on u.id = autre.user_id and u.email is not null and u.email_confirmed_at is not null
        join plateforme.boutiques b on b.id = moi.boutique_id and not b.demonstration
       where moi.user_id = p_user_id and moi.actif), '[]'::jsonb));
end;
$$;
comment on function public.console_reinitialiser_double_auth(uuid, uuid, uuid, boolean) is
  'Téléphone perdu : oublie l''application, ferme les sessions, tue le mot de passe actuel et exige une nouvelle application. Refusé tant que l''exploitant ne dit pas avoir rappelé la personne. L''application envoie ensuite le lien à son adresse.';
revoke execute on function public.console_reinitialiser_double_auth(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant  execute on function public.console_reinitialiser_double_auth(uuid, uuid, uuid, boolean) to service_role;

-- Le premier code de la nouvelle application lève l'exigence, et le dit au journal.
create or replace function public.compte_double_auth_reussie()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Connectez-vous d''abord avec votre mot de passe' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2'
     and not exists (select 1 from auth.sessions s
                      where s.id::text = auth.jwt() ->> 'session_id' and s.user_id = v_user and s.aal = 'aal2') then
    raise exception 'La double authentification n''est pas validée pour cette session' using errcode = 'insufficient_privilege';
  end if;
  delete from plateforme.essais_double_auth where user_id = v_user;
  if private.double_auth_a_refaire(v_user) then
    update auth.users u set raw_app_meta_data = u.raw_app_meta_data - 'double_auth_a_refaire' where u.id = v_user;
    perform private.console_trace(v_user, null, 'compte.double_auth_refaite', null, null, null);
  end if;
end;
$$;
