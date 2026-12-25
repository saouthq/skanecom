-- =====================================================================
-- « C'est moi qui paie », jusque dans les e-mails (alpha, clients N074).
-- Relecture de …_c_est_moi_qui_paie : le client venait de cocher la case, sa
-- page de fin lui disait « vous payez avant l'envoi », et l'e-mail qui la
-- suivait « à régler par la personne qui reçoit le colis ». Le même fait est
-- maintenant dans tous les textes, tant que le colis n'est pas parti et que
-- rien n'est reçu. Partie sans être payée, c'est bien la porte qui paie.
-- Une clé de plus : l'application d'avant l'ignore.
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

select pg_temp.retouche('private.dit_a_l_acheteur(public.commandes)',
  $a$                      and p_c.livraison_telephone is distinct from p_c.contact_telephone);$a$,
  $b$                      and p_c.livraison_telephone is distinct from p_c.contact_telephone,
    -- Un cadeau qu'il veut payer lui-même, avant l'envoi : rien n'est encore reçu, et la porte ne paiera pas.
    'je_paie', p_c.cadeau_je_paie and p_c.mode_paiement = 'cod' and p_c.total_millimes > 0 and p_c.statut in ('a_arbitrer', 'recue', 'confirmee'));$b$);
