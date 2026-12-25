-- =====================================================================
-- « C'est moi qui paie », et rien n'est encore payé : l'équipe le sait
-- avant que le colis parte, et avant d'écrire au client.
--
-- Le client a coché qu'il paierait son cadeau avant l'envoi. Sa page de
-- fin, ses e-mails, le suivi et son compte le lui disent ; à l'équipe,
-- seule la carte « Cadeau » de la fiche le disait. Expédiée en lot, la
-- commande partait à la charge de la personne qui reçoit, et le message
-- prêt pour confirmer parlait d'un paiement « à la livraison ».
--
-- La liste des commandes le dit (clé en plus) ; avant qu'elle parte, c'est
-- gestion_avant_de_partir (…136292).
--
-- Et à l'acheteur, « a_la_remise » : elle se paie à la livraison ou au
-- retrait, et ne l'est pas encore. Les e-mails, les SMS et la page de fin
-- disaient qui règle ; le suivi et le compte n'écrivaient que le montant.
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

select pg_temp.retouche('public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)',
  $a$'payee_avance', p.payee_avance,$a$,
  $b$'payee_avance', p.payee_avance, 'je_paie', p.cadeau_je_paie and p.mode_paiement = 'cod' and p.total_millimes > 0 and p.statut in ('a_arbitrer', 'recue', 'confirmee'),$b$);

select pg_temp.retouche('private.dit_a_l_acheteur(public.commandes)',
  $a$p_c.total_millimes > 0 and p_c.statut in ('a_arbitrer', 'recue', 'confirmee'));$a$,
  $b$p_c.total_millimes > 0 and p_c.statut in ('a_arbitrer', 'recue', 'confirmee'),
    -- À payer à la remise, et pas par lui d'avance : son suivi et son compte disent qui règle, comme ses e-mails.
    'a_la_remise', p_c.mode_paiement = 'cod' and p_c.total_millimes > 0
                     and (p_c.statut = 'expediee' or (p_c.statut in ('a_arbitrer', 'recue', 'confirmee') and not p_c.cadeau_je_paie)));$b$);
