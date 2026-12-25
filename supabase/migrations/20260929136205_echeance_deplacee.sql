-- =====================================================================
-- Une échéance qui se déplace se dit (alpha, clients N080).
--
-- Le constat : la boutique corrige « Livrée le » d'une commande de compte
-- pro (livrée le 19 janvier, cliquée le 8 février). L'échéance, « 30 jours
-- après la livraison », suit : elle était au 10 mars, elle est au
-- 18 février, donc déjà passée. Personne ne l'a dit : ni la fenêtre où
-- l'on corrige, ni l'historique, ni un message, ni le compte du client,
-- qui lisait une date le matin et une autre le soir. Changer le règlement
-- convenu d'une commande déjà livrée fait la même chose.
--
-- Ce qui change :
--   · l'historique et le journal disent l'ancienne et la nouvelle date,
--     et l'événement les garde (detail.echeance) avec leur raison ;
--   · la fiche propose de prévenir le client, comme pour le reste
--     (sujet « echeance » ; le comptable aussi, il corrige ce jour) ;
--   · le compte du client dit que l'échéance a changé, et pourquoi.
--     Une clé en plus (echeance_changee) : l'application d'avant l'ignore.
-- Rien de tout cela sur une commande réglée, ni quand les dates se valent
-- à la fin : revenue à son premier jour, elle n'a pas changé.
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

alter table public.commande_prevenances drop constraint commande_prevenances_sujet_check;
alter table public.commande_prevenances add constraint commande_prevenances_sujet_check
  check (sujet in ('prete', 'modifiee', 'reponse', 'partie', 'appel', 'retard', 'refusee', 'echeance'));

-- L'échéance n'est plus celle que le client connaissait : {avant, apres, raison, le, livree_le}, ou null.
-- Le déplacement se compte en jours, à partir de la date d'aujourd'hui : une démonstration dont les dates
-- avancent garde l'écart. Livrée une seconde fois, elle repart de cette livraison.
-- `p_depuis_note` : depuis la dernière fois que l'équipe l'a prévenu ; sinon, depuis la livraison.
create function private.echeance_changee(p_c public.commandes, p_depuis_note boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_livree  timestamptz;
  v_dernier public.commande_evenements;
  v_jours   integer;
begin
  if p_c.mode_paiement <> 'echeance' or p_c.statut <> 'livree' or p_c.echeance_le is null or private.doit_encore(p_c) <= 0 then
    return null;
  end if;
  select coalesce(max(e.created_at), '-infinity') into v_livree from public.commande_evenements e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.statut_apres = 'livree' and e.statut_avant is distinct from 'livree';
  select * into v_dernier from public.commande_evenements e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.detail ? 'echeance' and e.created_at >= v_livree
   order by e.created_at desc limit 1;
  if not found then return null; end if;
  if p_depuis_note then
    select greatest(v_livree, max(n.le)) into v_livree from public.commande_prevenances n
     where n.commande_id = p_c.id and n.sujet = 'echeance' and n.le < v_dernier.created_at;
  end if;
  select sum((e.detail #>> '{echeance,apres}')::date - (e.detail #>> '{echeance,avant}')::date) into v_jours from public.commande_evenements e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.detail ? 'echeance' and e.created_at >= v_livree;
  if v_jours = 0 then return null; end if;
  return jsonb_build_object('avant', p_c.echeance_le - v_jours, 'apres', p_c.echeance_le, 'raison', v_dernier.detail #>> '{echeance,raison}',
                            'le', v_dernier.created_at, 'livree_le', private.jour_tunis(p_c.livree_at));
end;
$$;
revoke execute on function private.echeance_changee(public.commandes, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Ce qui la déplace le note
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_corriger_livraison(uuid, text, date)',
  $a$  v_confirmee timestamptz;
begin$a$, $b$  v_confirmee timestamptz;
  v_echeance  date;
begin$b$,
  $a$   where boutique_id = p_boutique_id and id = v_c.id;
  v_mot :=$a$, $b$   where boutique_id = p_boutique_id and id = v_c.id
  returning echeance_le into v_echeance;
  v_mot :=$b$,
  $a$  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)$a$,
  $b$  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)$b$,
  $a$ || ' : jour corrigé', private.auteur());$a$,
  $b$ || ' : jour corrigé'
          || case when v_echeance <> v_c.echeance_le then '. L''échéance passe du ' || private.jour_dit(v_c.echeance_le) || ' au ' || private.jour_dit(v_echeance) else '' end, private.auteur(),
          case when v_echeance <> v_c.echeance_le then jsonb_build_object('echeance', jsonb_build_object('avant', v_c.echeance_le, 'apres', v_echeance, 'raison', 'livraison')) end);$b$,
  $a$jsonb_build_object('livree_le', v_avant), jsonb_build_object('livree_le', p_livree_le));$a$,
  $b$jsonb_strip_nulls(jsonb_build_object('livree_le', v_avant, 'echeance_le', case when v_echeance <> v_c.echeance_le then v_c.echeance_le end)),
    jsonb_strip_nulls(jsonb_build_object('livree_le', p_livree_le, 'echeance_le', case when v_echeance <> v_c.echeance_le then v_echeance end)));$b$);

