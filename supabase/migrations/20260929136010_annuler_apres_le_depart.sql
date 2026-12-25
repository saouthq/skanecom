-- =====================================================================
-- Annuler une commande déjà partie (alpha, Nadia N108).
--
-- Yosra attend son colis depuis six semaines et écrit : « Je veux annuler
-- maintenant. » La commande est « expédiée » : pas de bouton Annuler, seulement
-- « Livrée » ou « Refusée à la livraison ». Nadia ment, et dit « Refusée ». La
-- commande compte dans ses refus, alors que Yosra n'a rien refusé : elle n'a
-- jamais rien vu.
--
-- public.gestion_annuler_partie annule une commande expédiée, avec :
--   * un vrai motif, que le client lit : jamais arrivée, perdue ou abîmée en
--     route, à la demande du client, autre ;
--   * ce que devient le colis : revenu (le stock remonte), il revient (le stock
--     attend « Colis revenu »), perdu (le stock ne remonte pas).
-- Ce n'est pas un refus : ni au tableau de bord, ni sur la fiche du client. Le
-- reste suit les règles de toute annulation : l'argent déjà reçu est « à rendre »,
-- la facture attend son avoir, l'avoir dépensé est rendu, un échange se défait et
-- le client garde sa pièce, la commande sort de la tournée et n'entre dans aucun
-- versement.
--
-- Par erreur, elle se défait dans les 24 heures, comme un refus.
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

-- ---------------------------------------------------------------------
-- 1. Le geste
-- ---------------------------------------------------------------------

create function public.gestion_annuler_partie(p_boutique_id uuid, p_numero text, p_statut_attendu text, p_cause text, p_colis text, p_motif text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_motif text := nullif(btrim(coalesce(p_motif, '')), '');
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur}', p_statut_attendu);
  if v_c.statut <> 'expediee' or v_c.sur_place then
    raise exception 'Cette commande n''est pas en route (elle est « % »)', v_c.statut using errcode = 'check_violation', hint = 'change';
  end if;
  if p_cause is null or p_cause not in ('jamais_arrivee', 'perdue', 'client', 'autre') or (v_c.mode_livraison = 'retrait' and p_cause not in ('client', 'autre')) then
    raise exception 'Dites pourquoi elle s''annule' using errcode = 'check_violation', hint = 'motif';
  end if;
  if p_cause = 'autre' and (v_motif is null or char_length(v_motif) not between 3 and 500) then
    raise exception 'Écrivez le motif : le client le lit' using errcode = 'check_violation', hint = 'motif';
  end if;
  -- Prête au magasin, elle n'en est jamais sortie : rien à demander.
  if v_c.mode_livraison = 'retrait' then p_colis := 'revenu'; end if;
  if p_colis is null or p_colis not in ('revenu', 'revient', 'perdu') then
    raise exception 'Dites ce que devient le colis : revenu, en chemin vers vous, ou perdu' using errcode = 'check_violation', hint = 'colis';
  end if;

  -- Il l'avait demandée au suivi : c'est fait, pas « classé ».
  update public.commande_demandes d set traitee_le = now(), traitee_par = auth.uid(), issue = 'acceptee'
   where d.boutique_id = p_boutique_id and d.commande_id = v_c.id and d.genre = 'a_annuler' and d.traitee_le is null;
  update public.commandes c
     set statut = 'annulee',
         motif_annulation = case p_cause when 'jamais_arrivee' then 'Le colis n''est jamais arrivé'
                                         when 'perdue' then 'Le colis s''est perdu ou abîmé en route'
                                         -- (lu par private.annulation_dite)
                                         when 'client' then 'Annulée à la demande du client, avant ' || case when v_c.mode_livraison = 'retrait' then 'le retrait' else 'la livraison' end
                                         else v_motif end,
         colis_perdu_le = case when p_colis = 'perdu' then now() end
   where c.boutique_id = p_boutique_id and c.id = v_c.id;
  if p_colis = 'revenu' then
    perform private.rendre_stock_commande(p_boutique_id, v_c.id);
  elsif p_colis = 'perdu' then
    perform private.console_trace(auth.uid(), p_boutique_id, 'commande.colis_perdu', v_c.numero, null, null);
  end if;
