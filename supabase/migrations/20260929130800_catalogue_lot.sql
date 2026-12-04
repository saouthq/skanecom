-- =====================================================================
-- SkanEcom · les gestes groupés du catalogue (Skander, 04/12)
-- =====================================================================
-- Mettre trente produits en vitrine, ranger une gamme dans un rayon, poser
-- une marque oubliée : il fallait ouvrir chaque fiche. Depuis la liste du
-- catalogue, on coche (ou on prend toute la liste filtrée) et on fait le
-- geste une fois :
--   · publier  — en vitrine (ceux sans déclinaison en vente restent en
--                brouillon : la base dit lesquels) ;
--   · brouillon — retirés de la vitrine ;
--   · avant / pas_avant — mis en avant à l'accueil, ou plus ;
--   · rayon    — rangés dans un rayon (ou « sans rayon ») ;
--   · marque   — une marque posée (ou retirée).
-- (Les prix passent par « Prix en série », la suppression par la fonction
-- d'un produit, une à une : leurs règles restent les leurs.)
--
-- Chaque geste groupé est gardé avec, pour chaque produit, sa valeur d'avant
-- et d'après : il s'annule pendant 24 heures. Un produit retouché depuis
-- (sa valeur n'est plus celle que le geste a posée) n'est pas touché, et
-- l'annulation le dit. La propriétaire et les administrateurs.
-- =====================================================================

create table public.catalogue_lots (
  id          uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  geste       text not null check (geste in ('publier', 'brouillon', 'avant', 'pas_avant', 'rayon', 'marque')),
  libelle     text not null check (char_length(libelle) <= 300),
  produits    integer not null check (produits >= 0),
  auteur_id   uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  annule_le   timestamptz,
  annule_par  uuid references auth.users (id) on delete set null,
  unique (boutique_id, id)
);
create index catalogue_lots_boutique_idx on public.catalogue_lots (boutique_id, created_at desc);
comment on table public.catalogue_lots is
  'Chaque geste groupé du catalogue (vitrine, mise en avant, rayon, marque) : ce qu''il a touché, qui, quand ; annulable 24 heures.';
create trigger catalogue_lots_boutique_immuable before update of boutique_id on public.catalogue_lots
  for each row execute function private.boutique_immuable();
alter table public.catalogue_lots enable row level security;
create policy "catalogue_lots : l'équipe lit ceux de sa boutique"
  on public.catalogue_lots for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.catalogue_lots from anon, authenticated;
grant select on public.catalogue_lots to authenticated;

create table public.catalogue_lot_lignes (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  lot_id      uuid not null,
  produit_id  uuid not null,
  avant       text,
  apres       text,
  primary key (lot_id, produit_id),
  foreign key (boutique_id, lot_id) references public.catalogue_lots (boutique_id, id) on delete cascade,
  foreign key (boutique_id, produit_id) references public.produits (boutique_id, id) on delete cascade
);
create index catalogue_lot_lignes_produit_idx on public.catalogue_lot_lignes (boutique_id, produit_id);
comment on table public.catalogue_lot_lignes is
  'Les produits d''un geste groupé : la valeur d''avant et celle posée (texte : true/false, l''id du rayon, la marque), pour l''annuler.';
create trigger catalogue_lot_lignes_boutique_immuable before update of boutique_id on public.catalogue_lot_lignes
  for each row execute function private.boutique_immuable();
alter table public.catalogue_lot_lignes enable row level security;
create policy "catalogue_lot_lignes : l'équipe lit celles de sa boutique"
  on public.catalogue_lot_lignes for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.catalogue_lot_lignes from anon, authenticated;
grant select on public.catalogue_lot_lignes to authenticated;

-- La valeur d'un produit que touche un geste, en texte (pour comparer et rendre).
create function private.lot_valeur(p public.produits, p_geste text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_geste in ('publier', 'brouillon') then p.publie::text
    when p_geste in ('avant', 'pas_avant') then p.mis_en_avant::text
    when p_geste = 'rayon' then p.categorie_id::text
    when p_geste = 'marque' then p.marque
  end
$$;
revoke execute on function private.lot_valeur(public.produits, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Le geste groupé
-- ---------------------------------------------------------------------
create function public.gestion_catalogue_lot(p_boutique_id uuid, p_produits uuid[], p_geste text, p_valeur text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cible    text;
  v_cat      public.categories;
  v_lot      uuid;
  v_libelle  text;
  v_faits    integer := 0;
  v_deja     integer := 0;
  v_ignores  jsonb := '[]'::jsonb;
  v_nb_ign   integer := 0;
  p          public.produits;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_geste is null or p_geste not in ('publier', 'brouillon', 'avant', 'pas_avant', 'rayon', 'marque') then
    raise exception 'Geste inconnu' using errcode = 'check_violation', hint = 'geste';
  end if;
  if p_produits is null or cardinality(p_produits) = 0 then
    raise exception 'Aucun produit choisi' using errcode = 'check_violation', hint = 'produits';
  end if;
  if cardinality(p_produits) > 2000 then
    raise exception 'Deux mille produits au plus d''un coup' using errcode = 'check_violation', hint = 'produits';
  end if;

  -- La valeur que le geste pose, et ce qu'en dira l'historique.
  v_cible := case p_geste when 'publier' then 'true' when 'brouillon' then 'false' when 'avant' then 'true' when 'pas_avant' then 'false' end;
  if p_geste = 'rayon' then
    if nullif(btrim(coalesce(p_valeur, '')), '') is not null then
      if p_valeur !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Rayon inconnu' using errcode = 'check_violation', hint = 'categorie';
      end if;
      select * into v_cat from public.categories c where c.boutique_id = p_boutique_id and c.id = p_valeur::uuid;
      if not found then
        raise exception 'Rayon inconnu' using errcode = 'check_violation', hint = 'categorie';
      end if;
      v_cible := v_cat.id::text;
    end if;
  elsif p_geste = 'marque' then
    v_cible := nullif(btrim(coalesce(p_valeur, '')), '');
    if length(coalesce(v_cible, '')) > 80 then
      raise exception 'La marque dépasse 80 caractères' using errcode = 'check_violation', hint = 'marque';
    end if;
    -- Une marque déjà connue garde son écriture (« DeWalt » ne devient pas « DEWALT »).
    select coalesce((select x.marque from public.produits x where x.boutique_id = p_boutique_id and lower(x.marque) = lower(v_cible)
                      group by x.marque order by count(*) desc, x.marque limit 1), v_cible) into v_cible;
  end if;

  insert into public.catalogue_lots (boutique_id, geste, libelle, produits, auteur_id)
  values (p_boutique_id, p_geste, '', 0, private.auteur())
  returning id into v_lot;

  for p in select * from public.produits x where x.boutique_id = p_boutique_id and x.id = any (p_produits)
            order by x.nom_fr, x.id for update loop
    if private.lot_valeur(p, p_geste) is not distinct from v_cible then
      v_deja := v_deja + 1;
      continue;
    end if;
    -- En vitrine : il faut au moins une déclinaison en vente (comme sur la fiche).
    if p_geste = 'publier' and not exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = p.id and v.actif) then
      v_nb_ign := v_nb_ign + 1;
      if jsonb_array_length(v_ignores) < 8 then
        v_ignores := v_ignores || jsonb_build_object('nom', p.nom_fr, 'raison', 'aucune déclinaison en vente');
      end if;
      continue;
    end if;
    insert into public.catalogue_lot_lignes (boutique_id, lot_id, produit_id, avant, apres)
    values (p_boutique_id, v_lot, p.id, private.lot_valeur(p, p_geste), v_cible);
    update public.produits x set
      publie       = case when p_geste in ('publier', 'brouillon') then v_cible::boolean else x.publie end,
      mis_en_avant = case when p_geste in ('avant', 'pas_avant') then v_cible::boolean else x.mis_en_avant end,
      categorie_id = case when p_geste = 'rayon' then v_cible::uuid else x.categorie_id end,
      marque       = case when p_geste = 'marque' then v_cible else x.marque end
     where x.boutique_id = p_boutique_id and x.id = p.id;
    v_faits := v_faits + 1;
  end loop;

  v_libelle := v_faits || ' produit' || case when v_faits > 1 then 's' else '' end || ' ' || case p_geste
    when 'publier'   then 'mis en vitrine'
    when 'brouillon' then 'retiré' || case when v_faits > 1 then 's' else '' end || ' de la vitrine'
    when 'avant'     then 'mis en avant'
    when 'pas_avant' then 'plus mis en avant'
    when 'rayon'     then case when v_cible is null then 'sorti' || case when v_faits > 1 then 's' else '' end || ' de leur rayon'
                           else 'rangé' || case when v_faits > 1 then 's' else '' end || ' dans « ' || coalesce(v_cat.nom_fr, '') || ' »' end
    when 'marque'    then case when v_cible is null then 'sans marque' else 'de la marque ' || v_cible end
  end;

  if v_faits = 0 then
    delete from public.catalogue_lots where boutique_id = p_boutique_id and id = v_lot;
    v_lot := null;
  else
    update public.catalogue_lots set libelle = left(v_libelle, 300), produits = v_faits where boutique_id = p_boutique_id and id = v_lot;
    perform private.console_trace(auth.uid(), p_boutique_id, 'catalogue.geste_groupe', p_geste, null,
      jsonb_build_object('produits', v_faits, 'valeur', v_cible));
  end if;

  return jsonb_build_object('lot_id', v_lot, 'faits', v_faits, 'deja', v_deja, 'ignores', v_nb_ign, 'ignores_noms', v_ignores,
    'libelle', v_libelle, 'valeur', v_cible, 'rayon', v_cat.nom_fr);
end;
$$;

-- ---------------------------------------------------------------------
-- L'annuler (24 heures) : chaque produit encore tel que le geste l'a laissé
-- revient à sa valeur d'avant ; un produit retouché depuis reste tel quel.
-- ---------------------------------------------------------------------
create function public.gestion_annuler_catalogue_lot(p_boutique_id uuid, p_lot_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lot     public.catalogue_lots;
  l         record;
  v_rendus  integer := 0;
  v_gardes  integer := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_lot from public.catalogue_lots x where x.boutique_id = p_boutique_id and x.id = p_lot_id for update;
  if not found then
    raise exception 'Ce geste n''existe plus' using errcode = 'no_data_found', hint = 'lot';
  end if;
  if v_lot.annule_le is not null then
    raise exception 'Ce geste est déjà annulé' using errcode = 'check_violation', hint = 'lot';
  end if;
  if v_lot.created_at < now() - interval '24 hours' then
    raise exception 'Plus de 24 heures sont passées : ce geste ne s''annule plus' using errcode = 'check_violation', hint = 'lot';
  end if;

  for l in select ll.produit_id, ll.avant, ll.apres, x as p
             from public.catalogue_lot_lignes ll
             join public.produits x on x.boutique_id = ll.boutique_id and x.id = ll.produit_id
            where ll.boutique_id = p_boutique_id and ll.lot_id = p_lot_id
            for update of x loop
    if private.lot_valeur(l.p, v_lot.geste) is distinct from l.apres then
      v_gardes := v_gardes + 1;
      continue;
    end if;
    -- Revenir en vitrine demande encore une déclinaison en vente.
    if v_lot.geste = 'brouillon' and l.avant = 'true'
       and not exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = l.produit_id and v.actif) then
      v_gardes := v_gardes + 1;
      continue;
    end if;
    update public.produits x set
      publie       = case when v_lot.geste in ('publier', 'brouillon') then l.avant::boolean else x.publie end,
      mis_en_avant = case when v_lot.geste in ('avant', 'pas_avant') then l.avant::boolean else x.mis_en_avant end,
      categorie_id = case when v_lot.geste = 'rayon' then case when exists (select 1 from public.categories c where c.boutique_id = p_boutique_id and c.id::text = l.avant) then l.avant::uuid end else x.categorie_id end,
      marque       = case when v_lot.geste = 'marque' then l.avant else x.marque end
     where x.boutique_id = p_boutique_id and x.id = l.produit_id;
    v_rendus := v_rendus + 1;
  end loop;

  update public.catalogue_lots set annule_le = now(), annule_par = auth.uid() where boutique_id = p_boutique_id and id = p_lot_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'catalogue.geste_groupe_annule', v_lot.geste, null,
    jsonb_build_object('rendus', v_rendus, 'gardes', v_gardes));
  return jsonb_build_object('rendus', v_rendus, 'gardes', v_gardes, 'libelle', v_lot.libelle);
end;
$$;

revoke execute on function public.gestion_catalogue_lot(uuid, uuid[], text, text) from public, anon;
revoke execute on function public.gestion_annuler_catalogue_lot(uuid, uuid) from public, anon;
grant  execute on function public.gestion_catalogue_lot(uuid, uuid[], text, text) to authenticated;
grant  execute on function public.gestion_annuler_catalogue_lot(uuid, uuid) to authenticated;
