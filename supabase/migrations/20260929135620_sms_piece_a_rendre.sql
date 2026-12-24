-- =====================================================================
-- SkanEcom · Migration : LE SMS D'UN ÉCHANGE NE DEMANDE QUE CE QUI EST DÛ
-- =====================================================================
-- « Votre échange est remis au livreur. Rendez-lui l'autre pièce. » : le
-- client à qui la boutique avait laissé la pièce cassée, ou qui l'avait
-- déjà rapportée, ne savait plus quoi rendre. La file dit si le livreur
-- attend une pièce ; l'e-mail et la page de suivi le disaient déjà
-- (dernière relecture de la facture simple).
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

select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$'echange', v_c.echange_de is not null,$a$,
  $b$'echange', v_c.echange_de is not null,
                                     'a_rendre', v_c.echange_de is not null and exists (
                                       select 1 from public.commande_remboursements x join public.commande_retours t on t.boutique_id = x.boutique_id and t.remboursement_id = x.id
                                        where x.boutique_id = v_c.boutique_id and x.echange_id = v_c.id and t.attendue),$b$);
