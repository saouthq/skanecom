-- =====================================================================
-- Des factures à la TVA du mois, la ligne qui manquait (relecture de
-- …800). Un client facturé échange contre une pièce moins chère qui part
-- chez lui : la boutique lui rend 30,000 tout de suite, mais son avoir ne
-- se fait qu'à la remise de la nouvelle pièce. En attendant, l'écran
-- rangeait ces 30,000 dans « Vendu sans facture », et comptait une
-- commande de trop : le comptable cherchait une facture qui existe.
--
-- Ils ont leur ligne : « Rendu pour un échange en cours ». Les avoirs à
-- faire de la boutique, eux, se cherchaient de nouveau pour chaque retour
-- du mois : une fois suffit.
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

select pg_temp.retouche('private.rapprochement_tva(uuid, date)',
$q$    ), doc as ($q$,
$q$    ), a_faire as materialized (
      select m.remboursement_id from private.avoirs_a_faire(p_boutique_id) m where m.remboursement_id is not null
    ), doc as ($q$,

$q$exists (select 1 from public.commande_remboursements r join private.avoirs_a_faire(p_boutique_id) m on m.remboursement_id = r.id
                                                     where r.boutique_id = p_boutique_id and r.commande_id = e.commande_id and r.created_at = e.le) then 'avoirs_a_faire'$q$,
$q$exists (select 1 from public.commande_remboursements r join a_faire m on m.remboursement_id = r.id
                                                     where r.boutique_id = p_boutique_id and r.commande_id = e.commande_id and r.created_at = e.le) then 'avoirs_a_faire'
                          -- Une facture porte cet argent, et son avoir ne se fait pas encore : la nouvelle pièce n'est pas remise.
                          when e.retour and exists (select 1 from public.commande_remboursements r cross join lateral private.factures_du_remboursement(p_boutique_id, r.id) p
                                                     where r.boutique_id = p_boutique_id and r.commande_id = e.commande_id and r.created_at = e.le
                                                       and not exists (select 1 from public.factures a where a.boutique_id = p_boutique_id and a.remboursement_id = r.id and a.origine_id = p.facture_id)) then 'echanges_en_cours'$q$,

$q$skanfact,avoirs_a_faire,autres$q$,
$q$skanfact,avoirs_a_faire,echanges_en_cours,autres$q$,

-- (la commande se nomme : on y suit l'échange)
$q$or e.genre = 'autres')$q$,
$q$or e.genre in ('autres', 'echanges_en_cours'))$q$);
