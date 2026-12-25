-- =====================================================================
-- « Stock à une date », quand le prix d'achat a été noté après (relecture
-- de …808). Un article reçu en décembre sans prix d'achat, noté le
-- 2 janvier : l'inventaire du 31 décembre prenait son prix d'AUJOURD'HUI.
-- Un arrivage plus tard, la moyenne changeait, et l'inventaire du
-- 31 décembre avec elle : justement ce que Mourad (N085) demandait de figer.
--
-- Il prend désormais le premier prix noté ensuite : celui-là ne bouge plus.
-- L'écran continue de dire combien d'articles sont dans ce cas.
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

select pg_temp.retouche('private.stock_au(uuid, timestamptz, uuid)',
$q$  ), prix as ($q$,
$q$  ), premier as (
    -- Noté après ce soir-là : le premier prix écrit ensuite, pas celui d'aujourd'hui, qui bouge à chaque arrivage.
    select distinct on (h.variante_id) h.variante_id, coalesce(h.prix_avant, h.prix_apres) as prix
      from public.couts_historique h
     where h.boutique_id = p_boutique_id and h.created_at >= p_fin and coalesce(h.prix_avant, h.prix_apres) is not null
     order by h.variante_id, h.created_at
  ), prix as ($q$,

$q$coalesce(prix.prix, cv.prix_achat_millimes) end,$q$,
$q$coalesce(prix.prix, premier.prix, cv.prix_achat_millimes) end,$q$,

$q$    left join prix on prix.variante_id = v.id$q$,
$q$    left join prix on prix.variante_id = v.id
    left join premier on premier.variante_id = v.id$q$);
