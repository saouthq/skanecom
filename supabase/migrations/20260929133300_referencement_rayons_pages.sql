-- =====================================================================
-- LE CONTENU (chantier du référencement, 08/12) · 1 — le titre et la
-- description « pour Google » des RAYONS et des PAGES de la boutique
-- =====================================================================
-- Comme une fiche produit (migration …_referencement) : ce que le moteur
-- affiche d'un rayon ou d'une page dans ses résultats, quand le nom ne dit
-- pas assez ce qu'on y trouve (« Malles » → « Malles de voyage à roulettes
-- — Escale Bagages ») ou que le premier paragraphe commence mal. Vides, la
-- vitrine compose comme avant : le nom ; la description du rayon, ou une
-- phrase ; le premier paragraphe de la page.
--
-- · Les rayons : deux colonnes, écrites depuis la fiche du rayon au
--   backoffice (Catalogue → Rayons → Modifier → « Dans Google »), par le
--   propriétaire ou l'administrateur, tracées au journal.
-- · Les pages : deux colonnes, écrites dans l'éditeur de la vitrine avec le
--   reste de la page — dans son brouillon, en ligne à « Publier » (la
--   publication est reprise par la migration suivante, …_conseils, qui y
--   ajoute les conseils). Les brouillons d'avant cette migration, sans ces
--   clés, restent valables et ne les effacent pas.
-- · « Vos fiches, vues par Google » signale aussi les rayons en vitrine dont
--   la description manque ou est trop courte (public.gestion_referencement_rayons).
--
-- Les bornes sont celles des fiches : 70 caractères au plus pour le titre
-- (60 conseillés), 200 pour la description (150 conseillés).
-- =====================================================================

alter table public.categories
  add column meta_titre_fr text check (meta_titre_fr is null or char_length(meta_titre_fr) between 1 and 70),
  add column meta_description_fr text check (meta_description_fr is null or char_length(meta_description_fr) between 1 and 200);

comment on column public.categories.meta_titre_fr is
  'Le titre du rayon dans les résultats de Google (70 caractères au plus). NULL : son nom, suivi de celui de la boutique.';
comment on column public.categories.meta_description_fr is
  'La description du rayon dans les résultats de Google (200 caractères au plus). NULL : sa description, ou une phrase composée.';

alter table public.pages_boutique
  add column meta_titre_fr text check (meta_titre_fr is null or char_length(meta_titre_fr) between 1 and 70),
  add column meta_description_fr text check (meta_description_fr is null or char_length(meta_description_fr) between 1 and 200);

comment on column public.pages_boutique.meta_titre_fr is
  'Le titre de la page dans les résultats de Google (70 caractères au plus). NULL : son titre, suivi du nom de la boutique.';
comment on column public.pages_boutique.meta_description_fr is
  'La description de la page dans les résultats de Google (200 caractères au plus). NULL : son premier paragraphe.';

-- ---------------------------------------------------------------------
-- 1. Les rayons
-- ---------------------------------------------------------------------
-- Un texte « pour Google » : les espaces resserrés, vide = rien (NULL).
create function private.texte_google(p_texte text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(coalesce(p_texte, ''), '\s+', ' ', 'g')), '');
$$;
revoke execute on function private.texte_google(text) from public, anon, authenticated;

create function public.gestion_enregistrer_referencement_rayon(p_boutique_id uuid, p_rayon_id uuid, p_titre text, p_description text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_titre text := private.texte_google(p_titre);
  v_description text := private.texte_google(p_description);
  v_avant public.categories;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if char_length(v_titre) > 70 then
    raise exception 'Titre pour Google trop long : 70 caractères au plus' using errcode = 'check_violation', hint = 'seo_titre';
  end if;
  if char_length(v_description) > 200 then
    raise exception 'Description pour Google trop longue : 200 caractères au plus' using errcode = 'check_violation', hint = 'seo_description';
  end if;
  select * into v_avant from public.categories c where c.boutique_id = p_boutique_id and c.id = p_rayon_id for update;
  if not found then
    raise exception 'Rayon introuvable' using errcode = 'no_data_found', hint = 'rayon';
  end if;
  if v_avant.meta_titre_fr is not distinct from v_titre and v_avant.meta_description_fr is not distinct from v_description then
    return;
  end if;
  update public.categories c set meta_titre_fr = v_titre, meta_description_fr = v_description
   where c.boutique_id = p_boutique_id and c.id = p_rayon_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'rayon.referencement', p_rayon_id::text,
    jsonb_build_object('nom', v_avant.nom_fr, 'titre', v_avant.meta_titre_fr, 'description', v_avant.meta_description_fr),
    jsonb_build_object('nom', v_avant.nom_fr, 'titre', v_titre, 'description', v_description));
