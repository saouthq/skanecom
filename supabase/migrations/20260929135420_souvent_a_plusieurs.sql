-- =====================================================================
-- « SOUVENT ACHETÉS ENSEMBLE » : PAR DEUX CLIENTS AU MOINS (bêta, Hajer H018)
-- =====================================================================
-- Dans une boutique de trois commandes, la fiche de l'assiette proposait le
-- set de table « souvent acheté » avec elle : c'était sa seule commande à
-- elle. Il faut maintenant deux acheteurs différents, reconnus à leur numéro.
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

select pg_temp.retouche('public.achetes_ensemble(uuid,text[],integer)',
$a$    select distinct l.commande_id
      from$a$, $b$    select distinct l.commande_id, c.contact_telephone
      from$b$,
$a$   group by p.id, p.slug
$a$, $b$   group by p.id, p.slug
  having count(distinct a.contact_telephone) >= 2
$b$);
