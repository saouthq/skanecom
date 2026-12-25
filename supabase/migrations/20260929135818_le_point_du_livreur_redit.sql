-- =====================================================================
-- LE POINT DU LIVREUR, REDIT (alpha, Mourad R4)
--   « 8 colis livrés. » : la somme que le livreur doit remettre se lisait en
--   cochant, et plus après le geste. Il la rend désormais, avec la règle des
--   encaissements (private.du_livreur : ni ce qui est payé en ligne ou à
--   échéance, ni ce qu'il a remis au client pour un échange).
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

select pg_temp.retouche('public.gestion_livrer_lot(uuid, text[])',
  $a$'ignorees', to_jsonb(v_ignorees))$a$,
  $b$'ignorees', to_jsonb(v_ignorees),
    'a_recevoir_millimes', (select coalesce(sum(private.du_livreur(c)), 0) from public.commandes c where c.boutique_id = p_boutique_id and c.numero = any (v_faites))::bigint)$b$);
