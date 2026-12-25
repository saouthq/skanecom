-- =====================================================================
-- « Livrée le » : le jour de la livraison, pas celui du clic (alpha,
-- Mourad N088). Un chantier livré le samedi 30 janvier, noté le lundi
-- 1er février : la vente, sa TVA et sa marge tombaient en février,
-- l'échéance du chèque glissait de deux jours, et la facture disait le
-- 1er. Le commerçant déclare en janvier ce qu'il a livré en janvier.
--
-- · On marque « livrée » avec son jour (aujourd'hui, si l'on ne dit
--   rien) : une à une, par lot, au comptoir. Jamais dans l'avenir ni
--   avant que le colis soit parti ; pour un retrait, pas avant que la
--   commande soit confirmée.
-- · Tout suit ce jour-là, parce que tout lit déjà commandes.livree_at :
--   le mois, la TVA, la marge, le délai de retour, la facture.
--   L'échéance aussi, maintenant : son déclencheur l'ignorait.
-- · Le jour se corrige ensuite (propriétaire, administrateur, comptable),
--   avec une trace, tant que la facture qui le porte n'est pas faite.
--
-- L'heure n'est pas connue : midi, ou l'heure du départ s'il est parti
-- l'après-midi. Le moment du clic reste dans l'historique.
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

-- « 30 janvier 2027 », « 1er février 2027 » : un jour écrit dans l'historique ou dans un refus.
create function private.jour_dit(p_jour date)
returns text language sql immutable set search_path = '' as $$
  select case when extract(day from p_jour) = 1 then '1er' else extract(day from p_jour)::integer::text end || ' '
      || ('{janvier,février,mars,avril,mai,juin,juillet,août,septembre,octobre,novembre,décembre}'::text[])[extract(month from p_jour)::integer]
      || ' ' || extract(year from p_jour)::integer::text
$$;
revoke execute on function private.jour_dit(date) from public, anon, authenticated, service_role;

-- L'instant où elle a pu être livrée au plus tôt : partie chez le livreur ; pour un retrait, confirmée.
create function private.livrable_des(p_c public.commandes)
returns timestamptz language sql immutable set search_path = '' as $$
  select case when p_c.mode_livraison = 'domicile' then coalesce(p_c.expediee_at, p_c.confirmee_at, p_c.created_at)
              else coalesce(p_c.confirmee_at, p_c.created_at) end
$$;
revoke execute on function private.livrable_des(public.commandes) from public, anon, authenticated, service_role;

-- Le jour dit (null : aujourd'hui), devenu un instant. Hors des bornes : refusé, avec la raison.
create function private.instant_de_livraison(p_c public.commandes, p_jour date)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  v_des timestamptz := private.livrable_des(p_c);
begin
  if p_jour is null or p_jour = private.jour_tunis() then return now(); end if;
  if p_jour > private.jour_tunis() then
    raise exception 'Une livraison ne se note pas d''avance : le % n''est pas encore passé', private.jour_dit(p_jour)
      using errcode = 'check_violation', hint = 'jour';
  end if;
  if p_jour < private.jour_tunis(v_des) then
    raise exception '%', case when p_c.mode_livraison = 'domicile'
                              then 'La commande ' || p_c.numero || ' est partie le ' || private.jour_dit(private.jour_tunis(v_des)) || ' : elle n''a pas pu être livrée avant'
                              else 'La commande ' || p_c.numero || ' est du ' || private.jour_dit(private.jour_tunis(v_des)) || ' : elle n''a pas pu être retirée avant' end
      using errcode = 'check_violation', hint = 'jour';
  end if;
  return greatest((p_jour + time '12:00') at time zone 'Africa/Tunis', v_des);
end;
$$;
revoke execute on function private.instant_de_livraison(public.commandes, date) from public, anon, authenticated, service_role;

-- L'historique garde les deux : le jour de la livraison, et le moment où on l'a notée. La clôture suit la livraison
-- (l'état du stock d'un soir passé s'appuie dessus).
select pg_temp.retouche('private.trace_statut_commande()',
  $a$coalesce(new.refus_commentaire, new.motif_annulation), private.auteur());$a$,
  $b$coalesce(new.refus_commentaire, new.motif_annulation,
              case when new.statut = 'livree' and private.jour_tunis(new.livree_at) < private.jour_tunis()
                   then case when new.mode_livraison = 'retrait' then 'Retirée le ' else 'Livrée le ' end || private.jour_dit(private.jour_tunis(new.livree_at)) || ', notée le ' || private.jour_dit(private.jour_tunis()) end),
            private.auteur());$b$,
  $a$      new.cloturee_at := now();$a$,
  $b$      new.cloturee_at := case when new.statut = 'livree' then new.livree_at else now() end;$b$);

