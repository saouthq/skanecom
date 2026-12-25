-- =====================================================================
-- Écrire la première au client (alpha, idée de Nadia).
--
-- « Qui paie le cadeau ? », « l'avez-vous reçu ? » : la boutique ne pouvait
-- écrire à un client que s'il avait écrit d'abord. Le fil de la commande
-- existe déjà (public.commande_demandes) : un message de la boutique y est une
-- réponse sans demande, du genre « boutique ». Le client le lit sur sa
-- commande, et le reçoit par e-mail s'il a donné une adresse.
--
-- Ni compte ni adresse : il ne le lirait nulle part. La base le refuse, et
-- l'écran dit de l'appeler.
-- =====================================================================

alter table public.commande_demandes drop constraint commande_demandes_genre_check;
alter table public.commande_demandes add constraint commande_demandes_genre_check
  check (genre in ('non_recue', 'retard', 'echange', 'relance', 'message', 'correction', 'a_corriger', 'a_annuler', 'boutique'));
-- Écrit par la boutique : ses mots à elle, et rien n'attend.
alter table public.commande_demandes add constraint commande_demandes_boutique_ecrit
  check (genre <> 'boutique' or (message is null and reponse is not null));

-- Prévenir l'équipe de ce qu'elle vient d'écrire n'aurait pas de sens.
create or replace trigger commande_demandes_previent after insert on public.commande_demandes
  for each row when (new.genre <> 'boutique') execute function private.demande_previent();

create function public.gestion_ecrire_au_client(p_boutique_id uuid, p_numero text, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_texte text := nullif(btrim(coalesce(p_message, '')), '');
  v_a     text;
  v_lu    boolean;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,vendeur}', null);
  v_a := private.courriel_du_client(v_c);
  v_lu := private.commande_a_compte(v_c);
  if v_a is null and not v_lu then
    raise exception 'Ce client n''a ni compte ni adresse e-mail : il ne lirait pas votre message. Appelez-le' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_texte is null then
    raise exception 'Écrivez votre message : le client le lit sur sa commande' using errcode = 'check_violation', hint = 'reponse';
  end if;
  if char_length(v_texte) > 1000 then
    raise exception 'Le message compte 1 000 caractères au plus' using errcode = 'check_violation', hint = 'reponse';
  end if;
  -- Deux clics sur « Envoyer » : un seul message (la commande est verrouillée, l'un attend l'autre).
  if exists (select 1 from public.commande_demandes d where d.boutique_id = p_boutique_id and d.commande_id = v_c.id and d.genre = 'boutique'
              and d.reponse = v_texte and d.cree_le > now() - interval '5 minutes') then
    return jsonb_build_object('ok', true, 'numero', v_c.numero, 'courriel', v_a is not null, 'compte', v_lu, 'deja', true);
  end if;
  insert into public.commande_demandes (boutique_id, commande_id, genre, reponse, traitee_le, traitee_par)
  values (p_boutique_id, v_c.id, 'boutique', v_texte, now(), auth.uid());
  if v_a is not null then
    perform private.courriel_commande(p_boutique_id, v_c.id, 'reponse', jsonb_build_object('genre', 'boutique', 'message', null, 'reponse', v_texte));
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.client_ecrit', v_c.numero, null, null);
  return jsonb_build_object('ok', true, 'numero', v_c.numero, 'courriel', v_a is not null, 'compte', v_lu);
end;
$$;
revoke execute on function public.gestion_ecrire_au_client(uuid, text, text) from public, anon, service_role;
grant execute on function public.gestion_ecrire_au_client(uuid, text, text) to authenticated;