end;
$$;

comment on function public.gestion_enregistrer_referencement_rayon(uuid, uuid, text, text) is
  'Le titre et la description « pour Google » d''un rayon (vides : la vitrine les compose) — propriétaire, administrateur ; tracé au journal (rayon.referencement).';

revoke execute on function public.gestion_enregistrer_referencement_rayon(uuid, uuid, text, text) from public, anon;
grant  execute on function public.gestion_enregistrer_referencement_rayon(uuid, uuid, text, text) to authenticated;

-- La liste des rayons au backoffice, avec ce qu'ils disent à Google.
create or replace function public.gestion_rayons(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'parent_id', c.parent_id, 'slug', c.slug,
             'nom', coalesce(c.nom_fr, c.nom_ar), 'description', c.description_fr,
             'meta_titre', c.meta_titre_fr, 'meta_description', c.meta_description_fr,
             'image_chemin', c.image_chemin, 'position', c.position, 'actif', c.actif,
             'version', c.updated_at,
             'produits', (select count(*) from public.produits p where p.boutique_id = c.boutique_id and p.categorie_id = c.id),
             'publies', (select count(*) from public.produits p where p.boutique_id = c.boutique_id and p.categorie_id = c.id and p.publie),
             'sous_rayons', (select count(*) from public.categories e where e.boutique_id = c.boutique_id and e.parent_id = c.id),
             'caracteristiques', (select count(*) from public.rayon_attributs ra where ra.boutique_id = c.boutique_id and ra.categorie_id = c.id),
             'anciennes_adresses', coalesce((select jsonb_agg(a.slug order by a.quitte_le desc) from public.rayons_anciennes_adresses a
                                              where a.boutique_id = c.boutique_id and a.categorie_id = c.id), '[]'::jsonb))
           order by c.position, coalesce(c.nom_fr, c.nom_ar))
      from public.categories c where c.boutique_id = p_boutique_id), '[]'::jsonb);
end;
$$;

