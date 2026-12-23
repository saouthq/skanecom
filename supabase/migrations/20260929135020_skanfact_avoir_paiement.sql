-- =====================================================================
-- SkanEcom — SKANFACT : UNE COMMANDE RÉGLÉE AVEC UN AVOIR SE FACTURE EN ENTIER
-- =====================================================================
--
-- L'avoir donné au retour a déjà réduit la première facture chez SkanFact, TVA comprise. Facturer
-- la commande suivante « remise déduite » la réduisait une seconde fois : la TVA était
-- sous-déclarée du montant de l'avoir.
--
-- Désormais la facture porte le prix entier, et l'avoir la règle, comme SkanFact fait déjà pour
-- ses propres bons d'achat : l'argent est rendu sur l'ancienne facture et encaissé sur la
-- nouvelle, du même montant et le même jour. C'est un envoi de plus, « avoir », qui part une fois
-- la commande livrée (avant, une annulation ou un refus rend l'avoir au client : rien à défaire).
-- SkanFact ne rend l'argent d'un retour qu'une fois : un avoir dépensé en plusieurs fois ne se
-- reporte seul que la première ; le reste se dit, avec le geste à faire.
create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;


-- ---------------------------------------------------------------------
-- Livrée : l'avoir dont le client s'est servi règle la facture
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.skanfact_suivre_commande()',
  $a$        null, case when new.statut = 'refusee' then 'Commande refusée à la livraison' else 'Commande annulée' end);
    end if;
  end if;$a$,
  $b$        null, case when new.statut = 'refusee' then 'Commande refusée à la livraison' else 'Commande annulée' end);
    end if;
  end if;
  if new.statut = 'livree' and private.regle_par_avoir(new) > 0 then
    perform private.skanfact_mettre(new.boutique_id, new.id, 'paiement', 'avoir');
  end if;$b$);

select pg_temp.retouche('public.gestion_skanfact_facturer(uuid, text)',
  $a$  perform private.skanfact_reglements(p_boutique_id, v_k.id);$a$,
  $b$  perform private.skanfact_reglements(p_boutique_id, v_k.id);
  if v_k.statut = 'livree' and private.regle_par_avoir(v_k) > 0 then
    perform private.skanfact_mettre(p_boutique_id, v_k.id, 'paiement', 'avoir');
  end if;$b$);


-- ---------------------------------------------------------------------
-- Ce que le serveur lit pour faire partir la file
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.skanfact_file(uuid, text)',
  -- La part réglée avec un avoir n'est pas l'encaissement de la commande : la facture porte toujours le sien.
  $a$                                    and p.genre = 'paiement' and p.etat <> 'annule'),$a$,
  $b$                                    and p.genre = 'paiement' and p.cle <> 'avoir' and p.etat <> 'annule'),
        -- L'avoir qui règle cette commande : son code, et le ou les retours dont il vient, chacun avec ce qu'il a rendu
        -- (« servi » : SkanFact en a déjà rendu l'argent pour une autre commande, il ne le fait qu'une fois).
        'avoir', case when e.genre = 'paiement' and e.cle = 'avoir' then jsonb_build_object('code', k.code_promo, 'retours', coalesce((
            select jsonb_agg(jsonb_build_object('commande', o.numero, 'cle', s.cle, 'etat', s.etat, 'corps', s.corps, 'montant', coalesce(s.montant_millimes, r.montant_millimes),
                     'servi', exists (select 1 from public.skanfact_envois a
                                       where a.boutique_id = e.boutique_id and a.id <> e.id and a.genre = 'paiement' and a.cle = 'avoir' and a.etat <> 'annule'
                                         and a.corps -> 'rendre' @> jsonb_build_array(jsonb_build_object('commande', o.numero, 'id', s.cle))))
                             order by s.cree_le, s.id)
              from public.commande_remboursements r
              join public.skanfact_envois s on s.boutique_id = r.boutique_id and s.remboursement_id = r.id and s.genre = 'retour' and s.etat <> 'annule' and s.entreprise = c.entreprise
              join public.commandes o on o.boutique_id = s.boutique_id and o.id = s.commande_id
             where r.boutique_id = k.boutique_id and r.code_promo_id = k.code_promo_id and r.mode = 'avoir'), '[]'::jsonb)) end,$b$,
  $a$          'frais', k.frais_livraison_millimes, 'remise', k.remise_millimes, 'total', k.total_millimes,$a$,
  $b$          'frais', k.frais_livraison_millimes, 'remise', k.remise_millimes, 'total', k.total_millimes, 'par_avoir', private.regle_par_avoir(k),$b$);


-- ---------------------------------------------------------------------
-- Ce que SkanFact ne sait pas reporter seul : dit, puis noté fait
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_skanfact(uuid)',
  $a$    'compteurs', jsonb_build_object($a$,
  $b$    -- Un avoir que SkanFact n'a pas pu reporter en entier : une somme à passer à la main, jusqu'à ce que quelqu'un dise « c'est noté ».
    'a_noter', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'commande', k.numero, 'regle', e.reponse -> 'avoir_regle') order by e.fait_le)
                           from public.skanfact_envois e join public.commandes k on k.boutique_id = e.boutique_id and k.id = e.commande_id
                          where e.boutique_id = p_boutique_id and e.etat = 'fait' and e.genre = 'paiement' and e.cle = 'avoir'
                            and e.reponse #> '{avoir_regle,reste}' is not null and e.reponse #> '{avoir_regle,reste,note_le}' is null), '[]'::jsonb),
    'compteurs', jsonb_build_object($b$);

create function public.gestion_skanfact_reste_note(p_boutique_id uuid, p_envoi uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,comptable}');
  update public.skanfact_envois e set reponse = jsonb_set(e.reponse, '{avoir_regle,reste,note_le}', to_jsonb(now()))
   where e.boutique_id = p_boutique_id and e.id = p_envoi and e.etat = 'fait' and e.genre = 'paiement' and e.cle = 'avoir'
     and e.reponse #> '{avoir_regle,reste}' is not null and e.reponse #> '{avoir_regle,reste,note_le}' is null
     and exists (select 1 from public.commandes c where c.boutique_id = e.boutique_id and c.id = e.commande_id and private.a_ma_portee(c.boutique_id, c.lieu_id));
  if not found then
    raise exception 'Cette somme est déjà notée' using errcode = 'check_violation', hint = 'change';
  end if;
end;
$$;
revoke execute on function public.gestion_skanfact_reste_note(uuid, uuid) from public, anon;
grant  execute on function public.gestion_skanfact_reste_note(uuid, uuid) to authenticated, service_role;