-- Une seule commande.
drop function public.gestion_livrer(uuid, text, text);
create function public.gestion_livrer(p_boutique_id uuid, p_numero text, p_statut_attendu text, p_livree_le date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_commande public.commandes;
  v_le       timestamptz;
begin
  v_commande := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', p_statut_attendu);
  if v_commande.statut <> 'expediee' then
    raise exception 'Seule une commande expédiée est livrée (celle-ci est « % »)', v_commande.statut
      using errcode = 'check_violation', hint = 'change';
  end if;
  v_le := private.instant_de_livraison(v_commande, p_livree_le);
  update public.commandes
     set statut = 'livree', livree_at = v_le,
         -- Un retrait du samedi noté le lundi : elle était prête samedi, puisqu'il l'a prise.
         expediee_at = least(expediee_at, v_le),
         statut_paiement = case when v_commande.mode_paiement = 'cod' then 'paye' else v_commande.statut_paiement end
   where boutique_id = p_boutique_id and id = v_commande.id;
end;
$$;
revoke execute on function public.gestion_livrer(uuid, text, text, date) from public, anon;
grant execute on function public.gestion_livrer(uuid, text, text, date) to authenticated, service_role;

-- Le point du livreur : un seul jour pour les colis cochés. Celui qui est parti après ce jour-là reste en route, et il est nommé.
drop function public.gestion_livrer_lot(uuid, text[]);
create function public.gestion_livrer_lot(p_boutique_id uuid, p_numeros text[], p_livree_le date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_numeros  text[];
  v_numero   text;
  v_commande public.commandes;
  v_faites   text[] := '{}';
  v_ignorees text[] := '{}';
  v_partis   text[] := '{}';
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur,vendeur}');
  v_numeros := private.numeros_du_lot(p_numeros);
  if p_livree_le > private.jour_tunis() then
    raise exception 'Une livraison ne se note pas d''avance : le % n''est pas encore passé', private.jour_dit(p_livree_le)
      using errcode = 'check_violation', hint = 'jour';
  end if;
  -- Concurrence (07/12) : toutes les commandes du lot verrouillées d'abord, dans l'ordre des
  -- numéros, AVANT la première livraison. Une livraison prend le verrou de fidélité de son
  -- client : un lot qui le tenait en attendant une commande qu'un collègue livrait
  -- à l'unité (lui-même en attente de ce verrou) s'interbloquait.
  perform 1 from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = any (v_numeros)
   order by c.numero
   for update;
  foreach v_numero in array v_numeros loop
    select * into v_commande from public.commandes c
     where c.boutique_id = p_boutique_id and c.numero = v_numero and private.a_ma_portee(c.boutique_id, c.lieu_id)
     for update;
    if not found or v_commande.statut <> 'expediee' or v_commande.mode_livraison <> 'domicile' then
      v_ignorees := v_ignorees || v_numero;
      continue;
    end if;
    if p_livree_le < private.jour_tunis(private.livrable_des(v_commande)) then
      v_partis := v_partis || v_numero;
      continue;
    end if;
    update public.commandes
       set statut = 'livree', livree_at = private.instant_de_livraison(v_commande, p_livree_le),
           statut_paiement = case when v_commande.mode_paiement = 'cod' then 'paye' else v_commande.statut_paiement end
     where boutique_id = p_boutique_id and id = v_commande.id;
    v_faites := v_faites || v_numero;
  end loop;
  return jsonb_build_object('faites', to_jsonb(v_faites), 'ignorees', to_jsonb(v_ignorees), 'partis_apres', to_jsonb(v_partis),
    'a_recevoir_millimes', (select coalesce(sum(private.du_livreur(c)), 0) from public.commandes c where c.boutique_id = p_boutique_id and c.numero = any (v_faites))::bigint);
end;
$$;
revoke execute on function public.gestion_livrer_lot(uuid, text[], date) from public, anon;
grant execute on function public.gestion_livrer_lot(uuid, text[], date) to authenticated, service_role;

-- L'échéance se compte du jour de la livraison : elle suit aussi quand il change.
drop trigger commandes_reglement on public.commandes;
create trigger commandes_reglement
  before insert or update of statut, mode_paiement, statut_paiement, regle_millimes, total_millimes, rembourse_millimes, deduit_millimes, reglement_moyen, reglement_delai, echeance_le, livree_at
  on public.commandes for each row execute function private.commande_reglement();

-- ---------------------------------------------------------------------
-- Corriger le jour, après coup
-- ---------------------------------------------------------------------
-- Entre quels jours, et si c'est encore possible. À livrer : les bornes du champ. Livrée : pourquoi le jour ne bouge plus.
create function private.jour_de_livraison(p_c public.commandes)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_min     date := private.jour_tunis(private.livrable_des(p_c));
  v_max     date := private.jour_tunis();
  v_suite   date;
  v_quoi    text;
  v_facture text;
  v_raison  text;
  v_le      timestamptz;
begin
  if p_c.statut not in ('expediee', 'livree') or p_c.sur_place then return null; end if;
  if p_c.statut = 'expediee' then return jsonb_build_object('min', v_min, 'max', v_max); end if;

  select f.numero into v_facture from public.factures f
   where f.boutique_id = p_c.boutique_id and f.commande_id = p_c.id and f.genre = 'facture' and f.annulee_par is null
     and f.contenu #>> '{commande,livree_le}' is not null
   order by f.emise_le desc limit 1;
  select e.created_at into v_le from public.commande_evenements e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.statut_apres = 'livree' and e.statut_avant is distinct from 'livree'
   order by e.created_at desc limit 1;
  if v_facture is not null then
    v_raison := 'Sa facture ' || v_facture || ' est faite, et elle porte ce jour : une facture faite ne change pas. Pour le corriger, annulez-la d''abord par un avoir.';
  elsif exists (select 1 from public.skanfact_envois s where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id
                   and s.genre = 'facture' and s.etat = 'fait' and s.cree_le >= coalesce(v_le, p_c.livree_at)) then
    v_raison := 'Sa facture est déjà faite dans SkanFact : le jour ne change plus ici.';
  end if;

  -- Ce qui n'a pas pu arriver avant la livraison : un retour, de l'argent rendu, le versement du livreur.
  select x.le, x.quoi into v_suite, v_quoi from (
    select private.jour_tunis(min(r.created_at)) as le, 'le client a rendu des articles' as quoi from public.commande_retours r
     where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id
    union all
    select private.jour_tunis(min(r.created_at)), 'de l''argent a été rendu au client' from public.commande_remboursements r
     where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id
    union all
    select private.jour_tunis(p_c.retractation_demandee_le), 'le client a demandé à la rendre'
    union all
    select v.recu_le, 'le livreur vous a remis son argent' from public.versement_commandes vc
      join public.versements v on v.boutique_id = vc.boutique_id and v.id = vc.versement_id
     where vc.boutique_id = p_c.boutique_id and vc.commande_id = p_c.id and v.annule_le is null) x
   where x.le is not null order by x.le limit 1;
  if v_suite < v_max and v_suite >= v_min then v_max := v_suite; else v_quoi := null; end if;

  return jsonb_build_object('min', v_min, 'max', v_max, 'le', private.jour_tunis(p_c.livree_at), 'possible', v_raison is null, 'raison', v_raison, 'borne', v_quoi);
end;
$$;
revoke execute on function private.jour_de_livraison(public.commandes) from public, anon, authenticated, service_role;

create function public.gestion_corriger_livraison(p_boutique_id uuid, p_numero text, p_livree_le date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_c     public.commandes;
  v_j     jsonb;
  v_avant date;
  v_le    timestamptz;
  v_mot   text;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,comptable}', 'livree');
  v_j := private.jour_de_livraison(v_c);
  if v_j is null then
    raise exception 'Donnée au comptoir : elle garde le jour de sa vente' using errcode = 'check_violation', hint = 'jour';
  end if;
  if not (v_j ->> 'possible')::boolean then
    raise exception '%', v_j ->> 'raison' using errcode = 'check_violation', hint = 'jour';
  end if;
  if p_livree_le is null then
    raise exception 'Dites le jour où elle a été livrée' using errcode = 'check_violation', hint = 'jour';
  end if;
  v_avant := private.jour_tunis(v_c.livree_at);
  if p_livree_le = v_avant then return; end if;
  if p_livree_le > (v_j ->> 'max')::date and v_j ->> 'borne' is not null then
    raise exception 'Le %, % : elle a été livrée ce jour-là au plus tard', private.jour_dit((v_j ->> 'max')::date), v_j ->> 'borne'
      using errcode = 'check_violation', hint = 'jour';
  end if;
  v_le := private.instant_de_livraison(v_c, p_livree_le);
  update public.commandes set livree_at = v_le, cloturee_at = v_le, expediee_at = least(expediee_at, v_le)
   where boutique_id = p_boutique_id and id = v_c.id;
  v_mot := case when v_c.mode_livraison = 'retrait' then 'Retirée le ' else 'Livrée le ' end;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, 'livree', 'livree', v_mot || private.jour_dit(p_livree_le) || ', et non le ' || private.jour_dit(v_avant) || ' : jour corrigé', private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.jour_livraison', v_c.numero,
    jsonb_build_object('livree_le', v_avant), jsonb_build_object('livree_le', p_livree_le));
end;
$$;
revoke execute on function public.gestion_corriger_livraison(uuid, text, date) from public, anon;
grant execute on function public.gestion_corriger_livraison(uuid, text, date) to authenticated, service_role;

select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'livree_le', c.livree_at, 'cloturee_le', c.cloturee_at,$a$,
  $b$'livree_le', c.livree_at, 'cloturee_le', c.cloturee_at, 'jour_livraison', private.jour_de_livraison(c),$b$);

notify pgrst, 'reload schema';
