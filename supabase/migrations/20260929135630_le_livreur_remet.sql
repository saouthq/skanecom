-- =====================================================================
-- SkanEcom · Migration : CE QUE LE LIVREUR REMET, MÊME SUR UN ÉCHANGE
--            QUI SE RÈGLE PLUS TARD
-- =====================================================================
-- Un client professionnel échange contre moins cher, sa vente déjà
-- réglée : le livreur lui remet 57 dinars, le bordereau le dit. Mais
-- l'échange suit les conditions du client (« règle plus tard »), et
-- Encaissements ne regardait que les colis payés à la remise : les 57
-- avancés par le livreur ne lui étaient jamais comptés, ni sur la page,
-- ni dans son versement, ni au tableau de bord (essais au hasard de la
-- facture simple). Un colis passe par le livreur dès qu'il encaisse, ou
-- qu'il remet de l'argent.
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

-- L'argent de ce colis passe-t-il par le livreur ? Payé à la remise, ou un échange dont il remet l'écart au client.
create function private.par_livreur(p_c public.commandes)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_c.mode_livraison = 'domicile' and (p_c.mode_paiement = 'cod' or (p_c.echange_de is not null and private.a_remettre(p_c) > 0));
$$;
revoke execute on function private.par_livreur(public.commandes) from public, anon, authenticated, service_role;
-- Ce qu'il en doit à la boutique : ce qu'il a encaissé, moins ce qu'il a remis au client.
-- (en plpgsql, comme private.encaisse_de : relue à chaque colis, elle ajoutait une demi-seconde au mois en argent)
create function private.du_livreur(p_c public.commandes)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  return case when p_c.mode_paiement = 'cod' then p_c.total_millimes else 0 end - private.a_remettre(p_c);
end;
$$;
revoke execute on function private.du_livreur(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$and c.statut = 'livree' and c.mode_paiement = 'cod' and c.mode_livraison = 'domicile'$a$, $b$and c.statut = 'livree' and private.par_livreur(c)$b$,
  $a$sum(c.total_millimes - private.a_remettre(c))::bigint as total_millimes$a$, $b$sum(private.du_livreur(c))::bigint as total_millimes$b$,
  $a$'total_millimes', c.total_millimes - private.a_remettre(c), 'rendu_millimes'$a$, $b$'total_millimes', private.du_livreur(c), 'rendu_millimes'$b$);
select pg_temp.retouche('public.gestion_enregistrer_versement(uuid, text, text[], bigint, date, text, text, bigint)',
  $a$c.transporteur, c.total_millimes - private.a_remettre(c) as total_millimes$a$, $b$c.transporteur, private.du_livreur(c) as total_millimes, private.par_livreur(c) as par_livreur$b$,
  $a$v_commande.statut <> 'livree' or v_commande.mode_paiement <> 'cod' or v_commande.mode_livraison <> 'domicile'$a$, $b$v_commande.statut <> 'livree' or not v_commande.par_livreur$b$,
  $a$select p_boutique_id, v_id, c.id, c.total_millimes - private.a_remettre(c)$a$, $b$select p_boutique_id, v_id, c.id, private.du_livreur(c)$b$);
select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$private.a_remettre(c) as remis,$a$, $b$private.a_remettre(c) as remis, private.du_livreur(c) as du_livreur, c.echange_de,$b$,
  $a$(c.mode_paiement = 'cod' and c.mode_livraison = 'domicile') as par_livreur$a$, $b$private.par_livreur(c) as par_livreur$b$,
  -- (l'écart qu'il a remis est « rendu » sur la vente d'origine : livrée un autre mois, elle le compte seule, dans son mois)
  $a$sum(l.total_millimes - l.remis) filter$a$, $b$sum(l.du_livreur + case when l.remis > 0 and not exists (select 1 from livrees o where o.id = l.echange_de) then l.remis else 0 end) filter$b$,
  -- « Reçu 164,000 » pour 107 entrés : ce que le livreur a avancé n'est ni reçu, ni rendu par la boutique ; il le lui doit en moins.
  $a$'deduit_ici_millimes', t.deduit_ici)$a$, $b$'deduit_ici_millimes', t.deduit_ici,
           'remis_livreur_millimes', t.remis_livreur)$b$,
  $a$           coalesce(sum(l.deduit_ici), 0) as deduit_ici,$a$, $b$           coalesce(sum(l.deduit_ici), 0) as deduit_ici,
           coalesce(sum(l.remis) filter (where l.par_livreur and exists (select 1 from livrees o where o.id = l.echange_de)), 0) as remis_livreur,$b$);
select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
  $a$c.mode_paiement = 'cod' and c.mode_livraison = 'domicile'$a$, $b$private.par_livreur(c)$b$);