-- « Vos fiches, vues par Google » : les rayons que la vitrine montre (actifs,
-- et chacun de leurs parents aussi, avec au moins une pièce en vitrine dans
-- leur branche) dont la description manque ou fait moins de 80 caractères —
-- en tête de la page du rayon, c'est ce que Google et les assistants lisent
-- d'abord. Un rayon qui a sa description « pour Google » le dit (meta).
create function public.gestion_referencement_rayons(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sortie jsonb;
begin
  perform private.catalogue_exige(p_boutique_id);
  with recursive visibles as (
    select c.id, c.parent_id from public.categories c
     where c.boutique_id = p_boutique_id and c.actif and c.parent_id is null
    union all
    select c.id, c.parent_id from public.categories c join visibles v on c.parent_id = v.id
     where c.boutique_id = p_boutique_id and c.actif
  ), rayons as (
    select c.id, c.slug, coalesce(c.nom_fr, c.nom_ar) as nom,
           char_length(btrim(coalesce(c.description_fr, ''))) as longueur,
           c.meta_description_fr is not null as meta,
           (select count(*) from private.rayon_descendants(p_boutique_id, c.id) d
              join public.produits p on p.boutique_id = p_boutique_id and p.categorie_id = d.id and p.publie) as produits,
           c.position
      from public.categories c
     where c.boutique_id = p_boutique_id and c.id in (select v.id from visibles v)
  )
  select jsonb_build_object(
           'total', count(*) filter (where r.produits > 0),
           'a_completer', count(*) filter (where r.produits > 0 and r.longueur < 80),
           'rayons', coalesce(jsonb_agg(jsonb_build_object(
                       'id', r.id, 'slug', r.slug, 'nom', r.nom, 'longueur', r.longueur, 'meta', r.meta, 'produits', r.produits)
                     order by r.longueur, r.produits desc, r.nom) filter (where r.produits > 0 and r.longueur < 80), '[]'::jsonb))
    into v_sortie
    from rayons r;
  return v_sortie;
end;
$$;

comment on function public.gestion_referencement_rayons(uuid) is
  'Les rayons en vitrine (actifs, avec des pièces publiées) dont la description manque ou fait moins de 80 caractères : total, a_completer, rayons [{id, slug, nom, longueur, meta, produits}] — toute l''équipe.';

revoke execute on function public.gestion_referencement_rayons(uuid) from public, anon;
grant  execute on function public.gestion_referencement_rayons(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Les pages : leur brouillon porte aussi ce qu'elles disent à Google
-- ---------------------------------------------------------------------
create or replace function private.valide_page_brouillon(p_contenu jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_contenu) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_contenu) k
                 where k not in ('titre_fr', 'corps_fr', 'genre', 'publie', 'dans_pied', 'meta_titre_fr', 'meta_description_fr'))
     or not (p_contenu ?& array['titre_fr', 'corps_fr', 'genre', 'publie', 'dans_pied'])
     or jsonb_typeof(p_contenu -> 'titre_fr') <> 'string' or jsonb_typeof(p_contenu -> 'corps_fr') <> 'string'
     or jsonb_typeof(p_contenu -> 'publie') <> 'boolean' or jsonb_typeof(p_contenu -> 'dans_pied') <> 'boolean'
     or jsonb_typeof(coalesce(p_contenu -> 'meta_titre_fr', '""')) not in ('string', 'null')
     or jsonb_typeof(coalesce(p_contenu -> 'meta_description_fr', '""')) not in ('string', 'null') then
    raise exception 'Page : {titre_fr, corps_fr, genre, publie, dans_pied} attendu (et, s''il y en a, meta_titre_fr, meta_description_fr)'
      using errcode = 'check_violation', hint = 'forme';
  end if;
  if char_length(btrim(p_contenu ->> 'titre_fr')) not between 2 and 80 then
    raise exception 'Le titre compte de 2 à 80 caractères' using errcode = 'check_violation', hint = 'titre';
  end if;
  if char_length(p_contenu ->> 'corps_fr') > 20000 then
    raise exception 'Texte trop long (20 000 caractères au plus)' using errcode = 'check_violation', hint = 'corps';
  end if;
  if (p_contenu ->> 'genre') not in ('texte', 'questions') then
    raise exception 'Genre de page inconnu' using errcode = 'check_violation', hint = 'genre';
  end if;
  if char_length(private.texte_google(p_contenu ->> 'meta_titre_fr')) > 70 then
    raise exception 'Titre pour Google trop long : 70 caractères au plus' using errcode = 'check_violation', hint = 'seo_titre';
  end if;
  if char_length(private.texte_google(p_contenu ->> 'meta_description_fr')) > 200 then
    raise exception 'Description pour Google trop longue : 200 caractères au plus' using errcode = 'check_violation', hint = 'seo_description';
  end if;
end;
$$;

-- La vitrine : la page publiée, avec ce qu'elle dit à Google.
create or replace function public.page_publique(p_boutique_id uuid, p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', p.slug, 'genre', p.genre, 'titre_fr', p.titre_fr, 'titre_ar', p.titre_ar,
    'corps_fr', p.corps_fr, 'corps_ar', p.corps_ar, 'modifiee_le', p.updated_at,
    'meta_titre_fr', p.meta_titre_fr, 'meta_description_fr', p.meta_description_fr)
  from public.pages_boutique p
  join plateforme.boutiques b on b.id = p.boutique_id and b.statut = 'active'
  where p.boutique_id = p_boutique_id and p.slug = p_slug and p.publie;
$$;

-- L'aperçu de l'éditeur : la page telle que son brouillon la montre.
create or replace function public.apercu_page(p_slug text, p_jeton uuid, p_page text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', p.slug, 'genre', coalesce(p.brouillon ->> 'genre', p.genre),
    'titre_fr', coalesce(btrim(p.brouillon ->> 'titre_fr'), p.titre_fr), 'titre_ar', p.titre_ar,
    'corps_fr', coalesce(p.brouillon ->> 'corps_fr', p.corps_fr), 'corps_ar', p.corps_ar,
    'modifiee_le', coalesce(p.brouillon_le, p.updated_at),
    'meta_titre_fr', case when p.brouillon ? 'meta_titre_fr' then private.texte_google(p.brouillon ->> 'meta_titre_fr') else p.meta_titre_fr end,
    'meta_description_fr', case when p.brouillon ? 'meta_description_fr' then private.texte_google(p.brouillon ->> 'meta_description_fr') else p.meta_description_fr end)
    from public.pages_boutique p
    join public.themes_brouillons b on b.boutique_id = p.boutique_id and b.jeton = p_jeton
    join plateforme.boutiques x on x.id = p.boutique_id and x.slug = p_slug and x.statut = 'active'
   where p.slug = p_page;
$$;
