-- =====================================================================
-- LE JOUR D'UNE ANNULATION EN ROUTE, D'UN RETRAIT ABANDONNÉ ; ET LES DATES
-- QUI RECULENT AVEC LUI
--
-- « Refusée à la livraison » demande son jour (…_jour_du_refus, Mourad N103) ;
-- « Annuler la commande » d'un colis parti et « Non retirée », non. Un colis
-- perdu en novembre, noté le 1er décembre, comptait dans les colis annulés
-- de décembre, et la course avec : le même défaut, à côté.
--
-- · L'annulation d'un colis parti prend son jour (aujourd'hui, si l'on ne
--   dit rien), aux mêmes bornes. Un colis perdu l'est ce jour-là : la pièce
--   sort de l'inventaire de novembre, pas de celui de décembre.
-- · Une commande jamais retirée aussi, avec ses mots : abandonnée, pas
--   refusée.
-- · Le geste défait, son départ retrouve l'heure de son clic, comme pour un
--   refus.
--
-- Et une livraison datée d'avant l'expédition (console N128) : « recule sans
-- le dire les dates Confirmée et Expédiée ». La refuser empêcherait de dire
-- le vrai : c'est le départ qui a été noté en retard. L'écran le disait déjà
-- du départ, pas de la confirmation ; l'historique n'en disait rien. Il dit
-- maintenant d'où à où chacune passe, à la livraison, au refus, à
-- l'annulation et quand on corrige le jour.
--
-- Enfin, un refus daté d'il y a plus de sept jours : la fiche ne proposait
-- plus de prévenir le client, qui ne sait pourtant rien. Elle compte
-- maintenant depuis le jour où la boutique l'a noté.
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

-- L'instant où une commande s'arrête sans être livrée : comme une livraison (private.instant_de_livraison), avec ses mots.
create function private.instant_de_l_arret(p_c public.commandes, p_jour date, p_quoi text)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_jour > private.jour_tunis() then
    raise exception '% ne se note pas d''avance : le % n''est pas encore passé',
      case p_quoi when 'refusée' then 'Un refus' when 'annulée' then 'Une annulation' else 'Un retrait abandonné' end, private.jour_dit(p_jour)
      using errcode = 'check_violation', hint = 'jour';
  end if;
  if p_jour < private.jour_tunis(p_c.created_at) then
    raise exception 'La commande % est du % : elle n''a pas pu être % avant', p_c.numero, private.jour_dit(private.jour_tunis(p_c.created_at)), p_quoi
      using errcode = 'check_violation', hint = 'jour';
  end if;
  return private.instant_de_livraison(p_c, p_jour);
end;
$$;
revoke all on function private.instant_de_l_arret(public.commandes, date, text) from public, anon, authenticated;

create or replace function private.instant_du_refus(p_c public.commandes, p_jour date)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select private.instant_de_l_arret(p_c, p_jour, case when p_c.mode_livraison = 'retrait' then 'abandonnée' else 'refusée' end)
$$;