end;
$$;
revoke execute on function public.gestion_annuler_partie(uuid, text, text, text, text, text) from public, anon, service_role;
grant execute on function public.gestion_annuler_partie(uuid, text, text, text, text, text) to authenticated;

-- Partie, le stock ne remonte que si le colis est là : le geste le dit.
select pg_temp.retouche('private.reintegre_stock_commande()',
  $a$  if new.stock_reintegre then return new; end if;$a$,
  $b$  if new.stock_reintegre then return new; end if;
  -- Annulée en route : où est le colis, c'est public.gestion_annuler_partie qui le demande.
  if new.statut = 'annulee' and old.statut = 'expediee' and new.mode_livraison <> 'retrait' then return new; end if;$b$);

-- ---------------------------------------------------------------------
-- 2. Le colis d'une annulée revient, ou ne reviendra pas : comme un refusé
-- ---------------------------------------------------------------------

create function private.colis_dehors(p_c public.commandes)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_c.statut = 'refusee' or (p_c.statut = 'annulee' and p_c.expediee_at is not null);
end;
$$;
revoke execute on function private.colis_dehors(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_colis_revenu(uuid, text)',
  $a$'{proprietaire,admin,confirmateur,preparateur,vendeur}', 'refusee');
  if$a$,
  $b$'{proprietaire,admin,confirmateur,preparateur,vendeur}', null);
  if not private.colis_dehors(v_commande) then
    raise exception 'Aucun colis n''est attendu pour cette commande' using errcode = 'check_violation', hint = 'change';
  end if;
  if$b$);
select pg_temp.retouche('public.gestion_colis_perdu(uuid, text)',
  $a$'{proprietaire,admin}', 'refusee');
  if$a$,
  $b$'{proprietaire,admin}', null);
  if not private.colis_dehors(v_commande) then
    raise exception 'Aucun colis n''est attendu pour cette commande' using errcode = 'check_violation', hint = 'change';
  end if;
  if$b$);
select pg_temp.retouche('public.gestion_stock_tableau(uuid, uuid)',
  $a$'le', c.cloturee_at) order by c.cloturee_at)$a$, $b$'le', c.cloturee_at, 'annulee', c.statut = 'annulee') order by c.cloturee_at)$b$,
  $a$and c.statut = 'refusee' and private.a_ma_portee$a$, $b$and (c.statut = 'refusee' or (c.statut = 'annulee' and c.expediee_at is not null)) and private.a_ma_portee$b$);

-- ---------------------------------------------------------------------
-- 3. Ce que le client lit : à sa demande, ce n'est pas la boutique qui annule
-- ---------------------------------------------------------------------

select pg_temp.retouche('private.annulation_dite(public.commandes)',
  $a$    when exists (select 1 from public.confirmations a$a$,
  $b$    when p_c.motif_annulation like 'Annulée à la demande du client%' then '{"par": "demande"}'::jsonb
    when exists (select 1 from public.confirmations a$b$);

-- ---------------------------------------------------------------------
-- 4. Les chiffres : ni un refus, ni une annulation comme les autres
-- ---------------------------------------------------------------------

select pg_temp.retouche('public.gestion_tableau_de_bord(uuid, integer, uuid)',
  $a$             count(*) filter (where p.echange_de is null and p.statut = 'annulee')                    as annulees,$a$,
  $b$             count(*) filter (where p.echange_de is null and p.statut = 'annulee')                    as annulees,
             count(*) filter (where p.echange_de is null and p.statut = 'annulee' and p.expediee_at is not null) as annulees_parties,$b$,
  $a$'annulees', c.annulees, 'en_cours'$a$, $b$'annulees', c.annulees, 'annulees_parties', c.annulees_parties, 'en_cours'$b$);
select pg_temp.retouche('public.gestion_chiffres_periode(uuid, date, date, uuid)',
  $a$      'annulees',   count(*) filter (where c.echange_de is null and c.statut = 'annulee'),$a$,
  $b$      'annulees',   count(*) filter (where c.echange_de is null and c.statut = 'annulee'),
      -- … dont celles annulées alors que le colis était parti (…_annuler_apres_le_depart).
      'annulees_parties', count(*) filter (where c.echange_de is null and c.statut = 'annulee' and c.expediee_at is not null),$b$);
select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
  $a$and c.statut = 'refusee' and c.colis_perdu_le is not null and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),$a$,
  $b$and c.statut = 'refusee' and c.colis_perdu_le is not null and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),
    -- Annulées en route : le livreur a porté le colis aussi, et il peut s'être perdu.
    'annulees_parties', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'annulee' and c.expediee_at is not null and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),
    'annulees_perdues', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'annulee' and c.expediee_at is not null and c.colis_perdu_le is not null and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),$b$);

