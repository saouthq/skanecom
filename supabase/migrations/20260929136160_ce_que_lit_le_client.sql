-- =====================================================================
-- Ce que lit le client : une commande se raconte de la même façon partout.
--
-- Relecture des textes, commande par commande, au compte, au suivi, dans
-- l'e-mail, au téléphone et sur la page de fin :
--  · payée en ligne puis remboursée, son compte disait « Vous ne devez
--    rien », comme si elle n'avait jamais été payée ; un acompte rendu
--    disparaissait de la même façon ;
--  · réglée avec un avoir puis annulée, l'avoir valait de nouveau sa somme,
--    et personne ne le disait ;
--  · le livreur appelle la personne qui reçoit le colis, et l'acheteur
--    lisait « il vous appellera » ;
--  · l'acheteur sans compte était envoyé vers un compte qu'il n'a pas ;
--  · le SMS d'une commande annulée en route ne disait pas de refuser le
--    colis s'il arrive ;
--  · « ce colis tarde » restait « sans réponse » sur une commande annulée
--    ou livrée ;
--  · la page de fin, rouverte plus tard, ne savait pas ce qu'était devenue
--    la commande ;
--  · annulée en route puis déclarée perdue par le livreur, on lui disait
--    encore de refuser le colis s'il arrive ;
--  · et la fiche de la boutique promettait l'avoir revenu, même périmé.
-- Aucune boutique ne change de comportement : on dit mieux ce qui est déjà
-- arrivé. Les clés s'ajoutent : une application d'avant ne les lit pas.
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
-- 1. Les mêmes faits pour tous les textes
-- ---------------------------------------------------------------------
-- L'avoir qui l'a réglée ne se dépense plus : sa date est passée, ou la boutique l'a arrêté. Le client le lit une
-- fois la commande finie, la boutique le sait avant de l'annuler.
create function private.avoir_arrete(p_c public.commandes)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.codes_promo p
                  where p.boutique_id = p_c.boutique_id and p.id = p_c.code_promo_id and p.avoir and (not p.actif or p.fin <= now()));
$$;
revoke all on function private.avoir_arrete(public.commandes) from public, anon, authenticated, service_role;

-- Lu aussi au suivi SANS compte (un numéro et un téléphone suffisent) : des sommes et des oui ou non,
-- jamais un nom, un numéro, ni le code d'un avoir.
create function private.dit_a_l_acheteur(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    -- Payée en ligne, puis rendue par la boutique : « payee_en_ligne » est alors faux, et ne le dit plus.
    'remboursee', p_c.mode_paiement = 'konnect' and p_c.statut_paiement = 'rembourse',
    -- Son acompte ou son virement, rendu : il a quitté « regle_millimes ». Une erreur de saisie ou un
    -- chèque impayé n'a rien rendu à personne.
    'avance_rendue_millimes', case when p_c.statut in ('annulee', 'refusee') then coalesce((
      select sum(rc.montant_millimes) from public.reglement_commandes rc
        join public.reglements r on r.boutique_id = rc.boutique_id and r.id = rc.reglement_id
       where rc.boutique_id = p_c.boutique_id and rc.commande_id = p_c.id and r.annule_motif = 'rendu'), 0)::bigint else 0 end,
    -- L'avoir qu'elle avait dépensé est revenu dessus (private.avoir_solde ne compte pas ces commandes).
    'avoir_revenu_millimes', case when p_c.statut in ('annulee', 'refusee') then private.regle_par_avoir(p_c) else 0 end,
    -- Mais il ne se dépense plus : on ne le lui propose pas.
    'avoir_arrete', p_c.statut in ('annulee', 'refusee') and private.avoir_arrete(p_c),
    -- Le livreur l'a perdu, qu'elle soit revenue sans être livrée ou annulée en route : il n'arrivera plus.
    'colis_perdu', p_c.statut in ('annulee', 'refusee') and p_c.colis_perdu_le is not null,
    -- Quelqu'un d'autre reçoit le colis ; et c'est lui que le livreur appelle, si l'on a laissé son numéro.
    'autre_recoit', p_c.mode_livraison = 'domicile' and nullif(btrim(p_c.livraison_nom), '') is not null,
    'autre_appele', p_c.mode_livraison = 'domicile' and nullif(btrim(p_c.livraison_telephone), '') is not null
                      and p_c.livraison_telephone is distinct from p_c.contact_telephone);
$$;
revoke all on function private.dit_a_l_acheteur(public.commandes) from public, anon, authenticated, service_role;

-- Le compte, et le suivi sans compte
select pg_temp.retouche('private.commande_pour_acheteur(uuid, uuid)',
  $a$|| private.reprise_pour_acheteur(c)
$a$, $b$|| private.reprise_pour_acheteur(c)
    -- Ce qui lui a été rendu, et qui reçoit le colis (…_ce_que_lit_le_client).
    || private.dit_a_l_acheteur(c)
$b$);

-- La page de fin s'ouvre encore trente jours : partie, livrée ou annulée, elle raconte la commande comme le suivi.
select pg_temp.retouche('public.commande_suivie(uuid, text, text)',
  $a$    'attend_pieces', c.en_attente_arrivage,$a$,
  $b$    'etat', case when c.statut in ('expediee', 'livree', 'refusee', 'annulee') then private.vue_du_suivi(c.boutique_id, c.id) - 'lignes' end,
    'attend_pieces', c.en_attente_arrivage,$b$);

