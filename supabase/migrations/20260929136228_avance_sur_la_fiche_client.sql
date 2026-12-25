-- =====================================================================
-- « Il a déjà payé », sur la fiche du client (alpha, Nadia N113). Relecture
-- de …_il_a_deja_paye : sa fiche disait « 0,000 TND encaissés » d'un client
-- qui venait de verser 236,000 TND. Ce qu'il a payé d'avance s'écrit à côté
-- (sa commande n'est pas livrée : ce n'est pas encore vendu), et ce qu'on
-- doit lui rendre aussi. Deux clés de plus, rien de retiré : l'application
-- d'avant les ignore.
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

select pg_temp.retouche('public.gestion_client(uuid,text)',
  $a$        'du', private.du_par_client(p_boutique_id, v_cl.id),
        'rembourse',$a$,
  $b$        'du', private.du_par_client(p_boutique_id, v_cl.id),
        -- Payé avant d'être livré ; puis ce qui est à lui rendre (annulée, refusée, moins chère).
        'avance', coalesce(sum(c.regle_millimes - private.a_rendre(c)) filter (where c.payee_avance and c.statut <> 'livree'), 0),
        'a_rendre', coalesce(sum(private.a_rendre(c)) filter (where c.payee_avance), 0),
        'rembourse',$b$);
