-- =====================================================================
-- LE CONTENU (chantier du référencement, 08/12) · 2 — LES CONSEILS
-- =====================================================================
-- Sur une recherche générale (« valise cabine Tunisie », « comment choisir
-- une perceuse »), une boutique ne se place pas avec ses fiches seules :
-- il lui faut des pages qui répondent à la question. Ce sont les CONSEILS,
-- un genre de page à part, écrit par le commerçant dans l'éditeur de la
-- vitrine (panneau Conseils), et publié avec le reste à « Publier » :
--
-- · un titre, un chapô (le paragraphe d'entrée, aussi la description par
--   défaut), un corps avec la mise en forme des pages (intertitres,
--   listes, gras, liens), une image de couverture et sa description, un
--   auteur (vide : la boutique), les produits et les rayons dont il parle,
--   et, s'il le faut, son titre et sa description « pour Google » ;
-- · sa date : celle de sa première mise en ligne, posée par la base (pas
--   de date inventée) ; « mis à jour » : la dernière fois que son contenu
--   publié a changé ;
-- · servi à /conseils/<adresse> ; la liste à /conseils (l'adresse est
--   désormais à la vitrine : aucune page ne la prend) ;
-- · le maillage : une fiche et un rayon montrent les conseils qui les
--   citent (public.conseils_publics, filtrés), un conseil ses produits liés
--   (publiés seulement, lus ensuite avec leur prix et leur stock réels) ;
-- · le réglage vitrine.conseils_menu (éteint par défaut) met « Conseils »
--   au menu de la vitrine ; le pied de page y mène dès qu'il y en a un.
--
-- Comme les pages (migration 68) : chaque conseil a son brouillon
-- (`brouillon`), ce que les visiteurs lisent reste dans les colonnes
-- jusqu'à « Publier » ; abandonner le brouillon de la vitrine abandonne
-- aussi ceux des conseils ; l'aperçu les lit avec le jeton du brouillon.
-- Les images de couverture que plus rien n'emploie (remplacées, d'un
-- brouillon abandonné, d'un conseil retiré) sont rendues à la route, qui
-- retire du dépôt celles que le backoffice a déposées.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. L'adresse /conseils est à la vitrine
-- ---------------------------------------------------------------------
-- Une page qui l'aurait prise (avant ce jour, rien ne l'interdisait) en
-- change : la route de la vitrine la masquerait. Elle prend « nos-conseils »
-- (ou, déjà pris, une adresse qui lui est propre).
update public.pages_boutique p
   set slug = case when exists (select 1 from public.pages_boutique q where q.boutique_id = p.boutique_id and q.slug = 'nos-conseils')
                   then 'conseils-' || left(replace(p.id::text, '-', ''), 8) else 'nos-conseils' end
 where p.slug = 'conseils';

alter table public.pages_boutique drop constraint pages_slug_libre;
alter table public.pages_boutique add constraint pages_slug_libre check (slug not in (
  'catalogue', 'categorie', 'produit', 'recherche', 'commande', 'compte', 'devis', 'filtrer',
  'conditions-de-vente', 'mentions-legales', 'confidentialite', 'garantie-et-sav',
  'contact', 'suivi', 'pages', 'api', 'crochets',
  'panier', 'favoris', 'stats', 'alerte-retour', 'lettre', 'conseils'));

-- ---------------------------------------------------------------------
-- 1. La table
-- ---------------------------------------------------------------------
create table public.conseils (
  id                  uuid primary key default gen_random_uuid(),
  boutique_id         uuid not null references plateforme.boutiques (id) on delete cascade,
  slug                text not null,
  titre_fr            text not null check (char_length(btrim(titre_fr)) between 2 and 110),
  titre_ar            text check (titre_ar is null or char_length(btrim(titre_ar)) between 2 and 110),
  -- Le chapô : le paragraphe d'entrée, en tête de l'article et sur sa carte.
  chapo_fr            text not null default '' check (char_length(chapo_fr) <= 320),
  chapo_ar            text check (chapo_ar is null or char_length(chapo_ar) <= 320),
  corps_fr            text not null default '' check (char_length(corps_fr) <= 40000),
  corps_ar            text check (corps_ar is null or char_length(corps_ar) <= 40000),
  -- L'image de couverture (un chemin du dépôt de la boutique) et ce qu'elle montre.
  couverture          text check (couverture is null or char_length(couverture) <= 200),
  couverture_alt_fr   text check (couverture_alt_fr is null or char_length(couverture_alt_fr) between 1 and 200),
  -- Qui l'a écrit (« Sami, au comptoir ») ; NULL : la boutique.
  auteur              text check (auteur is null or char_length(btrim(auteur)) between 2 and 80),
  -- Les produits et les rayons dont il parle, dans l'ordre voulu. Un
  -- produit retiré depuis n'est plus montré (lus par jointure).
  produits            uuid[] not null default '{}' check (cardinality(produits) <= 12),
  rayons              uuid[] not null default '{}' check (cardinality(rayons) <= 6),
  meta_titre_fr       text check (meta_titre_fr is null or char_length(meta_titre_fr) between 1 and 70),
  meta_description_fr text check (meta_description_fr is null or char_length(meta_description_fr) between 1 and 200),
  publie              boolean not null default false,
  -- Sa première mise en ligne (datePublished), puis la dernière fois que son
  -- contenu publié a changé (dateModified) : posées par la base.
  publie_le           timestamptz,
  contenu_le          timestamptz not null default now(),
  -- Relue à l'enregistrement : un conseil qu'un collègue a changé entre-temps
  -- est refusé, pas écrasé.
  version             integer not null default 1,
  brouillon           jsonb,
  brouillon_le        timestamptz,
  brouillon_par       uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  updated_by          uuid references auth.users (id) on delete set null,
  unique (boutique_id, id),
  unique (boutique_id, slug),
  constraint conseils_slug check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 80),
  constraint conseils_date check (not publie or publie_le is not null)
);

comment on table public.conseils is
  'Les pages de conseils d''une boutique (« Comment choisir sa valise cabine »), écrites dans l''éditeur de la vitrine, servies à /conseils/<slug>.';
