-- ============================================================================
-- LE RÉFÉRENCEMENT — être trouvé sur Google, Bing et dans les assistants (IA)
--
-- Demandé par Skander le 01/12 : « le plus important, c'est le SEO des
-- boutiques ». La vitrine avait déjà son plan du site, ses adresses
-- canoniques et les données structurées de ses fiches. Il manquait de quoi
-- la DÉCLARER et la NOURRIR :
--   · la validation de propriété (Google Search Console, Bing Webmaster) :
--     deux réglages, un champ chacun ;
--   · le flux produits pour Google Merchant Center (réglage, coupé par
--     défaut) : les produits paraissent dans Google Shopping, d'où Google
--     tire aussi les réponses de son mode IA et de Gemini ;
--   · les robots des assistants (GPTBot, ClaudeBot, Google-Extended…) :
--     autorisés comme aujourd'hui, ou refusés — au choix de la boutique ;
--   · un écran qui dit, fiche par fiche, ce qui manque pour être bien lu.
--
-- Rien d'inventé : le flux et le plan ne montrent que ce que la vitrine
-- montre déjà (mêmes règles de lecture publique).
-- ============================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('seo.google_verification', 'texte', null, '""', 'vitrine', null, true,
     'Validation Google Search Console',
     'Le code que Google donne pour prouver que la boutique est à vous (méthode « Balise HTML »). Rempli : la vitrine le porte, Google valide. Vide : rien.', 60),
  ('seo.bing_verification', 'texte', null, '""', 'vitrine', null, true,
     'Validation Bing Webmaster',
     'Le code que Bing donne (méthode « Balise meta »). Bing nourrit aussi ChatGPT et Copilot. Vide : rien.', 61),
  ('seo.flux_google', 'booleen', null, 'false', 'vitrine', null, true,
     'Flux produits pour Google',
     'Oui = la vitrine publie la liste de ses produits (prix, stock, photos, marque, code-barres) à l''adresse /flux/google.xml, à donner à Google Merchant Center. Non = pas de flux.', 62),
  ('seo.robots_ia', 'choix', '["autoriser", "refuser"]', '"autoriser"', 'vitrine', null, true,
     'Robots des assistants (IA)',
     'autoriser = ChatGPT, Gemini, Claude, Perplexity peuvent lire la vitrine et la citer (comme aujourd''hui). refuser = le fichier robots.txt le leur interdit.', 63);

