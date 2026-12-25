-- =====================================================================
-- « Il a déjà payé » (alpha, Nadia N113, clients N074). Ridha offre un
-- cadeau à sa fille : il passe à la boutique, paie 40 dinars, « qu'on ne
-- lui demande rien ». Aucune case pour le dire. La tournée réclame les 40
-- à Ines, et les compte dans ce que le livreur doit rapporter. Une remise
-- de 40 ferait disparaître la vente des comptes.
--
-- La voie choisie : celle du client professionnel qui « règle la boutique »
-- (…_paiement_a_echeance). Une commande payée d'avance devient une
-- commande qui se règle à la boutique, avec son règlement déjà reçu, de
-- toute la somme. Parce que TOUT lit déjà ces deux choses-là : le livreur
-- n'a rien à demander ni à rapporter, le bordereau et l'étiquette disent 0,
-- la vente et sa TVA comptent à la livraison, le client lit « réglée »,
-- SkanFact reçoit le paiement, et une commande annulée met l'argent « à
-- rendre ». Un second chemin aurait demandé de reprendre toutes ces
-- lectures une à une. Pas d'acompte : le reste serait à demander par le
-- livreur, et lui ne connaît qu'une somme, la commande entière.
--
-- · gestion_deja_paye : le moyen (la carte aussi), le jour, la référence, et
--   la caisse où l'argent est entré. Par qui encaisse déjà. La commande a
--   changé depuis : ce qui manque se note pareil.
-- · Ça se défait tant que rien n'est livré, par qui l'a noté ou la
--   direction : une erreur (l'argent n'est jamais entré), ou rendu (il est
--   entré ce jour-là, ressorti ce jour-ci). La commande se paie de nouveau
--   à la remise.
-- · Annulée, refusée, ou devenue moins chère : gestion_rendre_avance rend ce
--   qu'il y a à rendre, ni plus ni moins, et dit de quelle caisse.
-- · La caisse : un argent rendu un autre jour n'efface plus celui où il est
--   entré. Un règlement par carte est dans le total du terminal.
-- · Une commande payée d'avance se corrige encore (articles, remise,
--   adresse) : l'écran dit ce qui manque ou ce qui est à rendre.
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
-- 1. Ce qui s'écrit
-- ---------------------------------------------------------------------
alter table public.commandes add column payee_avance boolean not null default false;
comment on column public.commandes.payee_avance is 'Elle se payait à la remise, et le client a payé avant : son règlement est noté, le livreur ne demande rien. Se défait avec lui.';
alter table public.commandes drop constraint commandes_reglement_moyen;
alter table public.commandes add constraint commandes_reglement_moyen check (reglement_moyen in ('especes', 'cheque', 'virement', 'traite', 'carte'));

alter table public.reglements drop constraint reglements_moyen_check;
alter table public.reglements add constraint reglements_moyen_check check (moyen in ('especes', 'cheque', 'virement', 'traite', 'carte'));
alter table public.reglements
  add column avance boolean not null default false,
  add column lieu_id uuid,
  add column rendu_par text check (rendu_par in ('especes', 'carte', 'cheque', 'virement')),
  add column rendu_lieu_id uuid,
  add column papier_millimes bigint check (papier_millimes > 0),
  add constraint reglements_lieu_fk foreign key (boutique_id, lieu_id) references public.lieux_stock (boutique_id, id) on delete set null (lieu_id),
  add constraint reglements_rendu_lieu_fk foreign key (boutique_id, rendu_lieu_id) references public.lieux_stock (boutique_id, id) on delete set null (rendu_lieu_id);
comment on column public.reglements.avance is 'Noté par « Il a déjà payé », avant la remise.';
comment on column public.reglements.lieu_id is 'La caisse où l''argent est entré ; null : celle du lieu de la commande.';
comment on column public.reglements.rendu_par is 'Rendu au client : comment. Null sur les plus vieux : on ne l''avait pas demandé.';
comment on column public.reglements.papier_millimes is 'Ce qui est écrit sur le chèque, quand une part en a été rendue autrement : c''est cette somme-là qu''on porte à la banque.';

-- Revenue au paiement à la remise, elle n'est plus payée d'avance.
select pg_temp.retouche('private.commande_reglement()',
  'new.reglement_moyen := null; new.reglement_delai := null; new.echeance_le := null;',
  'new.reglement_moyen := null; new.reglement_delai := null; new.echeance_le := null; new.payee_avance := false;');

