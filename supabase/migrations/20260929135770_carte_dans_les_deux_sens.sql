-- =====================================================================
-- LA CARTE, DANS LES DEUX SENS : l'écart d'un échange se paie comme une vente
-- au comptoir, et une vente payée par carte se rend sur la carte (alpha,
-- Mourad N086).
--
-- Mourad échange un disjoncteur sur place, 20,800 d'écart. Le client tend sa
-- carte. L'écran ne demande rien, la commande note « en espèces », et le soir
-- il manque 20,800 dans le tiroir. Il pouvait corriger après coup ; encore
-- fallait-il le savoir.
--
-- Dans l'autre sens, son terminal sait rendre sur la carte, mais l'écran ne
-- proposait qu'espèces, virement ou avoir. Il choisissait « virement » pour ne
-- pas fausser le tiroir.
--
-- « carte » devient une façon de rendre, proposée d'abord quand la vente (ou
-- celle d'où vient l'échange) a été payée par carte, et jamais pour plus que
-- ce qui l'a été : le terminal le refuserait. Elle ne sort pas du tiroir ; la
-- caisse du soir la dit à part, puisqu'elle baisse le total du terminal.
-- =====================================================================

alter table public.commande_remboursements
  drop constraint commande_remboursements_mode_check,
  add constraint commande_remboursements_mode_check check (mode in ('especes', 'carte', 'virement', 'avoir', 'echange', 'aucun', 'deduit')),
  drop constraint remboursement_coherent,
  add constraint remboursement_coherent check ((mode in ('especes', 'carte', 'virement', 'avoir', 'deduit')) = (montant_millimes > 0)),
  drop constraint commande_remboursements_deduit,
  add constraint commande_remboursements_deduit check (deduit_millimes >= 0 and deduit_millimes <= montant_millimes
    and (mode = 'deduit') = (montant_millimes > 0 and deduit_millimes = montant_millimes)
    and (deduit_millimes = 0 or mode in ('deduit', 'especes', 'carte', 'virement', 'avoir')));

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

-- ---------------------------------------------------------------------
-- 1. Ce qu'on peut rendre sur la carte : ce qui y a été payé, sur la vente et ses échanges, moins ce qui y est déjà revenu
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.peut_rendre(public.commandes, uuid)',
$a$  v_a_dire    boolean := p_c.mode_paiement = 'echeance' or private.regle_par_avoir(p_c) > 0;$a$,
$b$  v_a_dire    boolean := p_c.mode_paiement = 'echeance' or private.regle_par_avoir(p_c) > 0 or coalesce(p_c.paye_par = 'carte', false);
  v_carte     bigint;$b$,
$a$    v_a_dire := v_a_dire or k.mode_paiement = 'echeance' or private.regle_par_avoir(k) > 0;$a$,
$b$    v_a_dire := v_a_dire or k.mode_paiement = 'echeance' or private.regle_par_avoir(k) > 0 or coalesce(k.paye_par = 'carte', false);$b$,
$a$           private.regle_par_avoir(c) as avoir,$a$,
$b$           private.regle_par_avoir(c) as avoir, c.paye_par = 'carte' and c.mode_paiement = 'cod' and c.statut = 'livree' as par_carte,$b$,
$a$ and r.mode = 'avoir'), 0) as en_avoir
$a$,
$b$ and r.mode = 'avoir'), 0) as en_avoir,
           coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = c.boutique_id and r.commande_id = c.id and r.mode = 'carte'), 0) as sur_carte
$b$,
$a$greatest(sum(x.argent - (x.sorti - x.en_avoir)), 0) into v_recu, v_argent from x;$a$,
$b$greatest(sum(x.argent - (x.sorti - x.en_avoir)), 0),
         greatest(coalesce(sum(x.argent) filter (where x.par_carte), 0) - sum(x.sur_carte), 0) into v_recu, v_argent, v_carte from x;$b$,
