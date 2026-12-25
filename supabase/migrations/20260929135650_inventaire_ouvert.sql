-- =====================================================================
-- Un inventaire laissé ouvert pendant que la boutique vend (alpha, Mourad
-- N081). Quinze casques comptés, justes ; un collègue en vend un ; on
-- confirme : la base remettait quinze, « 1 écart corrigé (+1) », et la
-- vente s'effaçait du stock. L'écran l'aurait dit en le rouvrant (« à
-- recompter, son stock a bougé depuis »), pas au moment de confirmer.
--
-- L'écran envoie maintenant ce qu'il attendait quand on a compté. Si le
-- stock a bougé depuis, cette ligne n'est pas corrigée : elle revient « à
-- recompter ». Le reste s'enregistre.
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

-- Le nom d'une version, comme l'écran la montre.
create function private.version_nommee(p_boutique_id uuid, p_variante_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  return (select coalesce(p.nom_fr, p.nom_ar) || coalesce(' ' || private.libelle_variante(v.boutique_id, v.produit_id, v.options), '')
            from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
           where v.boutique_id = p_boutique_id and v.id = p_variante_id);
end;
$$;
revoke execute on function private.version_nommee(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_inventaire_lieu(uuid, uuid, jsonb, text)',
  $a$p_note text DEFAULT NULL::text)$a$, $b$p_note text DEFAULT NULL::text, p_vus jsonb DEFAULT NULL::jsonb)$b$,
  $a$  v_pieces    integer := 0;
$a$, $b$  v_pieces    integer := 0;
  v_bouge     jsonb := '[]'::jsonb;
$b$,
  $a$    select coalesce((select s.quantite from public.stock_lieux s$a$, $b$    -- (une vente au même instant attend, ou nous l'attendons)
    perform 1 from public.variantes v where v.boutique_id = p_boutique_id and v.id = e.key::uuid for update;
    select coalesce((select s.quantite from public.stock_lieux s$b$,
  $a$      v_confirmes := v_confirmes + 1;
    else$a$, $b$      v_confirmes := v_confirmes + 1;
    elsif (p_vus ->> e.key)::integer <> v_la + v_reserve then
      v_bouge := v_bouge || to_jsonb(private.version_nommee(p_boutique_id, e.key::uuid));
    else$b$,
  $a$'manquent', '[]'::jsonb)$a$, $b$'manquent', '[]'::jsonb, 'a_recompter', v_bouge)$b$);
drop function public.gestion_inventaire_lieu(uuid, uuid, jsonb, text);
revoke execute on function public.gestion_inventaire_lieu(uuid, uuid, jsonb, text, jsonb) from public, anon;
grant  execute on function public.gestion_inventaire_lieu(uuid, uuid, jsonb, text, jsonb) to authenticated, service_role;

select pg_temp.retouche('public.gestion_inventaire(uuid, jsonb, text)',
  $a$p_note text DEFAULT NULL::text)$a$, $b$p_note text DEFAULT NULL::text, p_vus jsonb DEFAULT NULL::jsonb)$b$,
  $a$p_comptes, p_note);$a$, $b$p_comptes, p_note, p_vus);$b$,
  $a$  v_manquent  jsonb := '[]'::jsonb;
$a$, $b$  v_manquent  jsonb := '[]'::jsonb;
  v_bouge     jsonb := '[]'::jsonb;
$b$,
  $a$where v.boutique_id = p_boutique_id and v.id = e.key::uuid;
    if not found$a$, $b$where v.boutique_id = p_boutique_id and v.id = e.key::uuid for update;
    if not found$b$,
  $a$      v_confirmes := v_confirmes + 1;
    else$a$, $b$      v_confirmes := v_confirmes + 1;
    elsif (p_vus ->> e.key)::integer <> v_avant + v_reserve then
      v_bouge := v_bouge || to_jsonb(private.version_nommee(p_boutique_id, e.key::uuid));
    else$b$,
  $a$'manquent', v_manquent)$a$, $b$'manquent', v_manquent, 'a_recompter', v_bouge)$b$);
drop function public.gestion_inventaire(uuid, jsonb, text);
revoke execute on function public.gestion_inventaire(uuid, jsonb, text, jsonb) from public, anon;
grant  execute on function public.gestion_inventaire(uuid, jsonb, text, jsonb) to authenticated, service_role;