comment on column public.conseils.brouillon is
  'Le brouillon du conseil écrit dans l''éditeur ({titre_fr, chapo_fr, corps_fr, couverture, couverture_alt_fr, auteur, produits, rayons, meta_titre_fr, meta_description_fr, publie}) : en ligne à « Publier ». NULL : rien en attente.';

create index conseils_publies_idx on public.conseils (boutique_id, publie_le desc) where publie;
create index conseils_produits_idx on public.conseils using gin (produits);
create index conseils_rayons_idx on public.conseils using gin (rayons);

-- Les dates : la première mise en ligne, et le dernier changement du contenu.
create function private.conseils_dates()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.titre_fr, new.chapo_fr, new.corps_fr, new.couverture, new.couverture_alt_fr, new.auteur, new.produits, new.rayons)
       is distinct from (old.titre_fr, old.chapo_fr, old.corps_fr, old.couverture, old.couverture_alt_fr, old.auteur, old.produits, old.rayons) then
    new.contenu_le := now();
  end if;
  if new.publie and new.publie_le is null then
    new.publie_le := now();
  end if;
  return new;
end;
$$;
revoke execute on function private.conseils_dates() from public, anon, authenticated;

create trigger conseils_dates before insert or update on public.conseils
  for each row execute function private.conseils_dates();
create trigger conseils_updated_at before update on public.conseils
  for each row execute function private.set_updated_at();
create trigger conseils_boutique_immuable before update of boutique_id on public.conseils
  for each row execute function private.boutique_immuable();

alter table public.conseils enable row level security;
create policy "conseils : l'équipe lit ceux de sa boutique"
  on public.conseils for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.conseils from anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Les outils
-- ---------------------------------------------------------------------
-- Une liste d'identifiants écrite en JSON (le brouillon) : un tableau uuid[], dans l'ordre.
create function private.ids_de(p_liste jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(x::uuid order by n), '{}')
    from jsonb_array_elements_text(case when jsonb_typeof(p_liste) = 'array' then p_liste else '[]'::jsonb end) with ordinality t(x, n);
$$;
revoke execute on function private.ids_de(jsonb) from public, anon, authenticated;

-- Les produits liés que la vitrine montre : publiés, dans l'ordre du conseil (leurs adresses).
create function private.conseil_produits(p_boutique_id uuid, p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(p.slug order by o.n), '[]'::jsonb)
    from unnest(p_ids) with ordinality o(id, n)
    join public.produits p on p.boutique_id = p_boutique_id and p.id = o.id and p.publie;
$$;
revoke execute on function private.conseil_produits(uuid, uuid[]) from public, anon, authenticated;

-- Les rayons liés que la vitrine montre : actifs, dans l'ordre du conseil.
create function private.conseil_rayons(p_boutique_id uuid, p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'nom_fr', c.nom_fr, 'nom_ar', c.nom_ar) order by o.n), '[]'::jsonb)
    from unnest(p_ids) with ordinality o(id, n)
    join public.categories c on c.boutique_id = p_boutique_id and c.id = o.id and c.actif;
$$;
revoke execute on function private.conseil_rayons(uuid, uuid[]) from public, anon, authenticated;

-- Le nombre de mots d'un texte (le temps de lecture se compte dans la vitrine).
create function private.mots(p_texte text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_length(regexp_split_to_array(nullif(btrim(coalesce(p_texte, '')), ''), '\s+'), 1), 0);
$$;
revoke execute on function private.mots(text) from public, anon, authenticated;

-- Les images de couverture qu'emploient les conseils d'une boutique : en ligne et dans leurs brouillons.
create function private.couvertures_conseils(p_boutique_id uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select c.couverture from public.conseils c where c.boutique_id = p_boutique_id and c.couverture is not null
  union
  select c.brouillon ->> 'couverture' from public.conseils c
   where c.boutique_id = p_boutique_id and nullif(c.brouillon ->> 'couverture', '') is not null;
$$;
revoke execute on function private.couvertures_conseils(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Le brouillon d'un conseil : sa forme
-- ---------------------------------------------------------------------
create function private.valide_conseil_brouillon(p_boutique_id uuid, p_contenu jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cle text;
  v_produits uuid[];
  v_rayons uuid[];
begin
  if jsonb_typeof(p_contenu) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_contenu) k
                 where k not in ('titre_fr', 'chapo_fr', 'corps_fr', 'couverture', 'couverture_alt_fr', 'auteur',
                                 'produits', 'rayons', 'meta_titre_fr', 'meta_description_fr', 'publie'))
     or not (p_contenu ?& array['titre_fr', 'chapo_fr', 'corps_fr', 'publie'])
     or jsonb_typeof(p_contenu -> 'titre_fr') <> 'string' or jsonb_typeof(p_contenu -> 'chapo_fr') <> 'string'
     or jsonb_typeof(p_contenu -> 'corps_fr') <> 'string' or jsonb_typeof(p_contenu -> 'publie') <> 'boolean'
     or jsonb_typeof(coalesce(p_contenu -> 'produits', '[]')) <> 'array'
     or jsonb_typeof(coalesce(p_contenu -> 'rayons', '[]')) <> 'array' then
    raise exception 'Conseil : {titre_fr, chapo_fr, corps_fr, publie} attendu, et le reste à sa forme' using errcode = 'check_violation', hint = 'forme';
  end if;
  foreach v_cle in array array['couverture', 'couverture_alt_fr', 'auteur', 'meta_titre_fr', 'meta_description_fr'] loop
    if jsonb_typeof(coalesce(p_contenu -> v_cle, 'null')) not in ('string', 'null') then
      raise exception 'Conseil : % attendu en texte', v_cle using errcode = 'check_violation', hint = 'forme';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(coalesce(p_contenu -> 'produits', '[]') || coalesce(p_contenu -> 'rayons', '[]')) x
              where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'Conseil : les produits et les rayons liés se donnent par leur identifiant' using errcode = 'check_violation', hint = 'forme';
  end if;

  if char_length(btrim(p_contenu ->> 'titre_fr')) not between 2 and 110 then
    raise exception 'Le titre compte de 2 à 110 caractères' using errcode = 'check_violation', hint = 'titre';
  end if;
  if char_length(btrim(p_contenu ->> 'chapo_fr')) > 320 then
    raise exception 'Le chapô dépasse 320 caractères : il se lit d''un regard' using errcode = 'check_violation', hint = 'chapo';
  end if;
  if char_length(p_contenu ->> 'corps_fr') > 40000 then
    raise exception 'Texte trop long (40 000 caractères au plus)' using errcode = 'check_violation', hint = 'corps';
  end if;
  if char_length(private.texte_google(p_contenu ->> 'couverture_alt_fr')) > 200 then
    raise exception 'La description de l''image dépasse 200 caractères' using errcode = 'check_violation', hint = 'couverture';
  end if;
  if char_length(private.texte_google(p_contenu ->> 'auteur')) not between 2 and 80 then
    raise exception 'L''auteur : un nom de 2 à 80 caractères, ou rien (la boutique)' using errcode = 'check_violation', hint = 'auteur';
  end if;
  if char_length(private.texte_google(p_contenu ->> 'meta_titre_fr')) > 70 then
    raise exception 'Titre pour Google trop long : 70 caractères au plus' using errcode = 'check_violation', hint = 'seo_titre';
  end if;
  if char_length(private.texte_google(p_contenu ->> 'meta_description_fr')) > 200 then
    raise exception 'Description pour Google trop longue : 200 caractères au plus' using errcode = 'check_violation', hint = 'seo_description';
  end if;
  begin
    perform private.valide_chemin(p_boutique_id, nullif(p_contenu ->> 'couverture', ''));
  exception when check_violation then
    raise exception 'Image de couverture illisible : elle se dépose depuis l''éditeur' using errcode = 'check_violation', hint = 'couverture';
  end;

  v_produits := private.ids_de(p_contenu -> 'produits');
  v_rayons := private.ids_de(p_contenu -> 'rayons');
  if cardinality(v_produits) > 12 or (select count(distinct x) from unnest(v_produits) x) <> cardinality(v_produits) then
    raise exception 'Douze produits liés au plus, chacun une fois' using errcode = 'check_violation', hint = 'produits';
  end if;
  if exists (select 1 from unnest(v_produits) x
              where not exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = x)) then
    raise exception 'Un produit lié n''est pas (ou plus) au catalogue : rechargez la page' using errcode = 'check_violation', hint = 'produits';
  end if;
  if cardinality(v_rayons) > 6 or (select count(distinct x) from unnest(v_rayons) x) <> cardinality(v_rayons) then
    raise exception 'Six rayons liés au plus, chacun une fois' using errcode = 'check_violation', hint = 'rayons';
  end if;
  if exists (select 1 from unnest(v_rayons) x
              where not exists (select 1 from public.categories c where c.boutique_id = p_boutique_id and c.id = x)) then
    raise exception 'Un rayon lié n''existe plus : rechargez la page' using errcode = 'check_violation', hint = 'rayons';
  end if;