-- Ce que la boutique doit rendre : tout ce qui est reçu d'une commande qui ne se fait pas ; ce qui dépasse, si elle vaut moins.
create function private.a_rendre(p_c public.commandes)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_c.mode_paiement <> 'echeance' then 0
              when p_c.statut in ('annulee', 'refusee') then p_c.regle_millimes
              else greatest(p_c.regle_millimes - greatest(p_c.total_millimes - p_c.deduit_millimes, 0), 0) end
$$;

-- Payée d'une façon qui empêche de la changer : en ligne, au comptoir, par le règlement d'un professionnel (il peut en
-- couvrir dix). Payée d'avance, elle se change : ce qui manque se redemande, ce qui dépasse se rend.
create function private.prix_fige(p_c public.commandes)
returns boolean language sql immutable set search_path = '' as $$
  select p_c.mode_paiement not in ('cod', 'echeance') or ((p_c.statut_paiement = 'paye' or p_c.regle_millimes > 0) and not p_c.payee_avance)
$$;
revoke execute on function private.a_rendre(public.commandes), private.prix_fige(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint, jsonb)',
  $r$if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then$r$, $r$if private.prix_fige(v_c) then$r$);
select pg_temp.retouche('public.gestion_commande_modifiable(uuid, text)',
  $r$if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then$r$, $r$if private.prix_fige(v_c) then$r$);
select pg_temp.retouche('public.gestion_modifier_livraison(uuid, text, jsonb, boolean, bigint)',
  $r$if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then$r$, $r$if private.prix_fige(v_c) then$r$);

-- La caisse d'un argent qui entre ou qui sort. Le magasin de qui note, sinon celui qu'il choisit, sinon celui
-- de la commande ; un seul magasin : aucun à nommer.
create function private.caisse_choisie(p_c public.commandes, p_lieu text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if private.choix_lieux(p_c.boutique_id) is null then return null; end if;
  return coalesce(private.mon_lieu(p_c.boutique_id), private.lieu_du_comptoir(p_c.boutique_id, p_lieu), p_c.lieu_id);
end $$;
revoke execute on function private.caisse_choisie(public.commandes, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. « Il a déjà payé »
-- ---------------------------------------------------------------------
create function public.gestion_deja_paye(p_boutique_id uuid, p_numero text, p_moyen text, p_montant_attendu bigint, p_recu_le date default null,
                                         p_reference text default null, p_lieu text default null, p_cle text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_c     public.commandes;
  v_r     public.reglements;
  v_jour  date := private.jour_tunis();
  v_le    date := coalesce(p_recu_le, private.jour_tunis());
  v_reste bigint;
  v_ref   text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}', null);
  -- Un envoi répété (double clic, réseau coupé) : le même règlement.
  if p_cle is not null then
    perform pg_advisory_xact_lock(hashtextextended('reglement:' || p_boutique_id::text || ':' || p_cle, 0));
    select * into v_r from public.reglements r where r.boutique_id = p_boutique_id and r.cle = p_cle;
    if found then
      return jsonb_build_object('id', v_r.id, 'montant_millimes', v_r.montant_millimes, 'partie', v_c.statut = 'expediee' and v_c.mode_livraison = 'domicile', 'rejoue', true);
    end if;
  end if;
  if p_moyen is null or p_moyen not in ('especes', 'carte', 'cheque', 'virement') then
    raise exception 'Dites comment il a payé : espèces, carte, chèque ou virement' using errcode = 'check_violation', hint = 'moyen';
  end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee', 'expediee') or v_c.sur_place then
    raise exception 'La commande % est déjà livrée ou close : son paiement se note autrement', v_c.numero using errcode = 'check_violation', hint = 'change';
  end if;
  if v_c.mode_paiement = 'konnect' then
    raise exception 'Cette commande se paie en ligne : passez-la d''abord en paiement à la livraison' using errcode = 'check_violation', hint = 'en_ligne';
  end if;
  if v_c.mode_paiement = 'echeance' and not v_c.payee_avance then
    raise exception 'Ce client règle la boutique plus tard : son règlement se note dans « Règlement »' using errcode = 'check_violation', hint = 'echeance';
  end if;
  v_reste := greatest(v_c.total_millimes - v_c.deduit_millimes - v_c.regle_millimes, 0);
  if v_reste = 0 then
    raise exception 'La commande % : il n''y a plus rien à payer', v_c.numero using errcode = 'check_violation', hint = 'deja';
  end if;
  -- Toute la somme, celle que l'écran montrait : un collègue a changé les articles entre-temps, on la relit.
  if p_montant_attendu is distinct from v_reste then
    raise exception 'La somme a changé : % à payer maintenant. Relisez la commande', private.montant_lisible(v_reste) using errcode = 'check_violation', hint = 'change';
  end if;
  if v_le > v_jour or v_le < v_jour - 366 then
    raise exception 'Le jour où il a payé : ni dans le futur, ni il y a plus d''un an' using errcode = 'check_violation', hint = 'date';
  end if;
  if char_length(coalesce(v_ref, '')) > 80 then
    raise exception 'Référence trop longue (80 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;

  insert into public.reglements (boutique_id, client_id, moyen, montant_millimes, recu_le, reference, numeros, cle, auteur_id, a_encaisser_le, avance, lieu_id)
  values (p_boutique_id, v_c.client_id, p_moyen, v_reste, v_le, v_ref, array[v_c.numero], p_cle, auth.uid(), case when p_moyen = 'cheque' then v_le end, true,
          case when p_moyen in ('especes', 'carte') then private.caisse_choisie(v_c, p_lieu) end)
  returning * into v_r;
  insert into public.reglement_commandes (boutique_id, reglement_id, commande_id, montant_millimes) values (p_boutique_id, v_r.id, v_c.id, v_reste);
  update public.commandes
     set mode_paiement = 'echeance', payee_avance = true, regle_millimes = regle_millimes + v_reste,
         reglement_delai = 0, reglement_moyen = case when payee_avance then reglement_moyen else p_moyen end
   where boutique_id = p_boutique_id and id = v_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
          'Règlement reçu avant la remise : ' || private.montant_lisible(v_reste) || ' ' || private.dit_paye_par(p_moyen) || coalesce(' (' || v_ref || ')', '')
          || case when v_le < v_jour then ', le ' || private.jour_dit(v_le) else '' end || '.', private.auteur());
  -- Déjà facturée chez SkanFact (à la confirmation) : son paiement y part. Sinon il partira avec la facture.
  if exists (select 1 from public.skanfact_envois e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.genre = 'facture' and e.etat <> 'annule') then
    perform private.skanfact_reglements(p_boutique_id, v_c.id);
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'reglement.deja_paye', v_c.numero, null,
    jsonb_build_object('montant', v_reste, 'moyen', p_moyen, 'reference', v_ref, 'recu_le', v_le));
  return jsonb_build_object('id', v_r.id, 'montant_millimes', v_reste, 'partie', v_c.statut = 'expediee' and v_c.mode_livraison = 'domicile', 'rejoue', false);
