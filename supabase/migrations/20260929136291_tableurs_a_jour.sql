-- =====================================================================
-- Les tableurs disent les gestes nouveaux
-- =====================================================================
-- « Payé avant la remise », rendu autrement qu'il n'avait payé, chèque dont
-- une part est revenue, jour où un colis a été refusé : l'écran les dit
-- depuis ce tour, le fichier du comptable les taisait. Des clés en plus,
-- jamais une de moins ; l'écran ne montre une colonne que si elle se remplit.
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

select pg_temp.retouche('private.gestion_export_jeux(uuid,text)',
-- (jsonb_build_object s'arrête à cinquante clés : la nouvelle va dans le second)
$a$             || jsonb_build_object('deduit_le', r.deduit_le, $a$,
$b$             || jsonb_build_object('close_le', case when c.statut in ('refusee', 'annulee') then c.cloturee_at end, 'deduit_le', r.deduit_le, $b$,
$a$'annule_le', r.annule_le, 'annule_motif', r.annule_motif)
             order by r.recu_le, r.created_at, c.numero)$a$,
$b$'annule_le', r.annule_le, 'annule_motif', r.annule_motif,
               'avance', case when r.avance then true end, 'papier', nullif(r.papier_millimes, r.montant_millimes),
               'rendu_par', r.rendu_par, 'annule_par', (select a.email from auth.users a where a.id = r.annule_par))
             || case when v_lieux then jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = r.boutique_id and x.id = r.lieu_id)) else '{}'::jsonb end
             order by r.recu_le, r.created_at, c.numero)$b$);
