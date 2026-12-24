-- =====================================================================
-- SkanEcom · Migration : « AUJOURD'HUI » S'OUVRE VITE, MÊME GROS
-- =====================================================================
-- Sur une boutique de cinq mille commandes, le tableau du jour attendait
-- près de deux secondes : la base demandait le magasin de la personne une
-- à deux fois PAR commande. Elle le lit une fois (relecture de la facture
-- simple). Le même contrôle, partout ailleurs, coûte moitié moins.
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

create or replace function private.a_ma_portee(p_boutique_id uuid, p_lieu_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_lieu_id = m.lieu, m.lieu is null) from (select private.mon_lieu(p_boutique_id) as lieu offset 0) m;
$$;

select pg_temp.retouche('public.gestion_suites(uuid)',
  $a$      select c.* from public.commandes c where c.boutique_id = p_boutique_id and private.a_ma_portee(c.boutique_id, c.lieu_id)$a$,
  $b$      -- (private.a_ma_portee, lue une fois pour toutes)
      select c.* from public.commandes c cross join (select private.mon_lieu(p_boutique_id) as lieu offset 0) m
       where c.boutique_id = p_boutique_id and (m.lieu is null or c.lieu_id = m.lieu)$b$);
