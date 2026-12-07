-- =====================================================================
-- SkanEcom · audit de sécurité du 07/12 : le lien d'accès remis depuis la console
-- =====================================================================
-- Un administrateur « support » pouvait prendre le compte de n'importe qui,
-- super-administrateur compris : il ajoutait l'adresse à l'équipe d'une
-- boutique au rôle « lecture » (permis au support), puis demandait « Nouveau
-- lien » — un lien pour choisir un nouveau mot de passe, remis à lui. Pour un
-- compte invité pas encore confirmé (un super-administrateur fraîchement
-- invité, par exemple), l'invitation seule fabriquait déjà le lien.
-- Le backoffice avait déjà la règle (…_securite_equipe : un lien seulement
-- pour un compte qui n'appartient qu'à cette boutique) ; la console ne
-- l'appliquait pas.
--
--   1. console_lien_permis : la même règle, appelée par la console AVANT de
--      fabriquer un lien (invitation d'un compte existant non confirmé, ou
--      « Nouveau lien ») ; pour tous, super-administrateurs compris — un compte
--      qui sert ailleurs (une autre boutique, une fiche client, l'équipe
--      SkanEcom) appartient à son titulaire, qui choisit son mot de passe
--      lui-même par « Mot de passe oublié ».
--   2. console_tracer_lien la redit (défense en profondeur).
--   3. Le support n'ajoute pas un membre de l'équipe SkanEcom à une boutique.
-- =====================================================================

create function public.console_lien_permis(p_acteur uuid, p_boutique_id uuid, p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  if not private.compte_de_la_seule_boutique(p_boutique_id, p_user_id) then
    raise exception 'Ce compte sert aussi ailleurs (une autre boutique, un compte client ou l''équipe SkanEcom) : aucun lien ne se fabrique pour lui. La personne choisit son mot de passe elle-même, par « Mot de passe oublié ».'
      using errcode = 'insufficient_privilege', hint = 'lien';
  end if;
end;
$$;

create or replace function public.console_tracer_lien(p_acteur uuid, p_boutique_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  perform private.equipe_tracer_lien(p_acteur, p_boutique_id, p_user_id);
  perform public.console_lien_permis(p_acteur, p_boutique_id, p_user_id);
end;
$$;

create or replace function public.console_ajouter_membre(p_acteur uuid, p_boutique_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role plateforme.role_administrateur := private.console_exige_admin(p_acteur);
begin
  if v_role <> 'super_admin' and p_role in ('proprietaire', 'admin') then
    raise exception 'Seul un super-administrateur donne le rôle propriétaire ou administrateur : le support invite les rôles de travail'
      using errcode = 'insufficient_privilege';
  end if;
  if v_role <> 'super_admin' and exists (select 1 from plateforme.administrateurs a where a.user_id = p_user_id) then
    raise exception 'Ce compte fait partie de l''équipe SkanEcom : seul un super-administrateur l''ajoute à une boutique'
      using errcode = 'insufficient_privilege', hint = 'membre';
  end if;
  perform private.equipe_ajouter(p_acteur, p_boutique_id, p_user_id, p_role);
end;
$$;

revoke execute on function public.console_lien_permis(uuid, uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_lien_permis(uuid, uuid, uuid) to service_role;
