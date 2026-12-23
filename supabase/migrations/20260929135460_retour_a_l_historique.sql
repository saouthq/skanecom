-- =====================================================================
-- LE RETOUR D'UN CLIENT, DANS L'HISTORIQUE DE LA COMMANDE
-- (alpha, Mourad N065)
-- =====================================================================
-- Vécu : deux disjoncteurs défectueux rapportés, 15 TND rendus ; l'historique
-- de la commande n'en disait rien (seul le retour ANNULÉ s'y lisait, et son
-- montant avec un point : « 495.500 TND »).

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

/** Un retour, en une ligne : « 2 × Disjoncteur, pas remises en vente ; 15,000 TND rendus en espèces ». */
create function private.retour_dit(p_boutique_id uuid, p_remboursement_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select (select string_agg(rt.quantite || ' × ' || l.produit_nom || coalesce(' · ' || l.variante_libelle, '')
                              || case when rt.remis_en_stock then '' when rt.quantite > 1 then ', pas remises en vente' else ', pas remise en vente' end, ', ' order by l.created_at, l.id)
            from public.commande_retours rt join public.commande_lignes l on l.boutique_id = rt.boutique_id and l.id = rt.ligne_id
           where rt.boutique_id = r.boutique_id and rt.remboursement_id = r.id)
         || case when r.mode = 'echange' then ' ; échange'
                 when r.montant_millimes > 0 then ' ; ' || private.montant_lisible(r.montant_millimes)
                   || case r.mode when 'especes' then ' rendus en espèces' when 'virement' then ' rendus par virement' when 'deduit' then ' déduits de ce qu''il doit' else ' rendus en avoir' end
                 else ' ; rien de rendu' end
    from public.commande_remboursements r
   where r.boutique_id = p_boutique_id and r.id = p_remboursement_id;
$$;
revoke execute on function private.retour_dit(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
  $a$  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_client', v_c.numero, null,$a$,
  $b$  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, left('Retour du client : ' || private.retour_dit(p_boutique_id, v_remb) || coalesce(' ; ' || v_note, ''), 500), private.auteur());

  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_client', v_c.numero, null,$b$);

select pg_temp.retouche('public.gestion_annuler_retour(uuid, text, uuid)',
  $a$  select string_agg(rt.quantite || ' × ' || l.produit_nom || coalesce(' · ' || l.variante_libelle, ''), ', ' order by l.created_at, l.id)
    into v_quoi
    from public.commande_retours rt join public.commande_lignes l on l.boutique_id = rt.boutique_id and l.id = rt.ligne_id
   where rt.boutique_id = p_boutique_id and rt.remboursement_id = r.id;
  v_quoi := v_quoi || case
    when r.mode = 'echange' then ' ; échange'
    when r.montant_millimes > 0 then ' ; ' || to_char(r.montant_millimes / 1000.0, 'FM999999990.000') || ' TND rendus '
         || case r.mode when 'especes' then 'en espèces' when 'virement' then 'par virement' when 'deduit' then 'sur ce qu''il doit' else 'en avoir' end
    else '' end;$a$,
  $b$  v_quoi := private.retour_dit(p_boutique_id, r.id);$b$);
