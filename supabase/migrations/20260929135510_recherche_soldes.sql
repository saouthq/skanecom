-- =====================================================================
-- « SOLDES » TROUVE CE QUI EST EN PROMOTION (alpha, clients N061)
-- =====================================================================
-- La cliente attend les soldes, tape « soldes » : « Aucune pièce trouvée ».
-- public.liste_produits sait maintenant ne garder que les pièces dont une
-- déclinaison a un prix barré (filtre « promo », posé par la recherche).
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

select pg_temp.retouche('public.liste_produits(uuid,jsonb,text,integer,integer)',
$a$  v_approche boolean := $a$, $b$  -- Ne garder que ce qui a un prix barré (« soldes », « promo »).
  v_promo    boolean := coalesce((p_filtres ->> 'promo')::boolean, false);
  v_approche boolean := $b$,
$a$           and (v_max is null or v.prix_millimes <= v_max) as ok_base$a$,
$b$           and (v_max is null or v.prix_millimes <= v_max)
           and (not v_promo or v.prix_barre_millimes > v.prix_millimes) as ok_base$b$);
