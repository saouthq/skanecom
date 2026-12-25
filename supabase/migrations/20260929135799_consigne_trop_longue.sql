-- =====================================================================
-- LA CONSIGNE TROP LONGUE, DITE EN CLAIR (alpha, Nadia N078 et Mourad N075,
-- relecture). La première consigne part maintenant de la note du client. Une
-- longue note et un mot de l'appel dépassent les 300 caractères, et l'écran
-- répondait « la consigne compte 300 caractères au plus » à quelqu'un qui en
-- avait écrit vingt. La phrase dit d'où vient la longueur, et où la réduire.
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

select pg_temp.retouche('public.gestion_consigne(uuid, text, text, text)',
  $a$'La consigne compte 300 caractères au plus : le livreur la lit debout'$a$,
  $b$'Le livreur lit 300 caractères au plus, la note du client comprise. Écrivez-lui plus court, sous l''adresse de livraison'$b$);