-- Le règlement convenu d'une commande déjà livrée : la date bouge aussi.
select pg_temp.retouche('public.gestion_regler_commande(uuid, text, jsonb)',
  $a$  v_cod boolean := v = '{"moyen": "especes", "delai": 0}'::jsonb;$a$,
  $b$  v_cod boolean := v = '{"moyen": "especes", "delai": 0}'::jsonb;
  v_avant date := case when v_c.statut = 'livree' and v_c.mode_paiement = 'echeance' then v_c.echeance_le end;$b$,
  $a$  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)$a$,
  $b$  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)$b$,
  $a$ || '.', private.auteur());$a$,
  $b$ || '.'
          || case when v_c.echeance_le <> v_avant then ' L''échéance passe du ' || private.jour_dit(v_avant) || ' au ' || private.jour_dit(v_c.echeance_le) || '.' else '' end, private.auteur(),
          case when v_c.echeance_le <> v_avant then jsonb_build_object('echeance', jsonb_build_object('avant', v_avant, 'apres', v_c.echeance_le, 'raison', 'reglement')) end);$b$);

-- ---------------------------------------------------------------------
-- 2. La fiche propose de prévenir
-- ---------------------------------------------------------------------
-- Pendant 30 jours. Remise au comptoir aussi : c'est de son argent qu'on lui parle, pas du colis.
select pg_temp.retouche('private.a_dire_sur_la_fiche(public.commandes)',
  $a$  if p_c.sur_place then return; end if;$a$,
  $b$  return query select 'echeance'::text, (x.e ->> 'le')::timestamptz from (select private.echeance_changee(p_c, true) as e) x
                where (x.e ->> 'le')::timestamptz > now() - interval '30 days';
  if p_c.sur_place then return; end if;$b$);
select pg_temp.retouche('public.gestion_prevenir(uuid, text)',
  $a$    'reponse_par', private.reponse_au_telephone(v_c),$a$,
  $b$    'reponse_par', private.reponse_au_telephone(v_c),
    -- L'échéance déplacée : l'ancienne, la nouvelle et la raison, pour les écrire dans le message.
    'echeance', private.echeance_changee(v_c, true),$b$);
-- Le comptable corrige ce jour : il peut noter qu'il a prévenu le client, de cela seulement.
select pg_temp.retouche('public.gestion_noter_prevenu(uuid, text, text, text)',
  $a$  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', null);$a$,
  $b$  v_c := private.commande_a_gerer(p_boutique_id, p_numero, case when p_sujet = 'echeance' then '{proprietaire,admin,comptable,confirmateur,preparateur,vendeur}'
                                                                else '{proprietaire,admin,confirmateur,preparateur,vendeur}' end::text[], null);$b$);

-- ---------------------------------------------------------------------
-- 3. Le client le lit, avec la raison
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.dit_a_l_acheteur(public.commandes)',
  $a$  select jsonb_build_object($a$,
  $b$  select jsonb_build_object(
    -- Sa date de règlement n'est plus celle qu'il a lue (…_echeance_deplacee).
    'echeance_changee', private.echeance_changee(p_c, false),$b$);
