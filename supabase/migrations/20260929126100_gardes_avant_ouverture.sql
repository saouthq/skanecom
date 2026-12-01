-- ============================================================================
-- GARDES AVANT L'OUVERTURE — relecture du code du 01/12/2026
--
-- 1. Le transporteur « Simulation » n'est fait que pour les démonstrations.
--    Sur une vraie boutique, il écrivait un faux numéro de suivi (SIM-…) sur
--    la commande, que l'e-mail et le SMS « expédiée » envoyaient au client.
--    La base le refuse désormais hors d'une boutique de démonstration.
--
-- 2. Créer un colis chez le transporteur : la base redit AVANT qui en a le
--    droit (propriétaire, administrateur, préparation) et que la commande est
--    à préparer et n'a pas encore son colis. Jusqu'ici ce n'était vérifié
--    qu'après la création chez le transporteur (gestion_noter_colis).
-- ============================================================================

create or replace function public.transporteur_brancher(p_boutique_id uuid, p_user uuid, p_transporteur text, p_cle_chiffree text, p_cle_fin text, p_mode text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from plateforme.membres m
                  where m.boutique_id = p_boutique_id and m.user_id = p_user and m.actif and m.role in ('proprietaire', 'admin')) then
    raise exception 'Seuls le propriétaire et les administrateurs branchent un transporteur' using errcode = '42501';
  end if;
  if p_transporteur = 'simulation'
     and not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration) then
    raise exception 'La simulation est réservée aux boutiques de démonstration' using errcode = 'check_violation', hint = 'simulation';
  end if;
  insert into plateforme.transporteurs_comptes (boutique_id, transporteur, cle_chiffree, cle_fin, mode, branche_par)
  values (p_boutique_id, p_transporteur, p_cle_chiffree, nullif(left(coalesce(p_cle_fin, ''), 4), ''), coalesce(p_mode, 'essai'), p_user)
  on conflict (boutique_id) do update
    set transporteur = excluded.transporteur, cle_chiffree = excluded.cle_chiffree, cle_fin = excluded.cle_fin,
        mode = excluded.mode, branche_le = now(), branche_par = p_user;
  perform private.console_trace(p_user, p_boutique_id, 'transporteur.brancher', null, null,
    jsonb_build_object('transporteur', p_transporteur, 'mode', p_mode));
end;
$$;

-- La boutique peut-elle brancher la simulation ? (l'écran des réglages ne la propose qu'alors)
create function public.gestion_simulation_permise(p_boutique_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((select b.demonstration from plateforme.boutiques b where b.id = p_boutique_id), false);
end;
$$;

-- Avant de créer le colis chez le transporteur : le rôle, l'étape, et pas de second colis.
create function public.gestion_colis_a_creer(p_boutique_id uuid, p_numero text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_statut text;
  v_colis  text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  select c.statut, c.colis_reference into v_statut, v_colis
    from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero;
  if v_statut is distinct from 'confirmee' then
    raise exception 'Cette commande n''est plus à préparer' using errcode = 'check_violation', hint = 'etat';
  end if;
  if v_colis is not null then
    raise exception 'Cette commande a déjà son colis' using errcode = 'check_violation', hint = 'colis';
  end if;
end;
$$;

revoke execute on function public.gestion_simulation_permise(uuid), public.gestion_colis_a_creer(uuid, text) from public, anon;
grant execute on function public.gestion_simulation_permise(uuid), public.gestion_colis_a_creer(uuid, text) to authenticated;
revoke execute on function public.transporteur_brancher(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.transporteur_brancher(uuid, uuid, text, text, text, text) to service_role;
