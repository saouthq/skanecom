-- ============================================================================
-- LES CODES-BARRES — scanner au lieu de chercher
--
-- Joué le 30/11 sur DeWalt : réceptionner un carton de 40 pièces, c'est 40
-- fois chercher le nom dans la liste. Chaque déclinaison peut porter le
-- code-barres du fabricant (EAN-13, UPC…) ; le téléphone le lit (caméra) ou
-- une douchette le tape (clavier + Entrée), en réception, en inventaire, en
-- préparation et dans la recherche du catalogue.
--
-- Une référence (SKU) imprimée en code-barres se lit aussi : un code inconnu
-- est cherché parmi les références.
-- ============================================================================

alter table public.variantes
  add column code_barres text constraint variantes_code_barres check (code_barres ~ '^[0-9A-Za-z.\-]{4,40}$');
create unique index variantes_code_barres_idx on public.variantes (boutique_id, code_barres) where code_barres is not null;
comment on column public.variantes.code_barres is
  'Le code-barres du fabricant (EAN-13, UPC…), unique dans la boutique ; lu par la caméra ou une douchette.';

-- Les codes de la boutique : { variante_id: code } (les écrans de réception, d'inventaire, de préparation).
create function public.gestion_codes_barres(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((select jsonb_object_agg(v.id, v.code_barres) from public.variantes v
                    where v.boutique_id = p_boutique_id and v.code_barres is not null), '{}'::jsonb);
end;
$$;

-- Trouver la déclinaison d'un code lu : son code-barres, sinon sa référence.
create function public.gestion_trouver_code(p_boutique_id uuid, p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text := btrim(coalesce(p_code, ''));
begin
  perform private.catalogue_exige(p_boutique_id);
  if v_code = '' then
    return null;
  end if;
  return (select jsonb_build_object('variante_id', v.id, 'produit_id', p.id, 'produit', coalesce(p.nom_fr, p.nom_ar),
                                    'libelle', private.libelle_variante(v.boutique_id, v.produit_id, v.options),
                                    'sku', v.sku, 'stock', v.stock, 'actif', v.actif)
            from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
           where v.boutique_id = p_boutique_id and (v.code_barres = v_code or upper(v.sku) = upper(v_code))
           order by (v.code_barres = v_code) desc nulls last
           limit 1);
end;
$$;

-- Poser (ou retirer, null) le code-barres d'une déclinaison. La préparation
-- aussi : c'est elle qui a le carton en main à la réception.
create function public.gestion_enregistrer_code_barres(p_boutique_id uuid, p_variante_id uuid, p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code  text := nullif(btrim(coalesce(p_code, '')), '');
  v_autre text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  if not exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.id = p_variante_id) then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  if v_code is not null and v_code !~ '^[0-9A-Za-z.\-]{4,40}$' then
    raise exception 'Code-barres illisible : de 4 à 40 chiffres ou lettres' using errcode = 'check_violation', hint = 'code_barres';
  end if;
  select coalesce(p.nom_fr, p.nom_ar) || coalesce(' · ' || private.libelle_variante(v.boutique_id, v.produit_id, v.options), '')
    into v_autre
    from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
   where v.boutique_id = p_boutique_id and v.code_barres = v_code and v.id <> p_variante_id;
  if v_autre is not null then
    raise exception 'Ce code-barres est déjà celui de « % »', v_autre using errcode = 'unique_violation', hint = 'code_double';
  end if;
  update public.variantes set code_barres = v_code where boutique_id = p_boutique_id and id = p_variante_id;
end;
$$;

revoke execute on function public.gestion_codes_barres(uuid) from public, anon;
revoke execute on function public.gestion_trouver_code(uuid, text) from public, anon;
revoke execute on function public.gestion_enregistrer_code_barres(uuid, uuid, text) from public, anon;
grant execute on function public.gestion_codes_barres(uuid), public.gestion_trouver_code(uuid, text),
  public.gestion_enregistrer_code_barres(uuid, uuid, text) to authenticated;