end;
$$;
revoke execute on function private.valide_conseil_brouillon(uuid, jsonb) from public, anon, authenticated;

-- Un conseil (ou son brouillon), tel que l'éditeur l'écrit.
create function private.contenu_conseil(c public.conseils)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'titre_fr', c.titre_fr, 'chapo_fr', c.chapo_fr, 'corps_fr', c.corps_fr,
    'couverture', c.couverture, 'couverture_alt_fr', c.couverture_alt_fr, 'auteur', c.auteur,
    'produits', to_jsonb(c.produits), 'rayons', to_jsonb(c.rayons),
    'meta_titre_fr', c.meta_titre_fr, 'meta_description_fr', c.meta_description_fr, 'publie', c.publie);
$$;
revoke execute on function private.contenu_conseil(public.conseils) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Le backoffice : lire, écrire le brouillon, créer, retirer
-- ---------------------------------------------------------------------
-- L'éditeur : les conseils (en ligne et leur brouillon), et de quoi les lier
-- (les produits en vitrine, les mis en avant d'abord, et ceux déjà liés ; les rayons).
create function public.gestion_conseils(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'conseils', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'slug', c.slug, 'version', c.version, 'publie_le', c.publie_le, 'modifie_le', c.contenu_le,
               'en_ligne', private.contenu_conseil(c), 'brouillon', c.brouillon)
             order by c.publie_le desc nulls first, c.created_at desc)
        from public.conseils c where c.boutique_id = p_boutique_id), '[]'::jsonb),
    'produits', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'slug', x.slug, 'nom', x.nom, 'image', x.image, 'publie', x.publie) order by x.rang)
        from (select p.id, p.slug, coalesce(p.nom_fr, p.nom_ar) as nom, p.publie,
                     (select i.chemin from public.produit_images i
                       where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position, i.created_at limit 1) as image,
                     row_number() over (order by p.publie desc, p.mis_en_avant desc, p.position, coalesce(p.nom_fr, p.nom_ar), p.slug) as rang
                from public.produits p
               where p.boutique_id = p_boutique_id
                 and (p.publie
                      or p.id in (select unnest(c.produits) from public.conseils c where c.boutique_id = p_boutique_id)
                      or p.id in (select unnest(private.ids_de(c.brouillon -> 'produits')) from public.conseils c
                                   where c.boutique_id = p_boutique_id and c.brouillon is not null))
               order by rang
               limit 1000) x), '[]'::jsonb),
    'rayons', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'nom', coalesce(c.nom_fr, c.nom_ar), 'actif', c.actif,
               'parent', (select coalesce(k.nom_fr, k.nom_ar) from public.categories k where k.boutique_id = c.boutique_id and k.id = c.parent_id))
             order by c.parent_id nulls first, c.position, c.slug)
        from public.categories c where c.boutique_id = p_boutique_id), '[]'::jsonb));
end;
$$;

comment on function public.gestion_conseils(uuid) is
  'Les conseils d''une boutique pour l''éditeur de la vitrine (en ligne et leur brouillon), les produits (en vitrine d''abord, mille au plus, et ceux déjà liés) et les rayons à lier — toute l''équipe.';

