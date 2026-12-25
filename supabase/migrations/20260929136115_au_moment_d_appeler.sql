-- =====================================================================
-- Trois petites vérités de plus (alpha, clients N063, N078 ; lot « suivi »,
-- points 3 et 6).
--
-- · Un échange fait au comptoir et annulé dans la foulée (KHE-2027-00028 : le
--   vendeur s'est trompé de pièce, onze secondes) n'a jamais existé pour le
--   client : son compte ne le montre plus. L'historique de la boutique le
--   garde. S'il a une facture, elle reste chez lui, donc l'échange aussi.
-- · Une commande qui attend l'appel, dont un article coûte moins cher
--   aujourd'hui : l'équipe le voit au moment d'appeler (PHO-2026-00143 :
--   69 DT à la commande, 44 DT sur le site).
-- · Au suivi sans compte, « il vous répond » dit « par message, sur votre
--   téléphone » quand la boutique l'a réglé (commande.messages_reponse).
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

select pg_temp.retouche('public.mes_commandes(uuid, integer)',
  $a$                           where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())$a$,
  $b$                           where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
      -- L'échange du comptoir défait aussitôt : une erreur de saisie, pas une histoire du client.
      and not (c.echange_de is not null and c.sur_place and c.statut = 'annulee'
               and not exists (select 1 from public.factures f where f.boutique_id = c.boutique_id and f.commande_id = c.id))$b$);

-- La ligne au prix d'aujourd'hui, pour CE client (son prix de compte professionnel, le prix par quantité : le calcul du
-- panier, private.chiffre_sans_lots), si elle coûterait moins que dans la commande ; null sinon.
create function private.prix_baisse(p_c public.commandes, p_l public.commande_lignes)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_prix  bigint;
  v_total bigint;
begin
  if p_c.statut not in ('recue', 'a_arbitrer') or p_c.echange_de is not null or p_l.variante_id is null or p_l.lot_nom is not null then return null; end if;
  select case when private.comptes_pro_actif(p_c.boutique_id) and exists (select 1 from public.comptes_pro cp where cp.boutique_id = p_c.boutique_id and cp.client_id = p_c.client_id and cp.statut = 'valide')
              then least(coalesce(pp.prix_millimes, v.prix_millimes), v.prix_millimes) else v.prix_millimes end
    into v_prix
    from public.variantes v left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
   where v.boutique_id = p_c.boutique_id and v.id = p_l.variante_id and v.actif;
  if v_prix is null then return null; end if;
  v_total := least(v_prix * p_l.quantite, (
    select round(q.prix_millimes::numeric * p_l.quantite / q.quantite)::bigint from public.prix_quantite q
      join public.variantes v on v.boutique_id = q.boutique_id and v.produit_id = q.produit_id and v.id = p_l.variante_id
     where q.boutique_id = p_c.boutique_id and q.quantite <= p_l.quantite order by q.quantite desc limit 1));
  return case when v_total < p_l.total_ligne_millimes then v_total end;
end;
$$;
revoke execute on function private.prix_baisse(public.commandes, public.commande_lignes) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'stock_restant', v.stock,$a$, $b$'stock_restant', v.stock, 'au_prix_du_jour_millimes', private.prix_baisse(c, l),$b$);

select pg_temp.retouche('private.vue_du_suivi(uuid, uuid)',
  $a$when private.courriel_du_client(v_c) is not null then 'courriel' else$a$,
  $b$when private.courriel_du_client(v_c) is not null then 'courriel'
                       when coalesce((private.reglage(p_boutique_id, 'commande.messages_reponse') #>> '{}')::boolean, false)
                            and private.reglage(p_boutique_id, 'commande.messages_client') #>> '{}' in ('sms', 'whatsapp') then 'telephone' else$b$);
