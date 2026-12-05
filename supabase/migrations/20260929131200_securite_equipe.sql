-- =====================================================================
-- SkanEcom · deux trous de sécurité de l'équipe (relecture du 05/12)
-- =====================================================================
-- 1. Un propriétaire pouvait prendre le compte d'un client d'une AUTRE
--    boutique : il ajoutait son adresse à son équipe (le compte, confirmé,
--    n'était membre d'aucune autre boutique), puis demandait « Nouveau lien »
--    — un lien pour choisir un nouveau mot de passe, remis à lui. Désormais un
--    compte qui a une fiche client quelque part n'est jamais « de la seule
--    boutique » : aucun lien ne se fabrique pour lui depuis un backoffice ; la
--    personne choisit son mot de passe elle-même (« Mot de passe oublié »,
--    par SA boîte e-mail).
-- 2. La double authentification des membres n'était vérifiée que par
--    l'application : avec un mot de passe volé, l'API (jeton aal1) ouvrait
--    les données de la boutique. La base l'exige désormais elle aussi, comme
--    pour l'accès support : qui a enregistré une application, ou dont la
--    boutique l'exige, n'est membre qu'en session aal2.
-- =====================================================================

create or replace function private.compte_de_la_seule_boutique(p_boutique_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from plateforme.membres m where m.user_id = p_user_id and m.boutique_id <> p_boutique_id)
     and not exists (select 1 from plateforme.administrateurs a where a.user_id = p_user_id)
     -- Un compte client (une fiche dans n'importe quelle boutique) appartient à son titulaire.
     and not exists (select 1 from public.clients c where c.user_id = p_user_id);
$$;
revoke execute on function private.compte_de_la_seule_boutique(uuid, uuid) from public, anon, authenticated;

-- La session suffit-elle à un membre ? aal2, ou ni application enregistrée ni double
-- authentification exigée (par sa boutique, ou par la plateforme pour son équipe).
create function private.session_membre_suffisante()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or (not private.a_double_auth(auth.uid()) and not public.double_auth_exigee_pour_moi())
$$;
revoke execute on function private.session_membre_suffisante() from public, anon, authenticated;

create or replace function private.est_membre(p_boutique_id uuid, p_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (
    select 1 from plateforme.membres m
    where m.boutique_id = p_boutique_id
      and m.user_id = auth.uid()
      and m.actif
      and (p_roles is null or m.role::text = any (p_roles))
  ) and private.session_membre_suffisante())
  or exists (
    select 1 from private.supports_ouverts() s
    where s.boutique_id = p_boutique_id
      and (p_roles is null or s.role = any (p_roles))
  );
$$;

create or replace function private.mes_boutiques(p_roles text[] default null)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.boutique_id
  from plateforme.membres m
  where m.user_id = auth.uid()
    and m.actif
    and (p_roles is null or m.role::text = any (p_roles))
    and private.session_membre_suffisante()
  union
  select s.boutique_id
  from private.supports_ouverts() s
  where p_roles is null or s.role = any (p_roles);
$$;
