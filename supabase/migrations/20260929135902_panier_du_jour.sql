-- ============================================================================
-- LE PANIER, AU PRIX DU JOUR — le panier vit dans le navigateur, avec le prix
-- vu à l'ajout. La promotion finie, il disait encore 116,000 ; la commande,
-- elle, comptait 145,500, sans un mot (alpha, clients N076). Et une ligne qui
-- ne savait pas son produit (« Commander à nouveau », le comparateur) ne
-- pouvait pas se relire au prix pro (clients N073).
--
-- public.panier_du_jour : ce qui manque (panier_stock), et pour chaque ligne
-- encore en vente son prix PUBLIC, ses prix par quantité, son produit et son
-- minimum. Jamais un prix pro : lui se demande à part, sous la session du pro
-- (public.mes_prix_pro).
--
-- public.recommander rend aussi le produit, et ne dit plus « disponible » une
-- pièce dont il reste moins que son minimum (la commande la refusait).
-- ============================================================================

create function public.panier_du_jour(p_boutique_id uuid, p_lignes jsonb, p_empreinte text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- D'abord ce qui manque : il refuse un panier illisible, et rend les prix échus de la boutique.
  v_manques jsonb := public.panier_stock(p_boutique_id, p_lignes, p_empreinte);
begin
  return jsonb_build_object(
    'manques', v_manques,
    'prix', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'variante_id', v.id, 'produit_id', v.produit_id, 'prix_millimes', v.prix_millimes, 'quantite_min', coalesce(v.quantite_min, 1),
               'paliers', (select coalesce(jsonb_agg(jsonb_build_object('quantite', q.quantite, 'prix_millimes', q.prix_millimes) order by q.quantite), '[]'::jsonb)
                             from public.prix_quantite q where q.boutique_id = v.boutique_id and q.produit_id = v.produit_id)
             ) order by v.id), '[]'::jsonb)
        from (select distinct x.variante_id from private.lignes_panier(p_lignes) x) l
        join public.variantes v on v.boutique_id = p_boutique_id and v.id = l.variante_id and v.actif
        join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id and p.publie));
end;
$$;
revoke execute on function public.panier_du_jour(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.panier_du_jour(uuid, jsonb, text) to service_role;

create function pg_temp.retouche(p_fonction regprocedure, variadic p_couples text[])
returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fonction);
  v_avant text; v_apres text; v_fois integer;
begin
  for i in 1 .. array_length(p_couples, 1) / 2 loop
    v_avant := p_couples[2 * i - 1]; v_apres := p_couples[2 * i];
    v_fois := (length(v_def) - length(replace(v_def, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_def := replace(v_def, v_avant, v_apres);
  end loop;
  execute v_def;
end;
$$;

select pg_temp.retouche('public.recommander(uuid, text)',
  $a$      'produit_slug', p.slug,$a$, $b$      'produit_id', p.id,
      'produit_slug', p.slug,$b$,
  $a$(v.actif and p.publie and v.stock > 0)$a$, $b$(v.actif and p.publie and v.stock > 0 and v.stock >= coalesce(v.quantite_min, 1))$b$);