-- Un code de validation est lisible ou il n'est pas enregistré.
create function private.valide_reglages_seo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text := btrim(coalesce(new.valeur #>> '{}', ''));
begin
  if jsonb_typeof(new.valeur) <> 'string' or v = '' then
    return new;
  end if;
  if new.cle = 'seo.google_verification' and v !~ '^[A-Za-z0-9_-]{20,120}$' then
    raise exception 'Code de validation Google illisible : collez le contenu de la balise (lettres, chiffres, tirets)'
      using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.bing_verification' and v !~ '^[A-Fa-f0-9]{20,64}$' then
    raise exception 'Code de validation Bing illisible : collez le contenu de la balise (chiffres et lettres de A à F)'
      using errcode = 'check_violation', hint = 'seo';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_seo() from public, anon, authenticated;

create trigger reglages_valide_seo
  before insert or update on public.reglages
  for each row when (new.cle in ('seo.google_verification', 'seo.bing_verification'))
  execute function private.valide_reglages_seo();

-- La fiche de la vitrine porte le code-barres de chaque déclinaison : il est
-- écrit dans ses données structurées (GTIN), le même que dans le flux —
-- Google rapproche les deux. La vue est celle de la migration des
-- précommandes, une clé de plus.
create or replace view public.vitrine_produits
with (security_invoker = true) as
 SELECT boutique_id,
    id,
    slug,
    nom_fr,
    nom_ar,
    description_fr,
    description_ar,
    marque,
    mis_en_avant,
    "position",
    created_at,
    meta_titre_fr,
    meta_description_fr,
    ( SELECT jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'slug', c.slug, 'nom_fr', c.nom_fr, 'nom_ar', c.nom_ar) AS jsonb_build_object
           FROM categories c
          WHERE c.boutique_id = p.boutique_id AND c.id = p.categorie_id AND c.actif) AS categorie,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('cle', o.cle, 'label_fr', o.label_fr, 'label_ar', o.label_ar) ORDER BY o."position", o.cle) AS jsonb_agg
           FROM produit_options o
          WHERE o.boutique_id = p.boutique_id AND o.produit_id = p.id), '[]'::jsonb) AS options,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', v.id, 'sku', v.sku, 'options', v.options, 'prix_millimes', v.prix_millimes, 'prix_barre_millimes', v.prix_barre_millimes, 'stock', v.stock, 'seuil_alerte_stock', v.seuil_alerte_stock, 'poids_grammes', v.poids_grammes, 'image_chemin', v.image_chemin, 'quantite_min', v.quantite_min, 'code_barres', v.code_barres, 'precommande',
                CASE
                    WHEN v.stock < COALESCE(v.quantite_min, 1) THEN precommande_vitrine(v.boutique_id, v.id)
                    ELSE NULL::jsonb
                END) ORDER BY v."position", v.sku) AS jsonb_agg
           FROM variantes v
          WHERE v.boutique_id = p.boutique_id AND v.produit_id = p.id AND v.actif), '[]'::jsonb) AS variantes,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('chemin', i.chemin, 'variante_id', i.variante_id, 'alt_fr', i.alt_fr, 'alt_ar', i.alt_ar) ORDER BY i."position", i.chemin) AS jsonb_agg
           FROM produit_images i
          WHERE i.boutique_id = p.boutique_id AND i.produit_id = p.id), '[]'::jsonb) AS images,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('cle', a.cle, 'label_fr', a.label_fr, 'label_ar', a.label_ar, 'unite', a.unite, 'type', a.type, 'en_carte', a.en_carte, 'valeur', p.caracteristiques ->> a.cle) ORDER BY a."position", a.label_fr) AS jsonb_agg
           FROM attributs a
          WHERE a.boutique_id = p.boutique_id AND p.caracteristiques ? a.cle), '[]'::jsonb) AS caracteristiques,
    note_produit(boutique_id, id) AS note,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('quantite', q.quantite, 'prix_millimes', q.prix_millimes) ORDER BY q.quantite) AS jsonb_agg
           FROM prix_quantite q
          WHERE q.boutique_id = p.boutique_id AND q.produit_id = p.id), '[]'::jsonb) AS paliers
   FROM produits p
  WHERE publie;