-- Le jour, en dernier : l'application d'avant n'en envoie pas, et rien ne change pour elle.
drop function public.gestion_annuler_partie(uuid, text, text, text, text, text);
create function public.gestion_annuler_partie(p_boutique_id uuid, p_numero text, p_statut_attendu text, p_cause text, p_colis text, p_motif text default null, p_annulee_le date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_motif text := nullif(btrim(coalesce(p_motif, '')), '');
  v_le    timestamptz;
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
  v_le := private.instant_de_l_arret(v_c, p_annulee_le, 'annulée');

  -- Il l'avait demandée au suivi : c'est fait, pas « classé ».
  update public.commande_demandes d set traitee_le = now(), traitee_par = auth.uid(), issue = 'acceptee'
   where d.boutique_id = p_boutique_id and d.commande_id = v_c.id and d.genre in ('a_annuler', 'plus_voulue') and d.traitee_le is null;
  update public.commandes c
     set statut = 'annulee',
         motif_annulation = case p_cause when 'jamais_arrivee' then 'Le colis n''est jamais arrivé'
                                         when 'perdue' then 'Le colis s''est perdu ou abîmé en route'
                                         -- (lu par private.annulation_dite)
                                         when 'client' then 'Annulée à la demande du client, avant ' || case when v_c.mode_livraison = 'retrait' then 'le retrait' else 'la livraison' end
                                         else v_motif end,
         -- Notée le lundi, annulée le samedi : elle était confirmée et partie ce jour-là au plus tard.
         cloturee_at = v_le, expediee_at = least(c.expediee_at, v_le), confirmee_at = case when c.confirmee_at > v_le then v_le else c.confirmee_at end,
         colis_perdu_le = case when p_colis = 'perdu' then v_le end
   where c.boutique_id = p_boutique_id and c.id = v_c.id;
  if p_colis = 'revenu' then
    perform private.rendre_stock_commande(p_boutique_id, v_c.id);
  elsif p_colis = 'perdu' then
    perform private.console_trace(auth.uid(), p_boutique_id, 'commande.colis_perdu', v_c.numero, null, null);
  end if;
end;
$$;
revoke execute on function public.gestion_annuler_partie(uuid, text, text, text, text, text, date) from public, anon, service_role;
grant execute on function public.gestion_annuler_partie(uuid, text, text, text, text, text, date) to authenticated;

-- « Son départ passe du 3 décembre 2026 au 1er décembre 2026, sa confirmation du 2 décembre 2026 au 1er décembre 2026 » ;
-- null quand aucune ne change de jour. Prête au magasin, elle n'est partie nulle part : c'est sa préparation.
create function private.etapes_deplacees(p_avant public.commandes, p_apres public.commandes)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    select case when p_avant.mode_livraison = 'retrait' then 'sa préparation' else 'son départ' end as nom, private.jour_tunis(p_avant.expediee_at) as de, private.jour_tunis(p_apres.expediee_at) as a, 1 as rang
    union all
    select 'sa confirmation', private.jour_tunis(p_avant.confirmee_at), private.jour_tunis(p_apres.confirmee_at), 2
  ), d as (select e.*, count(*) over () as n, row_number() over (order by e.rang) as i from e where e.de <> e.a),
  t as (
    select case when max(d.n) = 2 and count(distinct (d.de, d.a)) = 1
                then string_agg(d.nom, ' et ' order by d.rang) || ' passent du ' || private.jour_dit(min(d.de)) || ' au ' || private.jour_dit(min(d.a))
                else string_agg(d.nom || case when d.i = 1 then ' passe' else '' end || ' du ' || private.jour_dit(d.de) || ' au ' || private.jour_dit(d.a), ', ' order by d.rang) end as dit
      from d)
  select upper(left(t.dit, 1)) || substr(t.dit, 2) from t
$$;
revoke all on function private.etapes_deplacees(public.commandes, public.commandes) from public, anon, authenticated;

-- L'historique : le jour, celui où on l'a noté, ce qui a bougé avec, et le mot de l'équipe.
select pg_temp.retouche('private.trace_statut_commande()',
  $a$              case when new.statut = 'refusee' and private.jour_tunis(new.cloturee_at) < private.jour_tunis()
                   then concat_ws('. ', 'Refusée le ' || private.jour_dit(private.jour_tunis(new.cloturee_at)) || ', notée le ' || private.jour_dit(private.jour_tunis()), new.refus_commentaire) end,$a$,
  $b$              -- (annulée depuis la route seulement : un échange défait garde le jour où il s'était fait)
              case when (new.statut = 'refusee' or (new.statut = 'annulee' and old.statut = 'expediee')) and private.jour_tunis(new.cloturee_at) < private.jour_tunis()
                   then concat_ws('. ', case when new.statut = 'annulee' then 'Annulée le ' when new.mode_livraison = 'retrait' then 'Abandonnée le ' else 'Refusée le ' end
                                          || private.jour_dit(private.jour_tunis(new.cloturee_at)) || ', notée le ' || private.jour_dit(private.jour_tunis()),
                                        private.etapes_deplacees(old, new), case when new.statut = 'annulee' then new.motif_annulation else new.refus_commentaire end) end,$b$,
  $a$|| private.jour_dit(private.jour_tunis(new.livree_at)) || ', notée le ' || private.jour_dit(private.jour_tunis()) end),$a$,
  $b$|| private.jour_dit(private.jour_tunis(new.livree_at)) || ', notée le ' || private.jour_dit(private.jour_tunis())
                        || coalesce('. ' || private.etapes_deplacees(old, new), '') end),$b$);

