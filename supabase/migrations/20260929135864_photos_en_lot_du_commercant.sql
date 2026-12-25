-- =====================================================================
-- Les photos d'un coup, par le commerçant lui-même
--
-- Vécu (testeurs, console N104) : dix articles importés en une fois, puis
-- dix fiches à ouvrir pour poser les photos, une par une. « C'est la partie
-- la plus longue de l'ouverture d'une boutique. » La console savait déjà
-- déposer un dossier de photos et le rapprocher du catalogue (…, C5) ; le
-- commerçant, non. Il a maintenant le même écran, sous « Importer un
-- fichier » : mêmes règles, même envoi, même « Retirer ces photos ».
--
-- Un seul moteur, deux portes, comme l'import du catalogue : les gestes sont
-- écrits une fois (private.lot_photos_ajouter, private.lot_photos_retirer),
-- la console et la boutique vérifient chacune qui demande.
-- =====================================================================

create function private.lot_photos_ajouter(p_acteur uuid, p_boutique_id uuid, p_lot uuid, p_produit_id uuid, p_variante_id uuid, p_chemin text, p_alt text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_slug    text;
  v_nouveau uuid;
  v_lot     plateforme.lots_photos;
  v_id      uuid;
begin
  if p_lot is null then
    raise exception 'Envoi sans lot : rechargez la page' using errcode = 'check_violation', hint = 'lot';
  end if;
  perform private.photos_produit(p_boutique_id, p_produit_id);
  select b.slug into v_slug from plateforme.boutiques b where b.id = p_boutique_id;
  if p_chemin is null or p_chemin not like v_slug || '/produits/' || p_produit_id::text || '/%' then
    raise exception 'Une photo de ce produit se range sous %/produits/%/', v_slug, p_produit_id
      using errcode = 'check_violation', hint = 'chemin';
  end if;
  if p_variante_id is not null and not exists (
    select 1 from public.variantes v
     where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id and v.id = p_variante_id) then
    raise exception 'Cette version n''est pas celle du produit' using errcode = 'check_violation', hint = 'variante';
  end if;
  if (select count(*) from public.produit_images i where i.boutique_id = p_boutique_id and i.produit_id = p_produit_id) >= private.photos_max() then
    raise exception 'Ce produit a déjà % photos', private.photos_max() using errcode = 'check_violation', hint = 'photos';
  end if;

  insert into plateforme.lots_photos (id, boutique_id, acteur) values (p_lot, p_boutique_id, p_acteur)
  on conflict (id) do nothing
  returning id into v_nouveau;
  if v_nouveau is not null then
    perform private.console_trace(p_acteur, p_boutique_id, 'catalogue.photos', p_lot::text, null, jsonb_build_object('lot', p_lot));
  end if;
  select * into v_lot from plateforme.lots_photos l where l.id = p_lot;
  if v_lot.boutique_id <> p_boutique_id or v_lot.retire_le is not null then
    raise exception 'Ce lot de photos est clos : rechargez la page' using errcode = 'check_violation', hint = 'lot';
  end if;

  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, position, lot_import)
  values (p_boutique_id, p_produit_id, p_variante_id, p_chemin, nullif(left(btrim(coalesce(p_alt, '')), 200), ''),
          (select coalesce(max(i.position) + 1, 0) from public.produit_images i
            where i.boutique_id = p_boutique_id and i.produit_id = p_produit_id),
          p_lot)
  returning id into v_id;
  return v_id;
end;
$$;

create function private.lot_photos_retirer(p_acteur uuid, p_boutique_id uuid, p_lot uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_lot       plateforme.lots_photos;
  v_produit   uuid;
  v_chemins   text[];
  v_produits  uuid[];
  v_orphelins text[];
begin
  select * into v_lot from plateforme.lots_photos l where l.id = p_lot and l.boutique_id = p_boutique_id for update;
  if v_lot.id is null then
    raise exception 'Lot de photos introuvable' using errcode = 'no_data_found', hint = 'lot';
  end if;
  if v_lot.retire_le is not null then
    raise exception 'Ces photos sont déjà retirées' using errcode = 'check_violation', hint = 'lot';
  end if;

  with retirees as (
    delete from public.produit_images i
     where i.boutique_id = p_boutique_id and i.lot_import = p_lot
    returning i.chemin, i.produit_id
  )
  select coalesce(array_agg(r.chemin), '{}'), coalesce(array_agg(distinct r.produit_id), '{}')
    into v_chemins, v_produits
    from retirees r;

  foreach v_produit in array v_produits loop
    perform private.photos_produit(p_boutique_id, v_produit);
    perform private.photos_ranger(p_boutique_id, v_produit);
  end loop;

  select coalesce(array_agg(distinct c), '{}') into v_orphelins
    from unnest(v_chemins) c
   where not exists (select 1 from public.produit_images i where i.chemin = c);

  update plateforme.lots_photos set retire_le = now(), retire_par = p_acteur where id = p_lot;
  perform private.console_trace(p_acteur, p_boutique_id, 'catalogue.photos_retirees', p_lot::text,
    jsonb_build_object('photos', cardinality(v_chemins), 'produits', cardinality(v_produits)), null);

  return jsonb_build_object('retirees', cardinality(v_chemins), 'produits', cardinality(v_produits), 'orphelins', to_jsonb(v_orphelins));
end;
$$;

revoke execute on function private.lot_photos_ajouter(uuid, uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke execute on function private.lot_photos_retirer(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- La console : la même chose qu'avant.
create or replace function public.console_ajouter_photo(p_acteur uuid, p_boutique_id uuid, p_lot uuid, p_produit_id uuid, p_variante_id uuid, p_chemin text, p_alt text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.lot_photos_ajouter(p_acteur, p_boutique_id, p_lot, p_produit_id, p_variante_id, p_chemin, p_alt);
end;
$$;

create or replace function public.console_retirer_lot_photos(p_acteur uuid, p_boutique_id uuid, p_lot uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.lot_photos_retirer(p_acteur, p_boutique_id, p_lot);
end;
$$;

-- La boutique : le propriétaire et l'administrateur, comme pour l'import du catalogue.
create function public.gestion_references(p_boutique_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return public.console_references(p_boutique_id);
end;
$$;

create function public.gestion_lots_photos(p_boutique_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return public.console_lots_photos(p_boutique_id);
end;
$$;

create function public.gestion_ajouter_photo_du_lot(p_boutique_id uuid, p_lot uuid, p_produit_id uuid, p_variante_id uuid, p_chemin text, p_alt text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return private.lot_photos_ajouter(auth.uid(), p_boutique_id, p_lot, p_produit_id, p_variante_id, p_chemin, p_alt);
end;
$$;

create function public.gestion_retirer_lot_photos(p_boutique_id uuid, p_lot uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return private.lot_photos_retirer(auth.uid(), p_boutique_id, p_lot);
end;
$$;

revoke execute on function public.gestion_references(uuid), public.gestion_lots_photos(uuid),
  public.gestion_ajouter_photo_du_lot(uuid, uuid, uuid, uuid, text, text), public.gestion_retirer_lot_photos(uuid, uuid) from public, anon;
grant execute on function public.gestion_references(uuid), public.gestion_lots_photos(uuid),
  public.gestion_ajouter_photo_du_lot(uuid, uuid, uuid, uuid, text, text), public.gestion_retirer_lot_photos(uuid, uuid) to authenticated;
