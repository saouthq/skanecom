-- =====================================================================
-- L'échange « Remise sur place », avec plusieurs magasins (alpha, Mourad
-- N079). Tarek, à Gabès, échange un disjoncteur contre un modèle que Gabès
-- n'a pas : accepté sans un mot, et la pièce sortait du stock de Sfax,
-- alors que le client repartait avec une pièce de Gabès, ou les mains
-- vides. La vente au comptoir, elle, le refuse depuis …_comptoir_du_magasin.
--
-- Même règle ici : sur place, on ne donne que ce que CE magasin a. L'écart
-- chiffré le dit pour chaque pièce, avec où sont les autres ; « À retirer au
-- magasin » et « Part chez le client » prennent toujours partout.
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

-- Le magasin où l'on se tient : le sien, celui qu'on a dit, celui de la commande, sinon celui qui sert.
create function private.lieu_de_l_echange(p_c public.commandes, p_choix text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if private.choix_lieux(p_c.boutique_id) is null then return p_c.lieu_id; end if;
  return coalesce(private.mon_lieu(p_c.boutique_id), private.lieu_du_comptoir(p_c.boutique_id, p_choix), p_c.lieu_id,
                  private.lieu_habituel(p_c.boutique_id, 'retrait', null));
end;
$$;
revoke execute on function private.lieu_de_l_echange(public.commandes, text) from public, anon, authenticated, service_role;

-- L'échange chiffré, vu de ce magasin : `ici`, et `ou` quand il n'y en a pas assez.
create function private.echange_vu_d_ici(p_boutique_id uuid, p_lieu_id uuid, p_ch jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_nouvelles jsonb;
begin
  select jsonb_agg(x.n || jsonb_build_object('ici', x.ici, 'disponible', (x.n ->> 'disponible')::boolean and x.ici >= (x.n ->> 'quantite')::integer)
                   || case when x.ici < (x.n ->> 'quantite')::integer
                           then jsonb_build_object('ou', private.ou_il_y_en_a(p_boutique_id, (x.n ->> 'variante_id')::uuid, p_lieu_id)) else '{}'::jsonb end order by x.rang)
    into v_nouvelles
    from (select n, rang,
                 -- (une pièce rendue et remise en vente à l'instant est ici)
                 coalesce((select s.quantite from public.stock_lieux s
                            where s.boutique_id = p_boutique_id and s.lieu_id = p_lieu_id and s.variante_id = (n ->> 'variante_id')::uuid), 0)
                 + coalesce((select sum((r ->> 'quantite')::integer) from jsonb_array_elements(p_ch -> 'rendues') r
                              where r ->> 'variante_id' = n ->> 'variante_id' and (r ->> 'remettre')::boolean), 0)::integer as ici
            from jsonb_array_elements(p_ch -> 'nouvelles') with ordinality y(n, rang)) x;
  return p_ch || jsonb_build_object('nouvelles', v_nouvelles, 'complet', not exists (select 1 from jsonb_array_elements(v_nouvelles) n where not (n ->> 'disponible')::boolean));
end;
$$;
revoke execute on function private.echange_vu_d_ici(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$coalesce((v_remise ->> 'frais')::boolean, false), v_cadeau, v_la);
$a$, $b$coalesce((v_remise ->> 'frais')::boolean, false), v_cadeau, v_la);
  -- Sur place, à plusieurs magasins : ce que ce magasin a, pas ce qui est à l'autre bout du pays.
  if v_mode = 'place' and private.choix_lieux(p_boutique_id) is not null then
    v_ch := private.echange_vu_d_ici(p_boutique_id, private.lieu_de_l_echange(v_c, v_remise ->> 'lieu'), v_ch);
  end if;
$b$,
  $a$  if not (v_ch ->> 'complet')::boolean then
$a$, $b$  if exists (select 1 from jsonb_array_elements(v_ch -> 'nouvelles') x where x ? 'ou') then
    raise exception 'Pas ici : %. Choisissez « À retirer au magasin », ou transférez la pièce d''abord',
      (select string_agg('« ' || (x ->> 'nom') || coalesce(' · ' || (x ->> 'libelle'), '') || ' », ' || (x ->> 'ou'), ' ; ') from jsonb_array_elements(v_ch -> 'nouvelles') x where x ? 'ou')
      using errcode = 'check_violation', hint = 'stock_lieu';
  end if;
  if not (v_ch ->> 'complet')::boolean then
$b$,
  $a$    v_lieu := coalesce(private.mon_lieu(p_boutique_id), private.lieu_du_comptoir(p_boutique_id, v_remise ->> 'lieu'), v_c.lieu_id);$a$,
  $b$    v_lieu := private.lieu_de_l_echange(v_c, v_remise ->> 'lieu');$b$);

-- L'écran compte les pièces du magasin où l'on se tient.
select pg_temp.retouche('public.gestion_echange(uuid, text)',
  $a$    'lieu', v_c.lieu_id);$a$, $b$    'lieu', v_c.lieu_id,
    'tous_les_lieux', private.choix_lieux(p_boutique_id),
    'ici', private.lieu_de_l_echange(v_c, null));$b$);
