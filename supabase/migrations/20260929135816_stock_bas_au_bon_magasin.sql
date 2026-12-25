-- =====================================================================
-- L'ALERTE DE STOCK MÈNE AU BON MAGASIN (alpha, Mourad N083)
--   Aujourd'hui comptait le magasin du vendeur (« Toutes les 340 ») et menait
--   au catalogue, qui compte toute l'entreprise : une liste de 9. L'alerte mène
--   désormais à « Tout le stock », qui regarde déjà le magasin de la personne ;
--   et la base dit d'avance combien d'articles cette liste montrera
--   (public.gestion_etat_stock, filtres « bas » et « rupture ») : un article a
--   plusieurs déclinaisons, et la liste montre aussi ceux hors vitrine.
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

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$        'bas',      (select count(*) from pieces where stock > 0),$a$,
  $b$        'bas',      (select count(*) from pieces where stock > 0),
        -- Ce que « Tout le stock » montrera sous chaque filtre, à ce membre (…_stock_bas_au_bon_magasin).
        'articles', (select jsonb_build_object('bas', count(distinct x.produit_id) filter (where x.stock > 0), 'rupture', count(distinct x.produit_id) filter (where x.stock = 0))
                       from (select v.produit_id, v.seuil_alerte_stock as seuil, case when v_mien is null then v.stock else sl.quantite end as stock
                               from public.variantes v
                               left join public.stock_lieux sl on sl.boutique_id = v.boutique_id and sl.variante_id = v.id and sl.lieu_id = v_mien
                              where v_catalogue and v.boutique_id = p_boutique_id and v.actif) x
                      where x.stock = 0 or x.stock <= x.seuil),$b$);

-- L'écran Stock ne propose pas ce qui est sous son seuil sans rien vendre : il dit désormais combien, à la pièce près
-- (il le déduisait, et se trompait quand un article part vite bien au-dessus de son seuil).
select pg_temp.retouche('public.gestion_stock_tableau(uuid, uuid)',
  $a$          'a_commander', count(*) filter (where alerte and suggere > 0)::int,$a$,
  $b$          'bas_sans_vente', count(*) filter (where stock > 0 and stock <= seuil and not alerte)::int,
          'a_commander', count(*) filter (where alerte and suggere > 0)::int,$b$);
