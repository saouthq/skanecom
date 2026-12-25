-- =====================================================================
-- Le droit de rétractation a une seule date, celle de la base (alpha, clients
-- N067). Le navigateur la recalculait à la seconde près : livrée le 4 janvier à
-- 9 h 20, le bouton a disparu le 18 à 9 h 20, entre deux pages, alors que
-- public.demander_retractation l'acceptait jusqu'à minuit.
--
-- private.commande_pour_acheteur rend `retractation_jusqu_a`
-- (private.fin_retractation, la dernière seconde du dernier jour) : la page la
-- montre, et ne compte plus rien elle-même.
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

select pg_temp.retouche('private.commande_pour_acheteur(uuid, uuid)',
  $a$    'refus_origine',  case$a$,
  $b$    'retractation_jusqu_a', case when c.statut = 'livree' and not c.sur_place and c.livree_at is not null
                                 then private.fin_retractation(c.boutique_id, c.livree_at) - interval '1 second' end,
    'refus_origine',  case$b$);