-- Le chemin d'un rayon : « Bagages > Valises cabine » (trois niveaux au plus).
create function private.chemin_rayon(p_boutique_id uuid, p_categorie_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select concat_ws(' > ', c3.nom_fr, c2.nom_fr, c1.nom_fr)
    from public.categories c1
    left join public.categories c2 on c2.boutique_id = c1.boutique_id and c2.id = c1.parent_id
    left join public.categories c3 on c3.boutique_id = c2.boutique_id and c3.id = c2.parent_id
   where c1.boutique_id = p_boutique_id and c1.id = p_categorie_id and c1.actif;
$$;
revoke execute on function private.chemin_rayon(uuid, uuid) from public, anon, authenticated;

-- Le plan du site : chaque produit publié, sa dernière modification, sa photo.
-- Sans « security definer » : les règles de lecture publique s'appliquent
-- (produits publiés d'une boutique visible).
create function public.vitrine_plan(p_boutique_id uuid)
returns table (slug text, nom text, maj timestamptz, image text)
language sql
stable
set search_path = ''
as $$
  select p.slug, coalesce(p.nom_fr, p.nom_ar), greatest(p.updated_at, p.created_at),
         (select i.chemin from public.produit_images i
           where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position, i.chemin limit 1)
    from public.produits p
   where p.boutique_id = p_boutique_id and p.publie
   order by p.position, p.slug
   limit 5000;
$$;
revoke execute on function public.vitrine_plan(uuid) from public;
grant execute on function public.vitrine_plan(uuid) to anon, authenticated;

-- Le flux produits (Google Merchant Center) : une ligne par produit, ses
-- déclinaisons en vente. Vide tant que le réglage est coupé, sur un site
-- vitrine aux prix masqués, et pour une boutique que le public ne voit pas.
create function public.vitrine_flux(p_boutique_id uuid, p_limite integer default 1000, p_decalage integer default 0)
returns table (slug text, nom text, description text, marque text, rayon text, maj timestamptz, images jsonb, variantes jsonb, options jsonb, caracteristiques jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select p.slug, coalesce(p.nom_fr, p.nom_ar), p.description_fr, p.marque,
         private.chemin_rayon(p.boutique_id, p.categorie_id),
         greatest(p.updated_at, p.created_at),
         coalesce((select jsonb_agg(i.chemin order by i.position, i.chemin)
                     from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id), '[]'::jsonb),
         (select jsonb_agg(jsonb_build_object(
                   'id', v.id, 'sku', v.sku, 'code_barres', v.code_barres, 'options', v.options,
                   'prix_millimes', v.prix_millimes, 'prix_barre_millimes', v.prix_barre_millimes,
                   'en_stock', v.stock >= greatest(coalesce(v.quantite_min, 1), 1),
                   'poids_grammes', v.poids_grammes, 'image_chemin', v.image_chemin) order by v.position, v.sku)
            from public.variantes v
           where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0),
         coalesce((select jsonb_object_agg(o.cle, o.label_fr)
                     from public.produit_options o where o.boutique_id = p.boutique_id and o.produit_id = p.id), '{}'::jsonb),
         -- La fiche technique (« Matière » → « Lin ») : la matière, la couleur, le motif d'un produit sans déclinaison.
         coalesce((select jsonb_object_agg(a.label_fr, p.caracteristiques ->> a.cle)
                     from public.attributs a
                    where a.boutique_id = p.boutique_id and p.caracteristiques ? a.cle
                      and nullif(btrim(p.caracteristiques ->> a.cle), '') is not null), '{}'::jsonb)
    from public.produits p
   where p.boutique_id = p_boutique_id and p.publie
     and p.boutique_id in (select private.boutiques_visibles())
     and coalesce((private.reglage(p_boutique_id, 'seo.flux_google'))::text::boolean, false)
     and not coalesce((private.reglage(p_boutique_id, 'vitrine.prix_masques'))::text::boolean, false)
     and exists (select 1 from public.variantes v
                  where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0)
   order by p.position, p.slug
   limit least(greatest(coalesce(p_limite, 1000), 1), 1000)
  offset greatest(coalesce(p_decalage, 0), 0);
$$;
revoke execute on function public.vitrine_flux(uuid, integer, integer) from public;
grant execute on function public.vitrine_flux(uuid, integer, integer) to anon, authenticated;

-- L'état du référencement, pour l'équipe : ce qui manque aux fiches publiées.
-- Trois gravités : « bloquant » (Google refuse la fiche dans son flux),
-- « important » (elle ressort mal), « conseil ».
create function public.gestion_referencement(p_boutique_id uuid)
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
  with fiches as (
    select p.id, p.slug, coalesce(p.nom_fr, p.nom_ar) as nom, p.marque, p.meta_titre_fr, p.meta_description_fr,
           char_length(btrim(coalesce(p.description_fr, ''))) as longueur,
           (select count(*) from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id) as photos,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif) as declinaisons,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0) as vendables,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
                                                      and v.code_barres ~ '^[0-9]{8}([0-9]{4,6})?$') as codes,
           count(*) over (partition by lower(btrim(coalesce(p.nom_fr, p.nom_ar)))) as homonymes
      from public.produits p
     where p.boutique_id = p_boutique_id and p.publie
  ), juges as (
    select f.*, array_remove(array[
             case when f.photos = 0 then 'photo' end,
             case when f.vendables = 0 then 'prix' end,
             case when f.longueur < 80 then 'description' end,
             case when f.marque is null or btrim(f.marque) = '' then 'marque' end,
             case when f.homonymes > 1 then 'doublon' end,
             case when f.meta_titre_fr is null and char_length(f.nom) > 65 then 'titre' end,
             case when f.photos = 1 then 'photo_unique' end,
             case when f.codes = 0 then 'code_barres' end
           ], null) as problemes
      from fiches f
  )
  select jsonb_build_object(
           'total', count(*),
           'pretes', count(*) filter (where not (j.problemes && array['photo', 'prix', 'description', 'marque', 'doublon'])),
           'manques', jsonb_build_object(
             'photo', count(*) filter (where 'photo' = any(j.problemes)),
             'prix', count(*) filter (where 'prix' = any(j.problemes)),
             'description', count(*) filter (where 'description' = any(j.problemes)),
             'marque', count(*) filter (where 'marque' = any(j.problemes)),
             'doublon', count(*) filter (where 'doublon' = any(j.problemes)),
             'titre', count(*) filter (where 'titre' = any(j.problemes)),
             'photo_unique', count(*) filter (where 'photo_unique' = any(j.problemes)),
             'code_barres', count(*) filter (where 'code_barres' = any(j.problemes))),
           'fiches', coalesce((select jsonb_agg(x.f) from (
                       select jsonb_build_object('id', k.id, 'slug', k.slug, 'nom', k.nom, 'problemes', to_jsonb(k.problemes)) as f
                         from juges k
                        where k.problemes && array['photo', 'prix', 'description', 'marque', 'doublon', 'titre']
                        order by (k.problemes && array['photo', 'prix']) desc,
                                 cardinality(k.problemes) desc, k.nom
                        limit 200) x), '[]'::jsonb))
    into v_sortie
    from juges j;
  return v_sortie;
