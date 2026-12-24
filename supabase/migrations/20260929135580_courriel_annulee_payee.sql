-- =====================================================================
-- SkanEcom · Migration : ANNULÉE MAIS DÉJÀ PAYÉE EN LIGNE, L'E-MAIL LE SAIT
-- =====================================================================
-- « Votre commande est annulée […] vous n'avez rien à payer » partait aussi
-- à qui avait payé par carte. La page de suivi savait déjà le dire ; la
-- file des e-mails dit maintenant, elle aussi, si la commande est payée en
-- ligne : l'e-mail annonce le remboursement.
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

select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $r$'mode_paiement', v_c.mode_paiement, $r$,
  $r$'mode_paiement', v_c.mode_paiement, 'payee_en_ligne', v_c.mode_paiement = 'konnect' and v_c.statut_paiement = 'paye', $r$);
