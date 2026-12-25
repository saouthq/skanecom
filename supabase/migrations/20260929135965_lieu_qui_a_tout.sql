-- =====================================================================
-- Une commande part du lieu qui a tout (alpha, Mourad N094)
--
-- Une commande de 115 articles pour Zarzis partait de Gabès, qui dessert
-- Médenine et n'en avait rien : 105 pièces à faire venir de Sfax, qui avait
-- tout. La boutique propose maintenant d'office le lieu qui a tout ; à
-- égalité, celui qui dessert le gouvernorat. Quand personne n'a tout, le
-- lieu du gouvernorat reste la réponse par défaut (la vitrine ne demande
-- rien à l'acheteur), et l'équipe est questionnée : à la saisie, et sur la
-- fiche de la commande.
--
-- Un retrait en magasin et une vente au comptoir gardent leur lieu : le
-- client y est attendu.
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

-- Le lieu qui a en entier ce que demandent ces lignes ([{variante_id, quantite, precommande}]) ; null s'il n'y en
-- a pas. `p_commande_id` : ce que cette commande tient déjà quelque part y compte comme présent. Une pièce en
-- précommande n'est nulle part : elle ne départage personne.
create function private.lieu_qui_a_tout(p_boutique_id uuid, p_gouvernorat text, p_lignes jsonb, p_commande_id uuid default null)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.lieux_actifs(p_boutique_id) then return null; end if;
  return (
    with voulu as (
      select (l ->> 'variante_id')::uuid as variante_id, sum((l ->> 'quantite')::integer)::integer as quantite
        from jsonb_array_elements(p_lignes) l
       where coalesce(jsonb_typeof(l -> 'precommande'), 'null') <> 'object' and coalesce(l ->> 'precommande', 'false') <> 'true' and l ->> 'variante_id' is not null
       group by 1)
    select x.id from public.lieux_stock x
     where x.boutique_id = p_boutique_id and exists (select 1 from voulu)
       and not exists (
         select 1 from voulu v
           left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = v.variante_id
           left join (select q.variante_id, q.quantite from private.prises_de_commande(p_boutique_id, p_commande_id) q where p_commande_id is not null and q.lieu_id = x.id) p
                  on p.variante_id = v.variante_id
          where coalesce(s.quantite, 0) + coalesce(p.quantite, 0) < v.quantite)
     order by (p_gouvernorat = any (x.dessert)) desc nulls last, x.sert_les_commandes desc, x.position, x.created_at
     limit 1);
end;
$$;
comment on function private.lieu_qui_a_tout(uuid, text, jsonb, uuid) is
  'Le lieu de stock qui a toutes ces lignes en entier ; à égalité, celui qui dessert le gouvernorat. Null : aucun.';
revoke execute on function private.lieu_qui_a_tout(uuid, text, jsonb, uuid) from public, anon, authenticated, service_role;

-- La même question pour une commande enregistrée.
create function private.lieu_complet(p_c public.commandes)
returns uuid language sql stable security definer set search_path = '' as $$
  select private.lieu_qui_a_tout(p_c.boutique_id, p_c.livraison_gouvernorat, (
    select coalesce(jsonb_agg(jsonb_build_object('variante_id', l.variante_id, 'quantite', l.quantite)), '[]'::jsonb) from public.commande_lignes l
     where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id and l.variante_id is not null
       and not (l.precommande and l.precommande_servie_le is null)), p_c.id);
$$;
revoke execute on function private.lieu_complet(public.commandes) from public, anon, authenticated, service_role;

-- Ce qu'on en dit avant d'enregistrer : le lieu proposé, s'il a tout, et celui du gouvernorat quand ce n'est pas lui.
create function private.depart_propose(p_boutique_id uuid, p_gouvernorat text, p_lignes jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tout uuid;
  v_sien uuid;
begin
  if private.choix_lieux(p_boutique_id) is null or private.mon_lieu(p_boutique_id) is not null then return null; end if;
  v_tout := private.lieu_qui_a_tout(p_boutique_id, p_gouvernorat, p_lignes);
  select x.id into v_sien from public.lieux_stock x where x.boutique_id = p_boutique_id and p_gouvernorat = any (x.dessert) limit 1;
  return jsonb_build_object('lieu', v_tout, 'dessert', v_sien, 'habituel', private.lieu_habituel(p_boutique_id, 'domicile', p_gouvernorat));
end;
$$;
revoke execute on function private.depart_propose(uuid, text, jsonb) from public, anon, authenticated, service_role;

-- 1. La vitrine : personne à qui demander, le lieu qui a tout, sinon celui du gouvernorat (déclencheur commandes_lieu).
select pg_temp.retouche('public.passer_commande(uuid,text,jsonb,jsonb,jsonb,bigint,text,text,text)',
  $a$'legal.retour_frais') #>> '{}'), v_magasin)$a$,
  $b$'legal.retour_frais') #>> '{}'),
    coalesce(v_magasin, case when v_mode = 'domicile' then private.lieu_qui_a_tout(p_boutique_id, v_gouv, (select jsonb_agg(l) from private.lignes_a_ecrire(v_devis -> 'lignes') l)) end))$b$);

