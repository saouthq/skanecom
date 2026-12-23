-- =====================================================================
-- LE RYTHME DES VENTES D'UNE BOUTIQUE JEUNE (bêta, Slim S016)
-- =====================================================================
-- « À commander : 4 qui ne tiendront pas trois semaines », puis en dessous
-- « 1 vendu en 60 j · ≈ 119 j ». Deux fautes.
--   1. Le rythme divisait par soixante jours une boutique de dix : une
--      pièce vendue en dix jours comptait pour une en deux mois. Il se
--      compte sur les jours où l'article était là (sa première entrée en
--      stock, sinon sa première vente), quatorze au moins : sur trois
--      jours, une vente ne dit rien.
--   2. Les quatre étaient sous leur seuil d'alerte, pas sur le point de
--      manquer. `bientot` compte ceux qui ne tiendront pas ; le reste est
--      « sous le seuil d'alerte », et l'écran le dit.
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

select pg_temp.retouche('public.gestion_stock_tableau(uuid, uuid)',
  $a$               p.created_at) as en_stock_depuis$a$, $b$               p.created_at) as en_stock_depuis,
             coalesce((select min(m.created_at) from public.stock_mouvements m where m.boutique_id = v.boutique_id and m.variante_id = v.id), p.created_at) as connu_depuis$b$,
  $a$             max(c.created_at) as derniere$a$, $b$             min(c.created_at) as premiere, max(c.created_at) as derniere$b$,
  $a$             coalesce(ve.vendus, 0) / 60.0 as par_jour$a$, $b$             j.jours, coalesce(ve.vendus, 0) / j.jours::numeric as par_jour$b$,
  $a$        left join res on res.variante_id = t.id$a$, $b$        left join res on res.variante_id = t.id
        cross join lateral (select least(60, greatest(14, ceil(extract(epoch from now() - least(t.connu_depuis, ve.premiere)) / 86400)))::integer as jours) j$b$,
  $a$          'en_commande', count(*)$a$, $b$          -- Ceux qui manqueront vraiment, au rythme des ventes ; les autres sont sous leur seuil d'alerte.
          'bientot', count(*) filter (where alerte and suggere > 0 and stock > 0 and par_jour > 0 and stock / par_jour < 21)::int,
          'en_commande', count(*)$b$,
  $a$floor(stock / par_jour)::int end$a$, $b$floor(stock * jours::numeric / vendus)::int end$b$,
  $a$'vendus', vendus, 'attendent'$a$, $b$'vendus', vendus, 'jours', jours, 'attendent'$b$);
