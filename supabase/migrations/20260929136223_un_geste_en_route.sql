-- =====================================================================
-- Un geste sur le prix, colis en route (alpha, Nadia N099 et N115). Leïla
-- attend depuis neuf semaines ; son colis est parti, et Nadia ne peut plus
-- rien lui offrir : la remise et la livraison offerte s'arrêtaient au départ
-- du colis.
--
-- Tant que le client n'a pas le colis, rien n'est encaissé : changer le prix
-- est sûr, à une condition, que le livreur le sache. Son bordereau porte
-- encore l'ancien montant. L'écran le dit, et garde les deux sommes sous
-- les yeux jusqu'à la livraison. La direction seule, comme avant le départ ;
-- le client en est prévenu comme de tout changement.
--
-- Ce qui ne bouge pas : une commande déjà facturée (annuler la facture
-- d'abord), un échange (son prix tient à la pièce rendue), une commande
-- payée en ligne. Une fois livrée, c'est un avoir, un remboursement ou un
-- code promo : la fiche le dit.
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
-- 1 · Le calcul, à un seul endroit
-- ---------------------------------------------------------------------
-- La commande telle qu'elle deviendrait : sa remise (null : inchangée), sa livraison offerte ou non (null :
-- inchangée), son total. Frais null : aucun tarif pour ce gouvernorat.
create function private.prix_ajuste(p_c public.commandes, p_remise bigint, p_offerte boolean)
returns public.commandes
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_n public.commandes := p_c;
begin
  v_n.remise_millimes := coalesce(p_remise, p_c.remise_millimes);
  v_n.frais_livraison_millimes := case
    when p_offerte is null or p_offerte = (p_c.frais_livraison_millimes = 0) then p_c.frais_livraison_millimes
    when p_offerte then 0
    else private.frais_a_domicile(v_n, p_c.livraison_gouvernorat) end;
  -- Un code « livraison offerte » suit les frais qu'il couvre.
  if p_c.code_promo_id is not null and v_n.frais_livraison_millimes <> p_c.frais_livraison_millimes then
    v_n.remise_millimes := private.remise_apres(p_c, p_c.sous_total_millimes, v_n.frais_livraison_millimes);
  end if;
  v_n.total_millimes := p_c.sous_total_millimes + v_n.frais_livraison_millimes - v_n.remise_millimes;
  return v_n;
end;
$$;
revoke all on function private.prix_ajuste(public.commandes, bigint, boolean) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_modifier_commande(uuid, text, jsonb, boolean, bigint, jsonb)',
  $a$      v_neuve := v_c;
      v_neuve.remise_millimes := coalesce(v_remise_dite, v_c.remise_millimes);
      if v_neuve.remise_millimes > v_c.sous_total_millimes then
        return jsonb_build_object('ok', false, 'raison', 'remise');
      end if;
      v_neuve.frais_livraison_millimes := case
        when v_offerte is null or v_offerte = (v_c.frais_livraison_millimes = 0) then v_c.frais_livraison_millimes
        when v_offerte then 0
        else private.frais_a_domicile(v_neuve, v_c.livraison_gouvernorat) end;
      if v_neuve.frais_livraison_millimes is null then
        return jsonb_build_object('ok', false, 'raison', 'hors_zone');
      end if;
      -- Un code « livraison offerte » suit les frais qu'il couvre.
      if v_c.code_promo_id is not null and v_neuve.frais_livraison_millimes <> v_c.frais_livraison_millimes then
        v_neuve.remise_millimes := private.remise_apres(v_c, v_c.sous_total_millimes, v_neuve.frais_livraison_millimes);
      end if;
      v_total := v_c.sous_total_millimes + v_neuve.frais_livraison_millimes - v_neuve.remise_millimes;
$a$, $b$      if coalesce(v_remise_dite, v_c.remise_millimes) > v_c.sous_total_millimes then
        return jsonb_build_object('ok', false, 'raison', 'remise');
      end if;
      v_neuve := private.prix_ajuste(v_c, v_remise_dite, v_offerte);
      if v_neuve.frais_livraison_millimes is null then
        return jsonb_build_object('ok', false, 'raison', 'hors_zone');
      end if;
      v_total := v_neuve.total_millimes;
$b$);

-- ---------------------------------------------------------------------
-- 2 · Ce qui se change encore, colis parti ; et le geste
-- ---------------------------------------------------------------------
-- Pourquoi non : null quand c'est possible.
create function private.prix_en_route_refuse(p_c public.commandes)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_c.statut in ('a_arbitrer', 'recue', 'confirmee') then 'pas_partie'
              when p_c.statut <> 'expediee' then 'finie'
              when p_c.sur_place then 'comptoir'
              when p_c.echange_de is not null then 'echange'
              when private.prix_fige(p_c) then 'payee'
              when private.deja_facturee(p_c.boutique_id, p_c.id) then 'facturee' end;
