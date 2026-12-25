-- =====================================================================
-- Un colis perdu par le livreur se dit perdu, et le client peut encore écrire
-- (alpha, clients N066 et nadia N095). CHE-2026-00002 : la boutique avait noté
-- « Colis perdu par le livreur, il ne reviendra pas », et la cliente lisait
-- « il est revenu à la boutique ». La réponse de Nadia disait « Répondez-moi
-- ici », sous une commande où plus rien ne s'écrivait.
--
-- 1. private.commande_pour_acheteur rend `colis_perdu` : « Mes commandes », le
--    suivi et la page d'une boutique fermée le lisent.
-- 2. Un message reste possible trente jours après qu'une commande est refusée,
--    perdue ou annulée, comme après sa livraison.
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

select pg_temp.retouche('private.commande_pour_acheteur(uuid, uuid)',
  $a$    'annulee_le',     case$a$,
  $b$    -- Refusée en base, mais il ne reviendra pas : le livreur l'a perdu.
    'colis_perdu',    c.statut = 'refusee' and c.colis_perdu_le is not null,
    'annulee_le',     case$b$);

select pg_temp.retouche('private.demande_refusee(public.commandes, text)',
  $a$    -- Un message : tant que la commande est en cours, et le mois qui suit sa livraison, si aucun bouton ne le dit mieux.$a$,
  $b$    -- Un message : tant que la commande est en cours, et le mois qui suit sa fin (livrée, refusée, perdue, annulée), si aucun bouton ne le dit mieux.$b$,
  $a$p_c.sur_place or p_c.statut in ('refusee', 'annulee') or (p_c.statut = 'livree'$a$,
  $b$p_c.sur_place or (p_c.statut in ('refusee', 'annulee') and coalesce(p_c.cloturee_at, '-infinity') < now() - interval '30 days') or (p_c.statut = 'livree'$b$);