end;
$$;
revoke execute on function public.gestion_referencement(uuid) from public, anon;
grant execute on function public.gestion_referencement(uuid) to authenticated;

-- Le titre et la description « pour Google » d'une fiche : ce que le moteur
-- affiche dans ses résultats, quand le nom est trop long ou que la
-- description commence mal. Vides : la vitrine les compose d'elle-même (le
-- nom ; le prix et le paiement à la livraison). Les colonnes existent depuis
-- la migration du catalogue ; il manquait de quoi les écrire.
create function public.gestion_referencement_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return (select jsonb_build_object('titre', p.meta_titre_fr, 'description', p.meta_description_fr)
            from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id);
end;
$$;

create function public.gestion_enregistrer_referencement_produit(p_boutique_id uuid, p_produit_id uuid, p_titre text, p_description text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_titre text := nullif(btrim(regexp_replace(coalesce(p_titre, ''), '\s+', ' ', 'g')), '');
  v_description text := nullif(btrim(regexp_replace(coalesce(p_description, ''), '\s+', ' ', 'g')), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if char_length(v_titre) > 70 then
    raise exception 'Titre pour Google trop long : 70 caractères au plus' using errcode = 'check_violation', hint = 'seo_titre';
  end if;
  if char_length(v_description) > 200 then
    raise exception 'Description pour Google trop longue : 200 caractères au plus' using errcode = 'check_violation', hint = 'seo_description';
  end if;
  update public.produits p set meta_titre_fr = v_titre, meta_description_fr = v_description
   where p.boutique_id = p_boutique_id and p.id = p_produit_id;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;
end;
$$;

revoke execute on function public.gestion_referencement_produit(uuid, uuid),
  public.gestion_enregistrer_referencement_produit(uuid, uuid, text, text) from public, anon;
grant execute on function public.gestion_referencement_produit(uuid, uuid),
  public.gestion_enregistrer_referencement_produit(uuid, uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- NE RIEN PERDRE, NE RIEN MONTRER À TORT
-- ---------------------------------------------------------------------------

-- Une boutique de démonstration ne se référence pas : elle montre à un
-- prospect un catalogue qui n'est pas le sien (contenu en double, marque
-- d'un tiers). La vitrine le sait par son cadre, et le dit aux moteurs
-- (« noindex ») ; rien d'autre ne change pour elle.
create or replace function public.boutique_publique(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.cadre_boutique(b.id) || jsonb_build_object('demonstration', b.demonstration)
    from plateforme.boutiques b where b.slug = p_slug and b.statut = 'active';
$$;

-- Un produit retiré de la vitrine (plus publié) : son adresse, que Google et
-- les clients connaissent, mène à son rayon au lieu d'une page introuvable.
-- Rend le rayon (ou null : le catalogue) ; rien si l'adresse n'a jamais existé.
create function public.produit_retire(p_boutique_id uuid, p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('rayon', (select c.slug from public.categories c
                                       where c.boutique_id = p.boutique_id and c.id = p.categorie_id and c.actif))
    from public.produits p
   where p.boutique_id = p_boutique_id and p.slug = p_slug and not p.publie
     and p.boutique_id in (select private.boutiques_visibles());
$$;
revoke execute on function public.produit_retire(uuid, text) from public;
grant execute on function public.produit_retire(uuid, text) to anon, authenticated;

-- Le domaine principal de chaque boutique ouverte, pour l'instantané embarqué
-- au déploiement (outils/annuaire.mjs) : un autre de ses domaines y redirige.
create function public.annuaire_principaux()
returns table (slug text, hote text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.slug, d.hote
    from plateforme.domaines d
    join plateforme.boutiques b on b.id = d.boutique_id
   where b.statut = 'active' and d.principal
   order by b.slug;
$$;
revoke execute on function public.annuaire_principaux() from public, anon, authenticated;
grant execute on function public.annuaire_principaux() to service_role;
