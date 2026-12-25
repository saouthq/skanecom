-- =====================================================================
-- CE QUE LE CLIENT LIT DE SON ARGENT, UNE FOIS QU'IL LUI EST REVENU
--
-- 1. PAYER, RENDRE, PUIS PAYER DE NOUVEAU
--
-- Laissé par la relecture de « Il a déjà payé » : Ridha paie 40 dinars, on
-- les lui rend, il paie de nouveau 40, et la commande s'annule. Son suivi
-- additionnait tout ce qu'on lui avait un jour rendu : « Sur les 80 dinars
-- que vous aviez réglés, 40 vous ont déjà été rendus », puis « Les 80 dinars
-- que vous aviez réglés vous ont été rendus ». Il n'en a jamais versé que 40
-- à la fois, et il en cherche 40 autres.
--
-- Ce qu'on lui dit commence à son dernier paiement : ce qui lui est revenu
-- avant appartient à une histoire finie. Rendu en deux fois (la carte, puis
-- les espèces), tout est après, et tout se dit.
--
-- 2. LA FACTURE D'UNE COMMANDE ANNULÉE : « AUJOURD'HUI » LE DIT
--
-- La feuille est figée, et c'est voulu (…_facture_figee) ; à côté, une phrase
-- dit où en est le règlement aujourd'hui (private.reglement_du_jour). Elle ne
-- savait pas que la commande était annulée ou refusée : tant que l'avoir
-- n'était pas fait, le client lisait « à régler par chèque » pour des pièces
-- qu'il n'a plus, ou « Réglée par virement », sans un mot de l'argent qui
-- l'attend.
--
-- Deux clés de plus : l'étape de la commande, et ce qui reste à lui rendre.
-- L'application d'avant les ignore.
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

select pg_temp.retouche('private.dit_a_l_acheteur(public.commandes)',
  $a$r.annule_motif = 'rendu'), 0)::bigint$a$,
  $b$r.annule_motif = 'rendu'
         -- (une erreur de saisie, un chèque impayé : ce n'était pas un paiement)
         and r.annule_le > (select max(x.created_at) from public.reglement_commandes xc join public.reglements x on x.boutique_id = xc.boutique_id and x.id = xc.reglement_id
                             where xc.boutique_id = p_c.boutique_id and xc.commande_id = p_c.id and coalesce(x.annule_motif, 'rendu') = 'rendu')), 0)::bigint$b$);

select pg_temp.retouche('private.reglement_du_jour(public.commandes)',
  $a$'payee', p_c.statut_paiement = 'paye')$a$,
  $b$'payee', p_c.statut_paiement = 'paye', 'statut', p_c.statut, 'a_rendre_millimes', private.a_rendre(p_c))$b$);
