-- =====================================================================
-- SkanEcom · annuler un retour client enregistré par erreur (Skander, 04/12)
-- =====================================================================
-- Un retour saisi sur la mauvaise commande, ou en double, restait tel quel :
-- le stock gardait les pièces « revenues », le livré restait amputé de
-- l'argent « rendu », l'avoir attendait de partir chez SkanFact.
-- La même règle que pour les gestes de la commande (…_defaire_geste) : le
-- DERNIER retour s'annule dans les 24 heures, tant que rien ne s'est engagé
-- après — son avoir pas encore parti chez SkanFact, ses pièces remises en
-- vente toujours en stock (pas revendues, ni servies à une précommande, ni
-- déplacées de leur lieu). La propriétaire, un administrateur, ou la
-- personne qui l'a enregistré.
--   · les pièces remises en vente ressortent du stock (au journal, du lieu
--     où elles étaient revenues) ;
--   · l'argent rendu revient dans le livré de la commande ;
--   · l'avoir pas encore parti s'efface avec le retour ;
--   · l'historique de la commande et le journal de la console le gardent.
-- Un retour est l'ensemble enregistré d'un coup : ses pièces et ce qui a été
-- rendu (commande_remboursements, auquel ses pièces se rattachent).
-- =====================================================================

-- Le dernier retour d'une commande, et s'il s'annule encore (sinon pourquoi).
create function private.retour_a_annuler(p_boutique_id uuid, p_commande public.commandes)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r        public.commande_remboursements;
  v_pieces integer;
  v_remises integer;
  v_raison text;
