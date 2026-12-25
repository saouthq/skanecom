-- =====================================================================
-- LE MOT D'AVANT LA FERMETURE NE REVIENT PAS APRÈS (suite de …135873)
--
-- « Finissez vos commandes en route avant cette date » : c'est l'exemple même
-- que propose l'écran, et il est juste jusqu'au dernier soir. La nuit venue, la
-- boutique fermait toute seule et le même mot repartait dans l'e-mail de
-- fermeture, puis restait des semaines en tête du backoffice d'une boutique
-- fermée. Il a été lu dans l'e-mail d'annonce et en tête du backoffice jusque
-- là ; après, on dit seulement ce qui est : fermée, et vos données jusqu'à
-- telle date. (« Fermer tout de suite » garde son mot : il est écrit pour après.)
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

select pg_temp.retouche('public.fermetures_du_jour(integer)',
  $a$set fermee_par = r.par, message = r.message where$a$, $b$set fermee_par = r.par where$b$,
  $a$'nom', r.nom, 'message', r.message, 'effacer_avant'$a$, $b$'nom', r.nom, 'message', null, 'effacer_avant'$b$);
