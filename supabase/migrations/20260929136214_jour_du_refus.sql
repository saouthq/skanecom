-- =====================================================================
-- « REFUSÉE LE » : LE JOUR DU REFUS, PAS CELUI DU CLIC
--
-- Mourad N103 : « Livrée » demande le jour (…_livree_le), « Refusée à la
-- livraison » non. Un colis refusé en février, noté le 1er mars, comptait
-- dans les refus de mars, et sa course aussi. Et Encaissements l'écrivait
-- « refusé, rapporté » alors que le colis était encore chez le livreur
-- (réglage « Stock rendu au retour du colis »).
--
-- · Le refus prend son jour (aujourd'hui, si l'on ne dit rien) : mêmes
--   bornes que la livraison. L'heure n'est pas connue : midi. Le moment du
--   clic reste dans l'historique, qui dit les deux.
-- · Le stock d'un soir passé compte le colis refusé pas encore revenu : il
--   est dehors jusqu'à son retour, pas jusqu'à son refus. Sans cela, dater
--   un refus de février faisait disparaître ses pièces de l'inventaire.
-- · Encaissements dit où est le colis quand on le sait.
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


-- L'instant d'un refus : comme une livraison (private.instant_de_livraison), avec ses mots.
create function private.instant_du_refus(p_c public.commandes, p_jour date)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_jour > private.jour_tunis() then
    raise exception 'Un refus ne se note pas d''avance : le % n''est pas encore passé', private.jour_dit(p_jour)
      using errcode = 'check_violation', hint = 'jour';
  end if;
  if p_jour < private.jour_tunis(p_c.created_at) then
    raise exception 'La commande % est du % : elle n''a pas pu être refusée avant', p_c.numero, private.jour_dit(private.jour_tunis(p_c.created_at))
      using errcode = 'check_violation', hint = 'jour';
  end if;
  return private.instant_de_livraison(p_c, p_jour);
end;
$$;
revoke all on function private.instant_du_refus(public.commandes, date) from public, anon, authenticated;

drop function public.gestion_refuser(uuid, text, text, text, text);
create function public.gestion_refuser(p_boutique_id uuid, p_numero text, p_statut_attendu text, p_origine text, p_commentaire text default null, p_refusee_le date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande public.commandes;
  v_le       timestamptz;
begin
  if p_origine is null or p_origine not in ('client', 'livreur', 'injoignable', 'autre') then
    raise exception 'Dites d''où vient le refus : client, livreur, injoignable ou autre'
      using errcode = 'check_violation', hint = 'origine';
  end if;
  if char_length(coalesce(p_commentaire, '')) > 500 then
    raise exception 'Le commentaire compte 500 caractères au plus' using errcode = 'check_violation', hint = 'motif';
  end if;
  v_commande := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', p_statut_attendu);
  if v_commande.statut <> 'expediee' then
    raise exception 'Seule une commande expédiée peut être refusée à la livraison (celle-ci est « % »)', v_commande.statut
      using errcode = 'check_violation', hint = 'change';
  end if;
  v_le := private.instant_du_refus(v_commande, p_refusee_le);
  update public.commandes
     set statut = 'refusee', refus_origine = p_origine::public.origine_refus,
         refus_commentaire = nullif(btrim(p_commentaire), ''),
         -- Notée le lundi, refusée le samedi : elle était confirmée et partie ce jour-là au plus tard.
         cloturee_at = v_le, expediee_at = least(expediee_at, v_le), confirmee_at = case when confirmee_at > v_le then v_le else confirmee_at end
   where boutique_id = p_boutique_id and id = v_commande.id;
end;
$$;
revoke execute on function public.gestion_refuser(uuid, text, text, text, text, date) from public, anon;
grant execute on function public.gestion_refuser(uuid, text, text, text, text, date) to authenticated, service_role;

-- L'historique dit les deux jours : celui du refus, celui où on l'a noté.
select pg_temp.retouche('private.trace_statut_commande()',
  'coalesce(new.refus_commentaire, new.motif_annulation,',
  $b$coalesce(
              case when new.statut = 'refusee' and private.jour_tunis(new.cloturee_at) < private.jour_tunis()
                   then concat_ws('. ', 'Refusée le ' || private.jour_dit(private.jour_tunis(new.cloturee_at)) || ', notée le ' || private.jour_dit(private.jour_tunis()), new.refus_commentaire) end,
              new.refus_commentaire, new.motif_annulation,$b$);

-- Refusée ou annulée en route, une pièce est dehors tant que son mouvement de retour n'est pas écrit : la somme de ses
-- mouvements le dit seule. Livrée, elle est vendue ce jour-là.
select pg_temp.retouche('private.stock_au(uuid,timestamptz,uuid)',
  'and (c.cloturee_at is null or c.cloturee_at >= p_fin)',
  $b$and (c.cloturee_at is null or c.cloturee_at >= p_fin or c.statut in ('refusee', 'annulee'))$b$);

-- Où est le colis : rendu au stock, encore dehors, ou rien quand la boutique ne le suit pas.
select pg_temp.retouche('private.portes_sans_encaisser(uuid,text,uuid)',
  $a$when c.mode_paiement = 'echeance' then 'echeance' else 'echange' end)$a$,
  $b$when c.mode_paiement = 'echeance' then 'echeance' else 'echange' end,
                       'revenu', case when c.statut = 'refusee' then
                         case when not c.stock_reintegre then false
                              when (private.reglage(c.boutique_id, 'stock.retour_au_colis_revenu') #>> '{}')::boolean then true end end)$b$);
