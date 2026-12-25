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

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

select pg_temp.retouche('private.reglement_du_jour(public.commandes)',
  $a$'payee', p_c.statut_paiement = 'paye'$a$,
  $b$'payee', p_c.statut_paiement = 'paye',
    'close', case when p_c.statut in ('annulee', 'refusee') then p_c.statut::text end,
    'a_regler', p_c.statut_paiement = 'en_attente' and p_c.statut not in ('annulee', 'refusee')$b$);
