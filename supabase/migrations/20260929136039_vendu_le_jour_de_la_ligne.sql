-- =====================================================================
-- CE QU'UNE PROMOTION A VENDU : AU JOUR DE LA LIGNE (alpha, Nadia N100 et
-- N103, la relecture).
--
-- Une commande garde maintenant ses prix quand on la change : la robe reste à
-- 68, l'article ajouté le lendemain est au prix plein. Mais les ventes d'une
-- promotion se comptaient au jour de la commande : cet article à 85, vendu
-- après la fin, entrait dans « ce que la promotion a vendu ». Et ajouté
-- pendant la promotion à une commande d'avant, il n'y entrait pas.
--
-- Chaque ligne porte le jour où son prix a été convenu : c'est lui qui compte.
-- Une précommande servie garde le sien aussi.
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

select pg_temp.retouche('private.servir_precommandes(uuid, uuid)',
  $a$total_ligne_millimes, precommande, precommande_arrivage_id, precommande_servie_le)$a$,
  $b$total_ligne_millimes, precommande, precommande_arrivage_id, precommande_servie_le, created_at)$b$,
  $a$l.prix_unitaire_millimes * v_pris, true, l.precommande_arrivage_id, now()$a$,
  $b$l.prix_unitaire_millimes * v_pris, true, l.precommande_arrivage_id, now(), l.created_at$b$);

select pg_temp.retouche('public.gestion_soldes(uuid)',
  $a$            cross join lateral (select private.pieces_rendues(cl.boutique_id, cl.id) as rendues offset 0) rt$a$,
  $b$            cross join lateral (select private.pieces_rendues(cl.boutique_id, cl.id) as rendues offset 0) rt
            -- Le jour où ce prix a été convenu (les précommandes servies avant cette règle portaient le jour du service).
            cross join lateral (select case when cl.created_at = cl.precommande_servie_le then o.created_at else greatest(o.created_at, cl.created_at) end as le) j$b$,
  $a$and o.created_at >= s.lancees_le and o.created_at < coalesce(least(s.terminees_le, s.fin), 'infinity')$a$,
  $b$and j.le >= s.lancees_le and j.le < coalesce(least(s.terminees_le, s.fin), 'infinity')$b$);
