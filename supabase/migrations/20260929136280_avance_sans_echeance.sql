-- =====================================================================
-- PAYÉE D'AVANCE, UNE COMMANDE N'A PAS D'ÉCHÉANCE
--
-- Deux chantiers se croisent : « Il a déjà payé » (…_il_a_deja_paye) range la
-- commande parmi celles qui se règlent à la boutique, « comptant » ; et
-- l'échéance déplacée ou rappelée (…_echeance_deplacee, …_rappel_echeance)
-- parle à toutes celles-là. Livrée, la commande de Ridha prenait donc une
-- échéance : le jour de sa livraison.
--
-- Vu ensemble (tirage au hasard de gestes d'argent, relecture du 24/12) :
--   · on corrige « Livrée le » : l'historique, le journal et, dès qu'il reste
--     quelque chose à payer, son compte lui disaient que sa date de règlement
--     avait changé. Il n'en a jamais eu ;
--   · son paiement défait après la livraison (chèque impayé, erreur de
--     saisie) : « à régler en espèces, avant le 12 décembre », un jour déjà
--     passé, et le rappel « votre échéance est passée » partait tout seul là
--     où la boutique l'a allumé.
--
-- Sans date, tout cela se tait, partout à la fois. Ce qu'il doit encore reste
-- dans Encaissements, « à régler ». Si la direction lui accorde ensuite 30 ou
-- 60 jours, ou une date, c'est une vraie échéance : elle compte.
--
-- Et le paiement défait, deux endroits disaient encore « déjà payée » : la
-- liste des colis « portés sans rien à encaisser », quand on note le versement
-- du livreur, et la colonne « Paiement » du tableur de la comptable. Elle n'est
-- payée d'avance que tant que l'argent est là.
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

select pg_temp.retouche('private.commande_reglement()',
  $a$    new.echeance_le := case when new.statut = 'livree'
$a$,
  $b$    -- (payée d'avance, « comptant » : il n'y a jamais eu de date convenue)
    new.echeance_le := case when new.statut = 'livree' and not (new.payee_avance and new.reglement_delai = 0)
$b$);

-- Le versement du livreur : « déjà payée à la boutique », ou « se règle plus tard ».
select pg_temp.retouche('private.portes_sans_encaisser(uuid, text, uuid)',
  $a$when c.payee_avance then 'avance'$a$, $b$when c.payee_avance and private.doit_encore(c) = 0 then 'avance'$b$);
-- Le tableur : « Payée d'avance », ou « À échéance » (une part reçue d'avance reste dite, « Réglé » donne la somme).
select pg_temp.retouche('private.paiement_lisible(public.commandes)',
  $a$when p_c.payee_avance then 'avance'$a$, $b$when p_c.payee_avance and p_c.regle_millimes > 0 then 'avance'$b$);
