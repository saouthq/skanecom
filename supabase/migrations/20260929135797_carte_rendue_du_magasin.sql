-- =====================================================================
-- LA CARTE RENDUE, AU BON MAGASIN (alpha, Mourad N086, relecture). Une vente
-- de Sfax payée par carte, échangée à Gabès contre moins cher, l'écart rendu
-- sur la carte : le terminal qui rend est celui de Gabès, et Sfax portait la
-- ligne. Les espèces, elles, suivaient déjà le magasin de l'échange
-- (private.remboursement_de_caisse) : la carte prend la même règle.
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

select pg_temp.retouche('private.caisse_du_jour(uuid, uuid, date)',
  $a$                       join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
                      where r.boutique_id = p_boutique_id and r.mode = 'carte' and (p_lieu is null or c.lieu_id = p_lieu)$a$,
  $b$                       join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
                       -- D'un échange : le magasin où il s'est fait, pas celui de la première vente.
                       left join public.commandes e on e.boutique_id = r.boutique_id and e.id = r.echange_id and e.mode_livraison = 'retrait'
                      where r.boutique_id = p_boutique_id and r.mode = 'carte' and (p_lieu is null or coalesce(e.lieu_id, c.lieu_id) = p_lieu)$b$);
