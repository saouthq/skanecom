-- =====================================================================
-- SkanEcom · audit de sécurité du 07/12 : un compteur sur le code de la
-- double authentification
-- =====================================================================
-- Le code à six chiffres de l'application (TOTP) se vérifiait sans limite
-- (route double-authentification/verifier) : avec un mot de passe volé, le
-- second facteur se devinait à la chaîne. Les codes de secours, eux, sont
-- limités depuis …_console_lot_b (cinq essais manqués par quart d'heure,
-- par compte) : le code de l'application suit la même règle.
--
--   1. compte_essai_double_auth — AVANT la vérification : cinq essais en un
--      quart d'heure, et la porte se ferme ; le message dit dans combien de
--      minutes réessayer. Sinon l'essai est noté D'AVANCE, sous un verrou
--      par compte : des codes envoyés en même temps sont comptés chacun, au
--      lieu de passer tous avant qu'aucun échec ne soit noté. Un essai
--      manqué reste donc compté ; un essai réussi est effacé (2).
--   2. compte_double_auth_reussie — APRÈS une vérification réussie : le
--      compte repart à zéro, comme pour un code de secours accepté. Et
--      seulement si la session est bien passée en double authentification
--      (aal2) : l'appeler ne suffit pas à effacer ses essais.
-- =====================================================================

create table plateforme.essais_double_auth (
  id      bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  le      timestamptz not null default now()
);
create index essais_double_auth_user on plateforme.essais_double_auth (user_id, le desc);
alter table plateforme.essais_double_auth enable row level security;

-- Connecté par mot de passe (aal1), avant de vérifier le code : refusé
-- (hint « essais ») après cinq essais en un quart d'heure ; sinon l'essai
-- est noté.
create function public.compte_essai_double_auth()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_libre   timestamptz;
  v_minutes integer;
begin
  if v_user is null then
    raise exception 'Connectez-vous d''abord avec votre mot de passe' using errcode = 'insufficient_privilege';
  end if;
  -- Un compte à la fois : deux essais simultanés ne lisent pas le même compte.
  perform pg_advisory_xact_lock(hashtextextended('essais_double_auth:' || v_user::text, 0));
  delete from plateforme.essais_double_auth e where e.user_id = v_user and e.le <= now() - interval '15 minutes';
  -- Le cinquième essai le plus récent : quand il sort du quart d'heure, il n'en reste que quatre.
  select e.le + interval '15 minutes' into v_libre
    from plateforme.essais_double_auth e
   where e.user_id = v_user
   order by e.le desc
  offset 4 limit 1;
  if v_libre is not null then
    v_minutes := greatest(1, ceil(extract(epoch from v_libre - now()) / 60))::integer;
    raise exception 'Trop d''essais : réessayez dans % minute%.', v_minutes, case when v_minutes > 1 then 's' else '' end
      using errcode = 'check_violation', hint = 'essais';
  end if;
  insert into plateforme.essais_double_auth (user_id) values (v_user);
end;
$$;
revoke execute on function public.compte_essai_double_auth() from public, anon;
grant  execute on function public.compte_essai_double_auth() to authenticated;

-- Après une vérification réussie : les essais sont effacés. La session doit
-- être en aal2 — le jeton neuf, ou la session que GoTrue vient d'élever
-- (auth.sessions) si la requête porte encore l'ancien jeton.
create function public.compte_double_auth_reussie()
returns void
language plpgsql
volatile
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
end;
$$;
revoke execute on function public.compte_double_auth_reussie() from public, anon;
grant  execute on function public.compte_double_auth_reussie() to authenticated;