$a$  return jsonb_build_object('du_millimes', v_du,$a$,
$b$  -- Le terminal ne rend pas plus que ce qui a été payé par carte.
  v_carte := least(v_carte, v_argent, v_recu);
  return case when v_carte > 0 then jsonb_build_object('carte_millimes', v_carte) else '{}'::jsonb end || jsonb_build_object('du_millimes', v_du,$b$);

select pg_temp.retouche('private.controle_rendu(public.commandes, text, bigint)',
$a$p_mode not in ('deduit', 'especes', 'virement', 'avoir')$a$, $b$p_mode not in ('deduit', 'especes', 'carte', 'virement', 'avoir')$b$,
$a$  -- (pas de code sous 1 dinar, private.avoir_creer$a$,
$b$  if p_mode = 'carte' and v_reste > coalesce((d ->> 'carte_millimes')::bigint, 0) then
    raise exception '%', case when coalesce((d ->> 'carte_millimes')::bigint, 0) = 0 then 'Rien de cette vente n''a été payé par carte : rendez l''argent autrement'
                              else 'Il n''a payé que ' || private.montant_lisible((d ->> 'carte_millimes')::bigint) || ' par carte : rendez l''argent autrement' end
      using errcode = 'check_violation', hint = 'mode';
  end if;
  -- (pas de code sous 1 dinar, private.avoir_creer$b$);

select pg_temp.retouche('private.dit_rendu(text, bigint, bigint)',
$a$when 'virement' then ' rendus par virement'$a$, $b$when 'virement' then ' rendus par virement' when 'carte' then ' rendus sur sa carte'$b$);

-- ---------------------------------------------------------------------
-- 2. Les gestes qui rendent de l'argent
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
$a$v_mode not in ('especes', 'virement', 'avoir', 'echange', 'aucun', 'deduit')$a$, $b$v_mode not in ('especes', 'carte', 'virement', 'avoir', 'echange', 'aucun', 'deduit')$b$,
$a$v_mode in ('especes', 'virement', 'avoir', 'deduit') and v_rendu = 0$a$, $b$v_mode in ('especes', 'carte', 'virement', 'avoir', 'deduit') and v_rendu = 0$b$);
select pg_temp.retouche('private.sav_rembourser(public.sav_demandes, jsonb, text)',
$a$v_mode not in ('especes', 'virement', 'avoir', 'deduit')$a$, $b$v_mode not in ('especes', 'carte', 'virement', 'avoir', 'deduit')$b$);
select pg_temp.retouche('public.gestion_annuler_echange(uuid, text, text, bigint, text, text)',
$a$p_mode not in ('especes', 'virement', 'avoir', 'aucun', 'deduit')$a$, $b$p_mode not in ('especes', 'carte', 'virement', 'avoir', 'aucun', 'deduit')$b$);

-- ---------------------------------------------------------------------
-- 3. L'échange : l'écart rendu sur la carte, ou payé avec elle
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
$a$v_rendre_mode not in ('especes', 'virement', 'avoir', 'aucun', 'deduit')$a$, $b$v_rendre_mode not in ('especes', 'carte', 'virement', 'avoir', 'aucun', 'deduit')$b$,
$a$  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
$a$,
$b$  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  -- L'écart payé sur place : en espèces (null), par carte, chèque ou virement, comme une vente au comptoir (…_carte_dans_les_deux_sens).
  v_paye_par text := case when v_mode = 'place' then nullif(btrim(v_argent ->> 'paye_par'), '') end;
  v_paye_ref text := case when v_paye_par <> 'especes' then nullif(btrim(v_argent ->> 'paye_reference'), '') end;
$b$,
$a$  if char_length(coalesce(v_note, '')) > 300 then
$a$,
$b$  if v_paye_par not in ('especes', 'carte', 'cheque', 'virement') or char_length(v_paye_ref) > 80 then
    raise exception 'Dites comment il paie : espèces, carte, chèque ou virement' using errcode = 'check_violation', hint = 'paye_par';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
$b$,
$a$    update public.commandes set statut = 'livree', statut_paiement = 'paye' where boutique_id = p_boutique_id and id = v_e.id returning * into v_e;$a$,
$b$    -- (un client professionnel règle plus tard, à ses conditions : rien n'est payé ici)
    update public.commandes set statut = 'livree', statut_paiement = 'paye',
           paye_par = case when mode_paiement = 'cod' and total_millimes > 0 then v_paye_par end,
           paye_reference = case when mode_paiement = 'cod' and total_millimes > 0 then v_paye_ref end
     where boutique_id = p_boutique_id and id = v_e.id returning * into v_e;$b$);

-- ---------------------------------------------------------------------
-- 4. La caisse du soir : ce qui est revenu sur des cartes baisse le total du terminal, pas le tiroir
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.caisse_du_jour(uuid, uuid, date)',
$a$as rendu
  )$a$,
$b$as rendu,
           coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r
                       join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
                      where r.boutique_id = p_boutique_id and r.mode = 'carte' and (p_lieu is null or c.lieu_id = p_lieu)
                        and (r.created_at at time zone 'Africa/Tunis')::date = p_jour), 0)::bigint as carte_rendue
  )$b$,
$a$x.especes + x.reglements - x.rendu) from x;$a$, $b$x.especes + x.reglements - x.rendu)
         || case when x.carte_rendue > 0 then jsonb_build_object('carte_rendue', x.carte_rendue) else '{}'::jsonb end from x;$b$);
