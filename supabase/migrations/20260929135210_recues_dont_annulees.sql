-- =====================================================================
-- « REÇUES », DONT ANNULÉES
-- =====================================================================
-- Alpha, Nadia N093 : « Reçues 3 », et le montant de deux. La commande
-- annulée comptait dans le nombre, pas dans la somme : le nombre d'annulées
-- se rend à part, l'écran le dit.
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

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$        'livrees',  count(*) filter$a$,
  $b$        'annulees', count(*) filter (where c.echange_de is null and c.created_at >= v_debut and c.statut = 'annulee'),
        'livrees',  count(*) filter$b$);