-- `p_conseil` : {id, version, contenu} pour un conseil (contenu NULL : son
-- brouillon abandonné) ; {slug, contenu} pour en créer un, hors ligne, son
-- brouillon dedans. La version est celle du conseil en ligne, lue à
-- l'ouverture : changée entre-temps, refus.
create function public.gestion_brouillon_conseil(p_boutique_id uuid, p_conseil jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_conseil ->> 'id', '')::uuid;
  v_contenu jsonb := case when jsonb_typeof(p_conseil -> 'contenu') = 'object' then p_conseil -> 'contenu' end;
  v_slug text := lower(btrim(coalesce(p_conseil ->> 'slug', '')));
  v_avant public.conseils;
  v_apres public.conseils;
  v_brouillon public.themes_brouillons;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not exists (select 1 from public.themes t where t.boutique_id = p_boutique_id) then
    raise exception 'La boutique n''a pas encore de thème : la console le pose à sa mise en place'
      using errcode = 'check_violation', hint = 'theme';
  end if;
  if v_contenu is not null then
    perform private.valide_conseil_brouillon(p_boutique_id, v_contenu);
  end if;

  if v_id is null then
    if v_contenu is null then
      raise exception 'Un conseil neuf a besoin de son titre' using errcode = 'check_violation', hint = 'forme';
    end if;
    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) not between 2 and 80 then
      raise exception 'Adresse illisible : des minuscules, des chiffres et des tirets, de 2 à 80 caractères (« choisir-sa-valise »)'
        using errcode = 'check_violation', hint = 'slug';
    end if;
    begin
      insert into public.conseils (boutique_id, slug, titre_fr, publie, updated_by, brouillon, brouillon_le, brouillon_par)
      values (p_boutique_id, v_slug, btrim(v_contenu ->> 'titre_fr'), false, auth.uid(), v_contenu, now(), auth.uid())
      returning * into v_apres;
    exception when unique_violation then
      raise exception 'Un autre conseil a déjà cette adresse' using errcode = 'check_violation', hint = 'slug';
    end;
    perform private.console_trace(auth.uid(), p_boutique_id, 'conseil.creer', v_apres.id::text, null,
      jsonb_build_object('slug', v_apres.slug, 'titre', v_apres.titre_fr, 'publie', false, 'brouillon', true));
  else
    select * into v_avant from public.conseils c where c.boutique_id = p_boutique_id and c.id = v_id for update;
    if not found then
      raise exception 'Conseil introuvable' using errcode = 'check_violation', hint = 'conseil';
    end if;
    if nullif(p_conseil ->> 'version', '')::integer is distinct from v_avant.version then
      raise exception 'Ce conseil a été modifié entre-temps : rechargez-le avant d''écrire' using errcode = 'check_violation', hint = 'version';
    end if;
    update public.conseils c
       set brouillon = v_contenu,
           brouillon_le = case when v_contenu is null then null else now() end,
           brouillon_par = case when v_contenu is null then null else auth.uid() end
     where c.id = v_id
    returning * into v_apres;
  end if;

  -- Le brouillon de la vitrine avance d'une version : l'aperçu (son adresse
  -- interne porte la version) rend le conseil tel qu'il est maintenant.
  perform private.brouillon_vitrine(p_boutique_id);
  update public.themes_brouillons b set version = b.version + 1, updated_at = now(), updated_by = auth.uid()
   where b.boutique_id = p_boutique_id
  returning * into v_brouillon;
  return jsonb_build_object('id', v_apres.id, 'slug', v_apres.slug, 'version', v_apres.version,
                            'jeton', v_brouillon.jeton, 'brouillon_version', v_brouillon.version);
end;
$$;

comment on function public.gestion_brouillon_conseil(uuid, jsonb) is
  'Écrit le brouillon d''un conseil ({id, version, contenu} ; contenu NULL l''abandonne) ou crée un conseil hors ligne, son brouillon dedans ({slug, contenu}) — propriétaire, administrateur. La version du conseil en ligne lue est exigée (indice « version ») ; la forme est vérifiée (indices « forme », « titre », « chapo », « corps », « couverture », « auteur », « produits », « rayons », « seo_titre », « seo_description », « slug »). Fait avancer le brouillon de la vitrine et rend son jeton : rien n''est en ligne avant « Publier ».';