$$;
revoke all on function private.prix_en_route_refuse(public.commandes) from public, anon, authenticated;

create function public.gestion_prix_en_route(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin}') then
    raise exception 'Seule la direction accorde une remise' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then return null; end if;
  return jsonb_build_object(
    'raison', private.prix_en_route_refuse(v_c),
    'code', v_c.code_promo,
    -- Déjà livrée : la boutique peut lui faire un code promo.
    'promotions', private.promotions_actif(p_boutique_id),
    -- Une commande porte une seule remise : celle de son code ne se change pas à la main ; et un code qui offre la livraison l'offre déjà.
    'remise_millimes', case when v_c.code_promo_id is null then v_c.remise_millimes end,
    'livraison_offerte', case when v_c.mode_livraison = 'domicile'
       and not exists (select 1 from public.codes_promo p where p.boutique_id = p_boutique_id and p.id = v_c.code_promo_id and p.type = 'livraison') then v_c.frais_livraison_millimes = 0 end);
end;
$$;
comment on function public.gestion_prix_en_route(uuid, text) is 'Colis parti : la remise et la livraison offerte telles qu''elles sont, et ce qui empêche d''y toucher. Direction seule.';
revoke all on function public.gestion_prix_en_route(uuid, text) from public, anon;
grant execute on function public.gestion_prix_en_route(uuid, text) to authenticated;

create function public.gestion_changer_prix_en_route(p_boutique_id uuid, p_numero text, p_remise_millimes bigint, p_livraison_offerte boolean, p_total_vu bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c      public.commandes;
  v_neuve  public.commandes;
  v_raison text;
  v_remise bigint := p_remise_millimes;
  v_offerte boolean := p_livraison_offerte;
  v_avant  text;
  v_apres  text;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin}') then
    raise exception 'Seule la direction accorde une remise ou offre la livraison' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id) for update;
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found', hint = 'introuvable';
  end if;
  v_raison := private.prix_en_route_refuse(v_c);
  -- Le total qu'on avait sous les yeux : deux envois du même geste, ou un collègue entre-temps.
  if v_raison is null and p_total_vu is distinct from v_c.total_millimes then v_raison := 'change'; end if;
  if v_raison is null and v_remise is not null then
    if v_c.code_promo_id is not null then
      if v_remise <> v_c.remise_millimes then v_raison := 'code_remise'; end if;
      v_remise := null;
    elsif v_remise not between 0 and v_c.sous_total_millimes then v_raison := 'remise';
    end if;
  end if;
  if v_c.mode_livraison <> 'domicile'
     or exists (select 1 from public.codes_promo p where p.boutique_id = p_boutique_id and p.id = v_c.code_promo_id and p.type = 'livraison') then v_offerte := null; end if;
  if v_raison is null then
    v_neuve := private.prix_ajuste(v_c, v_remise, v_offerte);
    if v_neuve.frais_livraison_millimes is null then v_raison := 'hors_zone'; end if;
  end if;
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;

  v_avant := private.prix_ajuste_en_clair(v_c, v_neuve);
  v_apres := private.prix_ajuste_en_clair(v_neuve, v_c);
  if v_apres is null then
    return jsonb_build_object('ok', true, 'inchange', true, 'total_millimes', v_c.total_millimes, 'total_avant_millimes', v_c.total_millimes);
  end if;
  update public.commandes set frais_livraison_millimes = v_neuve.frais_livraison_millimes, remise_millimes = v_neuve.remise_millimes, total_millimes = v_neuve.total_millimes
   where boutique_id = p_boutique_id and id = v_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Prix changé : ' || v_avant || ' → ' || v_apres, private.auteur(),
          jsonb_build_object('quoi', 'prix', 'avant', v_avant, 'apres', v_apres, 'total_avant', v_c.total_millimes, 'total_apres', v_neuve.total_millimes));
  select * into v_neuve from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_c.id;
  return jsonb_build_object('ok', true, 'inchange', false, 'total_avant_millimes', v_c.total_millimes, 'total_millimes', v_neuve.total_millimes,
                            'livreur', v_c.mode_livraison = 'domicile' and v_c.mode_paiement = 'cod', 'a_rendre_millimes', private.a_rendre(v_neuve));
end;
$$;
comment on function public.gestion_changer_prix_en_route(uuid, text, bigint, boolean, bigint) is 'Une remise ou la livraison offerte, colis déjà parti : le livreur encaisse moins, à lui dire. Direction seule.';
revoke all on function public.gestion_changer_prix_en_route(uuid, text, bigint, boolean, bigint) from public, anon;
grant execute on function public.gestion_changer_prix_en_route(uuid, text, bigint, boolean, bigint) to authenticated;
