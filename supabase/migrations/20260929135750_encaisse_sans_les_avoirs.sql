-- =====================================================================
-- « Encaissés » ne compte que de l'argent (alpha, Nadia N098, Mourad N070).
-- Un foulard de 35,000 réglé 13,000 avec un avoir et 22,000 en espèces : le
-- tiroir gagne 22,000, « Aujourd'hui » en annonçait 35,000. La même somme se
-- lisait chez Mourad, et sur les tuiles de la console de la plateforme.
--
-- Un avoir n'est pas de l'argent : dépensé, il n'entre pas dans la caisse ;
-- donné, il n'en sort pas. C'est déjà la règle du tableau de bord (« Reçu »,
-- « Payé avec un avoir », « Rendu en avoir », chacun à part).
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

-- L'argent qu'une commande a vraiment fait entrer : ce qui est payé, moins ce qui est ressorti. L'avoir rendu n'est pas
-- sorti du tiroir : private.encaisse_de le retire (il ôte tout le rendu), il est remis ici.
create function private.touche_de(p_c public.commandes)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if p_c.rembourse_millimes = 0 then return private.encaisse_de(p_c); end if;
  return private.encaisse_de(p_c)
         + coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r
                      where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id and r.mode = 'avoir'), 0);
end;
$$;
revoke execute on function private.touche_de(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$sum(private.encaisse_de(c) + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end)$a$,
  $b$sum(private.touche_de(c))$b$);

-- La console comptait aussi, comme encaissé, ce qu'un professionnel doit encore.
select pg_temp.retouche('public.console_pilotage()',
  $a$sum(c.total_millimes + case when c.code_promo_id is null then 0 else private.regle_par_avoir(c) end - c.rembourse_millimes)$a$,
  $b$sum(private.touche_de(c))$b$);