-- Retirer un conseil : aussitôt, comme une page. Rend la version et le jeton
-- du brouillon de la vitrine (l'aperçu suit), et ses images de couverture
-- que plus rien n'emploie.
create function public.gestion_retirer_conseil(p_boutique_id uuid, p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v public.conseils;
  v_couvertures text[];
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  delete from public.conseils c where c.boutique_id = p_boutique_id and c.id = p_id returning * into v;
  if not found then
    raise exception 'Conseil introuvable' using errcode = 'check_violation', hint = 'conseil';
  end if;
  v_couvertures := array_remove(array[v.couverture, nullif(v.brouillon ->> 'couverture', '')], null);
  perform private.console_trace(auth.uid(), p_boutique_id, 'conseil.retirer', p_id::text,
    jsonb_build_object('slug', v.slug, 'titre', v.titre_fr, 'publie', v.publie), null);
  return private.brouillon_avance(p_boutique_id) || jsonb_build_object('orphelins', coalesce((
    select jsonb_agg(distinct x) from unnest(v_couvertures) x
     where x not in (select private.couvertures_conseils(p_boutique_id))), '[]'::jsonb));
end;
$$;

revoke execute on function public.gestion_conseils(uuid)                  from public, anon;
revoke execute on function public.gestion_brouillon_conseil(uuid, jsonb)  from public, anon;
revoke execute on function public.gestion_retirer_conseil(uuid, uuid)     from public, anon;
grant  execute on function public.gestion_conseils(uuid)                  to authenticated;
grant  execute on function public.gestion_brouillon_conseil(uuid, jsonb)  to authenticated;
grant  execute on function public.gestion_retirer_conseil(uuid, uuid)     to authenticated;

-- ---------------------------------------------------------------------
-- 5. Publier, abandonner : les conseils avec le reste ; les pages avec ce
--    qu'elles disent à Google (migration …_referencement_rayons_pages)
-- ---------------------------------------------------------------------
create or replace function public.gestion_publier_apparence(p_boutique_id uuid, p_contenu jsonb, p_version integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_avant public.themes;
  v_apres public.themes;
  v_brouillon jsonb;
  v_reglages_avant jsonb;
  v_pages jsonb;
  v_conseils jsonb;
  v_couvertures text[];
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_avant from public.themes t where t.boutique_id = p_boutique_id for update;
  if not found then
    raise exception 'La boutique n''a pas encore de thème : la console le pose à sa mise en place'
      using errcode = 'check_violation', hint = 'theme';
  end if;
  if p_version is distinct from v_avant.version then
    raise exception 'L''apparence a été modifiée entre-temps : rechargez-la avant de publier'
      using errcode = 'check_violation', hint = 'version';
  end if;
  perform private.valide_contenu_apparence(p_boutique_id, p_contenu);
  perform private.valide_reglages_brouillon(p_boutique_id, p_contenu -> 'reglages');
  select b.contenu into v_brouillon from public.themes_brouillons b where b.boutique_id = p_boutique_id;
  v_couvertures := array(select private.couvertures_conseils(p_boutique_id));

  update public.themes t
     set code = p_contenu ->> 'code', couleurs = p_contenu -> 'couleurs', polices = p_contenu -> 'polices',
         style = p_contenu -> 'style',
         -- Sans `sections`, l'accueil publié reste tel quel.
         sections = case when p_contenu ? 'sections' then
                      case when jsonb_typeof(p_contenu -> 'sections') = 'array' then p_contenu -> 'sections' else null end
                    else t.sections end,
         updated_by = auth.uid()
   where t.boutique_id = p_boutique_id
  returning * into v_apres;

  -- Les réglages de la vitrine changés dans l'éditeur.
  if jsonb_typeof(p_contenu -> 'reglages') = 'object' then
    select jsonb_object_agg(e.key, r.valeur) into v_reglages_avant
      from jsonb_each(p_contenu -> 'reglages') e
      left join public.reglages r on r.boutique_id = p_boutique_id and r.cle = e.key;
    insert into public.reglages as r (boutique_id, cle, valeur)
    select p_boutique_id, e.key, e.value from jsonb_each(p_contenu -> 'reglages') e
    on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
  end if;

  -- Les pages écrites dans l'éditeur : leur brouillon passe en ligne (avec
  -- leur titre et leur description pour Google, s'il les porte).
  with publiees as (
    update public.pages_boutique p
       set titre_fr = btrim(p.brouillon ->> 'titre_fr'), corps_fr = p.brouillon ->> 'corps_fr', genre = p.brouillon ->> 'genre',
           publie = (p.brouillon ->> 'publie')::boolean, dans_pied = (p.brouillon ->> 'dans_pied')::boolean,
           meta_titre_fr = case when p.brouillon ? 'meta_titre_fr' then private.texte_google(p.brouillon ->> 'meta_titre_fr') else p.meta_titre_fr end,
           meta_description_fr = case when p.brouillon ? 'meta_description_fr' then private.texte_google(p.brouillon ->> 'meta_description_fr') else p.meta_description_fr end,
           version = p.version + 1, updated_by = auth.uid(), brouillon = null, brouillon_le = null, brouillon_par = null
     where p.boutique_id = p_boutique_id and p.brouillon is not null
    returning p.slug, p.publie
  )
  select jsonb_agg(jsonb_build_object('slug', slug, 'publie', publie) order by slug) into v_pages from publiees;

  -- Les conseils écrits dans l'éditeur : leur brouillon passe en ligne.
  with publies as (
    update public.conseils c
       set titre_fr = btrim(c.brouillon ->> 'titre_fr'), chapo_fr = btrim(c.brouillon ->> 'chapo_fr'), corps_fr = c.brouillon ->> 'corps_fr',
           couverture = nullif(c.brouillon ->> 'couverture', ''),
           couverture_alt_fr = case when nullif(c.brouillon ->> 'couverture', '') is null then null
                                    else private.texte_google(c.brouillon ->> 'couverture_alt_fr') end,
           auteur = private.texte_google(c.brouillon ->> 'auteur'),
           produits = private.ids_de(c.brouillon -> 'produits'), rayons = private.ids_de(c.brouillon -> 'rayons'),
           meta_titre_fr = private.texte_google(c.brouillon ->> 'meta_titre_fr'),
           meta_description_fr = private.texte_google(c.brouillon ->> 'meta_description_fr'),
           publie = (c.brouillon ->> 'publie')::boolean,
           version = c.version + 1, updated_by = auth.uid(), brouillon = null, brouillon_le = null, brouillon_par = null
     where c.boutique_id = p_boutique_id and c.brouillon is not null
    returning c.slug, c.publie
  )
  select jsonb_agg(jsonb_build_object('slug', slug, 'publie', publie) order by slug) into v_conseils from publies;
  delete from public.themes_brouillons b where b.boutique_id = p_boutique_id;

  perform private.console_trace(auth.uid(), p_boutique_id, 'apparence.publier', 'apparence',
    jsonb_build_object('code', v_avant.code, 'couleurs', v_avant.couleurs, 'polices', v_avant.polices, 'style', v_avant.style,
                       'sections', (select jsonb_agg(x ->> 'type') from jsonb_array_elements(coalesce(v_avant.sections, '[]'::jsonb)) x))
      || case when v_reglages_avant is null then '{}'::jsonb else jsonb_build_object('reglages', v_reglages_avant) end,
    (p_contenu - 'sections') || jsonb_build_object('sections',
      (select jsonb_agg(x ->> 'type') from jsonb_array_elements(coalesce(v_apres.sections, '[]'::jsonb)) x))
      || case when v_pages is null then '{}'::jsonb else jsonb_build_object('pages', v_pages) end
      || case when v_conseils is null then '{}'::jsonb else jsonb_build_object('conseils', v_conseils) end);
  -- Les photos que plus rien n'emploie : celles de l'accueil d'avant et du
  -- brouillon que le nouvel accueil n'a pas gardées, les couvertures des
  -- conseils remplacées.
  return jsonb_build_object('version', v_apres.version, 'pages', coalesce(v_pages, '[]'::jsonb), 'conseils', coalesce(v_conseils, '[]'::jsonb),
    'orphelins', coalesce((
    select jsonb_agg(c order by c)
      from (select private.photos_sections(v_avant.sections) c
            union
            select private.photos_sections(v_brouillon -> 'sections')) a
     where c not in (select private.photos_sections(v_apres.sections))), '[]'::jsonb)
    || coalesce((select jsonb_agg(x order by x) from unnest(v_couvertures) x
                  where x not in (select private.couvertures_conseils(p_boutique_id))), '[]'::jsonb));
end;
$$;

comment on function public.gestion_publier_apparence(uuid, jsonb, integer) is
  'Publie la vitrine (propriétaire, administrateur) : structure, couleurs, polices, style et, si le contenu en porte, l''accueil et les réglages de l''en-tête et du pied de page ; les brouillons des pages et des conseils passent en ligne ; le brouillon s''efface. La version du thème lue est exigée (indice « version »), la forme est vérifiée. Rend la nouvelle version, les pages et les conseils publiés, et les photos que plus rien n''emploie (orphelins). Tracé au journal (apparence.publier).';

create or replace function public.gestion_brouillon_apparence(p_boutique_id uuid, p_contenu jsonb, p_version integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_avant public.themes_brouillons;
  v_version integer;
  v_jeton uuid;
  v_couvertures text[];
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not exists (select 1 from public.themes t where t.boutique_id = p_boutique_id) then
    raise exception 'La boutique n''a pas encore de thème : la console le pose à sa mise en place'
      using errcode = 'check_violation', hint = 'theme';
  end if;
  select * into v_avant from public.themes_brouillons b where b.boutique_id = p_boutique_id for update;
  if v_avant.version is distinct from p_version then
    raise exception 'Le brouillon a été modifié entre-temps : rechargez-le avant d''enregistrer'
      using errcode = 'check_violation', hint = 'version';
  end if;

  if p_contenu is null then
    v_couvertures := array(select private.couvertures_conseils(p_boutique_id));
    delete from public.themes_brouillons b where b.boutique_id = p_boutique_id;
    -- Les brouillons des pages et des conseils s'en vont avec (une page, un
    -- conseil créés dans l'éditeur restent, hors ligne).
    update public.pages_boutique p set brouillon = null, brouillon_le = null, brouillon_par = null
     where p.boutique_id = p_boutique_id and p.brouillon is not null;
    update public.conseils c set brouillon = null, brouillon_le = null, brouillon_par = null
     where c.boutique_id = p_boutique_id and c.brouillon is not null;
    -- Les photos que seul le brouillon employait.
    return jsonb_build_object('version', null, 'jeton', null, 'orphelins', coalesce((
      select jsonb_agg(c order by c)
        from private.photos_sections(v_avant.contenu -> 'sections') c
       where c not in (select private.photos_sections(t.sections) from public.themes t where t.boutique_id = p_boutique_id)), '[]'::jsonb)
      || coalesce((select jsonb_agg(x order by x) from unnest(v_couvertures) x
                    where x not in (select private.couvertures_conseils(p_boutique_id))), '[]'::jsonb));
  end if;

  perform private.valide_contenu_apparence(p_boutique_id, p_contenu);
  perform private.valide_reglages_brouillon(p_boutique_id, p_contenu -> 'reglages');
  insert into public.themes_brouillons as b (boutique_id, contenu, updated_by)
  values (p_boutique_id, p_contenu, auth.uid())
  on conflict (boutique_id) do update
     set contenu = excluded.contenu, version = b.version + 1, updated_at = now(), updated_by = auth.uid()
  returning b.version, b.jeton into v_version, v_jeton;
  return jsonb_build_object('version', v_version, 'jeton', v_jeton);
end;
$$;

-- L'éditeur lit aussi, pour chaque page, ce qu'elle dit à Google.
create or replace function public.gestion_apparence(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_theme public.themes;
  v_brouillon public.themes_brouillons;
begin
  perform private.catalogue_exige(p_boutique_id);
  select * into v_theme from public.themes t where t.boutique_id = p_boutique_id;
  select * into v_brouillon from public.themes_brouillons b where b.boutique_id = p_boutique_id;
  return jsonb_build_object(
    'theme', v_theme.boutique_id is not null,
    'version', v_theme.version,
    'publie', case when v_theme.boutique_id is null then null else jsonb_build_object(
      'code', v_theme.code, 'couleurs', v_theme.couleurs, 'polices', v_theme.polices, 'style', v_theme.style,
      'sections', v_theme.sections) end,
    'reglages', (select jsonb_object_agg(c.cle, coalesce(r.valeur, c.defaut))
                   from plateforme.reglages_catalogue c
                   left join public.reglages r on r.boutique_id = p_boutique_id and r.cle = c.cle
                  where c.cle = any (private.reglages_editeur())),
    -- Les pages : ce qui est en ligne, et leur brouillon.
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'slug', p.slug, 'genre', p.genre, 'titre_fr', p.titre_fr, 'corps_fr', p.corps_fr,
               'publie', p.publie, 'dans_pied', p.dans_pied, 'position', p.position, 'version', p.version,
               'meta_titre_fr', p.meta_titre_fr, 'meta_description_fr', p.meta_description_fr,
               'brouillon', p.brouillon)
             order by p.position, p.titre_fr)
        from public.pages_boutique p where p.boutique_id = p_boutique_id), '[]'::jsonb),
    'modifie_le', v_theme.updated_at,
    'modifie_par', (select u.email from auth.users u where u.id = v_theme.updated_by),
    'brouillon', case when v_brouillon.boutique_id is null then null else jsonb_build_object(
      'contenu', v_brouillon.contenu, 'version', v_brouillon.version, 'jeton', v_brouillon.jeton, 'modifie_le', v_brouillon.updated_at,
      'modifie_par', (select u.email from auth.users u where u.id = v_brouillon.updated_by)) end
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6. La vitrine : un conseil, la liste, et ceux qui citent une fiche ou un rayon
-- ---------------------------------------------------------------------
create function public.conseil_publique(p_boutique_id uuid, p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', c.slug, 'titre_fr', c.titre_fr, 'titre_ar', c.titre_ar, 'chapo_fr', c.chapo_fr, 'chapo_ar', c.chapo_ar,
    'corps_fr', c.corps_fr, 'corps_ar', c.corps_ar, 'couverture', c.couverture, 'couverture_alt_fr', c.couverture_alt_fr,
    'auteur', c.auteur, 'publie_le', c.publie_le, 'modifie_le', c.contenu_le,
    'meta_titre_fr', c.meta_titre_fr, 'meta_description_fr', c.meta_description_fr,
    'produits', private.conseil_produits(c.boutique_id, c.produits),
    'rayons', private.conseil_rayons(c.boutique_id, c.rayons))
  from public.conseils c
  join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
  where c.boutique_id = p_boutique_id and c.slug = p_slug and c.publie;
$$;

comment on function public.conseil_publique(uuid, text) is
  'Un conseil publié d''une boutique ouverte, avec ses produits liés en vitrine (leurs adresses, dans l''ordre) et ses rayons actifs ; NULL sinon.';

-- L'aperçu de l'éditeur : le conseil tel que son brouillon le montre, même hors ligne.
create function public.apercu_conseil(p_slug text, p_jeton uuid, p_conseil text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', c.slug,
    'titre_fr', coalesce(btrim(c.brouillon ->> 'titre_fr'), c.titre_fr), 'titre_ar', c.titre_ar,
    'chapo_fr', coalesce(btrim(c.brouillon ->> 'chapo_fr'), c.chapo_fr), 'chapo_ar', c.chapo_ar,
    'corps_fr', coalesce(c.brouillon ->> 'corps_fr', c.corps_fr), 'corps_ar', c.corps_ar,
    'couverture', case when c.brouillon is null then c.couverture else nullif(c.brouillon ->> 'couverture', '') end,
    'couverture_alt_fr', case when c.brouillon is null then c.couverture_alt_fr else private.texte_google(c.brouillon ->> 'couverture_alt_fr') end,
    'auteur', case when c.brouillon is null then c.auteur else private.texte_google(c.brouillon ->> 'auteur') end,
    'publie_le', coalesce(c.publie_le, c.brouillon_le, c.created_at), 'modifie_le', coalesce(c.brouillon_le, c.contenu_le),
    'meta_titre_fr', case when c.brouillon is null then c.meta_titre_fr else private.texte_google(c.brouillon ->> 'meta_titre_fr') end,
    'meta_description_fr', case when c.brouillon is null then c.meta_description_fr else private.texte_google(c.brouillon ->> 'meta_description_fr') end,
    'produits', private.conseil_produits(c.boutique_id, case when c.brouillon is null then c.produits else private.ids_de(c.brouillon -> 'produits') end),
    'rayons', private.conseil_rayons(c.boutique_id, case when c.brouillon is null then c.rayons else private.ids_de(c.brouillon -> 'rayons') end))
    from public.conseils c
    join public.themes_brouillons b on b.boutique_id = c.boutique_id and b.jeton = p_jeton
    join plateforme.boutiques x on x.id = c.boutique_id and x.slug = p_slug and x.statut = 'active'
   where c.slug = p_conseil;
$$;

comment on function public.apercu_conseil(text, uuid, text) is
  'Un conseil d''une boutique ouverte tel que son brouillon le montre — même hors ligne —, pour qui présente le jeton de l''aperçu de la vitrine ; NULL sinon.';

-- La liste : les conseils publiés, les plus récents d'abord ; `p_produit`
-- (l'adresse d'une fiche), `p_rayon` (celle d'un rayon) : ceux qui les citent.
create function public.conseils_publics(p_boutique_id uuid, p_produit text default null, p_rayon text default null, p_limite integer default 60)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.carte order by x.publie_le desc, x.slug), '[]'::jsonb)
    from (select c.publie_le, c.slug, jsonb_build_object(
                   'slug', c.slug, 'titre_fr', c.titre_fr, 'titre_ar', c.titre_ar, 'chapo_fr', c.chapo_fr, 'chapo_ar', c.chapo_ar,
                   'couverture', c.couverture, 'couverture_alt_fr', c.couverture_alt_fr, 'auteur', c.auteur,
                   'publie_le', c.publie_le, 'modifie_le', c.contenu_le, 'mots', private.mots(c.corps_fr)) as carte
            from public.conseils c
            join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
           where c.boutique_id = p_boutique_id and c.publie
             and (p_produit is null or exists (select 1 from public.produits p
                                                where p.boutique_id = c.boutique_id and p.slug = p_produit and p.id = any (c.produits)))
             and (p_rayon is null or exists (select 1 from public.categories k
                                              where k.boutique_id = c.boutique_id and k.slug = p_rayon and k.id = any (c.rayons)))
           order by c.publie_le desc, c.slug
           limit least(greatest(coalesce(p_limite, 60), 1), 500)) x;
$$;

comment on function public.conseils_publics(uuid, text, text, integer) is
  'Les conseils publiés d''une boutique ouverte, les plus récents d''abord (leurs cartes : titre, chapô, couverture, auteur, dates, nombre de mots) ; avec p_produit ou p_rayon (une adresse), ceux qui citent cette fiche ou ce rayon.';

-- L'aperçu de la liste : les conseils tels que le brouillon les montre.
create function public.apercu_conseils(p_slug text, p_jeton uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.carte order by x.quand desc, x.slug), '[]'::jsonb)
    from (select coalesce(c.publie_le, c.brouillon_le, c.created_at) as quand, c.slug, jsonb_build_object(
                   'slug', c.slug,
                   'titre_fr', coalesce(btrim(c.brouillon ->> 'titre_fr'), c.titre_fr), 'titre_ar', c.titre_ar,
                   'chapo_fr', coalesce(btrim(c.brouillon ->> 'chapo_fr'), c.chapo_fr), 'chapo_ar', c.chapo_ar,
                   'couverture', case when c.brouillon is null then c.couverture else nullif(c.brouillon ->> 'couverture', '') end,
                   'couverture_alt_fr', case when c.brouillon is null then c.couverture_alt_fr else private.texte_google(c.brouillon ->> 'couverture_alt_fr') end,
                   'auteur', case when c.brouillon is null then c.auteur else private.texte_google(c.brouillon ->> 'auteur') end,
                   'publie_le', coalesce(c.publie_le, c.brouillon_le, c.created_at), 'modifie_le', coalesce(c.brouillon_le, c.contenu_le),
                   'mots', private.mots(coalesce(c.brouillon ->> 'corps_fr', c.corps_fr))) as carte
            from public.conseils c
            join public.themes_brouillons b on b.boutique_id = c.boutique_id and b.jeton = p_jeton
            join plateforme.boutiques x on x.id = c.boutique_id and x.slug = p_slug and x.statut = 'active'
           where coalesce((c.brouillon ->> 'publie')::boolean, c.publie)) x;
