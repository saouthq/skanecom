-- =====================================================================
-- Un message du client attend sa réponse (alpha, Nadia N107).
--
-- Zohra relance la boutique : « Je veux toujours le gilet. Rappelez le
-- matin. » Nadia l'appelle, note « Injoignable », et le message passe à
-- « réglé » : la case pour lui répondre disparaît, alors que sa page de
-- commande était le seul endroit où lui écrire.
--
-- Trois gestes fermaient ce que le client avait écrit, sans que personne ne
-- lui ait répondu : un appel manqué, la confirmation (même automatique, même
-- d'un geste en lot), et la fin de la commande.
--
-- Désormais, des mots écrits par le client ne se ferment que par une réponse,
-- ou par « C'est vu, sans répondre » :
--   * un appel, une confirmation, un départ servent toujours sa relance (il
--     voulait des nouvelles, il en a : les délais n'ont pas changé), mais ses
--     mots restent à lire, comme un message ;
--   * un message n'est fermé par aucun changement d'état ;
--   * il annule sa commande lui-même : il n'attend plus rien, tout se ferme.
-- =====================================================================

create or replace function private.relance_servie()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande uuid := case when tg_table_name = 'commandes' then new.id else (to_jsonb(new) ->> 'commande_id')::uuid end;
  v_statut   text := case when tg_table_name = 'commandes' then to_jsonb(new) ->> 'statut' end;
  v_equipe   uuid := (select m.user_id from plateforme.membres m where m.boutique_id = new.boutique_id and m.user_id = auth.uid());
  v_genres   text[] := '{relance,correction}';
  v_relance  public.commande_demandes;
begin
  if v_statut in ('livree', 'refusee', 'annulee') then v_genres := v_genres || '{a_corriger,a_annuler}'::text[]; end if;
  if v_statut = 'annulee' and v_equipe is null and exists (select 1 from public.clients k where k.boutique_id = new.boutique_id and k.user_id = auth.uid()) then
    v_genres := v_genres || '{message}'::text[];
  else
    -- Sa relance est servie, ses mots non : ils deviennent un message, à la suite de celui qui attend déjà.
    select * into v_relance from public.commande_demandes d
     where d.boutique_id = new.boutique_id and d.commande_id = v_commande and d.genre = 'relance' and d.traitee_le is null and d.message is not null for update;
    if found then
      update public.commande_demandes d
         set message = left(case when d.cree_le < v_relance.cree_le then d.message || E'\n' || v_relance.message else v_relance.message || E'\n' || d.message end, 2000)
       where d.boutique_id = new.boutique_id and d.commande_id = v_commande and d.genre = 'message' and d.traitee_le is null;
      if not found then
        update public.commande_demandes d set genre = 'message' where d.boutique_id = new.boutique_id and d.id = v_relance.id;
      end if;
    end if;
  end if;
  update public.commande_demandes d set traitee_le = now(), traitee_par = v_equipe
   where d.boutique_id = new.boutique_id and d.commande_id = v_commande and d.genre = any (v_genres) and d.traitee_le is null;
  return null;
end;
$$;
