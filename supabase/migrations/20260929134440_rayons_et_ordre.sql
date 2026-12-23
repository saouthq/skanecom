-- =====================================================================
-- Des rayons à soi, et un ordre alphabétique qui connaît les accents
--
-- Alpha, 23/12, un quincaillier et une vendeuse de vêtements :
-- · les cinq rayons de départ, vides, retirés : leurs caractéristiques
--   (Tension, Puissance, Batterie incluse, Norme) se sont accrochées à
--   TOUT le catalogue, une caractéristique sans rayon valant partout. Un
--   disjoncteur réclamait sa « batterie incluse ». Elles suivent
--   désormais les produits du rayon (là où ils vont, sinon au rayon
--   parent) ; celles qu'aucun produit n'emploie partent avec lui ;
-- · « Homme › Chemises » dans une boutique pour femmes : à la première
--   visite, on choisit ce qu'on vend, d'un geste ;
-- · « Nom, de A à Z » rangeait « Écrou » après « White spirit » : l'ordre
--   des octets, pas celui du dictionnaire.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Retirer un rayon : ses caractéristiques suivent ses produits
-- ---------------------------------------------------------------------
create or replace function public.gestion_retirer_rayon(p_boutique_id uuid, p_rayon_id uuid, p_vers uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_r          public.categories;
  v_produits   integer;
  v_sous       integer;
  v_seules     uuid[];
  v_suivent    integer := 0;
  v_partent    text[] := '{}';
  v_a          public.attributs;
  v_n          integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_r from public.categories c where c.boutique_id = p_boutique_id and c.id = p_rayon_id for update;
  if not found then
    raise exception 'Rayon introuvable' using errcode = 'no_data_found', hint = 'rayon';
  end if;
  if p_vers is not null then
    if not exists (select 1 from public.categories c where c.boutique_id = p_boutique_id and c.id = p_vers) then
      raise exception 'Rayon de destination inconnu' using errcode = 'check_violation', hint = 'vers';
    end if;
    -- Un de ses sous-rayons, oui : il reste (monté d'un niveau).
    if p_vers = p_rayon_id then
      raise exception 'Les produits ne peuvent pas rester dans le rayon retiré' using errcode = 'check_violation', hint = 'vers';
    end if;
  end if;

  -- Les caractéristiques qui n'ont que ce rayon : sans lui, elles vaudraient pour tout le catalogue.
  select coalesce(array_agg(x.attribut_id), '{}') into v_seules
    from (select ra.attribut_id from public.rayon_attributs ra where ra.boutique_id = p_boutique_id
           group by ra.attribut_id having bool_and(ra.categorie_id = p_rayon_id)) x;

  update public.produits p set categorie_id = p_vers where p.boutique_id = p_boutique_id and p.categorie_id = p_rayon_id;
  get diagnostics v_produits = row_count;
  -- Les sous-rayons montent d'un niveau, à la suite de leurs nouveaux voisins.
  update public.categories c set parent_id = v_r.parent_id,
         position = (c.position + coalesce((select max(x.position) + 1 from public.categories x
                                            where x.boutique_id = p_boutique_id and x.parent_id is not distinct from v_r.parent_id), 0))::smallint
   where c.boutique_id = p_boutique_id and c.parent_id = p_rayon_id;
  get diagnostics v_sous = row_count;

  for v_a in select * from public.attributs a where a.boutique_id = p_boutique_id and a.id = any (v_seules) order by a.position loop
    -- Là où sont maintenant les produits qui la portent.
    insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
    select distinct p_boutique_id, p.categorie_id, v_a.id
      from public.produits p
     where p.boutique_id = p_boutique_id and p.categorie_id is not null and p.categorie_id <> p_rayon_id
       and coalesce(p.caracteristiques ->> v_a.cle, '') <> ''
    on conflict do nothing;
    get diagnostics v_n = row_count;
    -- Aucun ne la porte encore : le rayon qui reçoit ses produits, sinon celui du dessus.
    if v_n = 0 and coalesce(p_vers, v_r.parent_id) is not null then
      insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
      values (p_boutique_id, coalesce(p_vers, v_r.parent_id), v_a.id) on conflict do nothing;
      v_n := 1;
    end if;
    if v_n > 0 then
      v_suivent := v_suivent + 1;
    elsif not exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and coalesce(p.caracteristiques ->> v_a.cle, '') <> '') then
      -- Ni rayon où aller, ni produit qui l'emploie : elle part avec son rayon.
      delete from public.attributs a where a.boutique_id = p_boutique_id and a.id = v_a.id;
      v_partent := v_partent || v_a.label_fr;
    end if;
    -- (portée seulement par des produits sans rayon : elle reste, ses valeurs aussi)
  end loop;

  -- Son adresse (et celles qu'il avait quittées) mène au rayon qui reçoit
  -- ses produits : les liens déjà posés ne tombent pas dans le vide.
  if p_vers is not null then
    update public.rayons_anciennes_adresses a set categorie_id = p_vers
     where a.boutique_id = p_boutique_id and a.categorie_id = p_rayon_id;
    insert into public.rayons_anciennes_adresses (boutique_id, slug, categorie_id)
    values (p_boutique_id, v_r.slug, p_vers)
    on conflict (boutique_id, slug) do update set categorie_id = excluded.categorie_id, quitte_le = now();
  end if;
  delete from public.categories c where c.boutique_id = p_boutique_id and c.id = p_rayon_id;

  perform private.console_trace(auth.uid(), p_boutique_id, 'rayon.retirer', p_rayon_id::text,
    jsonb_build_object('nom', v_r.nom_fr, 'slug', v_r.slug, 'parent_id', v_r.parent_id),
    jsonb_build_object('produits', v_produits, 'vers', p_vers, 'sous_rayons', v_sous, 'caracteristiques', to_jsonb(v_partent)));
  return jsonb_build_object('produits', v_produits, 'sous_rayons', v_sous, 'image', v_r.image_chemin,
    'caracteristiques_suivent', v_suivent, 'caracteristiques_partent', to_jsonb(v_partent));
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Les rayons de départ, au choix à la première visite
-- ---------------------------------------------------------------------
-- Tant que personne n'a touché aux rayons (posés par le métier, à la création) : ceux du premier niveau, avec ce
-- qu'ils contiennent. Une boutique de mode se voit aussi proposer « Enfant ». Rien à choisir : null.
create function public.gestion_rayons_a_choisir(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  if exists (select 1 from plateforme.journal_audit j where j.boutique_id = p_boutique_id and j.action like 'rayon.%')
     or (select count(*) from public.categories c where c.boutique_id = p_boutique_id and c.parent_id is null) < 2 then
    return null;
  end if;
  return (
    select jsonb_agg(x.r order by x.present desc, x.position)
      from (
        select true as present, c.position::int as position, jsonb_build_object(
                 'slug', c.slug, 'nom', coalesce(c.nom_fr, c.nom_ar), 'present', true,
                 'sous', coalesce((select jsonb_agg(s.nom_fr order by s.position) from public.categories s where s.boutique_id = c.boutique_id and s.parent_id = c.id), '[]'::jsonb),
                 'produits', (select count(*) from public.produits p where p.boutique_id = c.boutique_id
                                 and p.categorie_id in (select k.id from public.categories k where k.boutique_id = c.boutique_id and (k.id = c.id or k.parent_id = c.id)))) as r
          from public.categories c where c.boutique_id = p_boutique_id and c.parent_id is null
        union all
        select false, 0, jsonb_build_object('slug', 'enfant', 'nom', 'Enfant', 'present', false, 'sous', '["Fille", "Garçon", "Bébé"]'::jsonb, 'produits', 0)
         where exists (select 1 from public.categories c where c.boutique_id = p_boutique_id and c.slug in ('femme', 'homme'))
           and not exists (select 1 from public.categories c where c.boutique_id = p_boutique_id and c.slug in ('enfant', 'enfants'))
      ) x);
end;
$$;

-- Garder ceux qu'on a choisis. Un rayon qui a déjà des articles reste, choisi ou non.
create function public.gestion_choisir_rayons(p_boutique_id uuid, p_gardes text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_choix   jsonb := public.gestion_rayons_a_choisir(p_boutique_id);
  v_e       jsonb;
  v_id      uuid;
  v_enfant  uuid;
  v_sous    text;
  v_partis  text[] := '{}';
  v_ajoutes text[] := '{}';
  v_pos     smallint := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if v_choix is null then
    raise exception 'Vos rayons sont déjà les vôtres : changez-les un par un' using errcode = 'check_violation', hint = 'choisi';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_choix) e where e ->> 'slug' = any (coalesce(p_gardes, '{}'))) then
    raise exception 'Gardez au moins un rayon' using errcode = 'check_violation', hint = 'aucun';
  end if;
  for v_e in select e from jsonb_array_elements(v_choix) e loop
    if (v_e ->> 'present')::boolean and not (v_e ->> 'slug' = any (p_gardes)) and (v_e ->> 'produits')::int = 0 then
      select c.id into v_id from public.categories c where c.boutique_id = p_boutique_id and c.slug = v_e ->> 'slug' and c.parent_id is null;
      -- Ses sous-rayons d'abord : retirés après lui, ils monteraient d'un niveau.
      perform public.gestion_retirer_rayon(p_boutique_id, s.id, null)
         from public.categories s where s.boutique_id = p_boutique_id and s.parent_id = v_id;
      perform public.gestion_retirer_rayon(p_boutique_id, v_id, null);
      v_partis := v_partis || (v_e ->> 'nom');
    elsif not (v_e ->> 'present')::boolean and v_e ->> 'slug' = any (p_gardes) then
      insert into public.categories (boutique_id, slug, nom_fr, position)
      values (p_boutique_id, v_e ->> 'slug', v_e ->> 'nom',
              coalesce((select max(c.position) + 1 from public.categories c where c.boutique_id = p_boutique_id and c.parent_id is null), 0)::smallint)
      returning id into v_enfant;
      for v_sous in select s from jsonb_array_elements_text(v_e -> 'sous') s loop
        insert into public.categories (boutique_id, slug, nom_fr, parent_id, position)
        values (p_boutique_id, (v_e ->> 'slug') || '-' || translate(lower(v_sous), 'çé', 'ce'), v_sous, v_enfant, v_pos)
        on conflict do nothing;
        v_pos := (v_pos + 1)::smallint;
      end loop;
      v_ajoutes := v_ajoutes || (v_e ->> 'nom');
    end if;
  end loop;
  perform private.console_trace(auth.uid(), p_boutique_id, 'rayon.choisir', null, null,
    jsonb_build_object('gardes', to_jsonb(p_gardes), 'retires', to_jsonb(v_partis), 'ajoutes', to_jsonb(v_ajoutes)));
  return jsonb_build_object('retires', to_jsonb(v_partis), 'ajoutes', to_jsonb(v_ajoutes));
end;
$$;

revoke all on function public.gestion_rayons_a_choisir(uuid) from public, anon;
revoke all on function public.gestion_choisir_rayons(uuid, text[]) from public, anon;
grant execute on function public.gestion_rayons_a_choisir(uuid) to authenticated, service_role;
grant execute on function public.gestion_choisir_rayons(uuid, text[]) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. De A à Z, comme le dictionnaire
-- ---------------------------------------------------------------------
-- Chaque fonction qui range par nom reçoit la collation française, là où elle range, et rien d'autre ne change. On part
-- de sa définition du moment (d'autres migrations en ont repris plusieurs) ; un motif introuvable est dit, sans arrêter
-- la mise à jour : le test 258 le verrait.
do $$
declare
  c constant text := ' collate pg_catalog."fr-x-icu"';
  r record;
  f record;
  v_def text;
  v_neuf text;
begin
  for r in select * from (values
    ('gestion_liste_produits',       'lower(f.nom), f.id)',                                   'lower(f.nom)' || c || ', f.id)'),
    ('gestion_etat_stock',           'order by f.nom, f.id)',                                 'order by f.nom' || c || ', f.id)'),
    ('gestion_etat_stock',           'from retenus order by nom, id',                         'from retenus order by nom' || c || ', id'),
    ('gestion_reception_catalogue',  'order by p.nom_fr, p.id)',                              'order by p.nom_fr' || c || ', p.id)'),
    ('gestion_inventaire_liste',     'order by coalesce(p.nom_fr, p.nom_ar), v.position',     'order by coalesce(p.nom_fr, p.nom_ar)' || c || ', v.position'),
    ('gestion_inventaire_liste_lieu','order by coalesce(p.nom_fr, p.nom_ar), v.position',     'order by coalesce(p.nom_fr, p.nom_ar)' || c || ', v.position'),
    ('gestion_saisie',               'order by coalesce(p.nom_fr, p.nom_ar), p.id)',          'order by coalesce(p.nom_fr, p.nom_ar)' || c || ', p.id)'),
    ('gestion_fournisseurs',         'order by lower(f.nom))',                                'order by lower(f.nom)' || c || ')'),
    ('gestion_arrivages_achats',     'order by lower(f.nom))',                                'order by lower(f.nom)' || c || ')'),
    ('gestion_arrivages',            'order by coalesce(p.nom_fr, p.nom_ar), v.position',     'order by coalesce(p.nom_fr, p.nom_ar)' || c || ', v.position'),
    ('gestion_lots',                 'nulls last, coalesce(p.nom_fr, p.nom_ar), p.id)',       'nulls last, coalesce(p.nom_fr, p.nom_ar)' || c || ', p.id)'),
    ('gestion_export_catalogue',     'order by coalesce(p.nom_fr, p.nom_ar), p.id, v.position', 'order by coalesce(p.nom_fr, p.nom_ar)' || c || ', p.id, v.position'),
    ('gestion_a_completer',          'order by q.rayon nulls last, q.nom)',                   'order by q.rayon' || c || ' nulls last, q.nom' || c || ')'),
    ('gestion_catalogue_lot',        'order by x.nom_fr, x.id',                               'order by x.nom_fr' || c || ', x.id')
    -- La vitrine (public.liste_produits) : dans …134560_ordre_vitrine, après la recherche qui la réécrit (…134520).
  ) x(fonction, motif, neuf) loop
    for f in select p.oid from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = r.fonction loop
      v_def := pg_catalog.pg_get_functiondef(f.oid);
      v_neuf := replace(v_def, r.motif, r.neuf);
      if v_neuf = v_def then
        raise warning '%.% : ordre par nom introuvable (%)', 'public', r.fonction, r.motif;
      else
        execute v_neuf;
      end if;
    end loop;
  end loop;
end;
$$;