-- 2. La commande saisie : le lieu choisi à l'écran, sinon le même choix que la vitrine. Un devis accepté passe par ici.
select pg_temp.retouche('public.gestion_saisir_commande(uuid,text,text,jsonb,jsonb,jsonb,jsonb,boolean,text,bigint)',
  $a$  if v_mode = 'comptoir' and private.choix_lieux(p_boutique_id) is not null then$a$,
  $b$  if v_mode = 'domicile' and v_magasin is null then
    v_magasin := coalesce(private.lieu_du_comptoir(p_boutique_id, v_adresse ->> 'depart'),
                          private.lieu_qui_a_tout(p_boutique_id, v_gouv, (select jsonb_agg(l) from private.lignes_a_ecrire(v_devis -> 'lignes') l)));
  end if;
  if v_mode = 'comptoir' and private.choix_lieux(p_boutique_id) is not null then$b$);
select pg_temp.retouche('public.gestion_chiffrer_saisie(uuid,text,jsonb,jsonb,jsonb)',
  $a$                           'lieux', private.a_moi_seul($a$,
  $b$                           'depart', case when coalesce(p_livraison ->> 'mode', 'domicile') = 'domicile' and nullif(p_livraison ->> 'gouvernorat', '') is not null
                                          then private.depart_propose(p_boutique_id, p_livraison ->> 'gouvernorat', (select jsonb_agg(l) from private.lignes_a_ecrire(v_devis -> 'lignes') l)) end,
                           'lieux', private.a_moi_seul($b$);

-- 3. L'échange envoyé au client
select pg_temp.retouche('public.gestion_echanger(uuid,text,text,jsonb,jsonb,text,text,jsonb,jsonb,boolean,bigint,bigint)',
  $a$    v_lieu := coalesce(private.mon_lieu(p_boutique_id), private.lieu_du_comptoir(p_boutique_id, v_remise ->> 'lieu'));$a$,
  $b$    v_lieu := coalesce(private.mon_lieu(p_boutique_id), private.lieu_du_comptoir(p_boutique_id, v_remise ->> 'lieu'),
                       private.lieu_qui_a_tout(p_boutique_id, v_c.livraison_gouvernorat, v_ch -> 'nouvelles'));$b$,
  $a$    return v_ch || jsonb_build_object('ok', true, 'enregistre', false);
  end if;

  if p_raison is null$a$,
  $b$    -- D'où partirait la nouvelle pièce : l'écran le dit, ou le demande.
    return v_ch || jsonb_build_object('ok', true, 'enregistre', false)
      || case when v_mode = 'envoi' and private.choix_lieux(p_boutique_id) is not null and private.mon_lieu(p_boutique_id) is null
              then jsonb_build_object('depart', private.depart_propose(p_boutique_id, v_c.livraison_gouvernorat, v_ch -> 'nouvelles'),
                                      'lieux', private.lieux_du_panier(p_boutique_id, v_ch -> 'nouvelles')) else '{}'::jsonb end;
  end if;

  if p_raison is null$b$);

-- 4. L'adresse change de gouvernorat, ou un retrait devient une livraison : le lieu qui a tout, sinon celui qui dessert.
create or replace function private.lieu_des_livraisons(p_boutique_id uuid, p_commande_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_c     public.commandes;
  v_sien  uuid;
  v_apres uuid;
  v_avant text;
  v_res   jsonb;
begin
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id;
  v_sien := private.lieu_habituel(p_boutique_id, 'domicile', v_c.livraison_gouvernorat);
  v_apres := coalesce(private.lieu_complet(v_c), v_sien);
  if v_c.lieu_id is null or v_apres is null or v_apres = v_c.lieu_id then return; end if;
  select x.nom into v_avant from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_c.lieu_id;
  v_res := private.deplace_commande(v_c, v_apres);
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, p_commande_id, v_c.statut, v_c.statut,
          'Lieu changé : ' || coalesce(v_avant, '—') || ' → ' || (v_res ->> 'lieu') || case when v_apres = v_sien then ', qui dessert la nouvelle adresse' else ', qui a tout' end, private.auteur());
end;
$$;

create or replace function private.lieu_suit_adresse()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_avant uuid := private.lieu_habituel(old.boutique_id, old.mode_livraison, old.livraison_gouvernorat);
  v_sien  uuid := private.lieu_habituel(new.boutique_id, new.mode_livraison, new.livraison_gouvernorat);
  v_apres uuid;
  v_res   jsonb;
begin
  -- (un lieu choisi à la main, ou parce qu'il avait tout, ne suit pas l'adresse)
  if new.statut in ('a_arbitrer', 'recue', 'confirmee') and new.lieu_id is not distinct from v_avant and v_sien is distinct from v_avant and v_sien is not null then
    v_apres := coalesce(private.lieu_complet(new), v_sien);
    if v_apres is not distinct from new.lieu_id then return null; end if;
    v_res := private.deplace_commande(new, v_apres);
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (new.boutique_id, new.id, new.statut, new.statut,
            'Lieu changé : ' || coalesce((select x.nom from public.lieux_stock x where x.boutique_id = new.boutique_id and x.id = v_avant), '—')
            || ' → ' || (v_res ->> 'lieu') || case when v_apres = v_sien then ', qui dessert la nouvelle adresse' else ', qui a tout' end, private.auteur());
  end if;
  return null;
end;
$$;

-- 5. La fiche dit pourquoi ce lieu-là : celui qui dessert le gouvernorat, quand ce n'est pas lui.
select pg_temp.retouche('public.gestion_commande(uuid,text)',
  $a$'telephone', x.telephone)
                 from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id) end,$a$,
  $b$'telephone', x.telephone,
                       'dessert', case when c.mode_livraison = 'domicile' and c.statut in ('a_arbitrer', 'recue', 'confirmee') then
                                    (select h.id from public.lieux_stock h where h.boutique_id = c.boutique_id and c.livraison_gouvernorat = any (h.dessert) limit 1) end)
                 from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id) end,$b$);