end $$;
revoke execute on function public.gestion_deja_paye(uuid, text, text, bigint, date, text, text, text) from public, anon;
grant execute on function public.gestion_deja_paye(uuid, text, text, bigint, date, text, text, text) to authenticated, service_role;

-- SkanFact facture à la confirmation : ce qui était déjà payé ce jour-là part avec.
select pg_temp.retouche('private.skanfact_suivre_commande()',
  $r$    perform private.skanfact_mettre(new.boutique_id, new.id, 'facture', new.numero);
  elsif new.statut = 'livree' then$r$,
  $r$    perform private.skanfact_mettre(new.boutique_id, new.id, 'facture', new.numero);
    if new.payee_avance and new.regle_millimes > 0 then perform private.skanfact_reglements(new.boutique_id, new.id); end if;
  elsif new.statut = 'livree' then$r$);

-- ---------------------------------------------------------------------
-- 3. Le défaire, ou le rendre
-- ---------------------------------------------------------------------
-- (deux paramètres de plus, avec leur défaut : l'application d'avant appelle comme avant)
drop function public.gestion_annuler_reglement(uuid, uuid, text);
create function public.gestion_annuler_reglement(p_boutique_id uuid, p_reglement_id uuid, p_motif text default 'erreur', p_par text default null, p_lieu text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_r        public.reglements;
  v_c        public.commandes;
  v_part     bigint;
  v_par      text;
  v_lieu     uuid;
  v_skanfact boolean := false;
  v_remise   boolean;
  v_a_payer  boolean := false;
  v_partie   boolean := false;
begin
  -- Un paiement d'avance se défait par qui l'a noté, tant que rien n'est livré ; tout le reste, par qui tient les comptes.
  if not (private.est_membre(p_boutique_id, '{confirmateur,preparateur,vendeur}') and exists (
       select 1 from public.reglements r join public.commandes c on c.boutique_id = r.boutique_id and c.numero = any (r.numeros)
        where r.boutique_id = p_boutique_id and r.id = p_reglement_id and r.avance and r.auteur_id = auth.uid()
          and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee') and private.a_ma_portee(c.boutique_id, c.lieu_id))) then
    perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  end if;
  if p_motif is null or p_motif not in ('erreur', 'impaye', 'rendu') then
    raise exception 'Dites pourquoi : erreur de saisie, revenu impayé, ou rendu au client' using errcode = 'check_violation', hint = 'motif';
  end if;
  if p_par is not null and p_par not in ('especes', 'carte', 'cheque', 'virement') then
    raise exception 'Dites comment vous le lui rendez : espèces, carte, chèque ou virement' using errcode = 'check_violation', hint = 'moyen';
  end if;
  -- (les commandes d'abord, dans l'ordre des numéros, comme en le notant)
  perform 1 from public.commandes c where c.boutique_id = p_boutique_id
      and c.id in (select rc.commande_id from public.reglement_commandes rc where rc.boutique_id = p_boutique_id and rc.reglement_id = p_reglement_id)
    order by c.numero for update;
  select * into v_r from public.reglements r where r.boutique_id = p_boutique_id and r.id = p_reglement_id and r.annule_le is null for update;
  if not found then
    raise exception 'Règlement introuvable, ou déjà annulé' using errcode = 'no_data_found', hint = 'reglement';
  end if;
  if p_motif = 'rendu' then
    -- Comment il l'a rendu ; rien de dit : comme il l'avait reçu (une traite se rend sur le papier).
    v_par := coalesce(p_par, case when v_r.moyen <> 'traite' then v_r.moyen end);
    if v_par = 'carte' and v_r.moyen <> 'carte' then
      raise exception 'Rien à rendre sur une carte : il n''avait pas payé par carte' using errcode = 'check_violation', hint = 'moyen';
    end if;
    if v_par in ('especes', 'carte') then
      select private.caisse_choisie(c, p_lieu) into v_lieu from public.commandes c where c.boutique_id = p_boutique_id and c.numero = v_r.numeros[1];
      v_lieu := coalesce(case when nullif(btrim(coalesce(p_lieu, '')), '') is null and private.mon_lieu(p_boutique_id) is null then v_r.lieu_id end, v_lieu);
    end if;
  end if;
  update public.reglements r set annule_le = clock_timestamp(), annule_par = auth.uid(), annule_motif = p_motif, rendu_par = v_par, rendu_lieu_id = v_lieu
   where r.boutique_id = p_boutique_id and r.id = v_r.id;
  for v_c in
    select c.* from public.commandes c join public.reglement_commandes rc on rc.boutique_id = c.boutique_id and rc.commande_id = c.id
     where rc.boutique_id = p_boutique_id and rc.reglement_id = v_r.id order by c.numero
  loop
    select rc.montant_millimes into v_part from public.reglement_commandes rc
     where rc.boutique_id = p_boutique_id and rc.reglement_id = v_r.id and rc.commande_id = v_c.id;
    -- Payée d'avance, plus rien de reçu, et jamais remise : elle se paie de nouveau à la remise (annulée, si on défait l'annulation).
    v_remise := v_c.payee_avance and v_c.regle_millimes <= v_part and v_c.statut <> 'livree';
    v_a_payer := v_remise and v_c.statut not in ('annulee', 'refusee');
    v_partie := v_a_payer and v_c.statut = 'expediee' and v_c.mode_livraison = 'domicile';
    update public.commandes set regle_millimes = greatest(regle_millimes - v_part, 0),
           mode_paiement = case when v_remise then 'cod' else mode_paiement end, statut_paiement = case when v_remise then 'en_attente' else statut_paiement end
     where boutique_id = p_boutique_id and id = v_c.id;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
            case p_motif when 'impaye' then case v_r.moyen when 'cheque' then 'Chèque revenu impayé' when 'traite' then 'Traite revenue impayée' else 'Règlement revenu impayé' end
                         when 'rendu' then 'Règlement rendu au client' else 'Règlement annulé (erreur de saisie)' end
            || ' : ' || private.montant_lisible(v_part) || case when p_par is not null and p_motif = 'rendu' then ' ' || private.dit_paye_par(v_par) else '' end
            || coalesce(' (' || v_r.reference || ')', '') || '.'
            || case when v_a_payer then ' Elle se paie de nouveau ' || case when v_c.mode_livraison = 'domicile' then 'à la livraison.' else 'au retrait.' end else '' end, private.auteur());
    -- Pas encore parti chez SkanFact : il n'y part pas. Déjà parti : son contrat ne sait pas le reprendre, l'écran le dit.
    delete from public.skanfact_envois e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.genre = 'paiement'
       and e.cle = 'reglement-' || v_r.id::text and e.fait_le is null and (e.essais = 0 or e.etat = 'refuse');
    v_skanfact := v_skanfact or exists (select 1 from public.skanfact_envois e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id
                                          and e.genre = 'paiement' and e.cle = 'reglement-' || v_r.id::text);
  end loop;
  perform private.console_trace(auth.uid(), p_boutique_id, 'reglement.annuler', array_to_string(v_r.numeros, ' '),
    jsonb_build_object('montant', v_r.montant_millimes, 'moyen', v_r.moyen, 'reference', v_r.reference),
    jsonb_strip_nulls(jsonb_build_object('motif', p_motif, 'rendu_par', v_par)));
  return jsonb_build_object('montant_millimes', v_r.montant_millimes, 'skanfact', v_skanfact, 'a_payer', v_a_payer, 'partie', v_partie);
end $$;
revoke execute on function public.gestion_annuler_reglement(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.gestion_annuler_reglement(uuid, uuid, text, text, text) to authenticated, service_role;

-- Annulée, refusée ou devenue moins chère : ce qu'il y a à rendre, d'un geste. Une part d'un règlement : il se coupe en deux,
-- la part gardée et la part rendue, chacune entrée le même jour. La caisse de chaque jour reste donc ce qu'elle était.
create function public.gestion_rendre_avance(p_boutique_id uuid, p_numero text, p_montant_attendu bigint, p_par text, p_lieu text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_c     public.commandes;
  r       public.reglements;
  v_du    bigint;
  v_reste bigint;
  v_part  bigint;
  v_carte bigint;
  v_lieu  uuid;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}', null);
  if not v_c.payee_avance then
    raise exception 'Cette commande n''a pas été payée d''avance' using errcode = 'check_violation', hint = 'change';
  end if;
  v_du := private.a_rendre(v_c);
  if v_du = 0 then
    raise exception 'Il n''y a plus rien à lui rendre sur cette commande' using errcode = 'check_violation', hint = 'deja';
  end if;
  if p_montant_attendu is distinct from v_du then
    raise exception 'La somme a changé : % à lui rendre maintenant. Relisez la commande', private.montant_lisible(v_du) using errcode = 'check_violation', hint = 'change';
  end if;
  if p_par is null or p_par not in ('especes', 'carte', 'cheque', 'virement') then
    raise exception 'Dites comment vous le lui rendez : espèces, carte, chèque ou virement' using errcode = 'check_violation', hint = 'moyen';
  end if;
  if exists (select 1 from public.reglement_commandes rc join public.reglements x on x.boutique_id = rc.boutique_id and x.id = rc.reglement_id
              where rc.boutique_id = p_boutique_id and rc.commande_id = v_c.id and x.annule_le is null and cardinality(x.numeros) > 1) then
    raise exception 'Un de ses règlements paie plusieurs commandes : annulez-le dans Encaissements' using errcode = 'check_violation', hint = 'plusieurs';
  end if;
  if p_par = 'carte' then
    select coalesce(sum(x.montant_millimes), 0) into v_carte from public.reglement_commandes rc
      join public.reglements x on x.boutique_id = rc.boutique_id and x.id = rc.reglement_id
     where rc.boutique_id = p_boutique_id and rc.commande_id = v_c.id and x.annule_le is null and x.moyen = 'carte';
    if v_du > v_carte then
      raise exception '%', case when v_carte = 0 then 'Rien à rendre sur une carte : il n''avait pas payé par carte'
                                else 'Sur sa carte, on peut rendre ' || private.montant_lisible(v_carte) || ', pas plus : rendez l''argent autrement' end using errcode = 'check_violation', hint = 'moyen';
    end if;
  end if;
  v_lieu := case when p_par in ('especes', 'carte') then private.caisse_choisie(v_c, p_lieu) end;

  v_reste := v_du;
  -- Le dernier reçu d'abord ; rendu sur la carte, ce qu'elle a payé d'abord.
  for r in select x.* from public.reglement_commandes rc join public.reglements x on x.boutique_id = rc.boutique_id and x.id = rc.reglement_id
            where rc.boutique_id = p_boutique_id and rc.commande_id = v_c.id and x.annule_le is null
            order by (p_par = 'carte' and x.moyen = 'carte') desc, x.recu_le desc, x.created_at desc for update of x
  loop
    exit when v_reste = 0;
    v_part := least(v_reste, r.montant_millimes);
    v_reste := v_reste - v_part;
    if v_part = r.montant_millimes then
      update public.reglements x set annule_le = clock_timestamp(), annule_par = auth.uid(), annule_motif = 'rendu', rendu_par = p_par, rendu_lieu_id = v_lieu
       where x.boutique_id = p_boutique_id and x.id = r.id;
      delete from public.skanfact_envois e where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.genre = 'paiement'
         and e.cle = 'reglement-' || r.id::text and e.fait_le is null and (e.essais = 0 or e.etat = 'refuse');
    else
      update public.reglements x set montant_millimes = r.montant_millimes - v_part, papier_millimes = case when r.moyen = 'cheque' then coalesce(r.papier_millimes, r.montant_millimes) end
       where x.boutique_id = p_boutique_id and x.id = r.id;
      update public.reglement_commandes rc set montant_millimes = r.montant_millimes - v_part
       where rc.boutique_id = p_boutique_id and rc.reglement_id = r.id and rc.commande_id = v_c.id;
      r.id := gen_random_uuid();
      insert into public.reglements (id, boutique_id, client_id, moyen, montant_millimes, recu_le, reference, note, numeros, auteur_id, created_at, avance, lieu_id,
                                     annule_le, annule_par, annule_motif, rendu_par, rendu_lieu_id)
      values (r.id, r.boutique_id, r.client_id, r.moyen, v_part, r.recu_le, r.reference, r.note, r.numeros, r.auteur_id, r.created_at, r.avance, r.lieu_id,
              clock_timestamp(), auth.uid(), 'rendu', p_par, v_lieu);
      insert into public.reglement_commandes (boutique_id, reglement_id, commande_id, montant_millimes) values (p_boutique_id, r.id, v_c.id, v_part);
    end if;
  end loop;
  -- Tout rendu : si l'on défait l'annulation, elle se paie de nouveau à la remise. (Sans cela, elle repartait « déjà payée ».)
  update public.commandes set regle_millimes = regle_millimes - v_du,
         mode_paiement = case when regle_millimes = v_du and statut <> 'livree' then 'cod' else mode_paiement end,
         statut_paiement = case when regle_millimes = v_du and statut <> 'livree' then 'en_attente' else statut_paiement end
   where boutique_id = p_boutique_id and id = v_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Règlement rendu au client : ' || private.montant_lisible(v_du) || ' ' || private.dit_paye_par(p_par) || '.', private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'reglement.rendre', v_c.numero, null, jsonb_build_object('montant', v_du, 'moyen', p_par));
  return jsonb_build_object('montant_millimes', v_du);
end $$;
revoke execute on function public.gestion_rendre_avance(uuid, text, bigint, text, text) from public, anon;
grant execute on function public.gestion_rendre_avance(uuid, text, bigint, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. La caisse : entré un jour, rendu un autre
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.caisse_jours(uuid, date, date, uuid, uuid)',
$r$        -- Les espèces d'un client professionnel qui règle plus tard : à la caisse du lieu de sa commande.
        select r.recu_le, c.lieu_id, 'reglement', r.montant_millimes, null, null
          from public.reglements r left join public.commandes c on c.boutique_id = r.boutique_id and c.numero = r.numeros[1]
         where r.boutique_id = p_boutique_id and r.moyen = 'especes' and r.annule_le is null and r.recu_le between p_du and p_au
           and (p_lieu is null or c.lieu_id = p_lieu) and (p_auteur is null or r.auteur_id = p_auteur)$r$,
$r$        -- Réglé avant ou après la remise (un client qui a déjà payé, un professionnel) : les espèces, et ce que dit le terminal ;
        -- à la caisse où l'argent est entré, sinon à celle du lieu de sa commande. Rendu depuis : il était bien entré ce jour-là.
        select r.recu_le, coalesce(r.lieu_id, c.lieu_id), case r.moyen when 'carte' then 'carte' else 'reglement' end, r.montant_millimes, null, null
          from public.reglements r left join public.commandes c on c.boutique_id = r.boutique_id and c.numero = r.numeros[1]
         where r.boutique_id = p_boutique_id and r.moyen in ('especes', 'carte') and (r.annule_le is null or r.rendu_par is not null) and r.recu_le between p_du and p_au
           and (p_lieu is null or coalesce(r.lieu_id, c.lieu_id) = p_lieu) and (p_auteur is null or r.auteur_id = p_auteur)
        union all
        -- Et il est ressorti le jour où on le lui a rendu, comme on le lui a rendu.
        select (r.annule_le at time zone 'Africa/Tunis')::date, coalesce(r.rendu_lieu_id, r.lieu_id, c.lieu_id), case r.rendu_par when 'carte' then 'carte_rendue' else 'rendu' end, r.montant_millimes, null, null
          from public.reglements r left join public.commandes c on c.boutique_id = r.boutique_id and c.numero = r.numeros[1]
         where r.boutique_id = p_boutique_id and r.rendu_par in ('especes', 'carte') and r.annule_le >= v_debut and r.annule_le < v_fin
           and (p_lieu is null or coalesce(r.rendu_lieu_id, r.lieu_id, c.lieu_id) = p_lieu) and (p_auteur is null or r.annule_par = p_auteur)$r$);

-- Ce qu'une carte a payé d'avance peut revenir dessus, comme une vente au comptoir.
create function private.paye_par_carte(p_c public.commandes)
returns bigint language sql stable security definer set search_path = '' as $$
  select case when p_c.paye_par = 'carte' and p_c.mode_paiement = 'cod' and p_c.statut = 'livree' then p_c.total_millimes
              when p_c.payee_avance and p_c.statut = 'livree' then coalesce((
                select sum(rc.montant_millimes) from public.reglement_commandes rc join public.reglements r on r.boutique_id = rc.boutique_id and r.id = rc.reglement_id
                 where rc.boutique_id = p_c.boutique_id and rc.commande_id = p_c.id and r.annule_le is null and r.moyen = 'carte'), 0)
              else 0 end::bigint
$$;
revoke execute on function private.paye_par_carte(public.commandes) from public, anon, authenticated, service_role;
select pg_temp.retouche('private.peut_rendre(public.commandes, uuid)',
  $r$private.regle_par_avoir(c) as avoir, c.paye_par = 'carte' and c.mode_paiement = 'cod' and c.statut = 'livree' as par_carte,$r$,
  $r$private.regle_par_avoir(c) as avoir, private.paye_par_carte(c) as par_carte,$r$,
  $r$greatest(coalesce(sum(x.argent) filter (where x.par_carte), 0) - sum(x.sur_carte), 0)$r$,
  $r$greatest(sum(x.par_carte) - sum(x.sur_carte), 0)$r$);
select pg_temp.retouche('private.reste_sur_carte(uuid, uuid)',
  $r$sum(case when c.paye_par = 'carte' and c.mode_paiement = 'cod' and c.statut = 'livree' then c.total_millimes else 0 end$r$,
  $r$sum(private.paye_par_carte(c)$r$);

-- ---------------------------------------------------------------------
-- 5. Ce que les écrans lisent
-- ---------------------------------------------------------------------
-- « Payée le 1er mars 2027, par virement (VIR 4471) » : le jour, le moyen de ce qui est reçu et sa référence, pour la facture, le
-- reçu et le client. (Des clés en plus : l'application d'avant lit les siennes.)
create or replace function private.reglement_convenu(p_c public.commandes)
returns jsonb language sql stable set search_path = '' as $$
  select case when p_c.mode_paiement = 'echeance' then jsonb_build_object(
    'moyen', p_c.reglement_moyen, 'delai', p_c.reglement_delai, 'echeance_le', p_c.echeance_le, 'regle_millimes', p_c.regle_millimes, 'reste_millimes', private.doit_encore(p_c))
    || case when p_c.payee_avance then jsonb_build_object('avance', true, 'a_rendre_millimes', private.a_rendre(p_c)) || coalesce((
         select jsonb_build_object('regle_le', max(r.recu_le), 'regle_par', case when count(distinct r.moyen) = 1 then min(r.moyen) end, 'reference', case when count(*) = 1 then min(r.reference) end)
           from public.reglement_commandes rc join public.reglements r on r.boutique_id = rc.boutique_id and r.id = rc.reglement_id
          where rc.boutique_id = p_c.boutique_id and rc.commande_id = p_c.id and r.annule_le is null having count(*) > 0), '{}'::jsonb) else '{}'::jsonb end end
$$;

-- Dans les tableurs : « Payée d'avance », pas « À échéance ».
create or replace function private.paiement_lisible(p_c public.commandes)
returns text language sql immutable set search_path = '' as $$
  select case when p_c.sur_place then 'comptoir' when p_c.mode_paiement = 'cod' and p_c.mode_livraison = 'retrait' then 'retrait'
              when p_c.payee_avance then 'avance' else p_c.mode_paiement::text end
$$;

-- La fiche : ce qu'on peut noter, défaire ou rendre, et dans quelle caisse.
select pg_temp.retouche('public.gestion_reglement_commande(uuid, text)',
  $r$'a_echeance', v_c.mode_paiement = 'echeance',$r$,
  $r$'a_echeance', v_c.mode_paiement = 'echeance', 'avance', v_c.payee_avance, 'a_rendre_millimes', private.a_rendre(v_c),
    -- Payable d'avance : pas encore remise, à payer à la remise (ou déjà payée d'avance, et devenue plus chère).
    'a_payer_millimes', case when v_c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee') and not v_c.sur_place and (v_c.mode_paiement = 'cod' or v_c.payee_avance)
                              and private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}')
                             then nullif(greatest(v_c.total_millimes - v_c.deduit_millimes - v_c.regle_millimes, 0), 0) end,
    'caisses', case when private.choix_lieux(p_boutique_id) is not null and private.mon_lieu(p_boutique_id) is null then private.choix_lieux(p_boutique_id) end, 'lieu_id', v_c.lieu_id,$r$,
  $r$'annule_le', r.annule_le, 'annule_motif', r.annule_motif) order by$r$,
  $r$'annule_le', r.annule_le, 'annule_motif', r.annule_motif, 'avance', r.avance, 'de_moi', r.auteur_id = auth.uid(), 'rendu_par', r.rendu_par,
               'lieu', (select l.nom from public.lieux_stock l where l.boutique_id = r.boutique_id and l.id = r.lieu_id and private.choix_lieux(p_boutique_id) is not null)) order by$r$);

