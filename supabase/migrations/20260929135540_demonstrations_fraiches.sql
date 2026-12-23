-- =====================================================================
-- SkanEcom · Migration : LES DÉMONSTRATIONS RESTENT FRAÎCHES
-- =====================================================================
-- Une boutique de démonstration raconte deux mois et demi de vie, datés du
-- jour où on l'a remplie. Trois semaines plus tard, son tableau de bord est
-- vide, ses commandes « à confirmer depuis 21 jours », sa dernière vente en
-- novembre : montrée à un prospect, elle a l'air d'une boutique abandonnée
-- (alpha, console N081 et N085).
--
-- Chaque heure, les tâches de fond appellent demonstrations_rafraichir :
--   · si la dernière commande a plus d'un jour, TOUTE l'histoire de la
--     boutique avance d'autant de jours entiers. Les écarts restent les
--     mêmes (confirmée le lendemain, livrée trois jours après) ; rien de
--     passé ne tombe dans le futur ; ce qui est prévu (arrivage, fin d'un
--     code, validité d'un devis) avance aussi ;
--   · les visites de la vitrine se complètent jour par jour, d'après le même
--     jour de semaine quatre semaines plus tôt : celles qui sont vraiment
--     venues restent, elles s'ajoutent ;
--   · l'objectif du mois se reporte sur le mois qui commence.
--
-- RÉSERVÉ aux boutiques marquées « démonstration », sans facturation ni
-- SkanFact relié (marquée par erreur, une boutique qui vend garde ses
-- dates) : une vraie boutique n'est jamais touchée. Aucun statut ne change : ni e-mail, ni stock, ni
-- facture, ni notification. Le journal d'audit, lui, garde ses vraies dates.
-- =====================================================================

-- ------------------------------------------------------------
-- 1. Une boutique : son histoire avance de p_jours jours
-- ------------------------------------------------------------
create function private.demonstration_sans_risque(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration)
     and not exists (select 1 from plateforme.facturation_liens l where l.boutique_id = p_boutique_id)
     and not exists (select 1 from plateforme.skanfact_connexions s where s.boutique_id = p_boutique_id);
$$;
revoke execute on function private.demonstration_sans_risque(uuid) from public;

create function private.demonstration_avancer(p_boutique_id uuid, p_jours integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d constant interval := make_interval(days => p_jours);
  auj constant date := (now() at time zone 'Africa/Tunis')::date;
  -- Ce qui est arrivé (jamais après maintenant), table par table.
  passe constant jsonb := '{
    "commandes": ["created_at", "confirmee_at", "expediee_at", "livree_at", "cloturee_at", "colis_perdu_le",
                  "retractation_demandee_le", "retractation_traitee_le", "facture_remise_le"],
    "commande_lignes": ["created_at", "precommande_servie_le"],
    "commande_evenements": ["created_at"],
    "commande_envois": ["envoye_le", "recu_le"],
    "commande_prevenances": ["le"],
    "commande_demandes": ["cree_le", "traitee_le"],
    "commande_remboursements": ["created_at"],
    "commande_retours": ["created_at", "arrivee_le"],
    "commande_reprises": ["cree_le", "close_le"],
    "confirmations": ["created_at"],
    "stock_mouvements": ["created_at"],
    "clients": ["created_at"],
    "avis": ["created_at", "modere_le", "repondu_le"],
    "demandes_contact": ["created_at", "traitee_at"],
    "sav_demandes": ["created_at", "cloturee_at"],
    "sav_evenements": ["created_at"],
    "devis": ["created_at", "envoye_le", "clos_le", "accord_le"],
    "comptes_pro": ["created_at", "demande_le", "decide_le"],
    "paniers_suivis": ["created_at", "relance_le", "ignore_le"],
    "lettre_abonnes": ["demande_le", "rappel_le", "inscrit_le", "desinscrit_le"],
    "alertes_retour": ["created_at", "disponible_le", "close_le"],
    "arrivages": ["created_at", "recu_le"],
    "soldes": ["lancees_le", "terminees_le"],
    "reglements": ["created_at", "annule_le"],
    "versements": ["created_at", "annule_le", "solde_le"],
    "codes_promo": ["created_at"]
  }';
  -- Les jours de l'argent reçu : jamais après aujourd'hui.
  jours constant jsonb := '{"reglements": ["recu_le", "encaisse_le"], "versements": ["recu_le"], "devis": ["reglement_date"]}';
  -- Ce qui est prévu : avance, tout simplement.
  prevu constant jsonb := '{"commandes": ["echeance_le"], "devis": ["valide_jusqu_au"], "arrivages": ["date_prevue"],
    "soldes": ["fin"], "codes_promo": ["debut", "fin"], "reglements": ["a_encaisser_le"]}';
  t record;
begin
  if p_jours is null or p_jours < 1 then return; end if;
  if not private.demonstration_sans_risque(p_boutique_id) then
    raise exception 'Seule une boutique de démonstration se rafraîchit.' using errcode = '42501';
  end if;

  for t in
    select tab, string_agg(regle, ', ') as regles
      from (
        select k.key as tab, format('%1$I = case when %1$I is not null then least(%1$I + $1, now()) end', c.col) as regle
          from jsonb_each(passe) k, jsonb_array_elements_text(k.value) c(col)
        union all
        select k.key, format('%1$I = case when %1$I is not null then least((%1$I + $1)::date, $2) end', c.col)
          from jsonb_each(jours) k, jsonb_array_elements_text(k.value) c(col)
        union all
        select k.key, format('%1$I = %1$I + $1', c.col)
          from jsonb_each(prevu) k, jsonb_array_elements_text(k.value) c(col)
      ) x
     group by tab
     order by tab
  loop
    execute format('update public.%I set %s where boutique_id = $3', t.tab, t.regles) using d, auj, p_boutique_id;
  end loop;
