-- =====================================================================
-- LA CARTE RENDUE, AU BON MAGASIN (alpha, Mourad N086, relecture). Une vente
-- de Sfax payée par carte, échangée à Gabès contre moins cher, l'écart rendu
-- sur la carte : le terminal qui rend est celui de Gabès, et Sfax portait la
-- ligne. Les espèces, elles, suivaient déjà le magasin de l'échange
-- (private.remboursement_de_caisse) : la carte prend la même règle.
--
-- Et une vente rendue sur la carte ne redevient pas « payée en espèces » :
-- le terminal aurait rendu 100 qu'il n'a jamais reçus, et le tiroir compterait
-- 100 qui n'y sont pas. On annule d'abord le remboursement.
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

select pg_temp.retouche('private.caisse_du_jour(uuid, uuid, date)',
  $a$                       join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
                      where r.boutique_id = p_boutique_id and r.mode = 'carte' and (p_lieu is null or c.lieu_id = p_lieu)$a$,
  $b$                       join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
                       -- D'un échange : le magasin où il s'est fait, pas celui de la première vente.
                       left join public.commandes e on e.boutique_id = r.boutique_id and e.id = r.echange_id and e.mode_livraison = 'retrait'
                      where r.boutique_id = p_boutique_id and r.mode = 'carte' and (p_lieu is null or coalesce(e.lieu_id, c.lieu_id) = p_lieu)$b$);

-- Ce que les cartes ont payé sur une vente et ses échanges, moins ce qui y est revenu.
create function private.reste_sur_carte(p_boutique_id uuid, p_commande_id uuid)
returns bigint
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  return (
    with recursive haut as (
      select c.id, c.echange_de from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id
      union
      select o.id, o.echange_de from haut h join public.commandes o on o.boutique_id = p_boutique_id and o.id = h.echange_de
    ), famille as (
      select h.id from haut h
      union
      select c.id from famille f join public.commandes c on c.boutique_id = p_boutique_id and c.echange_de = f.id
    )
    select coalesce(sum(case when c.paye_par = 'carte' and c.mode_paiement = 'cod' and c.statut = 'livree' then c.total_millimes else 0 end
                        - coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r
                                     where r.boutique_id = c.boutique_id and r.commande_id = c.id and r.mode = 'carte'), 0)), 0)::bigint
      from famille f join public.commandes c on c.boutique_id = p_boutique_id and c.id = f.id);
end;
$$;
revoke execute on function private.reste_sur_carte(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_paye_par(uuid, text, text, text)',
  $a$  update public.commandes set paye_par = p_paye_par$a$,
  $b$  if v_c.paye_par = 'carte' and p_paye_par <> 'carte' then
    perform private.verrouille_famille(p_boutique_id, p_numero);
    if private.reste_sur_carte(p_boutique_id, v_c.id) < v_c.total_millimes then
      raise exception 'De l''argent a déjà été rendu sur sa carte : annulez d''abord ce remboursement, puis changez le moyen de paiement' using errcode = 'check_violation', hint = 'paye_par';
    end if;
  end if;
  update public.commandes set paye_par = p_paye_par$b$);

-- « Il n'a payé que 50 par carte » : il en avait payé 100, et 50 y étaient déjà revenus.
select pg_temp.retouche('private.controle_rendu(public.commandes, text, bigint)',
  $a$'Rien de cette vente n''a été payé par carte : rendez l''argent autrement'$a$,
  $b$'Rien à rendre sur une carte pour cette vente : rendez l''argent autrement'$b$,
  $a$'Il n''a payé que ' || private.montant_lisible((d ->> 'carte_millimes')::bigint) || ' par carte : rendez l''argent autrement'$a$,
  $b$'Sur sa carte, on peut encore rendre ' || private.montant_lisible((d ->> 'carte_millimes')::bigint) || ', pas plus : changez la somme, ou rendez l''argent autrement'$b$);
