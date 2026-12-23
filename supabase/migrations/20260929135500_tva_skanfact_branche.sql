-- =====================================================================
-- « VOS FACTURES PARTENT CHEZ SKANFACT » : QUAND C'EST BRANCHÉ
-- (alpha, Mourad N067)
-- =====================================================================
-- Le module allumé suffisait : la comptable d'une boutique jamais reliée
-- lisait que ses factures « font foi » chez SkanFact, et les cherchait.
-- L'écran de la TVA le dit maintenant quand la boutique est connectée.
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

select pg_temp.retouche('public.gestion_tva_periode(uuid,date,date,uuid)',
$a$'skanfact', private.skanfact_actif(p_boutique_id)$a$,
$b$'skanfact', private.skanfact_actif(p_boutique_id)
                  and exists (select 1 from plateforme.skanfact_connexions k where k.boutique_id = p_boutique_id and k.etat = 'connectee')$b$);
