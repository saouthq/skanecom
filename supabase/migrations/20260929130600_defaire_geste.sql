-- =====================================================================
-- SkanEcom · défaire le dernier geste d'une commande (Skander, 04/12)
-- =====================================================================
-- « Expédiée », « Livrée », « Refusée » cliqué sur la mauvaise commande
-- (en lot surtout) restait tel quel : le stock, le tableau de bord, la
-- facture SkanFact et le point du livreur suivaient l'erreur.
-- La règle de Skander : le DERNIER geste se défait dans les 24 heures,
-- tant que rien n'a été engagé après — pas de versement du livreur qui
-- couvre la commande, pas de retour client, rien de ce geste déjà parti
-- chez SkanFact, pas de colis déclaré perdu, pas de bon de fidélité gagné
-- par la livraison et déjà utilisé, pas de pièce revenue déjà revendue.
-- La propriétaire, un administrateur, ou la personne qui a fait le geste.
--   · confirmée → reçue : une facture SkanFact pas encore partie s'annule ;
--   · expédiée → confirmée ;
--   · livrée → expédiée : le paiement à la livraison redevient à encaisser,
--     un bon de fidélité né de cette livraison (inutilisé) est retiré ;
--   · refusée → expédiée : les pièces revenues en stock ressortent, le refus
--     ne compte plus au client, la facture que le refus avait annulée revient.
-- Les messages au client ne repartent pas (chaque étape n'est envoyée
-- qu'une fois). Une commande annulée ne se rouvre pas (décidé).
-- =====================================================================

-- Ce que l'on pourrait défaire sur une commande, et sinon pourquoi.
create function private.geste_a_defaire(p_boutique_id uuid, p_commande public.commandes)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e        public.commande_evenements;
  v_raison text;
begin
  select * into e from public.commande_evenements ev
   where ev.boutique_id = p_boutique_id and ev.commande_id = p_commande.id
   -- À la même heure (deux gestes d'une même transaction), celui qui a mené au statut actuel.
   order by ev.created_at desc, (ev.statut_apres = p_commande.statut) desc, ev.id desc limit 1;
  if e.id is null or e.statut_avant is null or e.statut_apres is distinct from p_commande.statut
     or not ((e.statut_avant::text, e.statut_apres::text) in
             (('recue', 'confirmee'), ('a_arbitrer', 'confirmee'), ('confirmee', 'expediee'), ('expediee', 'livree'), ('expediee', 'refusee'))) then
    return jsonb_build_object('possible', false);
  end if;

  if e.created_at < now() - interval '24 hours' then
    v_raison := 'Plus de 24 heures sont passées depuis ce geste.';
  elsif exists (select 1 from public.versement_commandes vc
                  join public.versements v on v.boutique_id = vc.boutique_id and v.id = vc.versement_id
                 where vc.boutique_id = p_boutique_id and vc.commande_id = p_commande.id and v.annule_le is null) then
    v_raison := 'Elle est rapprochée d''un versement du livreur : annulez d''abord ce versement.';
  elsif exists (select 1 from public.commande_retours r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id)
     or exists (select 1 from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id) then
    v_raison := 'Un retour du client est enregistré sur cette commande.';
  elsif exists (select 1 from public.skanfact_envois s
                 where s.boutique_id = p_boutique_id and s.commande_id = p_commande.id and s.etat = 'fait' and s.cree_le >= e.created_at) then
    v_raison := 'SkanFact a déjà reçu ce que ce geste a envoyé (facture, paiement ou avoir).';
  elsif p_commande.colis_perdu_le is not null and p_commande.colis_perdu_le >= e.created_at then
    v_raison := 'Le colis a été déclaré perdu depuis.';
  elsif e.statut_apres = 'livree' and exists (
          select 1 from public.fidelite_bons b
            join public.commandes k on k.boutique_id = b.boutique_id and k.code_promo_id = b.code_promo_id
           where b.boutique_id = p_boutique_id and b.client_id = p_commande.client_id and b.cree_le >= e.created_at) then
    v_raison := 'Le bon de fidélité gagné par cette livraison a déjà servi.';
  elsif e.statut_apres = 'refusee' and exists (
          select 1 from (select m.variante_id, sum(m.delta) as q from public.stock_mouvements m
                          where m.boutique_id = p_boutique_id and m.commande_id = p_commande.id
                            and m.motif = 'retour_refus' and m.created_at >= e.created_at group by m.variante_id) r
            join public.variantes v on v.boutique_id = p_boutique_id and v.id = r.variante_id
           where v.stock < r.q) then
    v_raison := 'Des pièces revenues avec ce refus sont déjà revendues.';
  end if;

  return jsonb_build_object('possible', v_raison is null, 'raison', v_raison,
    'de', e.statut_apres, 'vers', e.statut_avant, 'le', e.created_at,
    'jusqu_a', e.created_at + interval '24 hours', 'auteur', e.auteur_id);
end;
$$;
revoke execute on function private.geste_a_defaire(uuid, public.commandes) from public, anon, authenticated;

-- Pour la fiche : le geste qu'on peut défaire, ou pourquoi on ne peut plus.
create function public.gestion_geste_defaisable(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
  a   jsonb;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur}') then
    return jsonb_build_object('possible', false);
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero;
  if not found then return jsonb_build_object('possible', false); end if;
  a := private.geste_a_defaire(p_boutique_id, v_c);
  -- Un rôle qui n'est ni la direction ni l'auteur du geste ne voit pas le bouton.
  if (a ->> 'possible')::boolean and not private.est_membre(p_boutique_id, '{proprietaire,admin}')
     and (a ->> 'auteur')::uuid is distinct from auth.uid() then
    return a || jsonb_build_object('possible', false, 'raison', 'La propriétaire, un administrateur ou la personne qui a fait le geste peut le défaire.');
  end if;
  return a - 'auteur';
end;
$$;

-- Défaire.
create function public.gestion_defaire_geste(p_boutique_id uuid, p_numero text, p_statut_attendu text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c        public.commandes;
  a          jsonb;
  v_de       text;
  v_vers     text;
  v_le       timestamptz;
  m          record;
  v_stock    integer;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  b          record;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur}', p_statut_attendu);
  a := private.geste_a_defaire(p_boutique_id, v_c);
  if a ->> 'de' is null then
    raise exception 'Rien à défaire sur cette commande' using errcode = 'check_violation', hint = 'defaire';
  end if;
  if not (a ->> 'possible')::boolean then
    raise exception 'On ne peut plus défaire ce geste : %', a ->> 'raison' using errcode = 'check_violation', hint = 'defaire';
  end if;
  if not private.est_membre(p_boutique_id, '{proprietaire,admin}') and (a ->> 'auteur')::uuid is distinct from auth.uid() then
    raise exception 'La propriétaire, un administrateur ou la personne qui a fait le geste peut le défaire'
      using errcode = '42501', hint = 'role';
  end if;
  v_de := a ->> 'de';
  v_vers := a ->> 'vers';
  v_le := (a ->> 'le')::timestamptz;

  -- Refusée par erreur : les pièces revenues ressortent du stock (au journal).
  if v_de = 'refusee' then
    for m in select mv.variante_id, sum(mv.delta)::integer as q from public.stock_mouvements mv
              where mv.boutique_id = p_boutique_id and mv.commande_id = v_c.id and mv.motif = 'retour_refus' and mv.created_at >= v_le
              group by mv.variante_id loop
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock - m.q where boutique_id = p_boutique_id and id = m.variante_id returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, m.variante_id, -m.q, v_stock, 'vente', v_c.id,
              'Commande ' || v_c.numero || ' — refus défait : la pièce repart avec la commande', private.auteur());
    end loop;
    if v_c.client_id is not null and v_c.refus_origine in ('client', 'injoignable') then
      update public.clients set nb_refus = greatest(nb_refus - 1, 0) where boutique_id = p_boutique_id and id = v_c.client_id;
    end if;
    -- La facture que le refus avait annulée (jamais partie) revient dans la file.
    update public.skanfact_envois s set etat = 'a_envoyer', erreur = null
     where s.boutique_id = p_boutique_id and s.commande_id = v_c.id and s.genre = 'facture' and s.etat = 'annule' and s.fait_le is null
       and not exists (select 1 from public.skanfact_envois t where t.boutique_id = p_boutique_id and t.commande_id = v_c.id
                         and t.genre = 'facture' and t.etat <> 'annule');
  end if;

  -- Ce que ce geste avait mis dans la file SkanFact, pas encore parti : annulé.
  update public.skanfact_envois s set etat = 'annule', erreur = null
   where s.boutique_id = p_boutique_id and s.commande_id = v_c.id and s.cree_le >= v_le and s.etat in ('a_envoyer', 'refuse');

  -- Livrée par erreur : le bon de fidélité qu'elle a fait gagner (jamais utilisé) est retiré.
  if v_de = 'livree' and v_c.client_id is not null then
    for b in select fb.palier, fb.code_promo_id from public.fidelite_bons fb
              where fb.boutique_id = p_boutique_id and fb.client_id = v_c.client_id and fb.cree_le >= v_le loop
      delete from public.fidelite_bons where boutique_id = p_boutique_id and client_id = v_c.client_id and palier = b.palier;
      delete from public.codes_promo where boutique_id = p_boutique_id and id = b.code_promo_id;
    end loop;
  end if;

  update public.commandes k
     set statut = v_vers::public.statut_commande,
         statut_paiement = case when v_de = 'livree' and k.mode_paiement = 'cod' then 'en_attente'::public.statut_paiement else k.statut_paiement end,
         confirmee_at = case when v_de = 'confirmee' then null else k.confirmee_at end,
         expediee_at  = case when v_de = 'expediee' then null else k.expediee_at end,
         livree_at    = case when v_de = 'livree' then null else k.livree_at end,
         cloturee_at  = case when v_de in ('livree', 'refusee') then null else k.cloturee_at end,
         refus_origine     = case when v_de = 'refusee' then null else k.refus_origine end,
         refus_commentaire = case when v_de = 'refusee' then null else k.refus_commentaire end,
         stock_reintegre   = case when v_de = 'refusee' then false else k.stock_reintegre end
   where k.boutique_id = p_boutique_id and k.id = v_c.id;

  -- L'historique dit que c'était un geste défait.
  update public.commande_evenements ev set commentaire = 'Geste défait : « ' ||
           case v_de when 'confirmee' then 'Confirmée' when 'expediee' then 'Expédiée' when 'livree' then 'Livrée' else 'Refusée' end || ' » par erreur'
   where ev.id = (select x.id from public.commande_evenements x where x.boutique_id = p_boutique_id and x.commande_id = v_c.id
                   order by x.created_at desc, (x.statut_avant::text = v_de and x.statut_apres::text = v_vers) desc, x.id desc limit 1);
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.geste_defait', v_c.numero,
    jsonb_build_object('statut', v_de), jsonb_build_object('statut', v_vers));
  return v_vers;
end;
$$;

revoke execute on function public.gestion_geste_defaisable(uuid, text) from public, anon;
revoke execute on function public.gestion_defaire_geste(uuid, text, text) from public, anon;
grant  execute on function public.gestion_geste_defaisable(uuid, text) to authenticated;
grant  execute on function public.gestion_defaire_geste(uuid, text, text) to authenticated;
