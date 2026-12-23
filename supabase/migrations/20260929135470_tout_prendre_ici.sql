-- =====================================================================
-- UNE COMMANDE, SES PIÈCES ARRIVÉES : TOUT PRENDRE ICI
-- (alpha, Mourad N064 et N060)
-- =====================================================================
-- Vécu : la marchandise reçue à Gabès, la commande de Gabès gardait « 10 à
-- prendre à Sfax ». « Changer le lieu » vers le même lieu ne faisait rien :
-- il fallait la passer à Sfax, puis revenir à Gabès.
--
-- Et « 46 pièces promises » en haut du stock d'un magasin, 47 dans sa liste :
-- une pièce venue d'un autre magasin, d'un article que celui-ci n'a jamais
-- tenu, ne se comptait qu'en bas.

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

-- Le même lieu : ce qui se prenait ailleurs et qu'il a maintenant se prend ici. Quelqu'un de ce magasin peut le faire.
select pg_temp.retouche('public.gestion_changer_lieu_commande(uuid, text, uuid, text)',
  $a$  if private.mon_lieu(p_boutique_id) is not null then$a$,
  $b$  if private.mon_lieu(p_boutique_id) is not null and v_c.lieu_id is distinct from p_lieu_id then$b$,
  $a$  -- (le même lieu, deux fois : rien à refaire)
  if v_c.lieu_id is not distinct from p_lieu_id then
    return jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id), 'pieces', 0, 'ailleurs', 0, 'inchange', true);
  end if;$a$,
  $b$  -- (le même lieu : ce qui se prenait ailleurs et qu'il a maintenant se prend ici ; sinon, rien à refaire)
  if v_c.lieu_id is not distinct from p_lieu_id then
    v_res := private.deplace_commande(v_c, p_lieu_id);
    if (v_res ->> 'pieces')::integer = 0 then
      return v_res || jsonb_build_object('inchange', true);
    end if;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
            'Prise à ' || (v_res ->> 'lieu') || ' : ' || (v_res ->> 'pieces') || case when (v_res ->> 'pieces')::integer > 1 then ' pièces qui devaient' else ' pièce qui devait' end || ' venir d''ailleurs', private.auteur());
    return v_res || jsonb_build_object('pris_ici', true);
  end if;$b$);

select pg_temp.retouche('public.gestion_stock_tableau(uuid, uuid)',
  $a$          'reserve', coalesce(sum(reserve), 0)::int,$a$,
  $b$          'reserve', (select coalesce(sum(r.reserve), 0)::int from res r),$b$);