$$;

comment on function public.apercu_conseils(text, uuid) is
  'Les conseils d''une boutique ouverte tels que le brouillon de la vitrine les montre (en ligne à la publication), pour qui présente le jeton de son aperçu ; [] sinon.';

revoke execute on function public.conseil_publique(uuid, text)                    from public;
revoke execute on function public.apercu_conseil(text, uuid, text)                from public;
revoke execute on function public.conseils_publics(uuid, text, text, integer)     from public;
revoke execute on function public.apercu_conseils(text, uuid)                     from public;
grant  execute on function public.conseil_publique(uuid, text)                    to anon, authenticated, service_role;
grant  execute on function public.apercu_conseil(text, uuid, text)                to anon, authenticated, service_role;
grant  execute on function public.conseils_publics(uuid, text, text, integer)     to anon, authenticated, service_role;
grant  execute on function public.apercu_conseils(text, uuid)                     to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7. Le cadre de la vitrine : les rayons disent ce qu'ils disent à Google,
--    et la boutique combien de conseils elle publie (le pied, le menu)
-- ---------------------------------------------------------------------
create or replace function private.cadre_boutique(p_boutique_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'boutique', jsonb_build_object(
      'id', b.id, 'slug', b.slug, 'nom', b.nom,
      'langue_defaut', b.langue_defaut, 'langues_actives', b.langues_actives, 'devise', b.devise,
      'hote_principal', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal),
      'nb_produits', (select count(*) from public.produits p where p.boutique_id = b.id and p.publie)),
    'configuration', public.configuration_publique(b.id),
    'theme', (select to_jsonb(t) - 'boutique_id' - 'updated_by' from public.themes t where t.boutique_id = b.id),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'parent_id', c.parent_id, 'slug', c.slug,
               'nom_fr', c.nom_fr, 'nom_ar', c.nom_ar,
               'description_fr', c.description_fr, 'description_ar', c.description_ar,
               'meta_titre_fr', c.meta_titre_fr, 'meta_description_fr', c.meta_description_fr,
               'image_chemin', c.image_chemin, 'position', c.position,
               'nb_produits', (select count(*) from public.produits p
                                where p.boutique_id = b.id and p.categorie_id = c.id and p.publie))
             order by c.position, c.slug)
      from public.categories c where c.boutique_id = b.id and c.actif), '[]'::jsonb),
    'zones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom_fr', z.nom_fr, 'nom_ar', z.nom_ar, 'frais_millimes', z.frais_millimes,
               'delai_jours_min', z.delai_jours_min, 'delai_jours_max', z.delai_jours_max)
             order by z.position)
      from public.zones_livraison z where z.boutique_id = b.id and z.actif), '[]'::jsonb),
    -- Un gouvernorat hors de toute zone active paie le tarif fixe : la fiche
    -- produit compte ce tarif dans la fourchette qu'elle annonce.
    'hors_zone', exists (
      select 1 from public.gouvernorats g
       where not exists (select 1 from public.zones_gouvernorats zg
                           join public.zones_livraison z on z.boutique_id = zg.boutique_id and z.id = zg.zone_id and z.actif
                          where zg.boutique_id = b.id and zg.gouvernorat_code = g.code)),
    -- Le supplément au poids, s'il est en vigueur (conditions de vente, tunnel).
    'tranches_poids', case when coalesce((private.reglage(b.id, 'livraison.supplement_poids') #>> '{}')::boolean, false) then
      coalesce((select jsonb_agg(jsonb_build_object('jusqu_a_grammes', t.jusqu_a_grammes, 'supplement_millimes', t.supplement_millimes)
                                 order by t.jusqu_a_grammes nulls last)
                  from public.tranches_poids t where t.boutique_id = b.id), '[]'::jsonb) end,
    -- Les pages publiées, dans l'ordre de la boutique.
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('slug', p.slug, 'titre_fr', p.titre_fr, 'titre_ar', p.titre_ar,
                                          'genre', p.genre, 'dans_pied', p.dans_pied)
             order by p.position, p.titre_fr)
      from public.pages_boutique p where p.boutique_id = b.id and p.publie), '[]'::jsonb),
    -- Les conseils publiés : combien (le pied de page, le menu y mènent dès le premier).
    'conseils', (select count(*) from public.conseils c where c.boutique_id = b.id and c.publie)
  )
  from plateforme.boutiques b
  where b.id = p_boutique_id;