select pg_temp.retouche('public.gestion_corriger_livraison(uuid, text, date)',
  $a$|| private.jour_dit(v_avant) || ' : jour corrigé'$a$,
  $b$|| private.jour_dit(v_avant) || ' : jour corrigé'
          || coalesce('. ' || private.etapes_deplacees(v_c, (select c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_c.id)), '')$b$);

-- Annulée en route par erreur : son départ et sa confirmation retrouvent l'heure de leur clic.
select pg_temp.retouche('public.gestion_defaire_geste(uuid, text, text)',
  $a$confirmee_at = case when v_de = 'confirmee' then null when v_de in ('livree', 'refusee') then$a$, $b$confirmee_at = case when v_de = 'confirmee' then null when v_de in ('livree', 'refusee', 'annulee') then$b$,
  $a$expediee_at  = case when v_de = 'expediee' then null when v_de in ('livree', 'refusee') then$a$, $b$expediee_at  = case when v_de = 'expediee' then null when v_de in ('livree', 'refusee', 'annulee') then$b$);

-- Le jour noté de chaque étape qui reculerait : l'écran le dit avant de valider.
select pg_temp.retouche('private.jour_de_livraison(public.commandes)',
  $a$return jsonb_build_object('min', v_min, 'max', v_max, 'partie', v_partie); end if;$a$,
  $b$return jsonb_build_object('min', v_min, 'max', v_max, 'partie', v_partie, 'expediee', private.jour_tunis(p_c.expediee_at), 'confirmee', private.jour_tunis(p_c.confirmee_at)); end if;$b$,
  $a$return jsonb_build_object('min', v_min, 'max', v_max, 'partie', v_partie, 'le'$a$,
  $b$return jsonb_build_object('min', v_min, 'max', v_max, 'partie', v_partie, 'expediee', private.jour_tunis(p_c.expediee_at), 'confirmee', private.jour_tunis(p_c.confirmee_at), 'le'$b$);

-- « Prévenir le client » d'un refus : sept jours depuis qu'on l'a noté, et non depuis le jour qu'on lui a donné.
select pg_temp.retouche('private.a_dire_sur_la_fiche(public.commandes)',
  $a$  v_arrivee date;$a$,
  $b$  v_arrivee date;
  v_refusee timestamptz;$b$,
  $a$  elsif p_c.statut = 'refusee' and p_c.mode_livraison = 'domicile' and p_c.refus_origine is distinct from 'client'
        and coalesce(p_c.colis_perdu_le, p_c.cloturee_at) > now() - interval '7 days' then
    return query select 'refusee'::text, coalesce(p_c.colis_perdu_le, p_c.cloturee_at);$a$,
  $b$  elsif p_c.statut = 'refusee' and p_c.mode_livraison = 'domicile' and p_c.refus_origine is distinct from 'client' then
    select greatest(coalesce(p_c.colis_perdu_le, p_c.cloturee_at), max(e.created_at) filter (where private.jour_tunis(e.created_at) > private.jour_tunis(p_c.cloturee_at))) into v_refusee
      from public.commande_evenements e where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.statut_apres = 'refusee' and e.statut_avant is distinct from 'refusee';
    if v_refusee > now() - interval '7 days' then return query select 'refusee'::text, v_refusee; end if;$b$);