-- Encaissements : ce qui est à rendre, une commande devenue moins chère aussi ; et le chèque, à la somme qui est écrite dessus.
select pg_temp.retouche('public.gestion_reglements_dus(uuid, uuid)',
  $r$'client', c.contact_nom, 'montant_millimes', c.regle_millimes, 'statut', c.statut) order by c.created_at)$r$,
  $r$'client', c.contact_nom, 'montant_millimes', private.a_rendre(c), 'statut', c.statut, 'avance', c.payee_avance) order by c.created_at)$r$,
  $r$c.mode_paiement = 'echeance' and c.statut in ('annulee', 'refusee')
                               and c.regle_millimes > 0 and$r$,
  $r$c.mode_paiement = 'echeance' and private.a_rendre(c) > 0 and$r$,
  $r$jsonb_build_object('id', r.id, 'moyen', r.moyen, 'montant_millimes', r.montant_millimes, 'reference', r.reference,
                                               'recu_le'$r$,
  $r$jsonb_build_object('id', r.id, 'moyen', r.moyen, 'montant_millimes', coalesce(r.papier_millimes, r.montant_millimes), 'reference', r.reference,
                                               'recu_le'$r$,
  $r$'annule_le', r.annule_le, 'annule_motif', r.annule_motif,$r$,
  $r$'annule_le', r.annule_le, 'annule_motif', r.annule_motif, 'avance', r.avance,$r$);

-- Portés sans rien à encaisser : « déjà payé » n'est pas « il règle la boutique plus tard ».
select pg_temp.retouche('private.portes_sans_encaisser(uuid, text, uuid)',
  $r$when c.mode_paiement = 'echeance' then 'echeance'$r$, $r$when c.payee_avance then 'avance' when c.mode_paiement = 'echeance' then 'echeance'$r$);

-- La liste et le prochain appel : « Déjà payée », pas « se règle à échéance ».
select pg_temp.retouche('public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)',
  $r$'a_echeance', p.mode_paiement = 'echeance',$r$, $r$'a_echeance', p.mode_paiement = 'echeance', 'payee_avance', p.payee_avance,$r$);

-- Aujourd'hui : l'argent d'une commande payée d'avance, puis annulée, refusée ou devenue moins chère, attend d'être rendu.
select pg_temp.retouche('public.gestion_suites(uuid)',
  $r$      union all
      select 'facture', c.numero,$r$,
  $r$      union all
      select 'avance_a_rendre', c.numero, coalesce(c.cloturee_at, c.created_at) from miennes c where c.payee_avance and private.a_rendre(c) > 0
      union all
      select 'facture', c.numero,$r$);
