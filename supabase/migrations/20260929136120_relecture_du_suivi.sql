-- =====================================================================
-- Relecture du suivi : six choses vues en rejouant les histoires
-- =====================================================================
--
-- 1. Un client refuse son colis à la porte ; le livreur le perd sur le chemin du retour, la boutique le note. Le client
--    recevait « Le livreur a perdu votre colis… Appelez-nous pour la suite » et un e-mail « Vous la voulez toujours ? ».
--    Ce colis-là n'est plus son affaire : on ne lui écrit pas, et la fiche ne le propose pas.
-- 2. « 30,000 TND sur le site » s'affichait aussi pour un article retiré de la vitrine : le client ne voit aucun prix.
-- 3. Les retards : une commande dont le client n'a pas d'e-mail, dans une boutique sans SMS, comptait comme prévenue
--    alors que rien ne partait. Elle revenait à chaque heure et prenait la place d'un client à qui on pouvait écrire.
--    Et ceux qu'un tour n'a pas eu le temps d'envoyer se comptent au tour suivant : sans eux, la tâche ne rouvrait pas
--    la file, et le SMS attendait que la boutique ouvre son backoffice, le soir peut-être.
--    Deux passages en même temps (la tâche de l'heure et le bouton de la console) mettaient deux fois le même message
--    en file : le second passe son tour.
-- 4. « Réponse envoyée » se lisait sur la fiche après une seconde réponse que personne n'avait envoyée : le SMS de la
--    première comptait pour elle. Un message ne compte que s'il est né après ce qu'il doit dire.
-- 5. Annulée après son départ : pourquoi, quand le motif le dit (le colis n'est jamais arrivé, à la demande du client).
-- 6. « Je n'en veux plus », écrit le client d'un colis en retard ; dessous, la fiche proposait « Prévenez-le : son colis est
--    en retard ». Il le sait, il vient de l'écrire : c'est sa demande qui attend une réponse. La même règle que le message
--    automatique, qui se taisait déjà.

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

-- 1. Refusé à la porte, puis perdu
select pg_temp.retouche('private.commande_dit_la_suite()',
  $a$  -- Qui l'a refusée à la porte le sait ; perdue ensuite, il ne le sait pas.$a$,
  $b$  -- Qui l'a refusée à la porte le sait, et ce que devient ce colis ensuite n'est plus son affaire.$b$,
  $a$     and ((old.statut <> 'refusee' and new.refus_origine is distinct from 'client') or (old.colis_perdu_le is null and new.colis_perdu_le is not null))$a$,
  $b$     and new.refus_origine is distinct from 'client' and (old.statut <> 'refusee' or (old.colis_perdu_le is null and new.colis_perdu_le is not null))$b$);
select pg_temp.retouche('private.a_dire_sur_la_fiche(public.commandes)',
  $a$and (p_c.refus_origine is distinct from 'client' or p_c.colis_perdu_le is not null)$a$,
  $b$and p_c.refus_origine is distinct from 'client'$b$,
  -- 6. Il l'a écrit lui-même
  $a$      return query select 'retard'::text, (v_arrivee + 1)::timestamp at time zone 'Africa/Tunis';$a$,
  $b$      return query select 'retard'::text, (v_arrivee + 1)::timestamp at time zone 'Africa/Tunis'
                    where not exists (select 1 from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre in ('retard', 'plus_voulue'));$b$);

-- 2. Le prix du site, quand l'article y est
select pg_temp.retouche('private.prix_baisse(public.commandes, public.commande_lignes)',
  $a$    from public.variantes v left join public.prix_pro$a$,
  $b$    from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id and p.publie
    left join public.prix_pro$b$);

-- 3. Compté quand quelque chose attend de partir
select pg_temp.retouche('public.commandes_retards_prevenir(integer, timestamptz)',
  $a$not between 9 and 17 then return 0; end if;$a$,
  $b$not between 9 and 17 then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('commandes_retards_prevenir', 0)) then return 0; end if;$b$,
  $a$      v_n := v_n + 1;$a$,
  $b$      -- Ni e-mail, ni SMS : rien ne part, et ça ne prend la place de personne. La fiche le propose à l'équipe.
      continue when not exists (select 1 from public.courriels_commandes e where e.commande_id = v_c.id and e.evenement = 'retard')
                and not exists (select 1 from public.messages_commandes m where m.commande_id = v_c.id and m.evenement = 'retard');
      v_n := v_n + 1;$b$,
  $a$  return v_n;$a$,
  $b$  return v_n + (select count(*)::integer from public.messages_commandes m
                  where m.evenement = 'retard' and m.etat = 'a_envoyer' and m.prochain_essai <= now() and m.cree_le < now());$b$);
comment on function public.commandes_retards_prevenir(integer, timestamptz) is
  'Le lendemain de la date annoncée : met en file le message des colis encore en route, et rend combien de messages de retard sont à envoyer (ceux d''un tour d''avant compris). 0 avant 9 h et après 18 h.';

-- 4. Né avec ce qu'il doit dire, ou après (le geste et sa file s'écrivent à quelques instants l'un de l'autre)
select pg_temp.retouche('private.etat_prevenance(public.commandes, text, timestamptz)',
  $a$e.evenement = v_evenement and e.etat <> 'sans_adresse')$a$,
  $b$e.evenement = v_evenement and e.etat <> 'sans_adresse' and e.cree_le >= p_depuis - interval '1 minute')$b$,
  $a$m.evenement = v_evenement)$a$,
  $b$m.evenement = v_evenement and m.cree_le >= p_depuis - interval '1 minute')$b$);

-- 5. Pourquoi : la raison que la boutique a choisie d'abord, le colis perdu sinon
select pg_temp.retouche('private.annulation_dite(public.commandes)',
  $a$'cause', case when p_c.colis_perdu_le is not null then 'perdue' end)$a$,
  $b$'cause', case when p_c.motif_annulation like 'Annulée à la demande du client%' then 'plus_voulue'
                    when p_c.motif_annulation = 'Le colis n''est jamais arrivé' then 'jamais_arrivee'
                    when p_c.colis_perdu_le is not null then 'perdue' end)$b$);

-- Le réglage le dit pareil
update plateforme.reglages_catalogue
   set description_fr = 'Oui = le client reçoit un message quand son colis revient sans avoir été livré, ou quand le livreur l''a perdu ; jamais s''il l''a refusé lui-même. Et, par e-mail, quand un remboursement déjà annoncé est annulé. Non = rien ne part : c''est à vous de le lui dire.'
 where cle = 'commande.prevenir_echec';