begin
  select * into r from public.commande_remboursements x
   where x.boutique_id = p_boutique_id and x.commande_id = p_commande.id
   order by x.created_at desc, x.id desc limit 1;
  if r.id is null then
    return jsonb_build_object('possible', false);
  end if;
  select coalesce(sum(rt.quantite), 0)::int, coalesce(sum(rt.quantite) filter (where rt.remis_en_stock), 0)::int
    into v_pieces, v_remises
    from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.remboursement_id = r.id;
  -- (un retour d'avant le rattachement des pièces : on ne sait pas les retrouver)
  if v_pieces = 0 then
    return jsonb_build_object('possible', false);
  end if;

  if r.created_at < now() - interval '24 hours' then
    v_raison := 'Plus de 24 heures sont passées depuis ce retour.';
  elsif p_commande.statut <> 'livree' then
    v_raison := 'La commande n''est plus livrée.';
  elsif exists (select 1 from public.skanfact_envois s
                 where s.boutique_id = p_boutique_id and s.remboursement_id = r.id and s.etat = 'fait') then
    v_raison := 'Son avoir est déjà parti chez SkanFact.';
  elsif exists (
    -- Les pièces remises en vente : toujours là, au lieu où elles étaient revenues.
    with revenues as (
      select m.variante_id, ml.lieu_id, sum(coalesce(ml.delta, m.delta))::int as q
        from public.stock_mouvements m
        left join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
       where m.boutique_id = p_boutique_id and m.commande_id = p_commande.id and m.motif = 'retour_client'
         and m.delta > 0 and m.created_at >= r.created_at
       group by m.variante_id, ml.lieu_id
    )
    select 1 from revenues v
      join public.variantes va on va.boutique_id = p_boutique_id and va.id = v.variante_id
     where va.stock < (select sum(w.q) from revenues w where w.variante_id = v.variante_id)
        or (v.lieu_id is not null and coalesce((select s.quantite from public.stock_lieux s
                                                 where s.boutique_id = p_boutique_id and s.lieu_id = v.lieu_id and s.variante_id = v.variante_id), 0) < v.q)
  ) then
    v_raison := 'Les pièces remises en vente ne sont plus toutes en stock (vendues, réservées ou déplacées).';
  end if;

  return jsonb_build_object('possible', v_raison is null, 'raison', v_raison, 'id', r.id, 'le', r.created_at,
    'jusqu_a', r.created_at + interval '24 hours', 'pieces', v_pieces, 'remises', v_remises,
    'rendu_millimes', r.montant_millimes, 'mode', r.mode, 'auteur', r.auteur_id);
end;
$$;
revoke execute on function private.retour_a_annuler(uuid, public.commandes) from public, anon, authenticated;

-- Pour la fiche : le retour qu'on peut annuler, ou pourquoi on ne peut plus.
create function public.gestion_retour_annulable(p_boutique_id uuid, p_numero text)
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
  a := private.retour_a_annuler(p_boutique_id, v_c);
  if (a ->> 'possible')::boolean and not private.est_membre(p_boutique_id, '{proprietaire,admin}')
     and (a ->> 'auteur')::uuid is distinct from auth.uid() then
    return (a - 'auteur') || jsonb_build_object('possible', false, 'raison', 'La propriétaire, un administrateur ou la personne qui l''a enregistré peut l''annuler.');
  end if;
  return a - 'auteur';
end;
$$;

-- Annuler le dernier retour. p_retour_id : celui que la fiche montrait (un autre
-- enregistré entre-temps n'est pas annulé à sa place).
create function public.gestion_annuler_retour(p_boutique_id uuid, p_numero text, p_retour_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c        public.commandes;
  a          jsonb;
  r          public.commande_remboursements;
  m          record;
  v_stock    integer;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_lieu     text := current_setting('skanecom.lieu', true);
  v_quoi     text;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur}', 'livree');
  a := private.retour_a_annuler(p_boutique_id, v_c);
  if a ->> 'id' is null or (p_retour_id is not null and (a ->> 'id')::uuid <> p_retour_id) then
    raise exception 'Rien à annuler : ce retour n''est pas le dernier de la commande' using errcode = 'check_violation', hint = 'annuler-retour';
  end if;
  if not (a ->> 'possible')::boolean then
    raise exception 'On ne peut plus annuler ce retour : %', a ->> 'raison' using errcode = 'check_violation', hint = 'annuler-retour';
  end if;
  if not private.est_membre(p_boutique_id, '{proprietaire,admin}') and (a ->> 'auteur')::uuid is distinct from auth.uid() then
    raise exception 'La propriétaire, un administrateur ou la personne qui l''a enregistré peut l''annuler'
      using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  select * into r from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.id = (a ->> 'id')::uuid for update;

  -- Ce que l'historique en dira : les pièces, puis l'argent.
  select string_agg(rt.quantite || ' × ' || l.produit_nom || coalesce(' · ' || l.variante_libelle, ''), ', ' order by l.created_at, l.id)
    into v_quoi
    from public.commande_retours rt join public.commande_lignes l on l.boutique_id = rt.boutique_id and l.id = rt.ligne_id
   where rt.boutique_id = p_boutique_id and rt.remboursement_id = r.id;
  v_quoi := v_quoi || case
    when r.mode = 'echange' then ' ; échange'
    when r.montant_millimes > 0 then ' ; ' || to_char(r.montant_millimes / 1000.0, 'FM999999990.000') || ' TND rendus '
         || case r.mode when 'especes' then 'en espèces' when 'virement' then 'par virement' else 'en avoir' end
    else '' end;

  -- Les pièces remises en vente ressortent du stock, du lieu où elles étaient revenues.
  for m in select mv.variante_id, ml.lieu_id, sum(coalesce(ml.delta, mv.delta))::int as q
             from public.stock_mouvements mv
             left join public.stock_mouvement_lieux ml on ml.boutique_id = mv.boutique_id and ml.mouvement_id = mv.id
            where mv.boutique_id = p_boutique_id and mv.commande_id = v_c.id and mv.motif = 'retour_client'
              and mv.delta > 0 and mv.created_at >= r.created_at
            group by mv.variante_id, ml.lieu_id loop
    perform set_config('skanecom.lieu', coalesce(m.lieu_id::text, ''), true);
    perform set_config('skanecom.ecriture_stock', 'on', true);
    update public.variantes set stock = stock - m.q where boutique_id = p_boutique_id and id = m.variante_id returning stock into v_stock;
    perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
    values (p_boutique_id, m.variante_id, -m.q, v_stock, 'retour_client', v_c.id,
            'Commande ' || v_c.numero || ' — retour annulé : enregistré par erreur', private.auteur());
  end loop;
  perform set_config('skanecom.lieu', coalesce(v_lieu, ''), true);

  -- L'argent rendu revient dans le livré ; le retour, ses pièces et son avoir pas encore parti s'effacent.
  update public.commandes k set rembourse_millimes = greatest(k.rembourse_millimes - r.montant_millimes, 0)
   where k.boutique_id = p_boutique_id and k.id = v_c.id;
  delete from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.id = r.id;

  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, left('Retour annulé (enregistré par erreur) : ' || coalesce(v_quoi, ''), 500), private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_annule', v_c.numero,
    jsonb_build_object('pieces', a -> 'pieces', 'remises_en_stock', a -> 'remises', 'rembourse_millimes', r.montant_millimes, 'mode', r.mode, 'le', r.created_at),
    null);
  return jsonb_build_object('pieces', a -> 'pieces', 'remises', a -> 'remises', 'rendu_millimes', r.montant_millimes);
end;
$$;

revoke execute on function public.gestion_retour_annulable(uuid, text) from public, anon;
revoke execute on function public.gestion_annuler_retour(uuid, text, uuid) from public, anon;
grant  execute on function public.gestion_retour_annulable(uuid, text) to authenticated;
grant  execute on function public.gestion_annuler_retour(uuid, text, uuid) to authenticated;
