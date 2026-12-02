-- =====================================================================
-- SkanEcom — Remplir une démonstration avec le catalogue d'une autre
-- =====================================================================
-- Une démonstration créée dans la console a ses rayons (le préréglage du
-- métier), mais aucun article : sa vitrine est vide. La console la remplit
-- d'un geste avec le catalogue d'une démonstration du même métier (Dar
-- Alia pour la maison) : caractéristiques, articles, déclinaisons, photos,
-- et l'accueil. Les photos ne sont pas recopiées : la nouvelle démo pointe
-- sur celles de sa source (private.valide_chemin l'accepte entre deux
-- démonstrations, jamais pour une boutique cliente).
-- =====================================================================

create or replace function private.valide_chemin(p_boutique_id uuid, p_chemin text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_slug text;
  v_demo boolean;
begin
  if p_chemin is null then
    return;
  end if;
  select b.slug, b.demonstration into v_slug, v_demo from plateforme.boutiques b where b.id = p_boutique_id;
  if p_chemin !~ '^[a-z0-9][a-z0-9/_.-]*$' or p_chemin like '%..%' or length(p_chemin) > 200 then
    raise exception 'Chemin de fichier invalide : % (attendu : %/…, lettres minuscules, chiffres, / _ . -)', p_chemin, v_slug
      using errcode = 'check_violation';
  end if;
  if p_chemin like v_slug || '/%' then
    return;
  end if;
  -- Une démonstration peut montrer les photos d'une autre démonstration (remplie depuis elle).
  if v_demo and exists (select 1 from plateforme.boutiques s
                         where s.demonstration and s.slug = split_part(p_chemin, '/', 1)) then
    return;
  end if;
  raise exception 'Chemin de fichier invalide : % (attendu : %/…, lettres minuscules, chiffres, / _ . -)', p_chemin, v_slug
    using errcode = 'check_violation';
end;
$$;

create or replace function public.console_remplir_demonstration(p_acteur uuid, p_cible uuid, p_source uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cible plateforme.boutiques;
  v_source plateforme.boutiques;
  v_produits integer;
  v_variantes integer;
begin
  perform private.console_exige_admin(p_acteur);
  select * into v_cible from plateforme.boutiques where id = p_cible;
  select * into v_source from plateforme.boutiques where id = p_source;
  if v_cible.id is null or v_source.id is null or v_cible.id = v_source.id then
    raise exception 'Boutiques introuvables' using errcode = 'P0002';
  end if;
  if not v_cible.demonstration or not v_source.demonstration then
    raise exception 'Seule une démonstration se remplit, et depuis une démonstration' using errcode = 'P0001', hint = 'demonstration';
  end if;
  if exists (select 1 from public.produits where boutique_id = p_cible) then
    raise exception 'La boutique a déjà des articles : elle ne se remplit qu''à vide' using errcode = 'P0001', hint = 'demonstration';
  end if;

  -- Les caractéristiques qu'elle n'a pas encore.
  insert into public.attributs (boutique_id, cle, label_fr, label_ar, unite, type, filtrable, en_carte, position)
  select p_cible, a.cle, a.label_fr, a.label_ar, a.unite, a.type, a.filtrable, a.en_carte, a.position
    from public.attributs a where a.boutique_id = p_source
  on conflict (boutique_id, cle) do nothing;

  -- Les rayons manquants (une démonstration d'un autre préréglage), par leur adresse.
  insert into public.categories (boutique_id, slug, nom_fr, nom_ar, description_fr, position, actif)
  select p_cible, c.slug, c.nom_fr, c.nom_ar, c.description_fr, c.position, c.actif
    from public.categories c
   where c.boutique_id = p_source and c.parent_id is null
     and not exists (select 1 from public.categories d where d.boutique_id = p_cible and d.slug = c.slug);

  -- (deux remplissages dans la même transaction : la table du premier est encore là)
  drop table if exists pg_temp.copie_produits;
  create temporary table copie_produits on commit drop as
  select p.id as ancien, gen_random_uuid() as nouveau,
         (select d.id from public.categories c join public.categories d on d.boutique_id = p_cible and d.slug = c.slug
           where c.id = p.categorie_id) as categorie
    from public.produits p where p.boutique_id = p_source;
  drop table if exists pg_temp.copie_variantes;
  create temporary table copie_variantes on commit drop as
  select v.id as ancien, gen_random_uuid() as nouveau from public.variantes v where v.boutique_id = p_source;

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, nom_ar, description_fr, description_ar, marque,
                               prix_min_millimes, publie, mis_en_avant, position, meta_titre_fr, meta_description_fr, caracteristiques)
  select m.nouveau, p_cible, m.categorie, p.slug, p.nom_fr, p.nom_ar, p.description_fr, p.description_ar,
         -- La marque maison de la source devient celle de la cible.
         case when p.marque = v_source.nom then v_cible.nom else p.marque end,
         p.prix_min_millimes, p.publie, p.mis_en_avant, p.position, null, null, p.caracteristiques
    from public.produits p join copie_produits m on m.ancien = p.id;
  get diagnostics v_produits = row_count;

  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, label_ar, position)
  select p_cible, m.nouveau, o.cle, o.label_fr, o.label_ar, o.position
    from public.produit_options o join copie_produits m on m.ancien = o.produit_id;

  insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, prix_barre_millimes, stock,
                                seuil_alerte_stock, poids_grammes, image_chemin, actif, position, quantite_min)
  select mv.nouveau, p_cible, mp.nouveau, v.sku, v.options, v.prix_millimes, v.prix_barre_millimes, v.stock,
         v.seuil_alerte_stock, v.poids_grammes, v.image_chemin, v.actif, v.position, v.quantite_min
    from public.variantes v
    join copie_variantes mv on mv.ancien = v.id
    join copie_produits mp on mp.ancien = v.produit_id;
  get diagnostics v_variantes = row_count;

  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, alt_ar, position)
  select p_cible, mp.nouveau, mv.nouveau, i.chemin, i.alt_fr, i.alt_ar, i.position
    from public.produit_images i
    join copie_produits mp on mp.ancien = i.produit_id
    left join copie_variantes mv on mv.ancien = i.variante_id;

  -- L'accueil de la source (ses photos, ses sections), au nom de la cible.
  update public.themes t
     set sections = case when char_length(btrim(v_source.nom)) >= 4
                         then replace(s.sections::text, btrim(to_jsonb(v_source.nom)::text, '"'), btrim(to_jsonb(v_cible.nom)::text, '"'))::jsonb
                         else s.sections end,
         version = t.version + 1
    from public.themes s
   where t.boutique_id = p_cible and s.boutique_id = p_source and s.sections is not null;

  perform private.console_trace(p_acteur, p_cible, 'demonstration.remplir', v_source.slug, null,
    jsonb_build_object('produits', v_produits, 'variantes', v_variantes));
  return jsonb_build_object('produits', v_produits, 'variantes', v_variantes, 'source', v_source.nom);
