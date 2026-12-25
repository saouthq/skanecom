-- =====================================================================
-- Dans les tableurs, chaque montant qui change un mois a sa date (alpha,
-- Mourad N098).
--
-- Export « Commandes », KHE-2027-00009 : « Déduit de ce qu'il devait
-- 398,000 », « Rendu le » vide. Son comptable ne savait pas dans quel mois
-- le mettre. La même case manquait ailleurs :
-- · une commande rendue en deux fois n'avait que la dernière date, pour la
--   somme des deux ;
-- · « Réglé », sans le jour du règlement ;
-- · les articles : ni le jour de la livraison, qui les fait compter, ni
--   celui du retour ;
-- · les versements : un complément arrivé plus tard se fondait dans le reçu
--   du premier jour ; ce qu'on a cessé d'attendre n'avait pas de date ; et
--   les autres frais ne se lisaient pas à part.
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

-- Ce qui est revenu à un client, commande par commande : sorti d'une caisse ou d'un compte (« rendu »), ou ôté de ce
-- qu'il devait (« deduit »), qui peut tomber sur une autre commande que celle du retour. Une ligne par mouvement.
create function private.mouvements_rendus(p_boutique_id uuid)
returns table (commande_id uuid, le timestamptz, quoi text, millimes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select r.commande_id, r.created_at, 'rendu', r.montant_millimes - r.deduit_millimes
    from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.montant_millimes > r.deduit_millimes
  union all
  select d.commande_id, r.created_at, 'deduit', d.millimes
    from public.commande_remboursements r cross join lateral private.deductions_de(r) d where r.boutique_id = p_boutique_id and r.deduit_millimes > 0 and d.millimes > 0;
$$;
revoke execute on function private.mouvements_rendus(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.gestion_export_jeux(uuid,text)',
  -- Les commandes.
  -- (à part : un jsonb_build_object prend cent arguments au plus)
  $a$             || jsonb_build_object('paye_par',$a$, $b$             || jsonb_build_object('deduit_le', r.deduit_le, 'rendus', r.detail, 'regle_le', dr.le)
             || jsonb_build_object('paye_par',$b$,
  $a$        left join (select x.commande_id, max(x.created_at) as le from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.montant_millimes > x.deduit_millimes group by 1) r on r.commande_id = c.id$a$,
  $b$        left join (select m.commande_id, max(m.le) filter (where m.quoi = 'rendu') as le, max(m.le) filter (where m.quoi = 'deduit') as deduit_le,
                          -- Plusieurs jours pour une même somme : chacun avec sa part.
                          case when greatest(count(distinct (m.le at time zone 'Africa/Tunis')::date) filter (where m.quoi = 'rendu'), count(distinct (m.le at time zone 'Africa/Tunis')::date) filter (where m.quoi = 'deduit')) > 1
                               then jsonb_agg(jsonb_build_object('le', m.le, 'quoi', m.quoi, 'montant', m.millimes) order by m.le) end as detail
                     from private.mouvements_rendus(p_boutique_id) m group by 1) r on r.commande_id = c.id
        left join (select rc.commande_id, max(x.recu_le) as le from public.reglement_commandes rc join public.reglements x on x.boutique_id = rc.boutique_id and x.id = rc.reglement_id
                    where rc.boutique_id = p_boutique_id and x.annule_le is null group by 1) dr on dr.commande_id = c.id$b$,
  -- Les articles.
  $a$'rendues', nullif(rt.n, 0), 'paiement'$a$, $b$'rendues', nullif(rt.n, 0), 'rendues_le', rt.le, 'livree_le', c.livree_at, 'paiement'$b$,
  $a$(select z.ligne_id, sum(z.quantite) as n from$a$, $b$(select z.ligne_id, sum(z.quantite) as n, max(z.created_at) as le from$b$,
  -- Les versements.
  $a$'frais', v.frais_millimes, 'ecart'$a$, $b$'frais', v.frais_millimes, 'autres_frais', nullif(v.autres_frais_millimes, 0), 'autres_frais_raison', v.autres_frais_raison,
               'complements', case when jsonb_array_length(v.complements) > 0 then (select jsonb_agg(jsonb_build_object('le', x.c -> 'le', 'montant', x.c -> 'montant') order by x.n) from jsonb_array_elements(v.complements) with ordinality x(c, n)) end,
               'solde_le', case when v.annule_le is null then v.solde_le end, 'ecart'$b$);

notify pgrst, 'reload schema';
