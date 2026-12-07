-- =====================================================================
-- SkanEcom · audit de sécurité du 07/12 : les comptes et les codes
-- =====================================================================
-- Les comptes pouvaient être pris (sessions.md, constats 1 et 2 ; base.md,
-- constats 1 et 7 ; routes.md, constat 4). Les règles fixées par le chef de
-- projet, côté base :
--
-- A. LE BACKOFFICE NE S'OUVRE QU'À UNE SESSION OUVERTE PAR LE MOT DE PASSE.
--    Un code e-mail ou SMS de vitrine donne une session « otp » (GoTrue
--    l'écrit dans le jeton : amr = [{"method": "otp"}]) ; elle vaut pour les
--    vitrines, jamais pour le backoffice. private.session_membre_suffisante
--    (est_membre, mes_boutiques) et private.supports_ouverts (l'accès
--    support) exigent la méthode « password » — et, en aal2, le code de
--    l'application (« totp ») en plus. La console, elle, est revérifiée par
--    le serveur (lib/console/session.ts) : ses fonctions sont réservées à la
--    clé de service.
--
-- B. LES CODES PAR E-MAIL. Le crochet des e-mails (/crochets/courriel) ne fait
--    partir un code de connexion de vitrine que si une vitrine a annoncé
--    l'adresse juste avant (/compte/code-email), Turnstile actif ou non, et au
--    plus CINQ codes par adresse et par heure (public.console_code_courriel,
--    compteur par empreinte de l'adresse). Les e-mails « invite » et
--    « recovery » que GoTrue enverrait lui-même : seulement si l'application
--    (ou le déploiement) les a annoncés (public.console_annoncer_lien). Elle
--    ne le fait jamais pour ses propres liens : elle les fabrique
--    (generateLink, qui n'envoie rien) et les envoie elle-même. Un appel
--    direct à GoTrue (/otp, /recover, avec la clé publique) ne fait donc plus
--    partir aucun e-mail.
--
-- C. LES LIENS D'ACCÈS ET LES INVITATIONS.
--    1. Un lien d'accès (invitation ou mot de passe à rechoisir) demandé par
--       quelqu'un d'autre que le titulaire — administrateur de la console,
--       propriétaire d'une boutique — ne se fabrique QUE pour un compte NÉ
--       d'une invitation de cette même boutique (ou de l'équipe SkanEcom) et
--       qui ne s'est encore jamais connecté (private.lien_acces_permis).
--       Tout autre compte choisit son mot de passe lui-même, par « Mot de
--       passe oublié », dans sa propre boîte. La naissance est notée par le
--       serveur juste après que GoTrue a créé le compte
--       (public.console_noter_invitation, plateforme.comptes_invites).
--    2. public.gestion_compte ne dit plus rien d'un compte qui n'est pas
--       membre de la boutique : la même réponse pour une adresse inconnue et
--       pour un compte existant (ni user_id, ni « lien_possible »).
--    3. Le lien n'est plus montré à qui invite (il pourrait l'ouvrir lui-même
--       et « réserver » le compte d'autrui) : il part par e-mail à la personne.
--       Un réglage de la plateforme (« invitations.lien_affiche », faux par
--       défaut ; le jeu de démo le met à vrai) le montre comme avant.
--
-- D. Le crochet « MFA Verification Attempt » de Supabase Auth
--    (public.crochet_essai_double_auth) : les essais du code de
--    l'application faits directement contre GoTrue entrent dans le même
--    compteur que ceux de la route (…_essais_double_auth) — cinq par quart
--    d'heure, chaque essai compté une fois.
-- =====================================================================


-- ---------------------------------------------------------------------
-- A. La session ouverte par le mot de passe
-- ---------------------------------------------------------------------

-- La session porte-t-elle cette méthode (amr du jeton de GoTrue :
-- [{"method": "password", "timestamp": …}], ou la forme courte ["password"]) ?
create function private.session_methode(p_methode text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('method', p_methode))
      or coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> jsonb_build_array(p_methode)
$$;
revoke execute on function private.session_methode(text) from public, anon, authenticated;

-- La session d'un membre, telle que le backoffice l'exige : ouverte par le
-- mot de passe ; en aal2 avec le code de l'application, ou sans application
-- enregistrée ni double authentification exigée.
create or replace function private.session_membre_suffisante()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_methode('password')
     and ((coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and private.session_methode('totp'))
          or (not private.a_double_auth(auth.uid()) and not public.double_auth_exigee_pour_moi()))
$$;
revoke execute on function private.session_membre_suffisante() from public, anon, authenticated;

-- L'accès support (reprise de …_double_auth_facultative) : la même session.
create or replace function private.supports_ouverts()
returns table (boutique_id uuid, role text, expire_le timestamptz, motif text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.boutique_id, s.role::text, s.expire_le, s.motif
    from plateforme.acces_support s
   where s.user_id = auth.uid()
     and s.ferme_le is null
     and s.expire_le > now()
     and private.session_methode('password')
     and ((coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and private.session_methode('totp'))
          or (not private.double_auth_exigee_plateforme() and not private.a_double_auth(auth.uid())))
     and exists (select 1 from plateforme.administrateurs a where a.user_id = s.user_id);
$$;


-- ---------------------------------------------------------------------
-- B. Les codes par e-mail : l'annonce, et cinq par adresse et par heure
-- ---------------------------------------------------------------------

create table plateforme.codes_courriel (
  id        bigint generated always as identity primary key,
  -- L'empreinte de l'adresse (private.empreinte_courriel) : jamais l'adresse.
  empreinte text not null check (empreinte ~ '^[0-9a-f]{64}$'),
  le        timestamptz not null default now()
);
create index codes_courriel_empreinte on plateforme.codes_courriel (empreinte, le desc);
alter table plateforme.codes_courriel enable row level security;
comment on table plateforme.codes_courriel is
  'Les codes de connexion partis par e-mail (empreinte de l''adresse, une heure) : cinq par adresse et par heure au plus.';

-- Le crochet des e-mails, avant un code de connexion de vitrine : l'annonce
-- de cette adresse dans le quart d'heure (consommée), et le compte de
-- l'heure. Rend { permis, boutique, verifiee } ou { permis: false, raison }
-- (« adresse », « annonce », « limite »).
create function public.console_code_courriel(p_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_empreinte text := private.empreinte_courriel(p_email);
  v_boutique  uuid;
  v_verifiee  boolean;
begin
  if v_empreinte is null then
    return jsonb_build_object('permis', false, 'raison', 'adresse');
  end if;
  -- Une adresse à la fois : deux demandes simultanées ne lisent pas le même compte.
  perform pg_advisory_xact_lock(hashtextextended('codes_courriel:' || v_empreinte, 0));
  delete from plateforme.codes_courriel where le < now() - interval '1 hour';

  delete from plateforme.courriel_annonces a
   where a.empreinte = v_empreinte and a.le >= now() - interval '15 minutes'
  returning a.boutique_id, a.verifiee into v_boutique, v_verifiee;
  if v_boutique is null then
    return jsonb_build_object('permis', false, 'raison', 'annonce');
  end if;
  if (select count(*) from plateforme.codes_courriel c where c.empreinte = v_empreinte) >= 5 then
    return jsonb_build_object('permis', false, 'raison', 'limite', 'boutique', v_boutique, 'verifiee', v_verifiee);
  end if;
  insert into plateforme.codes_courriel (empreinte) values (v_empreinte);
  return jsonb_build_object('permis', true, 'boutique', v_boutique, 'verifiee', v_verifiee);
end;
$$;
revoke execute on function public.console_code_courriel(text) from public, anon, authenticated;
grant  execute on function public.console_code_courriel(text) to service_role;

-- Les e-mails « invite » et « recovery » que GoTrue envoie lui-même (POST
-- /invite avec la clé de service, POST /recover) : annoncés d'abord par qui
-- les demande pour de bon — le déploiement, pour le premier administrateur
-- (.github/workflows/production.yml). Un quart d'heure, consommés.
create table plateforme.liens_annonces (
  empreinte text not null check (empreinte ~ '^[0-9a-f]{64}$'),
  type      text not null check (type in ('invite', 'recovery')),
  le        timestamptz not null default now(),
  primary key (empreinte, type)
);
alter table plateforme.liens_annonces enable row level security;
comment on table plateforme.liens_annonces is
  'Les e-mails d''accès (invitation, mot de passe) que GoTrue enverra lui-même, annoncés par qui les demande (empreinte, un quart d''heure).';

create function public.console_annoncer_lien(p_email text, p_type text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_empreinte text := private.empreinte_courriel(p_email);
begin
  if v_empreinte is null or p_type is null or p_type not in ('invite', 'recovery') then
    raise exception 'Adresse ou type de lien illisible' using errcode = 'check_violation';
  end if;
  insert into plateforme.liens_annonces (empreinte, type) values (v_empreinte, p_type)
  on conflict (empreinte, type) do update set le = now();
  delete from plateforme.liens_annonces where le < now() - interval '15 minutes';
end;
$$;
revoke execute on function public.console_annoncer_lien(text, text) from public, anon, authenticated;
grant  execute on function public.console_annoncer_lien(text, text) to service_role;

/** Le crochet des e-mails : ce lien a-t-il été annoncé dans le quart d'heure ? L'annonce est consommée. */
create function public.console_lien_annonce(p_email text, p_type text)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  with lue as (
    delete from plateforme.liens_annonces a
     where a.empreinte = private.empreinte_courriel(p_email) and a.type = p_type and a.le >= now() - interval '15 minutes'
    returning 1
  )
  select exists (select 1 from lue)
$$;
revoke execute on function public.console_lien_annonce(text, text) from public, anon, authenticated;
grant  execute on function public.console_lien_annonce(text, text) to service_role;


-- ---------------------------------------------------------------------
-- C1. Les liens d'accès : un compte né d'une invitation, jamais connecté
-- ---------------------------------------------------------------------

create table plateforme.comptes_invites (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  -- La boutique dont l'invitation a créé le compte ; null : l'équipe SkanEcom.
  boutique_id uuid references plateforme.boutiques (id) on delete cascade,
  le          timestamptz not null default now()
);
alter table plateforme.comptes_invites enable row level security;
comment on table plateforme.comptes_invites is
  'D''où vient un compte né d''une invitation : la boutique qui l''a invité (null : l''équipe SkanEcom). Seule elle peut lui remettre un lien, tant qu''il ne s''est jamais connecté.';

-- Le serveur, juste après que GoTrue a créé le compte pour une invitation
-- (generateLink « invite ») : le compte naît de l'invitation de cette
-- boutique (null : de l'équipe SkanEcom). Seulement un compte tout neuf —
-- invité, jamais confirmé ni connecté, créé dans les dix minutes — et une
-- seule fois : la première invitation fait foi. Rend vrai si c'est noté.
create function public.console_noter_invitation(p_user_id uuid, p_boutique_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_boutique_id is not null and not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id) then
    return false;
  end if;
  if not exists (select 1 from auth.users u
                  where u.id = p_user_id
                    and u.invited_at is not null
                    and u.email_confirmed_at is null
                    and u.last_sign_in_at is null
                    and u.created_at >= now() - interval '10 minutes') then
    return false;
  end if;
  insert into plateforme.comptes_invites (user_id, boutique_id) values (p_user_id, p_boutique_id)
  on conflict (user_id) do nothing;
  return found;
end;
$$;
revoke execute on function public.console_noter_invitation(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_noter_invitation(uuid, uuid) to service_role;

-- Les comptes déjà invités et jamais connectés, d'avant cette règle : nés de
-- leur seule boutique, ou de l'équipe SkanEcom s'ils n'ont qu'elle.
insert into plateforme.comptes_invites (user_id, boutique_id, le)
select u.id, (select m.boutique_id from plateforme.membres m where m.user_id = u.id), u.invited_at
  from auth.users u
 where u.invited_at is not null and u.last_sign_in_at is null
   and (select count(*) from plateforme.membres m where m.user_id = u.id) = 1
   and not exists (select 1 from plateforme.administrateurs a where a.user_id = u.id)
union all
select u.id, null, u.invited_at
  from auth.users u
 where u.invited_at is not null and u.last_sign_in_at is null
   and not exists (select 1 from plateforme.membres m where m.user_id = u.id)
   and exists (select 1 from plateforme.administrateurs a where a.user_id = u.id)
on conflict (user_id) do nothing;

-- Un lien d'accès peut-il être remis pour ce compte, par quelqu'un d'autre
-- que son titulaire ? Seulement s'il est né d'une invitation de cette
-- boutique (p_boutique_id null : de l'équipe SkanEcom), ne s'est jamais
-- connecté, et ne sert nulle part ailleurs (ni une autre équipe, ni une
-- fiche client — …_securite_equipe).
create function private.lien_acces_permis(p_boutique_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users u
                   join plateforme.comptes_invites n on n.user_id = u.id
                  where u.id = p_user_id
                    and u.last_sign_in_at is null
                    and n.boutique_id is not distinct from p_boutique_id)
     and not exists (select 1 from public.clients c where c.user_id = p_user_id)
     and case when p_boutique_id is null
              then not exists (select 1 from plateforme.membres m where m.user_id = p_user_id)
              else not exists (select 1 from plateforme.membres m where m.user_id = p_user_id and m.boutique_id <> p_boutique_id)
                   and not exists (select 1 from plateforme.administrateurs a where a.user_id = p_user_id)
         end
$$;
revoke execute on function private.lien_acces_permis(uuid, uuid) from public, anon, authenticated;

-- La console, avant de fabriquer un lien (reprise de …_lien_console_securise) :
-- la règle ci-dessus, pour tous, super-administrateurs compris.
-- p_boutique_id null : l'équipe SkanEcom.
create or replace function public.console_lien_permis(p_acteur uuid, p_boutique_id uuid, p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  if not private.lien_acces_permis(p_boutique_id, p_user_id) then
    raise exception 'Aucun lien ne se fabrique pour ce compte : un lien d''accès ne se remet qu''à un compte né d''une invitation %, qui ne s''est encore jamais connecté. La personne choisit son mot de passe elle-même, par « Mot de passe oublié » sur la page de connexion.',
      case when p_boutique_id is null then 'de l''équipe SkanEcom' else 'de cette boutique' end
      using errcode = 'insufficient_privilege', hint = 'lien';
  end if;
end;
$$;

-- Le tracé d'un lien (console comme backoffice) redit la règle : défense en
-- profondeur, pour quiconque n'est pas le titulaire.
create or replace function private.equipe_tracer_lien(p_acteur uuid, p_boutique_id uuid, p_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  select u.email into v_email
  from plateforme.membres m join auth.users u on u.id = m.user_id
  where m.boutique_id = p_boutique_id and m.user_id = p_user_id;
  if not found then
    raise exception 'Ce compte ne fait pas partie de l''équipe' using errcode = 'no_data_found', hint = 'membre_inconnu';
  end if;
  if p_acteur is distinct from p_user_id and not private.lien_acces_permis(p_boutique_id, p_user_id) then
    raise exception 'Aucun lien ne se fabrique pour ce compte : il s''est déjà connecté, ou n''est pas né d''une invitation de cette boutique. La personne choisit son mot de passe elle-même, par « Mot de passe oublié ».'
      using errcode = 'insufficient_privilege', hint = 'ailleurs';
  end if;
  perform private.console_trace(p_acteur, p_boutique_id, 'equipe.lien', v_email, null, null);
  return v_email;
end;
$$;
revoke execute on function private.equipe_tracer_lien(uuid, uuid, uuid) from public, anon, authenticated;

-- Le backoffice (reprise de …_gestion_equipe) : la nouvelle règle.
create or replace function public.gestion_lien_membre(p_boutique_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire}');
  if not exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = p_user_id and m.actif) then
    raise exception 'Ce compte ne fait pas partie de l''équipe active' using errcode = 'no_data_found', hint = 'membre_inconnu';
  end if;
  if not private.lien_acces_permis(p_boutique_id, p_user_id) then
    raise exception 'Aucun lien ne se fabrique pour ce compte : il s''est déjà connecté, ou n''est pas né d''une invitation de cette boutique'
      using errcode = 'insufficient_privilege', hint = 'ailleurs';
  end if;
  v_email := private.equipe_tracer_lien(auth.uid(), p_boutique_id, p_user_id);
  return jsonb_build_object('email', v_email,
    'en_attente', (select u.email_confirmed_at is null from auth.users u where u.id = p_user_id));
end;
$$;

-- L'équipe au backoffice (reprise de …_demonstration_adresses) : « lien_possible »
-- suit la nouvelle règle.
create or replace function public.gestion_equipe(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_demo boolean := coalesce((select b.demonstration from plateforme.boutiques b where b.id = p_boutique_id), false);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'user_id', m.user_id,
             -- (dans une boutique de démonstration, ouverte à tout visiteur : l'adresse des autres est masquée)
             'email', case when v_demo and m.user_id <> auth.uid() then private.masquer_adresse(u.email::text) else u.email::text end,
             'telephone', case when v_demo and m.user_id <> auth.uid() then private.masquer_adresse(u.phone::text) else u.phone::text end,
             'role', m.role, 'actif', m.actif,
             'depuis', m.created_at, 'derniere_connexion', u.last_sign_in_at,
             'en_attente', u.email_confirmed_at is null,
             'double_auth', exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status::text = 'verified'),
             'vous', m.user_id = auth.uid(),
             'lien_possible', private.lien_acces_permis(p_boutique_id, m.user_id))
           order by m.actif desc, m.role, u.email)
      from plateforme.membres m
      join auth.users u on u.id = m.user_id
     where m.boutique_id = p_boutique_id), '[]'::jsonb);
end;
$$;

-- L'équipe à la console : la même indication.
create or replace function public.console_equipe(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', m.user_id,
           'email', u.email,
           'telephone', u.phone,
           'role', m.role,
           'actif', m.actif,
           'depuis', m.created_at,
           'derniere_connexion', u.last_sign_in_at,
           'en_attente', u.email_confirmed_at is null,
           'double_auth', exists (select 1 from auth.mfa_factors f
                                  where f.user_id = m.user_id and f.status::text = 'verified'),
           'lien_possible', private.lien_acces_permis(p_boutique_id, m.user_id))
         order by m.actif desc, m.role, u.email), '[]'::jsonb)
  from plateforme.membres m
  join auth.users u on u.id = m.user_id
  where m.boutique_id = p_boutique_id;
$$;


-- ---------------------------------------------------------------------
-- C2. gestion_compte : rien sur un compte qui n'est pas de l'équipe
-- ---------------------------------------------------------------------
-- Un membre de la boutique (actif ou non) : de quoi le reconnaître. Toute
-- autre adresse — inconnue, ou d'un compte qui existe ailleurs — : la même
-- réponse, { "membre": false }. L'invitation se poursuit côté serveur.
create or replace function public.gestion_compte(p_boutique_id uuid, p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id      uuid;
  v_actif   boolean;
  v_attente boolean;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire}');
  select m.user_id, m.actif, u.email_confirmed_at is null into v_id, v_actif, v_attente
    from plateforme.membres m join auth.users u on u.id = m.user_id
   where m.boutique_id = p_boutique_id and lower(u.email) = lower(btrim(p_email))
   limit 1;
  if v_id is null then
    return jsonb_build_object('membre', false);
  end if;
  return jsonb_build_object('membre', true, 'user_id', v_id, 'actif', v_actif, 'en_attente', v_attente);
end;
$$;


-- ---------------------------------------------------------------------
-- C3. Le réglage « invitations.lien_affiche » : le lien montré à qui invite
-- ---------------------------------------------------------------------
create function private.lien_affiche()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.valeur = 'true'::jsonb from plateforme.reglages_plateforme r where r.cle = 'invitations.lien_affiche'), false)
$$;
revoke execute on function private.lien_affiche() from public, anon, authenticated;

create function public.console_lien_affiche()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.lien_affiche() $$;
revoke execute on function public.console_lien_affiche() from public, anon, authenticated;
grant  execute on function public.console_lien_affiche() to service_role;

create function public.console_regler_lien_affiche(p_acteur uuid, p_affiche boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_avant boolean := private.lien_affiche();
begin
  perform private.console_exige_super_admin(p_acteur);
  if v_avant = coalesce(p_affiche, false) then
    return;
  end if;
  insert into plateforme.reglages_plateforme (cle, valeur, modifie_par)
  values ('invitations.lien_affiche', to_jsonb(coalesce(p_affiche, false)), p_acteur)
  on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
  perform private.console_trace(p_acteur, null, 'administrateur.lien_affiche', null,
    jsonb_build_object('affiche', v_avant), jsonb_build_object('affiche', coalesce(p_affiche, false)));
end;
$$;
revoke execute on function public.console_regler_lien_affiche(uuid, boolean) from public, anon, authenticated;
grant  execute on function public.console_regler_lien_affiche(uuid, boolean) to service_role;


-- ---------------------------------------------------------------------
-- D. Le crochet « MFA Verification Attempt » de Supabase Auth
-- ---------------------------------------------------------------------
-- GoTrue l'appelle à chaque code de l'application vérifié, juste après
-- l'avoir comparé (event : user_id, factor_id, valid). La route
-- (double-authentification/verifier) note son essai D'AVANCE
-- (compte_essai_double_auth) : le crochet le reconnaît (« apparie ») au lieu
-- d'en noter un second ; un essai fait directement contre GoTrue, lui, est
-- noté ici. Chaque essai compte donc une fois. Cinq dans le quart d'heure :
-- refusé (429), même un bon code ; un bon code remet le compte à zéro.
-- Un refus par erreur (et non par « reject ») ne ferme pas les sessions du
-- compte : un robot ne peut pas faire sortir le titulaire.
alter table plateforme.essais_double_auth
  add column source  text not null default 'route' check (source in ('route', 'gotrue')),
  add column apparie boolean not null default false;
comment on column plateforme.essais_double_auth.source is
  'Qui a noté l''essai : la route de la console (d''avance), ou le crochet de GoTrue (un essai fait en direct).';
comment on column plateforme.essais_double_auth.apparie is
  'L''essai noté d''avance par la route, reconnu par le crochet de GoTrue au moment de la vérification.';

create function public.crochet_essai_double_auth(event jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user    uuid;
  v_valide  boolean := coalesce((event ->> 'valid')::boolean, false);
  v_route   bigint;
  v_libre   timestamptz;
  v_minutes integer;
begin
  begin
    v_user := (event ->> 'user_id')::uuid;
  exception when invalid_text_representation then
    v_user := null;
  end;
  if v_user is null then
    return jsonb_build_object('decision', 'continue');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('essais_double_auth:' || v_user::text, 0));
  delete from plateforme.essais_double_auth e where e.user_id = v_user and e.le <= now() - interval '15 minutes';

  -- L'essai que la route vient de noter d'avance, s'il y en a un (le plus ancien pas encore reconnu, d'une minute au plus).
  select e.id into v_route
    from plateforme.essais_double_auth e
   where e.user_id = v_user and e.source = 'route' and not e.apparie and e.le > now() - interval '1 minute'
   order by e.le, e.id
   limit 1;

  -- Les essais d'avant celui-ci : le cinquième le plus récent, encore dans le quart d'heure, ferme la porte.
  select e.le + interval '15 minutes' into v_libre
    from plateforme.essais_double_auth e
   where e.user_id = v_user and e.id is distinct from v_route
   order by e.le desc
  offset 4 limit 1;
  if v_libre is not null then
    if v_route is not null then
      update plateforme.essais_double_auth set apparie = true where id = v_route;
    end if;
    v_minutes := greatest(1, ceil(extract(epoch from v_libre - now()) / 60))::integer;
    return jsonb_build_object('error', jsonb_build_object('http_code', 429,
      'message', format('Trop d''essais : réessayez dans %s minute%s.', v_minutes, case when v_minutes > 1 then 's' else '' end)));
  end if;

  if v_valide then
    delete from plateforme.essais_double_auth where user_id = v_user;
  elsif v_route is not null then
    update plateforme.essais_double_auth set apparie = true where id = v_route;
  else
    insert into plateforme.essais_double_auth (user_id, source, apparie) values (v_user, 'gotrue', true);
  end if;
  return jsonb_build_object('decision', 'continue');
end;
$$;
revoke execute on function public.crochet_essai_double_auth(jsonb) from public, anon, authenticated, service_role;
grant  usage   on schema public to supabase_auth_admin;
grant  execute on function public.crochet_essai_double_auth(jsonb) to supabase_auth_admin;
