-- =====================================================================
-- « CE QUI CHANGE », DIT À QUI N'A JAMAIS RIEN SIGNÉ (console, N103)
-- =====================================================================
-- Une cliente toute neuve lisait « Ce qui change depuis la version
-- d'avant » en tête de conditions qu'elle voyait pour la première fois.
-- L'écran regarde maintenant ses accords. L'e-mail qui annonce une
-- version faisait la même chose, et ajoutait « la version que vous aviez
-- acceptée reste à relire » : la base lui dit si elle a déjà signé.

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

select pg_temp.retouche('public.conditions_a_annoncer(integer)',
  $a$'changements', c.changements,$a$,
  $b$'changements', c.changements,
           'deja_signe', exists (select 1 from plateforme.conditions_acceptations a where a.boutique_id = d.id),$b$);
