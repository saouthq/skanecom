-- =====================================================================
-- SkanEcom · le ticket d'un collègue : réservé, et dit tel
-- =====================================================================
-- Un ticket se lit par qui l'a ouvert et par la direction (134000). Un collègue qui suivait le lien
-- reçu ou copié tombait sur « page introuvable » : il croyait à un lien cassé et le signalait.
-- La base distingue maintenant « ce ticket n'existe pas » de « il est à quelqu'un d'autre de la
-- boutique » ; l'écran le ramène à l'assistance et lui dit à qui le demander. Hors de la boutique,
-- rien ne change : un numéro inconnu reste introuvable.
-- =====================================================================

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
  if v_t.id is not null and coalesce(private.ticket_lisible(v_t), false) then
    return v_t;
  end if;
  if v_t.id is not null and private.est_membre(p_boutique_id) then
    raise exception 'Ce ticket a été ouvert par quelqu''un d''autre' using errcode = 'insufficient_privilege', hint = 'ticket_reserve';
  end if;
  raise exception 'Ticket introuvable' using errcode = 'no_data_found', hint = 'ticket';
end;
$$;