$$;

-- L'aperçu : les pages, et le nombre de conseils, tels que le brouillon les montre.
create or replace function public.apercu_apparence(p_slug text, p_jeton uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select b.contenu || jsonb_build_object('pages', coalesce((
           select jsonb_agg(jsonb_build_object(
                    'slug', p.slug, 'titre_fr', coalesce(btrim(p.brouillon ->> 'titre_fr'), p.titre_fr), 'titre_ar', p.titre_ar,
                    'genre', coalesce(p.brouillon ->> 'genre', p.genre),
                    'dans_pied', coalesce((p.brouillon ->> 'dans_pied')::boolean, p.dans_pied))
                  order by p.position, p.titre_fr)
             from public.pages_boutique p
            where p.boutique_id = b.boutique_id and coalesce((p.brouillon ->> 'publie')::boolean, p.publie)), '[]'::jsonb),
         'conseils', (select count(*) from public.conseils c
                       where c.boutique_id = b.boutique_id and coalesce((c.brouillon ->> 'publie')::boolean, c.publie)))
    from public.themes_brouillons b
    join plateforme.boutiques x on x.id = b.boutique_id
   where x.slug = p_slug and x.statut = 'active' and b.jeton = p_jeton;
$$;

-- ---------------------------------------------------------------------
-- 8. Le réglage : « Conseils » au menu de la vitrine
-- ---------------------------------------------------------------------
insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('vitrine.conseils_menu', 'booleen', null, 'false', 'vitrine', null, true,
     'Conseils au menu',
     'Oui = « Conseils » au menu de la vitrine (en-tête, menu du téléphone), dès qu''un conseil est en ligne. Non = au pied de page seulement.', 47);

-- L'éditeur de la vitrine le règle (panneau Conseils), avec l'en-tête et le pied.
create or replace function private.reglages_editeur()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['vitrine.annonce', 'contact.instagram', 'contact.facebook', 'contact.tiktok', 'contact.horaires',
               'vitrine.whatsapp_flottant', 'vitrine.signature_pied', 'vitrine.conseils_menu']
$$;

notify pgrst, 'reload schema';
