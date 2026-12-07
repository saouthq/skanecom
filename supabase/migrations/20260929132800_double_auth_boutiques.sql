-- =====================================================================
-- SkanEcom · la double authentification exigée des propriétaires et
-- administrateurs de TOUTES les boutiques (décision de Skander, 07/12)
-- =====================================================================
-- L'audit de sécurité du 07/12 a laissé une porte : un membre sans
-- application d'authentification, dont quelqu'un aurait le téléphone (ou la
-- boîte e-mail), ouvre une session de code de vitrine et s'y fixe un mot de
-- passe — Supabase Auth ne demande une preuve qu'aux sessions de plus de
-- 24 heures —, puis entre au backoffice par ce mot de passe. La double
-- authentification ferme la porte : le mot de passe ne suffit plus.
--
-- Elle restait un réglage de chaque boutique (…_double_auth_facultative),
-- éteint par défaut. Un réglage de la PLATEFORME s'y ajoute, éteint dans le
-- code comme tout réglage neuf : « double_auth.boutiques », la double
-- authentification exigée des propriétaires et administrateurs de toutes
-- les boutiques — sauf celles de démonstration, dont le compte se montre à
-- tout commerçant (le premier visiteur y enregistrerait son téléphone).
-- Le déploiement de production l'allume, avec celle de l'équipe SkanEcom
-- (public.console_securite_par_defaut, .github/workflows/production.yml) ;
-- un super-administrateur peut ensuite l'éteindre, dans la console
-- (Équipe SkanEcom), et le déploiement suivant respecte son choix.
-- =====================================================================

create function private.double_auth_exigee_boutiques()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.valeur = 'true'::jsonb from plateforme.reglages_plateforme r where r.cle = 'double_auth.boutiques'), false)
$$;
revoke execute on function private.double_auth_exigee_boutiques() from public, anon, authenticated;

-- La porte du backoffice et la base (private.session_membre_suffisante) : la
-- personne connectée est-elle tenue de l'avoir ? Reprise de
-- …_double_auth_facultative, avec la règle de la plateforme.
create or replace function public.double_auth_exigee_pour_moi()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from plateforme.membres m join plateforme.boutiques b on b.id = m.boutique_id
            where m.user_id = auth.uid() and m.actif and m.role in ('proprietaire', 'admin')
              and (b.double_auth_obligatoire or (private.double_auth_exigee_boutiques() and not b.demonstration)))
      or (private.double_auth_exigee_plateforme()
          and exists (select 1 from plateforme.administrateurs a where a.user_id = auth.uid()))
$$;

-- La carte du backoffice (Équipe) : le réglage de la boutique, et si la
-- plateforme l'impose déjà (la carte le dit, et le choix de la boutique n'y
-- change rien tant que c'est le cas).
create or replace function public.gestion_double_auth(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('obligatoire', b.double_auth_obligatoire,
                            'impose', private.double_auth_exigee_boutiques() and not b.demonstration)
    from plateforme.boutiques b
   where b.id = p_boutique_id and private.est_membre(b.id, array['proprietaire', 'admin'])
$$;


-- ---------------------------------------------------------------------
-- La console : lire et régler
-- ---------------------------------------------------------------------
create function public.console_double_auth_boutiques()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.double_auth_exigee_boutiques() $$;
revoke execute on function public.console_double_auth_boutiques() from public, anon, authenticated;
grant  execute on function public.console_double_auth_boutiques() to service_role;

create function public.console_exiger_double_auth_boutiques(p_acteur uuid, p_obligatoire boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_avant boolean := private.double_auth_exigee_boutiques();
begin
  perform private.console_exige_super_admin(p_acteur);
  if v_avant = coalesce(p_obligatoire, false) then
    return;
  end if;
  insert into plateforme.reglages_plateforme (cle, valeur, modifie_par)
  values ('double_auth.boutiques', to_jsonb(coalesce(p_obligatoire, false)), p_acteur)
  on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
  perform private.console_trace(p_acteur, null, 'administrateur.double_auth_boutiques', null,
    jsonb_build_object('obligatoire', v_avant), jsonb_build_object('obligatoire', coalesce(p_obligatoire, false)));
end;
$$;
revoke execute on function public.console_exiger_double_auth_boutiques(uuid, boolean) from public, anon, authenticated;
grant  execute on function public.console_exiger_double_auth_boutiques(uuid, boolean) to service_role;


-- ---------------------------------------------------------------------
-- Le déploiement de production : les deux exigées, sauf choix contraire
-- ---------------------------------------------------------------------
-- Pose « exigée » pour l'équipe SkanEcom et pour les boutiques, seulement là
-- où rien n'est encore réglé : un super-administrateur qui a éteint l'une
-- d'elles dans la console garde son choix. Rend l'état qui en résulte.
create function public.console_securite_par_defaut()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into plateforme.reglages_plateforme (cle, valeur)
  values ('double_auth.obligatoire', 'true'::jsonb), ('double_auth.boutiques', 'true'::jsonb)
  on conflict (cle) do nothing;
  return jsonb_build_object('equipe', private.double_auth_exigee_plateforme(),
                            'boutiques', private.double_auth_exigee_boutiques());
end;
$$;
revoke execute on function public.console_securite_par_defaut() from public, anon, authenticated;
grant  execute on function public.console_securite_par_defaut() to service_role;