end;
$$;
revoke execute on function private.demonstration_avancer(uuid, integer) from public;

-- ------------------------------------------------------------
-- 2. Les visites : un jour vide se remplit d'après celui d'il y a 28 jours
-- ------------------------------------------------------------
create function private.demonstration_visites(p_boutique_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  hier constant date := (now() at time zone 'Africa/Tunis')::date - 1;
  debut date;
  j date;
  v_modele integer;
  v_nb integer := 0;
  v_ligne integer;
begin
  if not private.demonstration_sans_risque(p_boutique_id) then return 0; end if;
  select min(jour) + 28 into debut from public.vitrine_visites where boutique_id = p_boutique_id;
  if debut is null then return 0; end if;   -- jamais remplie : rien à prolonger

  for j in select g::date from generate_series(greatest(debut, hier - 89)::timestamp, hier::timestamp, interval '1 day') g loop
    select count(*) into v_modele from public.vitrine_visites where boutique_id = p_boutique_id and jour = j - 28;
    if v_modele < 10 or (select count(*) from public.vitrine_visites where boutique_id = p_boutique_id and jour = j) * 2 >= v_modele then
      continue;
    end if;
    insert into public.vitrine_visites (boutique_id, jour, empreinte, entree, source, appareil, pages, etape, campagne)
    select boutique_id, j, sha256(empreinte || convert_to(j::text, 'UTF8')), entree, source, appareil, pages, etape, campagne
      from public.vitrine_visites where boutique_id = p_boutique_id and jour = j - 28
    on conflict do nothing;
    get diagnostics v_ligne = row_count;
    v_nb := v_nb + v_ligne;
    insert into public.vitrine_pages (boutique_id, jour, chemin, vues)
    select boutique_id, j, chemin, vues from public.vitrine_pages where boutique_id = p_boutique_id and jour = j - 28
    on conflict do nothing;
  end loop;
  return v_nb;
end;
$$;
revoke execute on function private.demonstration_visites(uuid) from public;

-- ------------------------------------------------------------
-- 3. Le passage de chaque heure
-- ------------------------------------------------------------
-- Une boutique qui casse n'arrête pas les autres. p_limite boutiques au plus par passage (chacune peut demander
-- quelques milliers de lignes) : les plus en retard d'abord, les autres à l'heure d'après.
create function public.demonstrations_rafraichir(p_limite integer default 3)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  auj constant date := (now() at time zone 'Africa/Tunis')::date;
  v_mois constant date := date_trunc('month', now() at time zone 'Africa/Tunis')::date;
  b record;
  v_faites text[] := '{}';
  v_echecs integer := 0;
  v_raison text;
begin
  for b in
    select x.id, x.slug, x.retard, x.visites
      from (
        select bo.id, bo.slug,
               floor(extract(epoch from now() - greatest(
                 (select max(c.created_at) from public.commandes c where c.boutique_id = bo.id),
                 (select max(v.created_at) from public.devis v where v.boutique_id = bo.id))) / 86400)::integer as retard,
               (select max(v.jour) from (select vv.jour from public.vitrine_visites vv where vv.boutique_id = bo.id
                                          group by vv.jour having count(*) >= 10) v) as visites
          from plateforme.boutiques bo
         where bo.demonstration and private.demonstration_sans_risque(bo.id)
      ) x
     where x.retard >= 1 or x.visites < auj - 1
     order by greatest(coalesce(x.retard, 0), coalesce(auj - 1 - x.visites, 0)) desc, x.slug
     limit least(greatest(coalesce(p_limite, 3), 1), 50)
  loop
    begin
      if b.retard >= 1 then perform private.demonstration_avancer(b.id, b.retard); end if;
      perform private.demonstration_visites(b.id);
      insert into public.objectifs_mois (boutique_id, mois, montant_millimes, fixe_par)
      select o.boutique_id, v_mois, o.montant_millimes, o.fixe_par
        from public.objectifs_mois o where o.boutique_id = b.id and o.mois < v_mois
       order by o.mois desc limit 1
      on conflict do nothing;
      v_faites := v_faites || b.slug;
    exception when others then
      v_echecs := v_echecs + 1;
      v_raison := b.slug || ' : ' || left(sqlerrm, 200);
    end;
  end loop;
  return jsonb_build_object('faites', cardinality(v_faites), 'echecs', v_echecs, 'raison', v_raison, 'boutiques', to_jsonb(v_faites));
end;
$$;
revoke execute on function public.demonstrations_rafraichir(integer) from public, anon, authenticated;
grant execute on function public.demonstrations_rafraichir(integer) to service_role;

comment on function public.demonstrations_rafraichir(integer) is
  'Tâche de fond : les boutiques de démonstration gardent une histoire récente (leurs dates avancent). Jamais une vraie boutique.';
