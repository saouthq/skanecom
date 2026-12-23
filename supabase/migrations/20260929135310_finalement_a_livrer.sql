-- =====================================================================
-- FINALEMENT, À LIVRER (bêta, Slim S033, Hajer H036)
-- =====================================================================
-- Zohra, 72 ans, touche « Retrait en magasin · Gratuit » par erreur ; elle
-- habite loin et ne conduit pas. Ni elle ni la boutique ne pouvaient passer
-- sa commande en livraison : elle a écrit son adresse dans son nom, et la
-- boutique a annulé puis ressaisi.
--
-- Une commande à retirer, pas encore partie, peut maintenant être livrée :
-- une adresse, les frais du gouvernorat (ceux de la vitrine), et le stock
-- repris au lieu qui prépare les livraisons. Côté boutique, jusqu'à la
-- préparation (gestion_modifier_livraison) ; côté client, tant qu'elle
-- n'est pas confirmée (`mode` = « domicile » dans ses champs). Le client
-- en est prévenu comme d'un changement d'adresse (`quoi` = « livraison »).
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

-- Les frais de la vitrine pour cette commande (son montant, son poids). Une livraison offerte par un code le
-- reste ; offerte par le seuil ou par la zone, elle se rejuge. Null : la boutique n'y livre pas.
create function private.frais_a_domicile(p_c public.commandes, p_gouvernorat text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.codes_promo cp where cp.boutique_id = p_c.boutique_id and cp.id = p_c.code_promo_id and cp.type = 'livraison') then 0
    else public.frais_livraison_millimes(p_c.boutique_id, p_gouvernorat,
      p_c.sous_total_millimes - case when coalesce((private.reglage(p_c.boutique_id, 'livraison.seuil_apres_remise') #>> '{}')::boolean, false) then p_c.remise_millimes else 0 end,
      (select coalesce(sum(coalesce(v.poids_grammes, 0) * l.quantite), 0)::integer
         from public.commande_lignes l
         join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
        where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id))
  end;
$$;
revoke execute on function private.frais_a_domicile(public.commandes, text) from public, anon, authenticated, service_role;

-- « Retrait au magasin (Nabeul) » : ce qu'elle était, dit au client et dans l'historique.
create function private.retrait_lisible(p_c public.commandes)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'Retrait au magasin' || coalesce(' (' || (private.magasin_de_commande(p_c) ->> 'ville') || ')', '');
$$;
revoke execute on function private.retrait_lisible(public.commandes) from public, anon, authenticated, service_role;

-- Prise au magasin choisi pour la retirer : livrée, elle se prépare là où partent les livraisons de cette adresse.
-- (Quand elle suivait le lieu habituel, le déclencheur commandes_lieu_suit_adresse l'a déjà fait.)
create function private.lieu_des_livraisons(p_boutique_id uuid, p_commande_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_apres uuid;
  v_avant text;
  v_res   jsonb;
begin
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id;
  v_apres := private.lieu_habituel(p_boutique_id, 'domicile', v_c.livraison_gouvernorat);
  if v_c.lieu_id is null or v_apres is null or v_apres = v_c.lieu_id then return; end if;
  select x.nom into v_avant from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_c.lieu_id;
  v_res := private.deplace_commande(v_c, v_apres);
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, p_commande_id, v_c.statut, v_c.statut,
          'Lieu changé : ' || coalesce(v_avant, '—') || ' → ' || (v_res ->> 'lieu') || ', qui dessert la nouvelle adresse', private.auteur());
end;
$$;
revoke execute on function private.lieu_des_livraisons(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Côté boutique
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_modifier_livraison(uuid, text, jsonb, boolean, bigint)',
$a$  v_zone    text;
begin$a$,
$b$  v_zone    text;
  v_retrait boolean;
begin$b$,
$a$  if v_c.mode_livraison <> 'domicile' or v_c.sur_place then return jsonb_build_object('ok', false, 'raison', 'retrait'); end if;$a$,
$b$  -- Au comptoir, elle est déjà dans ses mains.
  if v_c.sur_place then return jsonb_build_object('ok', false, 'raison', 'retrait'); end if;
  v_retrait := v_c.mode_livraison = 'retrait';
  -- Un échange : ce que le client paie ou reçoit a été convenu avec son mode de remise.
  if v_retrait and v_c.echange_de is not null then return jsonb_build_object('ok', false, 'raison', 'echange'); end if;$b$,
$a$  v_frais := case when v_c.frais_livraison_millimes = 0$a$,
$b$  v_frais := case when v_retrait then private.frais_a_domicile(v_c, v_gouv) when v_c.frais_livraison_millimes = 0$b$,
$a$  v_avant := concat_ws(', ', v_c.livraison_ligne1, v_c.livraison_ligne2, concat_ws(' ', v_c.livraison_code_postal, v_c.livraison_ville),$a$,
$b$  v_avant := concat_ws(', ', case when v_retrait then private.retrait_lisible(v_c) end, v_c.livraison_ligne1, v_c.livraison_ligne2, nullif(concat_ws(' ', v_c.livraison_code_postal, v_c.livraison_ville), ''),$b$,
$a$  update public.commandes
     set livraison_ligne1$a$,
$b$  update public.commandes
     set mode_livraison = 'domicile', magasin = null, livraison_ligne1$b$,
$a$'Adresse changée : ' || coalesce$a$,
$b$case when v_retrait then 'À livrer, au lieu du retrait : ' else 'Adresse changée : ' end || coalesce$b$,
$a$'quoi', 'adresse', 'avant'$a$,
$b$'quoi', case when v_retrait then 'livraison' else 'adresse' end, 'avant'$b$,
$a$'lieu_avant', concat_ws$a$,
$b$'lieu_avant', case when v_retrait then v_avant else concat_ws$b$,
$a$where g.code = v_c.livraison_gouvernorat)),
$a$,
$b$where g.code = v_c.livraison_gouvernorat)) end,
$b$,
$a$  return jsonb_build_object('ok', true, 'enregistree', true, 'total_millimes'$a$,
$b$  if v_retrait then perform private.lieu_des_livraisons(p_boutique_id, v_c.id); end if;
  return jsonb_build_object('ok', true, 'enregistree', true, 'total_millimes'$b$);

-- ---------------------------------------------------------------------
-- Côté client
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.corrige_commande(public.commandes, jsonb, boolean, bigint)',
$a$  v_base    bigint;
  v_poids   integer;
$a$,
$b$  -- « La faire livrer plutôt ».
  v_livrer  boolean := p_c.mode_livraison = 'retrait' and not p_c.sur_place and coalesce(p_champs ->> 'mode', '') = 'domicile';
$b$,
$a$  if char_length(v_nom) not between 2 and 80$a$,
$b$  if v_livrer and p_c.echange_de is not null then return jsonb_build_object('ok', false, 'raison', 'echange'); end if;
  if char_length(v_nom) not between 2 and 80$b$,
$a$  if p_c.mode_livraison = 'domicile' and (p_champs ? 'recoit_nom'$a$,
$b$  if (p_c.mode_livraison = 'domicile' or v_livrer) and (p_champs ? 'recoit_nom'$b$,
$a$  v_adresse := p_c.mode_livraison = 'domicile' and coalesce(v_ligne1, v_ligne2, v_ville, v_gouv, v_cp) is not null;$a$,
$b$  v_adresse := v_livrer or (p_c.mode_livraison = 'domicile' and coalesce(v_ligne1, v_ligne2, v_ville, v_gouv, v_cp) is not null);$b$,
$a$    -- Un autre gouvernorat : les frais de la vitrine pour cette commande (son montant, son poids). Une
    -- livraison offerte par un code le reste ; offerte par le seuil ou par la zone, elle se rejuge.
$a$,
$b$    -- Un autre gouvernorat, ou livrée au lieu d'être retirée : les frais de la vitrine pour cette commande.
$b$,
$a$      if exists (select 1 from public.codes_promo cp where cp.boutique_id = p_c.boutique_id and cp.id = p_c.code_promo_id and cp.type = 'livraison') then
        v_frais := 0;
      else
        v_base := p_c.sous_total_millimes
                  - case when coalesce((private.reglage(p_c.boutique_id, 'livraison.seuil_apres_remise') #>> '{}')::boolean, false)
                         then p_c.remise_millimes else 0 end;
        select coalesce(sum(coalesce(v.poids_grammes, 0) * l.quantite), 0)::integer into v_poids
          from public.commande_lignes l
          join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
         where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id;
        v_frais := public.frais_livraison_millimes(p_c.boutique_id, v_gouv, v_base, v_poids);
      end if;
$a$,
$b$      v_frais := private.frais_a_domicile(p_c, v_gouv);
$b$,
$a$  v_avant := concat_ws(', ', p_c.contact_nom, p_c.livraison_ligne1,$a$,
$b$  v_avant := concat_ws(', ', p_c.contact_nom, case when v_livrer then private.retrait_lisible(p_c) end, p_c.livraison_ligne1,$b$,
$a$     set contact_nom = v_nom,$a$,
$b$     set mode_livraison = case when v_livrer then 'domicile' else mode_livraison end, magasin = case when v_livrer then null else magasin end, contact_nom = v_nom,$b$,
$a$case when v_lieu then 'adresse' else 'contact' end, 'par'$a$,
$b$case when v_livrer then 'livraison' when v_lieu then 'adresse' else 'contact' end, 'par'$b$,
$a$'lieu_avant', case when v_lieu$a$,
$b$'lieu_avant', case when v_livrer then private.retrait_lisible(p_c) when v_lieu$b$,
$a$  -- Dans Aujourd'hui et sur la liste, jusqu'à ce que la boutique l'ait vu.$a$,
$b$  if v_livrer then perform private.lieu_des_livraisons(p_c.boutique_id, p_c.id); end if;
  -- Dans Aujourd'hui et sur la liste, jusqu'à ce que la boutique l'ait vu.$b$);

-- Au suivi par numéro, l'adresse ne se lit pas en entier : la ville seulement, comme pour un changement d'adresse.
select pg_temp.retouche('private.changements_pour_acheteur(public.commandes, boolean)',
$a$when x.quoi not in ('adresse', 'contact') or p_complet then x.avant$a$,
$b$when x.quoi not in ('adresse', 'contact', 'livraison') or p_complet then x.avant$b$,
$a$when x.quoi not in ('adresse', 'contact') or p_complet then x.apres$a$,
$b$when x.quoi not in ('adresse', 'contact', 'livraison') or p_complet then x.apres$b$);
