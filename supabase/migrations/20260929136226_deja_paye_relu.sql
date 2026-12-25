-- =====================================================================
-- « Il a déjà payé », relu : les gestes refaits, et l'argent qui se perdait
--
-- Relecture de …_il_a_deja_paye (alpha, Nadia N113).
-- · Un paiement noté, puis défait : la même page renvoyée (retour arrière du
--   navigateur) répondait « c'est payé », et rien n'était noté. Elle dit
--   qu'il a été défait. Pareil pour un règlement d'Encaissements.
-- · « C'est rendu », deux fois : la seconde disait que la commande n'avait
--   jamais été payée d'avance. Elle dit que c'est fait.
-- · Livrée, son paiement défait, puis « Livrée » défaite : elle restait
--   « à régler à la boutique », et le livreur ne demandait rien. Payée de
--   rien et pas remise, elle se paie à la remise.
-- · Un chèque dont l'argent est rendu en espèces, sur la carte ou par
--   virement : le chèque, lui, est toujours dans le tiroir. Il reste à porter
--   à la banque.
-- · Payée en partie par carte, en partie autrement : « Sur sa carte » rend ce
--   qu'elle a payé ; le reste est encore à rendre, d'une autre façon.
-- · La fiche sait quand un paiement a été noté : avant ou après le départ du
--   colis, le bordereau ne dit pas la même chose au livreur.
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

-- 1. La même demande, renvoyée après coup : le règlement a été défait depuis.
select pg_temp.retouche('public.gestion_deja_paye(uuid, text, text, bigint, date, text, text, text)',
  $$    if found then
      return jsonb_build_object('id', v_r.id$$,
  $$    if found then
      if v_r.annule_le is not null then
        raise exception 'Ce paiement avait été noté, puis défait. Rechargez la page pour en noter un autre' using errcode = 'check_violation', hint = 'defait';
      end if;
      return jsonb_build_object('id', v_r.id$$);
select pg_temp.retouche('public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text, date)',
  $$    if found then
      return jsonb_build_object('id', v_r.id$$,
  $$    if found then
      if v_r.annule_le is not null then
        raise exception 'Ce règlement avait été noté, puis annulé. Rechargez la page pour en noter un autre' using errcode = 'check_violation', hint = 'defait';
      end if;
      return jsonb_build_object('id', v_r.id$$);

-- 2. Rendre : deux appuis, et une part sur la carte.
select pg_temp.retouche('public.gestion_rendre_avance(uuid, text, bigint, text, text)',
  $$  if not v_c.payee_avance then
$$,
  $$  -- Tout est rendu : elle est revenue au paiement à la remise (un double clic, un collègue plus rapide).
  if not v_c.payee_avance and exists (select 1 from public.reglement_commandes rc join public.reglements x on x.boutique_id = rc.boutique_id and x.id = rc.reglement_id
                                       where rc.boutique_id = p_boutique_id and rc.commande_id = v_c.id and x.avance and x.annule_motif = 'rendu') then
    raise exception 'Il n''y a plus rien à lui rendre sur cette commande' using errcode = 'check_violation', hint = 'deja';
  end if;
  if not v_c.payee_avance then
$$,
  $$    if v_du > v_carte then
      raise exception '%', case when v_carte = 0 then 'Rien à rendre sur une carte : il n''avait pas payé par carte'
                                else 'Sur sa carte, on peut rendre ' || private.montant_lisible(v_carte) || ', pas plus : rendez l''argent autrement' end using errcode = 'check_violation', hint = 'moyen';
    end if;$$,
  $$    if v_carte = 0 then
      raise exception 'Rien à rendre sur une carte : il n''avait pas payé par carte' using errcode = 'check_violation', hint = 'moyen';
    end if;
    -- Payée en deux fois : la carte reprend ce qu'elle a payé, le reste est encore à rendre.
    v_du := least(v_du, v_carte);$$,
  $$  return jsonb_build_object('montant_millimes', v_du);$$,
  $$  return jsonb_build_object('montant_millimes', v_du) || case when p_montant_attendu > v_du then jsonb_build_object('reste_millimes', p_montant_attendu - v_du) else '{}'::jsonb end;$$);

-- 3. Payée de rien, et pas (ou plus) remise : elle se paie à la remise.
select pg_temp.retouche('private.commande_reglement()',
  $$  if new.mode_paiement <> 'echeance' then
    return new;$$,
  $$  if tg_op = 'UPDATE' and new.mode_paiement = 'echeance' and new.payee_avance and new.regle_millimes = 0 and new.statut <> 'livree' then
    new.mode_paiement := 'cod'; new.statut_paiement := 'en_attente'; new.payee_avance := false;
    new.reglement_moyen := null; new.reglement_delai := null; new.echeance_le := null;
  end if;
  if new.mode_paiement <> 'echeance' then
    return new;$$);

-- 4. Le chèque gardé, quand l'argent a été rendu autrement.
create function private.cheque_garde(p_r public.reglements)
returns boolean language sql immutable set search_path = '' as $$
  select p_r.moyen = 'cheque' and p_r.annule_motif = 'rendu' and p_r.rendu_par is not null and p_r.rendu_par <> 'cheque';
$$;
revoke all on function private.cheque_garde(public.reglements) from public, anon, authenticated;
comment on function private.cheque_garde(public.reglements) is 'Il avait payé par chèque, on lui a rendu l''argent autrement : le chèque est toujours là, et se porte à la banque.';
select pg_temp.retouche('public.gestion_reglements_dus(uuid, uuid)',
  $$r.a_encaisser_le is not null and r.encaisse_le is null and r.annule_le is null
$$,
  $$r.a_encaisser_le is not null and r.encaisse_le is null and (r.annule_le is null or private.cheque_garde(r))
$$);
select pg_temp.retouche('public.gestion_porter_en_banque(uuid, uuid, boolean)',
  $$r.id = p_reglement_id and r.annule_le is null and$$, $$r.id = p_reglement_id and (r.annule_le is null or private.cheque_garde(r)) and$$);

-- 5. Quand il a été noté.
select pg_temp.retouche('public.gestion_reglement_commande(uuid, text)',
  $$'rendu_par', r.rendu_par,$$, $$'rendu_par', r.rendu_par, 'note_le', r.created_at,$$);
