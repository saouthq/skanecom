-- =====================================================================
-- « COMMANDÉE DEUX FOIS ? », même quand la quantité change (alpha, Nadia N102).
--
-- Une cliente commande 1 paire, s'aperçoit qu'elle en voulait 2, et recommence
-- treize secondes plus tard : deux commandes, rien ne le signalait, la
-- comparaison portait sur l'article ET sa quantité. Moins d'une heure d'écart,
-- les mêmes articles suffisent. Au-delà et jusqu'à un jour, la quantité compte
-- toujours : une pièce de plus l'après-midi peut être une vraie commande.
-- La fiche dit laquelle des deux (`autre_quantite`).
-- =====================================================================

/** Les articles d'une commande, pour en comparer deux ; avec leurs quantités, ou non. */
create or replace function private.articles_de(p_boutique_id uuid, p_commande_id uuid, p_quantites boolean)
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  return (select array_agg(a.article order by a.article)
            from (select concat_ws(' × ', coalesce(l.variante_id::text, '-'), case when p_quantites then sum(l.quantite)::text end) as article
                    from public.commande_lignes l
                   where l.boutique_id = p_boutique_id and l.commande_id = p_commande_id
                   group by l.variante_id) a);
end;
$$;
revoke execute on function private.articles_de(uuid, uuid, boolean) from public, anon, authenticated, service_role;

create or replace function private.doublon_de(p_c public.commandes, p_o public.commandes)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_ecart numeric := abs(extract(epoch from p_c.created_at - p_o.created_at));
begin
  if p_c.id = p_o.id or p_c.boutique_id <> p_o.boutique_id or p_c.echange_de is not null or p_o.echange_de is not null
     or p_c.sur_place or p_o.sur_place or v_ecart >= 86400
     or p_c.statut not in ('recue', 'a_arbitrer', 'confirmee') or p_o.statut not in ('recue', 'a_arbitrer', 'confirmee') then
    return false;
  end if;
  return coalesce(private.articles_de(p_c.boutique_id, p_c.id, v_ecart >= 3600) = private.articles_de(p_o.boutique_id, p_o.id, v_ecart >= 3600), false);
end;
$$;
revoke execute on function private.doublon_de(public.commandes, public.commandes) from public, anon, authenticated, service_role;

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

select pg_temp.retouche('public.gestion_commande(uuid, text)',
$a$'doublon', private.doublon_de(c, o)) order by$a$,
$b$'doublon', private.doublon_de(c, o),
                                          'autre_quantite', private.doublon_de(c, o) and private.articles_de(c.boutique_id, c.id, true) is distinct from private.articles_de(o.boutique_id, o.id, true)) order by$b$);
