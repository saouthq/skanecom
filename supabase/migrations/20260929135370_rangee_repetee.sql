-- =====================================================================
-- LA RANGÉE QUI SE RÉPÈTE, À L'ACCUEIL (bêta, Slim S005 et Hajer H004)
-- =====================================================================
-- L'accueil d'une boutique neuve montre « La sélection », puis « Les
-- nouveautés » : sans article mis en avant, les deux rangées sont les
-- mêmes. La vitrine cache la seconde (lib/accueil.ts) ; le studio dit
-- pourquoi, et il lui faut pour ça le nombre d'articles mis en avant.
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

select pg_temp.retouche('public.gestion_accueil(uuid)',
$a$    'produits', (select count(*) from public.produits p where p.boutique_id = p_boutique_id and p.publie),
$a$, $b$    'produits', (select count(*) from public.produits p where p.boutique_id = p_boutique_id and p.publie),
    'en_avant', (select count(*) from public.produits p where p.boutique_id = p_boutique_id and p.publie and p.mis_en_avant),
$b$);