-- L'e-mail : avec les mêmes faits, et s'il a un compte où lire sa commande
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$'magasin', private.magasin_de_commande(v_c)),$a$,
  $b$'magasin', private.magasin_de_commande(v_c), 'compte', private.commande_a_compte(v_c)) || private.dit_a_l_acheteur(v_c),$b$);

-- Le SMS ou WhatsApp : pour qui n'a pas donné d'e-mail, c'est le seul message. Le motif, lui, reste au compte.
select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$'magasin', case when v_c.magasin is not null then private.magasin_de_commande(v_c) end));$a$,
  $b$'magasin', case when v_c.magasin is not null then private.magasin_de_commande(v_c) end,
                                     'payee_en_ligne', v_c.mode_paiement = 'konnect' and v_c.statut_paiement = 'paye',
                                     'annulation', private.annulation_dite(v_c) - 'motif', 'compte', private.commande_a_compte(v_c))
                  || private.dit_a_l_acheteur(v_c));$b$);

-- La fiche de la boutique : avant d'annuler, elle sait si l'avoir qui revient se dépensera encore.
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'par_avoir_millimes', private.regle_par_avoir(c),$a$,
  $b$'par_avoir_millimes', private.regle_par_avoir(c), 'avoir_arrete', private.avoir_arrete(c),$b$);

-- ---------------------------------------------------------------------
-- 2. « Ce colis tarde » n'attend plus de réponse une fois la commande finie
-- ---------------------------------------------------------------------
-- La relance avait déjà cette règle : servie, elle se ferme ; ses mots, eux, deviennent un message à la
-- suite de celui qui attend. La même règle pour toutes, écrite une fois.
create function private.demandes_servies(p_boutique_id uuid, p_commande_id uuid, p_genres text[], p_mots_gardes text[], p_par uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.commande_demandes;
begin
  for v_d in select * from public.commande_demandes d
              where d.boutique_id = p_boutique_id and d.commande_id = p_commande_id and d.genre = any (p_mots_gardes)
                and d.traitee_le is null and nullif(btrim(d.message), '') is not null
              order by d.cree_le, d.id for update loop
    update public.commande_demandes d
       set message = left(case when d.cree_le < v_d.cree_le then concat_ws(E'\n', d.message, v_d.message) else concat_ws(E'\n', v_d.message, d.message) end, 2000)
     where d.boutique_id = p_boutique_id and d.commande_id = p_commande_id and d.genre = 'message' and d.traitee_le is null;
    if not found then
      update public.commande_demandes d set genre = 'message' where d.boutique_id = p_boutique_id and d.id = v_d.id;
    end if;
  end loop;
  update public.commande_demandes d set traitee_le = now(), traitee_par = p_par
   where d.boutique_id = p_boutique_id and d.commande_id = p_commande_id and d.genre = any (p_genres) and d.traitee_le is null;
end;
$$;
revoke all on function private.demandes_servies(uuid, uuid, text[], text[], uuid) from public, anon, authenticated, service_role;

create or replace function private.relance_servie()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande uuid := case when tg_table_name = 'commandes' then new.id else (to_jsonb(new) ->> 'commande_id')::uuid end;
  v_statut   text := case when tg_table_name = 'commandes' then to_jsonb(new) ->> 'statut' end;
  v_equipe   uuid := (select m.user_id from plateforme.membres m where m.boutique_id = new.boutique_id and m.user_id = auth.uid());
  v_genres   text[] := '{relance,correction}';
  v_mots     text[] := '{relance}';
begin
  if v_statut in ('livree', 'refusee', 'annulee') then
    -- « Il tarde », « marquée livrée, je n'ai rien reçu » : la commande vient de finir, la question est tombée.
    -- (« Rien reçu » se dit d'une commande livrée : ouverte ici, elle date d'avant une livraison défaite.)
    v_genres := v_genres || '{a_corriger,a_annuler,plus_voulue,retard,non_recue}'::text[];
    v_mots := v_mots || '{retard,non_recue}'::text[];
  end if;
  -- Il l'annule lui-même : il n'attend plus rien, même pas une réponse à ses mots.
  if v_statut = 'annulee' and v_equipe is null and exists (select 1 from public.clients k where k.boutique_id = new.boutique_id and k.user_id = auth.uid()) then
    v_genres := v_genres || '{message}'::text[];
    v_mots := '{}';
  end if;
  perform private.demandes_servies(new.boutique_id, v_commande, v_genres, v_mots, v_equipe);
  return null;
end;
$$;

-- Celles qui attendent encore sur une commande finie : la même règle, une fois. « Rien reçu » d'une commande
-- livrée reste ouvert : c'est à la boutique d'y répondre.
do $$
declare
  v record;
begin
  for v in select d.boutique_id, d.commande_id, array_agg(distinct d.genre) as genres
             from public.commande_demandes d
             join public.commandes c on c.boutique_id = d.boutique_id and c.id = d.commande_id
            where d.traitee_le is null
              and ((d.genre = 'retard' and c.statut in ('livree', 'refusee', 'annulee')) or (d.genre = 'non_recue' and c.statut in ('refusee', 'annulee')))
            group by d.boutique_id, d.commande_id loop
    perform private.demandes_servies(v.boutique_id, v.commande_id, v.genres, v.genres, null);
  end loop;
end;
$$;