-- ---------------------------------------------------------------------
-- 5. Annulée par erreur : elle se défait comme un refus, dans les 24 heures
-- ---------------------------------------------------------------------

select pg_temp.retouche('private.geste_a_defaire(uuid, public.commandes)',
  $a$('expediee', 'livree'), ('expediee', 'refusee'))) then$a$, $b$('expediee', 'livree'), ('expediee', 'refusee'), ('expediee', 'annulee'))) then$b$,
  $a$  if p_commande.echange_de is not null and e.statut_apres = 'refusee' and not exists ($a$, $b$  if p_commande.echange_de is not null and e.statut_apres in ('refusee', 'annulee') and not exists ($b$,
  $a$'L''échange s''est défait avec ce refus : $a$, $b$'L''échange s''est défait avec ce geste : $b$,
  -- Perdu, dit du même geste que l'annulation : il se défait avec elle.
  $a$p_commande.colis_perdu_le is not null and p_commande.colis_perdu_le >= e.created_at then$a$,
  $b$p_commande.colis_perdu_le is not null and (p_commande.colis_perdu_le > e.created_at or (p_commande.colis_perdu_le = e.created_at and e.statut_apres <> 'annulee')) then$b$,
  $a$elsif e.statut_apres = 'refusee' and private.regle_par_avoir$a$, $b$elsif e.statut_apres in ('refusee', 'annulee') and private.regle_par_avoir$b$,
  $a$elsif e.statut_apres = 'refusee' and exists ($a$, $b$elsif e.statut_apres in ('refusee', 'annulee') and exists ($b$,
  $a$and m.motif = 'retour_refus' and m.created_at >= e.created_at$a$, $b$and m.motif in ('retour_refus', 'annulation') and m.created_at >= e.created_at$b$,
  $a$'Des pièces revenues avec ce refus sont déjà revendues.'$a$, $b$'Des pièces revenues avec ce geste sont déjà revendues.'$b$);

select pg_temp.retouche('public.gestion_defaire_geste(uuid, text, text)',
  $a$  -- Refusée par erreur : les pièces revenues ressortent du stock (au journal).
  if v_de = 'refusee' then$a$,
  $b$  -- Annulée en route, puis défaite : si on l'annule pour de bon, le client doit le savoir de nouveau.
  if v_de = 'annulee' then
    delete from public.courriels_commandes q where q.boutique_id = p_boutique_id and q.commande_id = v_c.id and q.evenement = 'annulee';
    delete from public.messages_commandes q where q.boutique_id = p_boutique_id and q.commande_id = v_c.id and q.evenement = 'annulee';
  end if;
  -- Refusée, ou annulée en route, par erreur : les pièces revenues ressortent du stock (au journal).
  if v_de in ('refusee', 'annulee') then$b$,
  $a$and mv.motif = 'retour_refus' and mv.created_at >= v_le$a$, $b$and mv.motif in ('retour_refus', 'annulation') and mv.created_at >= v_le$b$,
  $a$' — refus défait : la pièce repart avec la commande'$a$, $b$' — ' || case v_de when 'refusee' then 'refus défait' else 'annulation défaite' end || ' : la pièce repart avec la commande'$b$,
  $a$         cloturee_at  = case when v_de in ('livree', 'refusee') then null else k.cloturee_at end,$a$,
  $b$         cloturee_at  = case when v_de in ('livree', 'refusee', 'annulee') then null else k.cloturee_at end,
         motif_annulation = case when v_de = 'annulee' then null else k.motif_annulation end,
         colis_perdu_le   = case when v_de = 'annulee' then null else k.colis_perdu_le end,$b$,
  $a$stock_reintegre   = case when v_de = 'refusee' then false$a$, $b$stock_reintegre   = case when v_de in ('refusee', 'annulee') then false$b$,
  $a$when 'livree' then 'Livrée' else 'Refusée' end$a$, $b$when 'livree' then 'Livrée' when 'annulee' then 'Annulée' else 'Refusée' end$b$);
