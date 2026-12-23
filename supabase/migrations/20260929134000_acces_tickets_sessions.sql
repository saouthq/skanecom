-- =====================================================================
-- SkanEcom · Migration : QUI LIT QUOI, ET UNE SESSION FERMÉE L'EST TOUT DE SUITE
-- =====================================================================
-- Deux trous vus par les testeurs de l'alpha (23/12) :
--   · toute l'équipe d'une boutique lisait les tickets du propriétaire : ses prix d'achat (collés à
--     la demande de SkanEcom), son abonnement — et pouvait y répondre à sa place. Un ticket se lit
--     maintenant par qui l'a ouvert, et par la direction (propriétaire, administrateur). La console
--     peut effacer le contenu d'un message (une donnée collée là par erreur), au journal ;
--   · « Me déconnecter de tous les appareils » laissait l'autre téléphone connecté jusqu'à une heure :
--     un jeton déjà donné reste valable jusqu'à son terme. Avant chaque requête, l'API vérifie
--     maintenant que la session du jeton existe encore (public.session_vivante, réglage
--     pgrst.db_pre_request) ; fermée, la requête est refusée (HTTP 401, code PT401).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Les tickets : qui les lit
-- ---------------------------------------------------------------------
create function private.ticket_lisible(t plateforme.tickets)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select t.ouvert_par = auth.uid() or private.ticket_direction(t.boutique_id);
$$;
revoke execute on function private.ticket_lisible(plateforme.tickets) from public, anon, authenticated;

create or replace function private.ticket_de(p_boutique_id uuid, p_numero integer)
returns plateforme.tickets
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
begin
  select * into v_t from plateforme.tickets t where t.boutique_id = p_boutique_id and t.numero = p_numero;
  if v_t.id is null or not coalesce(private.ticket_lisible(v_t), false) then
    raise exception 'Ticket introuvable' using errcode = 'no_data_found', hint = 'ticket';
  end if;
  return v_t;
end;
$$;

create or replace function public.gestion_tickets_etat(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return (
    select jsonb_build_object(
      'a_lire', count(*) filter (where t.dernier_cote = 'skanecom' and (t.vu_boutique_le is null or t.vu_boutique_le < t.dernier_le)),
      'en_cours', count(*) filter (where t.etat <> 'resolu'))
      from plateforme.tickets t
     where t.boutique_id = p_boutique_id and private.ticket_lisible(t));
end;
$$;

CREATE OR REPLACE FUNCTION public.gestion_tickets(p_boutique_id uuid, p_vue text DEFAULT 'en_cours'::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_direction boolean;
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
begin
  perform private.catalogue_exige(p_boutique_id);
  if p_vue not in ('en_cours', 'resolus') then
    raise exception 'Vue inconnue : %', p_vue using errcode = 'check_violation', hint = 'vue';
  end if;
  v_direction := private.ticket_direction(p_boutique_id);
  return jsonb_build_object(
    'direction', v_direction,
    'peut_ecrire', exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif),
    'compteurs', (
      select jsonb_build_object('en_cours', count(*) filter (where t.etat <> 'resolu'), 'resolus', count(*) filter (where t.etat = 'resolu'))
        from plateforme.tickets t
       where t.boutique_id = p_boutique_id and private.ticket_lisible(t)),
    'total', (
      select count(*) from plateforme.tickets t
       where t.boutique_id = p_boutique_id and private.ticket_lisible(t)
         and (t.etat = 'resolu') = (p_vue = 'resolus')),
    'tickets', coalesce((
      select jsonb_agg(private.ticket_resume(s.t, false) order by s.n)
        from (select t, row_number() over (order by (t.etat = 'attente') desc, t.dernier_le desc, t.id) as n
                from plateforme.tickets t
               where t.boutique_id = p_boutique_id and private.ticket_lisible(t)
                 and (t.etat = 'resolu') = (p_vue = 'resolus')
               order by n limit v_limite offset v_decalage) s), '[]'::jsonb));
end;
$$;

CREATE OR REPLACE FUNCTION private.ticket_adresses_boutique(p_ticket plateforme.tickets)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_a jsonb;
begin
  select jsonb_agg(distinct u.email::text) into v_a
    from plateforme.membres m
    join auth.users u on u.id = m.user_id
   where m.boutique_id = p_ticket.boutique_id and m.actif and u.email is not null
     and (m.user_id = p_ticket.ouvert_par or m.role::text in ('proprietaire', 'admin'))
     and (m.user_id = p_ticket.ouvert_par
          or exists (select 1 from plateforme.ticket_messages x
                      where x.ticket_id = p_ticket.id and x.cote = 'boutique' and x.auteur = m.user_id));
  if v_a is null then
    select jsonb_agg(distinct u.email::text) into v_a
      from plateforme.membres m join auth.users u on u.id = m.user_id
     where m.boutique_id = p_ticket.boutique_id and m.actif and u.email is not null
       and m.role::text in ('proprietaire', 'admin');
  end if;
  return coalesce(v_a, '[]'::jsonb);
end;
$$;

-- Effacer le contenu d'un message : le texte et la capture disparaissent, la place reste (« message
-- effacé »), le geste est au journal. Rend le chemin de la capture, que l'appelant retire du dépôt.
alter table plateforme.ticket_messages drop constraint ticket_messages_evenement_check;
alter table plateforme.ticket_messages add constraint ticket_messages_evenement_check
  check (evenement = any (array['pris', 'resolu', 'rouvert', 'efface']));

create function public.console_effacer_message(p_acteur uuid, p_message uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_m plateforme.ticket_messages;
  v_t plateforme.tickets;
begin
  perform private.console_exige_admin(p_acteur);
  select * into v_m from plateforme.ticket_messages m where m.id = p_message for update;
  if v_m.id is null then
    raise exception 'Message introuvable' using errcode = 'no_data_found', hint = 'message';
  end if;
  if v_m.texte is null and v_m.capture is null then
    return null;
  end if;
  update plateforme.ticket_messages set texte = null, capture = null, evenement = 'efface' where id = v_m.id;
  select * into v_t from plateforme.tickets t where t.id = v_m.ticket_id;
  perform private.console_trace(p_acteur, v_t.boutique_id, 'ticket.message_efface', '#' || v_t.numero, null, null);
  return v_m.capture;
end;
$$;
revoke execute on function public.console_effacer_message(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_effacer_message(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 2. Une session fermée ne passe plus
-- ---------------------------------------------------------------------
create function public.session_vivante()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session text := auth.jwt() ->> 'session_id';
begin
  -- Un visiteur, le serveur de l'application : pas de session à vérifier.
  if v_session is null then
    return;
  end if;
  if not exists (select 1 from auth.sessions s where s.id::text = v_session) then
    raise exception 'Cette session est fermée : reconnectez-vous' using errcode = 'PT401';
  end if;
end;
$$;
comment on function public.session_vivante() is
  'Avant chaque requête de l''API (pgrst.db_pre_request) : refuse un jeton dont la session a été fermée, sans attendre son terme.';
grant execute on function public.session_vivante() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.session_vivante';
notify pgrst, 'reload config';
