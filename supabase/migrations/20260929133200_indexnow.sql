-- =====================================================================
-- SkanEcom · INDEXNOW — Bing prévenu, chaque heure, des pages qui changent
-- (lot « Bing et Google Shopping » du chantier référencement, 08/12)
-- =====================================================================
-- ChatGPT, Copilot et DuckDuckGo cherchent dans l'index de Bing ; Bing relit
-- le plan du site à son rythme (des jours). IndexNow, le protocole commun à
-- Bing, Yandex, Seznam, Naver…, lui dit tout de suite quelles adresses ont
-- changé. Aucun réglage : comme le plan du site, c'est sans inconvénient.
--
-- Ce qui change une page de la vitrine est NOTÉ ici, par la base, au moment
-- même (des déclencheurs : rien ne dépend d'un écran qui y pense) :
--   · une fiche publiée, modifiée (nom, texte, marque, rayon, fiche
--     technique, prix, références, code-barres, déclinaisons, photos),
--     passée « en stock » ou « épuisée », retirée ou supprimée — et son
--     ancienne adresse quand elle change ; un avis publié, retiré ou
--     répondu (la note se lit dans les résultats) ;
--   · le rayon (et ses parents) où une fiche entre ou d'où elle sort ;
--   · un rayon, une page de la boutique, créés, modifiés, retirés.
-- Pas chaque vente (12 → 11) : ce que les moteurs lisent, l'offre « en
-- stock » ou « épuisée », n'a pas changé ; seulement le passage de l'une à
-- l'autre, dans un sens ou dans l'autre.
--
-- Pourquoi noter plutôt que comparer des dates de mise à jour : une date ne
-- voit ni une fiche supprimée, ni une ancienne adresse, ni la différence
-- entre une fiche retirée et un brouillon jamais publié, et elle bouge à
-- chaque vente. La date de la dernière annonce de chaque boutique est gardée
-- (plateforme.indexnow_annonces).
--
-- Chaque heure, la tâche « indexnow » (lib/indexnow.ts) prend les adresses
-- notées des boutiques qui se référencent (ouvertes, pas de démonstration,
-- sur leur vrai domaine), les annonce à IndexNow, puis les efface. Un échec
-- est noté, la boutique réessayée au tour suivant : ses adresses restent.
-- Une boutique de démonstration ne note rien ; une boutique en préparation,
-- ou sans vrai domaine encore, garde ses adresses : elles partent à son
-- ouverture.
--
-- Remplace private.indexnow_restants() et private.indexnow_dus(), posées à
-- 0 par l'ossature (…_taches_referencement).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Les adresses à annoncer, et la dernière annonce de chaque boutique
-- ---------------------------------------------------------------------
-- Sans clé unique sur (boutique, chemin), et jamais récrite : noter une adresse n'attend aucun verrou.
-- Une commande qui épuise la dernière pièce n'attend donc jamais derrière une autre qui en épuise une
-- autre du même produit (une clé unique les ferait patienter l'une derrière l'autre, voire s'interbloquer).
-- Une adresse déjà en file n'est pas notée deux fois (deux transactions au même instant le peuvent :
-- la lecture les confond, l'effacement les emporte ensemble).
create table plateforme.indexnow_pages (
  id          bigint generated always as identity primary key,
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  -- Le chemin sur le domaine de la boutique : « /produit/valise-cabine-55 ».
  chemin      text not null check (chemin ~ '^/' and char_length(chemin) <= 2000),
  -- Notée à cet instant : elle attend depuis.
  note_le     timestamptz not null default now()
);
create index indexnow_pages_chemin_idx on plateforme.indexnow_pages (boutique_id, chemin);
create index indexnow_pages_note_idx on plateforme.indexnow_pages (boutique_id, note_le);
alter table plateforme.indexnow_pages enable row level security;
-- Aucune politique : seules les fonctions ci-dessous y touchent.

comment on table plateforme.indexnow_pages is
  'Les pages de la vitrine qui ont changé depuis la dernière annonce de leur boutique à IndexNow (Bing, Yandex…). Notées par la base, effacées une fois annoncées.';

create table plateforme.indexnow_annonces (
  boutique_id uuid primary key references plateforme.boutiques (id) on delete cascade,
  -- La dernière annonce réussie (IndexNow a répondu 200 ou 202), et combien d'adresses elle portait.
  annonce_le  timestamptz,
  pages       integer not null default 0 check (pages >= 0),
  -- Le dernier essai, réussi ou non ; les échecs depuis la dernière réussite, et le dernier.
  essai_le    timestamptz not null default now(),
  echecs      integer not null default 0 check (echecs >= 0),
  erreur      text check (char_length(erreur) <= 300)
);
alter table plateforme.indexnow_annonces enable row level security;

comment on table plateforme.indexnow_annonces is
  'La dernière annonce de chaque boutique à IndexNow : quand, combien d''adresses ; les échecs depuis, et le dernier.';


-- ---------------------------------------------------------------------
-- 2. Noter : ce qui change une page de la vitrine
-- ---------------------------------------------------------------------

-- Des chemins notés pour une boutique (une démonstration n'en note aucun : elle ne se référence jamais).
-- Une adresse déjà en file n'est pas récrite : l'annonce qui la prendra partira après ce changement-ci.
create function private.indexnow_noter(p_boutique_id uuid, p_chemins text[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into plateforme.indexnow_pages (boutique_id, chemin)
  select distinct p_boutique_id, c from unnest(p_chemins) c
   where c is not null and char_length(c) <= 2000
     and exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and not b.demonstration)
     and not exists (select 1 from plateforme.indexnow_pages f where f.boutique_id = p_boutique_id and f.chemin = c);
$$;

-- L'adresse d'une fiche, si elle est publiée.
create function private.indexnow_fiche(p_boutique_id uuid, p_produit_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg('/produit/' || p.slug), '{}')
    from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id and p.publie;
$$;

-- Les adresses d'un rayon et de ses parents actifs : un rayon montre aussi les pièces de ses sous-rayons.
create function private.indexnow_rayons(p_boutique_id uuid, p_categorie_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with recursive montee as (
    select c.id, c.parent_id, c.slug, c.actif, 1 as rang
      from public.categories c where c.boutique_id = p_boutique_id and c.id = p_categorie_id
    union all
    select c.id, c.parent_id, c.slug, c.actif, m.rang + 1
      from public.categories c join montee m on c.boutique_id = p_boutique_id and c.id = m.parent_id
     where m.rang < 10
  )
  select coalesce(array_agg('/categorie/' || m.slug order by m.rang) filter (where m.actif), '{}') from montee m;
$$;

-- Un seul déclencheur pour toutes les tables qui font une page : chacune dit ce qui y change.
-- (Les changements sans effet sur la page sont écartés avant, par la clause WHEN des déclencheurs.)
create function private.indexnow_changement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_boutique uuid;
  v_chemins  text[] := '{}';
begin
  if tg_op = 'DELETE' then v_boutique := old.boutique_id; else v_boutique := new.boutique_id; end if;

  if tg_table_name = 'produits' then
    -- La fiche publiée ; son ancienne adresse quand elle est retirée, supprimée ou renommée.
    if tg_op <> 'DELETE' and new.publie then
      v_chemins := v_chemins || ('/produit/' || new.slug);
    end if;
    if tg_op <> 'INSERT' and old.publie and (tg_op = 'DELETE' or not new.publie or old.slug <> new.slug) then
      v_chemins := v_chemins || ('/produit/' || old.slug);
    end if;
    -- Le rayon où elle entre, celui d'où elle sort.
    if tg_op <> 'INSERT' and old.publie and (tg_op = 'DELETE' or not new.publie or old.categorie_id is distinct from new.categorie_id) then
      v_chemins := v_chemins || private.indexnow_rayons(v_boutique, old.categorie_id);
    end if;
    if tg_op <> 'DELETE' and new.publie and (tg_op = 'INSERT' or not old.publie or old.categorie_id is distinct from new.categorie_id) then
      v_chemins := v_chemins || private.indexnow_rayons(v_boutique, new.categorie_id);
    end if;

  elsif tg_table_name in ('variantes', 'produit_images', 'avis') then
    -- La fiche du produit (des deux, si la ligne change de produit), si elle est publiée.
    if tg_op <> 'INSERT' then
      v_chemins := v_chemins || private.indexnow_fiche(v_boutique, old.produit_id);
    end if;
    if tg_op <> 'DELETE' then
      v_chemins := v_chemins || private.indexnow_fiche(v_boutique, new.produit_id);
    end if;

  elsif tg_table_name = 'categories' then
    if tg_op <> 'DELETE' and new.actif then
      v_chemins := v_chemins || ('/categorie/' || new.slug);
    end if;
    if tg_op <> 'INSERT' and old.actif and (tg_op = 'DELETE' or not new.actif or old.slug <> new.slug) then
      v_chemins := v_chemins || ('/categorie/' || old.slug);
    end if;

  elsif tg_table_name = 'pages_boutique' then
    if tg_op <> 'DELETE' and new.publie then
      v_chemins := v_chemins || ('/' || new.slug);
    end if;
    if tg_op <> 'INSERT' and old.publie and (tg_op = 'DELETE' or not new.publie or old.slug <> new.slug) then
      v_chemins := v_chemins || ('/' || old.slug);
    end if;
  end if;

  if cardinality(v_chemins) > 0 then
    perform private.indexnow_noter(v_boutique, v_chemins);
  end if;
  return null;
end;
$$;

revoke execute on function private.indexnow_noter(uuid, text[]), private.indexnow_fiche(uuid, uuid),
  private.indexnow_rayons(uuid, uuid), private.indexnow_changement() from public, anon, authenticated;

-- Les fiches : ce que la page et ses données structurées montrent (pas l'ordre du catalogue).
create trigger produits_indexnow after insert or delete on public.produits
  for each row execute function private.indexnow_changement();
create trigger produits_indexnow_maj after update on public.produits
  for each row when ((old.publie or new.publie)
    and (old.slug, old.nom_fr, old.nom_ar, old.description_fr, old.description_ar, old.marque, old.publie, old.categorie_id,
         old.meta_titre_fr, old.meta_description_fr, old.caracteristiques)
        is distinct from
        (new.slug, new.nom_fr, new.nom_ar, new.description_fr, new.description_ar, new.marque, new.publie, new.categorie_id,
         new.meta_titre_fr, new.meta_description_fr, new.caracteristiques))
  execute function private.indexnow_changement();

-- Les déclinaisons : prix, référence, code-barres, photo, minimum… et le passage d'en stock à épuisé
-- (au minimum de commande près, comme l'offre des données structurées) — pas chaque vente.
create trigger variantes_indexnow after insert or delete on public.variantes
  for each row execute function private.indexnow_changement();
create trigger variantes_indexnow_maj after update on public.variantes
  for each row when (
    (old.produit_id, old.sku, old.options, old.prix_millimes, old.prix_barre_millimes, old.image_chemin, old.actif,
     old.code_barres, old.quantite_min, old.poids_grammes)
    is distinct from
    (new.produit_id, new.sku, new.options, new.prix_millimes, new.prix_barre_millimes, new.image_chemin, new.actif,
     new.code_barres, new.quantite_min, new.poids_grammes)
    or (old.stock >= greatest(old.quantite_min, 1)) <> (new.stock >= greatest(new.quantite_min, 1)))
  execute function private.indexnow_changement();

-- Les photos.
create trigger produit_images_indexnow after insert or delete on public.produit_images
  for each row execute function private.indexnow_changement();
create trigger produit_images_indexnow_maj after update on public.produit_images
  for each row when ((old.produit_id, old.variante_id, old.chemin, old.alt_fr, old.alt_ar, old.position)
                     is distinct from (new.produit_id, new.variante_id, new.chemin, new.alt_fr, new.alt_ar, new.position))
  execute function private.indexnow_changement();

-- Les avis publiés (la note et les avis se lisent dans les résultats).
create trigger avis_indexnow after insert on public.avis
  for each row when (new.statut = 'publie') execute function private.indexnow_changement();
create trigger avis_indexnow_retire after delete on public.avis
  for each row when (old.statut = 'publie') execute function private.indexnow_changement();
create trigger avis_indexnow_maj after update on public.avis
  for each row when ((old.statut = 'publie' or new.statut = 'publie')
    and (old.produit_id, old.statut, old.note, old.texte, old.auteur, old.reponse)
        is distinct from (new.produit_id, new.statut, new.note, new.texte, new.auteur, new.reponse))
  execute function private.indexnow_changement();

-- Les rayons.
create trigger categories_indexnow after insert or delete on public.categories
  for each row execute function private.indexnow_changement();
create trigger categories_indexnow_maj after update on public.categories
  for each row when ((old.actif or new.actif)
    and (old.slug, old.nom_fr, old.nom_ar, old.description_fr, old.description_ar, old.image_chemin, old.actif, old.parent_id)
        is distinct from (new.slug, new.nom_fr, new.nom_ar, new.description_fr, new.description_ar, new.image_chemin, new.actif, new.parent_id))
  execute function private.indexnow_changement();

-- Les pages de la boutique (À propos, questions fréquentes…).
create trigger pages_boutique_indexnow after insert or delete on public.pages_boutique
  for each row execute function private.indexnow_changement();
create trigger pages_boutique_indexnow_maj after update on public.pages_boutique
  for each row when ((old.publie or new.publie)
    and (old.slug, old.genre, old.titre_fr, old.titre_ar, old.corps_fr, old.corps_ar, old.publie)
        is distinct from (new.slug, new.genre, new.titre_fr, new.titre_ar, new.corps_fr, new.corps_ar, new.publie))
  execute function private.indexnow_changement();


-- ---------------------------------------------------------------------
-- 3. Annoncer : ce que lit et écrit la tâche de l'heure (clé service_role)
-- ---------------------------------------------------------------------

-- Le domaine d'une boutique qui se référence, sur lequel l'annoncer ; null sinon : boutique pas
-- ouverte, de démonstration, sans domaine principal, sur workers.dev (l'aperçu en ligne) ou un
-- nom qui n'existe pas sur Internet (.localhost, .test…), ou un domaine dont le certificat est
-- en erreur (la surveillance de l'heure le vérifie) : sa page ne s'ouvrirait pas. La vitrine
-- applique aussi sa règle (lib/seo.ts, seReference : un environnement d'essai ne prévient personne).
create function private.indexnow_hote(p_boutique_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.hote
    from plateforme.boutiques b
    join plateforme.domaines d on d.boutique_id = b.id and d.principal
   where b.id = p_boutique_id and b.statut = 'active' and not b.demonstration
     and d.statut_certificat <> 'erreur'
     and d.hote ~ '\.' and d.hote !~ '\.workers\.dev$'
     and d.hote !~ '(^|\.)(localhost|local|test|example|invalid|internal)$';
$$;

-- Les boutiques qui ont des adresses à annoncer et qui se référencent : celle qui attend depuis le
-- plus longtemps d'abord.
create function public.indexnow_dues(p_limite integer default 50)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('boutique', x.boutique_id, 'hote', x.hote, 'demonstration', x.demonstration,
                                               'pages', x.pages) order by x.depuis), '[]'::jsonb)
    from (
      select f.boutique_id, h.hote, b.demonstration, f.pages, f.depuis
        from (select p.boutique_id, count(distinct p.chemin)::int as pages, min(p.note_le) as depuis
                from plateforme.indexnow_pages p group by p.boutique_id) f
        join plateforme.boutiques b on b.id = f.boutique_id
        cross join lateral (select private.indexnow_hote(f.boutique_id) as hote) h
       where h.hote is not null
       order by f.depuis
       limit least(greatest(coalesce(p_limite, 50), 1), 500)
    ) x;
$$;

-- Les adresses notées d'une boutique, les plus anciennes d'abord (10 000 au plus : la limite
-- d'IndexNow), et l'instant de la lecture.
create function public.indexnow_pages(p_boutique_id uuid, p_limite integer default 10000)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'chemins', coalesce((select jsonb_agg(f.chemin order by f.depuis, f.chemin)
                           from (select p.chemin, min(p.note_le) as depuis from plateforme.indexnow_pages p
                                  where p.boutique_id = p_boutique_id
                                  group by p.chemin
                                  order by depuis, p.chemin
                                  limit least(greatest(coalesce(p_limite, 10000), 1), 10000)) f), '[]'::jsonb),
    'lu_le', now());
$$;

-- Le résultat d'une annonce. Réussie : ses adresses quittent la file (sauf une ligne notée après la
-- lecture : elle repartira) et la date de l'annonce est gardée. Échouée : l'échec est noté, les
-- adresses restent, la boutique est réessayée au tour suivant.
create function public.indexnow_noter(p_boutique_id uuid, p_chemins text[], p_lu_le timestamptz, p_ok boolean, p_erreur text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id) then
    return;
  end if;
  if coalesce(p_ok, false) then
    delete from plateforme.indexnow_pages f
     where f.boutique_id = p_boutique_id and f.chemin = any(coalesce(p_chemins, '{}'))
       and f.note_le <= coalesce(p_lu_le, now());
    insert into plateforme.indexnow_annonces as a (boutique_id, annonce_le, pages, essai_le, echecs, erreur)
    values (p_boutique_id, now(), coalesce(cardinality(p_chemins), 0), now(), 0, null)
    on conflict (boutique_id) do update
      set annonce_le = excluded.annonce_le, pages = excluded.pages, essai_le = excluded.essai_le, echecs = 0, erreur = null;
  else
    insert into plateforme.indexnow_annonces as a (boutique_id, essai_le, echecs, erreur)
    values (p_boutique_id, now(), 1, left(nullif(btrim(coalesce(p_erreur, '')), ''), 300))
    on conflict (boutique_id) do update
      set essai_le = excluded.essai_le, echecs = a.echecs + 1, erreur = excluded.erreur;
  end if;
end;
$$;

revoke execute on function private.indexnow_hote(uuid) from public, anon, authenticated;
revoke execute on function public.indexnow_dues(integer), public.indexnow_pages(uuid, integer),
  public.indexnow_noter(uuid, text[], timestamptz, boolean, text) from public, anon, authenticated;
grant  execute on function public.indexnow_dues(integer), public.indexnow_pages(uuid, integer),
  public.indexnow_noter(uuid, text[], timestamptz, boolean, text) to service_role;


-- ---------------------------------------------------------------------
-- 4. La console (État technique → Tâches de fond) : ce qui attend, ce qui est dû
-- ---------------------------------------------------------------------
-- En file : toutes les adresses notées (une boutique en préparation garde les siennes pour son
-- ouverture) ; dues : celles des boutiques qui se référencent, que le prochain tour annoncera.
create or replace function private.indexnow_restants()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct (f.boutique_id, f.chemin))::int from plateforme.indexnow_pages f
    join plateforme.boutiques b on b.id = f.boutique_id and not b.demonstration;
$$;

create or replace function private.indexnow_dus()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(x.pages), 0)::int
    from (select f.boutique_id, count(distinct f.chemin) as pages from plateforme.indexnow_pages f group by f.boutique_id) x
   where private.indexnow_hote(x.boutique_id) is not null;
$$;
