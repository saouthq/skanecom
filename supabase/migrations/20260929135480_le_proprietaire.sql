-- =====================================================================
-- « LE PROPRIÉTAIRE », PARTOUT (alpha, Mourad N074)
-- =====================================================================
-- Vécu : « La propriétaire, un administrateur… peut le défaire », lu par un
-- homme. Le rôle s'écrit « Propriétaire » et se dit « le propriétaire »
-- partout ailleurs. Et juste au-dessus, « « Confirmée » ne se défait plus » :
-- l'écran sait maintenant que c'est une question de rôle.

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

select pg_temp.retouche(p.f, 'La propriétaire, un administrateur', 'Le propriétaire, un administrateur')
  from (values ('public.gestion_geste_defaisable(uuid, text)'), ('public.gestion_defaire_geste(uuid, text, text)'),
               ('public.gestion_annuler_retour(uuid, text, uuid)'), ('public.gestion_retour_annulable(uuid, text)')) p(f);

select pg_temp.retouche('public.gestion_geste_defaisable(uuid, text)',
  $a$jsonb_build_object('possible', false, 'raison', 'Le propriétaire,$a$, $b$jsonb_build_object('possible', false, 'role', true, 'raison', 'Le propriétaire,$b$);
