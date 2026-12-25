-- =====================================================================
-- Une facture ne change plus une fois faite (…136200), et un client peut
-- maintenant payer avant l'envoi (…136220). Les deux ensemble laissaient
-- un trou. Chez Nadia, un colis payé d'avance par chèque, facturé
-- « Réglée par chèque », puis le chèque revient impayé : on défait le
-- paiement, le livreur réclame 30,500, et la facture que le client
-- rouvre dit toujours « Réglée ». Rien, à côté, ne disait le contraire.
-- Pareil pour une commande annulée dont la facture n'est pas encore
-- retirée : à côté, on lisait « à régler ».
--
-- La feuille ne bouge pas. Ce qui se dit à côté d'elle sait maintenant
-- deux choses de plus de la commande :
-- · close    : « annulee » ou « refusee », ou rien ;
-- · a_regler : son argent est encore attendu, et elle n'est pas close.
-- =====================================================================

create or replace function private.reglement_du_jour(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reglement', private.reglement_convenu(p_c),
    'payee', p_c.statut_paiement = 'paye',
    'close', case when p_c.statut in ('annulee', 'refusee') then p_c.statut::text end,
    'a_regler', p_c.statut_paiement = 'en_attente' and p_c.statut not in ('annulee', 'refusee'))
$$;
revoke execute on function private.reglement_du_jour(public.commandes) from public, anon, authenticated, service_role;