end;
$$;

comment on function public.console_remplir_demonstration(uuid, uuid, uuid) is
  'Console : remplit une démonstration vide avec le catalogue (caractéristiques, articles, déclinaisons, photos) et l''accueil d''une autre démonstration.';

revoke execute on function public.console_remplir_demonstration(uuid, uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_remplir_demonstration(uuid, uuid, uuid) to service_role;

-- Les démonstrations qui peuvent en remplir une autre : celles qui ont des articles, celles qui
-- partagent le plus de rayons avec la cible d'abord (le même préréglage de métier).
create or replace function public.console_sources_demonstration(p_cible uuid)
returns table (id uuid, slug text, nom text, nb_produits integer, rayons_communs integer)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.slug, b.nom,
         (select count(*)::integer from public.produits p where p.boutique_id = b.id),
         (select count(*)::integer from public.categories c
           where c.boutique_id = b.id and exists (select 1 from public.categories d where d.boutique_id = p_cible and d.slug = c.slug))
    from plateforme.boutiques b
   where b.demonstration and b.id <> p_cible
     and exists (select 1 from public.produits p where p.boutique_id = b.id)
   order by 5 desc, 4 desc, b.nom;
$$;

revoke execute on function public.console_sources_demonstration(uuid) from public, anon, authenticated;
grant  execute on function public.console_sources_demonstration(uuid) to service_role;
