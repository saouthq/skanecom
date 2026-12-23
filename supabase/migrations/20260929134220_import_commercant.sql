-- ============================================================================
-- L'IMPORT D'UN FICHIER, PAR LE COMMERÇANT LUI-MÊME
--
-- Vécu le 23/12 : un quincaillier a un fichier sorti de sa caisse (57 articles,
-- en-têtes « CODE ART ; PV TTC ; PA HT… », une ligne en double, un prix manquant,
-- des codes-barres tronqués). L'écran le renvoyait vers un ticket, qui ne prenait
-- que des images. Chez SkanEcom, une heure de cuisine : renommer les colonnes,
-- retirer quatre lignes à la main, parce qu'une seule faute bloquait tout ; et le
-- prix d'achat et la TVA devenaient des déclinaisons que l'acheteur lisait.
--
-- Désormais, au backoffice (propriétaire, administrateur) et à la console, le
-- même moteur, en trois temps :
--   1. DÉPOSER : les cellules du fichier, telles quelles (statut « colonnes ») ;
--   2. VÉRIFIER : l'application lit les lignes d'après les colonnes choisies ; la
--      base les confronte au catalogue sans rien y écrire : ce qui est refusé et
--      pourquoi, ce qui est à regarder, ce qui sera créé ou changé (« pret ») ;
--   3. IMPORTER : les lignes bonnes, en une transaction ; les autres restent
--      dans l'import, avec leur motif, pour être téléchargées et corrigées.
-- Et un quatrième : ANNULER, tant que rien n'a bougé depuis ; ce qui a bougé
-- (une vente, un prix changé) reste, et la réponse dit quoi.
--
-- Règles :
--   · une ligne n'est refusée que si l'article ne peut pas se vendre (référence,
--     nom ou prix manquant, double) ; un code-barres, un poids ou un stock
--     illisible est laissé de côté, et signalé ;
--   · une référence déjà au catalogue y reste rattachée à son produit : son nom
--     dans le fichier ne le renomme pas (une caisse écrit « DISJ 16A ») ; sa
--     fiche (nom, rayon, marque, description) n'est reprise que si on le demande ;
--   · deux références sous le même nom, sans taille ni couleur qui les distingue,
--     font deux articles, et on le signale ;
--   · une cellule vide ne remplace rien ; un fichier « référence + poids » suffit ;
--   · les nouveaux articles naissent en brouillon, sauf choix contraire ;
--   · rien n'est supprimé, un rayon existant n'est jamais déplacé ;
--   · le stock change par un mouvement, dans le lieu choisi ; les pièces promises
--     à des commandes en cours ne se revendent pas ;
--   · tout est au journal ; le même import envoyé deux fois ne passe qu'une fois.
-- ============================================================================

-- Un fichier vérifié par l'ancien écran et jamais importé : son rapport n'a plus la même forme, il se redépose.
delete from plateforme.imports where statut = 'pret';
alter table plateforme.imports
  add column origine    text not null default 'console' check (origine in ('console', 'boutique')),
  add column tableau    jsonb,
  add column entete     integer,
  add column colonnes   jsonb not null default '[]'::jsonb,
  add column options    jsonb not null default '{}'::jsonb,
  add column bilan      jsonb,
  add column applique_par uuid references auth.users (id) on delete set null,
  add column annule_le  timestamptz,
  add column annule_par uuid references auth.users (id) on delete set null,
  alter column lignes set default '[]'::jsonb,
  alter column rapport set default '{}'::jsonb,
  drop constraint imports_statut_check,
  add constraint imports_statut_check check (statut in ('colonnes', 'pret', 'applique', 'annule'));
alter table plateforme.imports alter column statut set default 'colonnes';
comment on column plateforme.imports.tableau is 'Les cellules du fichier telles que lues (lignes de textes) : pour choisir les colonnes, et rendre les lignes refusées.';
comment on column plateforme.imports.entete is 'La ligne des noms de colonnes, comptée à partir de 0 ; -1 : le fichier n''en a pas.';

-- Ce qu'un import a créé ou changé, valeur d'avant et d'après : de quoi l'annuler.
create table plateforme.import_traces (
  import_id   uuid not null references plateforme.imports (id) on delete cascade,
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  genre       text not null check (genre in ('rayon', 'produit', 'variante')),
  objet_id    uuid not null,
  cree        boolean not null,
  avant       jsonb not null default '{}'::jsonb,
  apres       jsonb not null default '{}'::jsonb,
  primary key (import_id, genre, objet_id)
);
create index import_traces_boutique_idx on plateforme.import_traces (boutique_id);
alter table plateforme.import_traces enable row level security;
revoke all on plateforme.import_traces from anon, authenticated;
comment on table plateforme.import_traces is
  'Ce que chaque import a créé ou changé (avant, après) : private.import_annuler ne défait que ce qui n''a pas bougé depuis.';

-- Une référence se retrouve sans regarder la casse ; et supprimer des milliers d'articles (un import annulé)
-- vérifie chaque table qui les cite : sans index, chacune se relit en entier pour chaque article.
create index variantes_sku_maj_idx on public.variantes (boutique_id, upper(sku));
create index produit_images_variante_idx on public.produit_images (boutique_id, variante_id) where variante_id is not null;
create index devis_lignes_variante_idx on public.devis_lignes (boutique_id, variante_id);
-- (ceux des avis publiés et des soldes en cours ne servent pas ici : la vérification regarde toutes les lignes)
create index avis_tout_produit_idx on public.avis (boutique_id, produit_id);
create index soldes_lignes_toute_variante_idx on public.soldes_lignes (boutique_id, variante_id);
create index alertes_retour_variante_idx on public.alertes_retour (boutique_id, variante_id);
create index commande_retours_variante_idx on public.commande_retours (boutique_id, variante_id);
create index prix_serie_lignes_variante_idx on public.prix_serie_lignes (boutique_id, variante_id);
create index attribut_sans_objet_produit_idx on public.attribut_sans_objet (boutique_id, produit_id);
create index redaction_propositions_produit_idx on private.redaction_propositions (boutique_id, produit_id);

-- ---------------------------------------------------------------------
-- 1. Déposer
-- ---------------------------------------------------------------------
create function private.import_deposer(p_acteur uuid, p_boutique_id uuid, p_origine text, p_fichier text, p_tableau jsonb, p_entete integer)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if jsonb_typeof(p_tableau) is distinct from 'array' or jsonb_array_length(p_tableau) = 0 then
    raise exception 'Le fichier est vide' using errcode = 'check_violation', hint = 'vide';
  end if;
  if jsonb_array_length(p_tableau) > 5030 then
    raise exception 'Plus de 5 000 lignes : découpez le fichier en plusieurs' using errcode = 'check_violation', hint = 'lignes';
  end if;
  if coalesce(p_entete, 0) not between -1 and 30 then
    raise exception 'La ligne des noms de colonnes est parmi les trente premières' using errcode = 'check_violation', hint = 'entete';
  end if;
  -- Les fichiers d'il y a plus de quatre-vingt-dix jours ne servent plus : leurs cellules (des prix d'achat) ne restent pas.
  update plateforme.imports i set tableau = null, lignes = '[]'::jsonb
   where i.boutique_id = p_boutique_id and i.created_at < now() - interval '90 days' and i.tableau is not null;
  -- Un fichier déposé et jamais importé : effacé après une semaine.
  delete from plateforme.imports i
   where i.boutique_id = p_boutique_id and i.statut in ('colonnes', 'pret') and i.created_at < now() - interval '7 days';
  insert into plateforme.imports (boutique_id, acteur, origine, fichier, tableau, entete, statut)
  values (p_boutique_id, p_acteur, p_origine, left(coalesce(nullif(btrim(p_fichier), ''), 'catalogue'), 200), p_tableau, coalesce(p_entete, 0), 'colonnes')
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Vérifier : les lignes face au catalogue, dans une table de travail
-- ---------------------------------------------------------------------
-- pg_temp.import_l : une ligne par ligne du fichier, l'article du catalogue
-- qu'elle vise (x_…), ce qui la refuse (refus) et ce qui se regarde (alertes).
-- La même préparation sert au rapport et, rejouée, à l'application : le
-- catalogue a pu bouger entre les deux.
create function private.import_preparer(p_boutique_id uuid, p_lignes jsonb, p_options jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_defaut    smallint := private.tva_defaut(p_boutique_id);
  v_remplacer boolean := coalesce(p_options ->> 'fiches', 'garder') = 'remplacer';
begin
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Aucune ligne à importer' using errcode = 'check_violation', hint = 'vide';
  end if;
  if jsonb_array_length(p_lignes) > 5000 then
    raise exception 'Plus de 5 000 lignes : découpez le fichier en plusieurs' using errcode = 'check_violation', hint = 'lignes';
  end if;

  drop table if exists pg_temp.import_l;
  create temp table import_l on commit drop as
  select (x ->> 'ligne')::integer                                        as ligne,
         left(btrim(coalesce(x ->> 'produit', '')), 200)                 as produit,
         coalesce(x ->> 'produit_slug', '')                              as pslug,
         case when x ->> 'adresse' ~ '^[a-z0-9]+(-[a-z0-9]+)*$' then x ->> 'adresse' else '' end as adresse,
         left(btrim(coalesce(x ->> 'reference', '')), 64)                as ref,
         nullif(btrim(coalesce(x ->> 'code_barres', '')), '')            as code,
         (x ->> 'prix_millimes')::bigint                                 as prix,
         (x ->> 'prix_ht_millimes')::bigint                              as prix_ht,
         (x ->> 'prix_barre_millimes')::bigint                           as barre,
         (x ->> 'prix_pro_millimes')::bigint                             as pro,
         (x ->> 'prix_achat_millimes')::bigint                           as achat,
         (x ->> 'tva')::smallint                                         as tva,
         (x ->> 'stock')::integer                                        as stock,
         coalesce((x ->> 'stock_a_vendre')::boolean, false)              as a_vendre,
         case when jsonb_typeof(x -> 'stock_lieux') = 'object' then x -> 'stock_lieux' else '{}'::jsonb end as stock_lieux,
         (x ->> 'seuil')::integer                                        as seuil,
         (x ->> 'poids_grammes')::integer                                as poids,
         (x ->> 'publie')::boolean                                       as publie,
         (x ->> 'en_vente')::boolean                                     as en_vente,
         case when jsonb_typeof(x -> 'rayon') = 'array' then x -> 'rayon' else '[]'::jsonb end             as rayon,
         nullif(left(btrim(coalesce(x ->> 'marque', '')), 80), '')       as marque,
         nullif(left(btrim(coalesce(x ->> 'description', '')), 5000), '') as description,
         case when jsonb_typeof(x -> 'options') = 'object' then x -> 'options' else '{}'::jsonb end        as options,
         case when jsonb_typeof(x -> 'caracteristiques') = 'object' then x -> 'caracteristiques' else '{}'::jsonb end as car,
         md5((x - 'ligne' - 'erreurs' - 'alertes')::text)                as empreinte,
         array(select e #>> '{}' from jsonb_array_elements(coalesce(x -> 'erreurs', '[]'::jsonb)) e) as refus,
         array(select e #>> '{}' from jsonb_array_elements(coalesce(x -> 'alertes', '[]'::jsonb)) e) as alertes,
         false       as barre_tombe, false as separe,
         null::uuid  as variante_id, null::uuid as produit_id, null::text as cible,
         null::bigint as x_prix, null::bigint as x_barre, null::bigint as x_pro, null::bigint as x_achat,
         null::smallint as x_tva, null::jsonb as x_options, null::text as x_nom,
         null::jsonb as opt, null::text as cles
    from jsonb_array_elements(p_lignes) x;
  alter table pg_temp.import_l add primary key (ligne);
  -- Des statistiques et des index : la boutique vient peut-être de recevoir ses milliers d'articles, le
  -- planificateur la croit encore vide et croiserait les deux listes une à une (une minute au lieu d'une seconde).
  create index on pg_temp.import_l (upper(ref));
  create index on pg_temp.import_l (code) where code is not null;
  create index on pg_temp.import_l (variante_id);
  create index on pg_temp.import_l (produit_id);
  create index on pg_temp.import_l (cible);
  create index on pg_temp.import_l (pslug);
  analyze pg_temp.import_l;

  -- L'article du catalogue : par sa référence (la casse d'une caisse n'est pas celle du backoffice).
  update pg_temp.import_l l
     set variante_id = v.id, produit_id = v.produit_id, cible = v.produit_id::text,
         x_prix = v.prix_millimes, x_barre = v.prix_barre_millimes, x_options = v.options,
         x_pro = v.pro, x_achat = v.achat, x_tva = v.tva, x_nom = v.nom
    from (select distinct on (l2.ligne) l2.ligne, v.*, coalesce(p.nom_fr, p.nom_ar) as nom, p.tva,
                 (select pp.prix_millimes from public.prix_pro pp where pp.boutique_id = v.boutique_id and pp.variante_id = v.id) as pro,
                 (select c.prix_achat_millimes from public.couts_variantes c where c.boutique_id = v.boutique_id and c.variante_id = v.id) as achat
            from pg_temp.import_l l2
            join public.variantes v on v.boutique_id = p_boutique_id and upper(v.sku) = upper(l2.ref)
            join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
           where l2.ref <> ''
           order by l2.ligne, (v.sku = l2.ref) desc) v
   where v.ligne = l.ligne;

  analyze pg_temp.import_l;

  -- Le prix de vente donné hors taxe : son TTC, au taux de l'article.
  update pg_temp.import_l l
     set prix = case when coalesce(l.tva, l.x_tva, v_defaut) is not null then round(l.prix_ht * (100 + coalesce(l.tva, l.x_tva, v_defaut)) / 100.0)::bigint end,
         refus = case when coalesce(l.tva, l.x_tva, v_defaut) is null
                      then l.refus || 'Prix hors taxe sans taux de TVA : le prix affiché ne se calcule pas'::text else l.refus end
   where l.prix is null and l.prix_ht is not null;

  -- Ce qui manque à une référence nouvelle.
  update pg_temp.import_l l
     set refus = l.refus || case
           when l.produit = '' then 'Référence inconnue au catalogue : un nouvel article demande un nom et un prix de vente'
           else 'Prix de vente manquant' end
   where l.variante_id is null and l.ref <> ''
     and (l.produit = '' or (l.prix is null and not exists (select 1 from unnest(l.refus) r where r like 'Prix %')));
  update pg_temp.import_l l set refus = l.refus || 'Le prix de vente est à zéro'::text where l.prix = 0;

  -- La même référence deux fois : la première compte.
  update pg_temp.import_l l
     set refus = l.refus || case when l.empreinte = d.empreinte
                                 then format('La même ligne que la %s, répétée : une seule suffit', d.ligne)
                                 else format('Référence « %s » en double (déjà ligne %s)', l.ref, d.ligne) end
    from (select distinct on (upper(ref)) upper(ref) as r, ligne, empreinte
            from pg_temp.import_l where ref <> '' and refus = '{}' order by upper(ref), ligne) d
   where upper(l.ref) = d.r and l.ligne <> d.ligne and l.ref <> '';

  -- Le produit d'une référence nouvelle : l'adresse de sa fiche (un export repris), celui des autres lignes du
  -- même nom, celui de ce nom au catalogue ; sinon, un produit à créer.
  update pg_temp.import_l l set produit_id = p.id, cible = p.id::text
    from public.produits p
   where l.variante_id is null and l.adresse <> '' and p.boutique_id = p_boutique_id and p.slug = l.adresse;
  update pg_temp.import_l l set produit_id = s.produit_id, cible = s.produit_id::text
    from (select pslug, min(produit_id::text)::uuid as produit_id from pg_temp.import_l
           where variante_id is not null and pslug <> '' and produit <> ''
           group by pslug having count(distinct produit_id) = 1) s
   where l.variante_id is null and l.produit_id is null and l.pslug = s.pslug;
  update pg_temp.import_l l set produit_id = p.id, cible = p.id::text
    from public.produits p
   where l.variante_id is null and l.produit_id is null and p.boutique_id = p_boutique_id and p.slug = l.pslug;
  update pg_temp.import_l l set cible = coalesce(nullif(l.adresse, ''), l.pslug) where l.cible is null;

  -- Ses déclinaisons : ce que dit le fichier, par-dessus ce que le catalogue sait déjà.
  update pg_temp.import_l l
     set opt = coalesce(l.x_options, '{}'::jsonb) || l.options;
  update pg_temp.import_l l
     set cles = (select coalesce(string_agg(k, ', ' order by k), '') from jsonb_object_keys(l.opt) k);

  -- Deux références sous le même nom, et rien qui les distingue (« VIS À BOIS 3X16 » deux fois dans une caisse, à deux
  -- prix) : deux articles, chacun sa fiche, et on le dit. Les refuser en écartait mille sur trois mille.
  update pg_temp.import_l l
     set cible = btrim(left(l.pslug, 50), '-') || coalesce('-' || nullif(btrim(left(regexp_replace(lower(public.sans_accents(l.ref)), '[^a-z0-9]+', '-', 'g'), 24), '-'), ''), '-l' || l.ligne),
         separe = true,
         produit_id = null,
         alertes = l.alertes || case when d.ligne is null
           then format('Même nom que la référence « %s » du catalogue : un second article sera créé. Si c''est le même en une autre taille ou couleur, choisissez cette colonne comme déclinaison', d.ref)
           else format('Même nom que la ligne %s : deux articles séparés. Si c''est le même en plusieurs tailles ou couleurs, choisissez cette colonne comme déclinaison', d.ligne) end
    from (select distinct on (t.cible) t.cible, t.ligne, t.ref
            from (select v.produit_id::text as cible, null::integer as ligne, v.sku as ref from public.variantes v
                   where v.boutique_id = p_boutique_id and v.options = '{}'::jsonb
                     and v.produit_id in (select produit_id from pg_temp.import_l where variante_id is null and produit_id is not null)
                  union all
                  select cible, ligne, ref from pg_temp.import_l where refus = '{}' and opt = '{}'::jsonb) t
           order by t.cible, t.ligne nulls first) d
   where d.cible = l.cible and l.refus = '{}' and l.variante_id is null and l.opt = '{}'::jsonb and l.adresse = '' and l.ligne is distinct from d.ligne;
  -- (son adresse porte sa référence ; déjà prise, la ligne aussi)
  update pg_temp.import_l l set cible = l.cible || '-l' || l.ligne
   where l.separe and (exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.slug = l.cible)
                       or exists (select 1 from pg_temp.import_l l2 where l2.cible = l.cible and l2.ligne <> l.ligne));

  -- Les déclinaisons d'un même produit renseignent les mêmes colonnes.
  update pg_temp.import_l l
     set refus = l.refus || case when d.ligne is null
           then format('Au catalogue, ce produit se décline par « %s » : choisissez ces colonnes comme déclinaisons', nullif(d.cles, ''))
           else format('Les variantes d''un même produit renseignent les mêmes colonnes : « %s » ici, « %s » ligne %s', nullif(l.cles, ''), nullif(d.cles, ''), d.ligne) end
    from (select distinct on (t.cible) t.cible, t.cles, t.ligne
            from (select v.produit_id::text as cible, null::integer as ligne,
                         (select coalesce(string_agg(k, ', ' order by k), '') from jsonb_object_keys(v.options) k) as cles
                    from public.variantes v
                   where v.boutique_id = p_boutique_id and v.produit_id in (select produit_id from pg_temp.import_l where variante_id is null and produit_id is not null)
                  union all
                  select cible, ligne, cles from pg_temp.import_l where refus = '{}') t
           order by t.cible, t.ligne nulls first) d
   where d.cible = l.cible and l.refus = '{}' and l.variante_id is null and d.cles <> l.cles
     and (d.ligne is not null or d.cles <> '');
  -- Deux fois la même déclinaison d'un même produit, dans le fichier…
  update pg_temp.import_l l
     set refus = l.refus || case when d.opt = '{}'::jsonb
           then format('Le même produit qu''à la ligne %s, sans rien qui les distingue : choisissez la colonne qui change (Taille, Couleur…) comme déclinaison, ou fusionnez les deux lignes', d.ligne)
           else format('Même combinaison (%s) que la ligne %s pour ce produit', d.cles, d.ligne) end
    from (select distinct on (cible, opt) cible, opt, cles, ligne from pg_temp.import_l where refus = '{}' order by cible, opt, ligne) d
   where d.cible = l.cible and d.opt = l.opt and l.ligne <> d.ligne and l.refus = '{}';
  -- … ou déjà au catalogue, sous une autre référence (sauf si le fichier la change aussi).
  update pg_temp.import_l l
     set refus = l.refus || case when l.opt = '{}'::jsonb
           then format('Cet article est déjà au catalogue sous la référence « %s » : même nom, rien qui les distingue', v.sku)
           else format('Cette combinaison est déjà celle de la référence « %s » : changez-la d''abord sur sa fiche', v.sku) end
    from public.variantes v
   where l.refus = '{}' and l.produit_id is not null and v.boutique_id = p_boutique_id and v.produit_id = l.produit_id
     and v.options = l.opt and v.id is distinct from l.variante_id
     and (l.variante_id is not null
          or not exists (select 1 from pg_temp.import_l l2 where l2.variante_id = v.id and l2.refus = '{}' and l2.opt <> v.options));

  -- Un code-barres illisible, une caractéristique que la boutique n'a pas : laissés de côté.
  update pg_temp.import_l l
     set alertes = l.alertes || format('Code-barres illisible : « %s » (4 à 40 chiffres ou lettres) : laissé de côté', l.code), code = null
   where l.code !~ '^[0-9A-Za-z.\-]{4,40}$';
  update pg_temp.import_l l
     set alertes = l.alertes || format('Caractéristique inconnue de la boutique : « %s »', k.cles)
    from (select l2.ligne, string_agg(c, ', ') as cles from pg_temp.import_l l2 cross join lateral jsonb_object_keys(l2.car) c
           where not exists (select 1 from public.attributs a where a.boutique_id = p_boutique_id and a.cle = c) group by l2.ligne) k
   where k.ligne = l.ligne;

  -- Les codes-barres : un code sur plusieurs lignes (tronqué par la caisse) ne désigne plus aucun article.
  update pg_temp.import_l l
     set alertes = l.alertes || format('Code-barres « %s » sur %s lignes : laissé de côté, il ne désigne plus un seul article', l.code, d.n), code = null
    from (select code, count(*) as n from pg_temp.import_l where code is not null and refus = '{}' group by code having count(*) > 1) d
   where l.code = d.code and l.refus = '{}';
  update pg_temp.import_l l
     set alertes = l.alertes || format('Le code-barres « %s » est déjà celui de la référence « %s » : laissé de côté', l.code, v.sku), code = null
    from public.variantes v
   where v.boutique_id = p_boutique_id and v.code_barres = l.code and v.id is distinct from l.variante_id and l.refus = '{}';

  -- Les prix entre eux.
  update pg_temp.import_l l
     set alertes = l.alertes || format('Prix barré de %s, pas au-dessus du prix de vente : laissé de côté', private.dinars(l.barre)), barre = null
   where l.refus = '{}' and l.barre <= coalesce(l.prix, l.x_prix);
  update pg_temp.import_l l
     set alertes = l.alertes || format('Son prix barré (%s) tombe : le nouveau prix le rejoint', private.dinars(l.x_barre)), barre_tombe = true
   where l.refus = '{}' and l.barre is null and l.x_barre <= l.prix;
  update pg_temp.import_l l
     set alertes = l.alertes || format('Prix pro de %s, pas en dessous du prix public : laissé de côté', private.dinars(l.pro)), pro = null
   where l.refus = '{}' and (l.pro >= coalesce(l.prix, l.x_prix) or l.pro = 0);
  update pg_temp.import_l l
     set alertes = l.alertes || case
           when m.ht < m.achat then format('Vendu %s TTC%s, sous son prix d''achat (%s HT)', private.dinars(m.ttc),
                                           case when m.tva is not null then ' (' || private.dinars(m.ht) || ' HT)' else '' end, private.dinars(m.achat))
           else format('Le prix de vente (%s) fait %s fois le prix d''achat (%s HT) : une virgule oubliée ?',
                       private.dinars(m.ttc), round(m.ht::numeric / m.achat), private.dinars(m.achat)) end
    from (select ligne, coalesce(prix, x_prix) as ttc, coalesce(achat, x_achat) as achat, coalesce(tva, x_tva, v_defaut) as tva,
                 private.ht_de(coalesce(prix, x_prix), coalesce(tva, x_tva, v_defaut)) as ht
            from pg_temp.import_l where refus = '{}' and (prix is not null or achat is not null)) m
   where m.ligne = l.ligne and m.achat > 0 and (m.ht < m.achat or m.ht > 10 * m.achat);

  -- Une référence connue sous un tout autre nom : peut-être deux articles.
  if not v_remplacer then
    update pg_temp.import_l l
       set alertes = l.alertes || format('Au catalogue, « %s » est « %s » : vérifiez que c''est le même article (son nom ne change pas)', l.ref, l.x_nom)
     where l.refus = '{}' and l.variante_id is not null and l.produit <> ''
       and not exists (
         select 1 from regexp_split_to_table(lower(public.sans_accents(l.produit)), '[^a-z0-9]+') a
           join regexp_split_to_table(lower(public.sans_accents(l.x_nom)), '[^a-z0-9]+') b
             on length(a) >= 3 and length(b) >= 3 and (starts_with(a, left(b, 4)) or starts_with(b, left(a, 4))));
  end if;

  -- La fiche technique décrit le produit : ses lignes ne peuvent pas se contredire, la première compte.
  update pg_temp.import_l l
     set alertes = l.alertes || format('« %s » : %s ici, %s ligne %s pour le même produit ; la première compte',
                                       coalesce((select a.label_fr from public.attributs a where a.boutique_id = p_boutique_id and a.cle = c.cle), c.cle), c.valeur, d.valeur, d.ligne)
    from (select l2.ligne, l2.cible, e.key as cle, e.value as valeur from pg_temp.import_l l2 cross join lateral jsonb_each_text(l2.car) e where l2.refus = '{}') c
    join (select distinct on (l3.cible, e.key) l3.cible, e.key as cle, e.value as valeur, l3.ligne
            from pg_temp.import_l l3 cross join lateral jsonb_each_text(l3.car) e where l3.refus = '{}' order by l3.cible, e.key, l3.ligne) d
      on d.cible = c.cible and d.cle = c.cle and d.valeur <> c.valeur
   where c.ligne = l.ligne;
end;
$$;

-- Le rayon qu'un niveau du chemin désigne : au premier niveau, où qu'il soit dans la boutique (une caisse
-- écrit « Perceuses », la boutique l'a rangé sous « Outillage ») ; plus bas, sous son parent seulement
-- (« Femme > Accessoires » n'est pas l'« Accessoires » des hommes).
create function private.import_rayon(p_boutique_id uuid, p_parent uuid, p_slug text, p_nom text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.categories c
   where c.boutique_id = p_boutique_id and (p_parent is null or c.parent_id = p_parent)
     and (c.slug = p_slug or public.sans_accents(coalesce(c.nom_fr, '')) = public.sans_accents(p_nom))
   order by (c.parent_id is not distinct from p_parent) desc, (c.slug = p_slug) desc, c.position
   limit 1;
$$;

-- Ce que les lignes préparées vont faire : les compteurs, les refus, les alertes.
create function private.import_rapport(p_boutique_id uuid, p_options jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_chemin   jsonb;
  v_elem     record;
  v_parent   uuid;
  v_nom      text;
  v_manque   boolean;
  v_nouveaux text[] := '{}';
begin
  -- Les rayons du fichier que la boutique n'a pas, avec leur chemin.
  for v_chemin in
    select distinct l.rayon from pg_temp.import_l l left join public.produits p on p.id = l.produit_id and p.boutique_id = p_boutique_id
     where l.refus = '{}' and jsonb_array_length(l.rayon) > 0
       and (l.produit_id is null or coalesce(p_options ->> 'fiches', 'garder') = 'remplacer' or p.categorie_id is null)
  loop
    v_parent := null; v_nom := ''; v_manque := false;
    for v_elem in select e.val ->> 'slug' as slug, e.val ->> 'nom' as nom from jsonb_array_elements(v_chemin) with ordinality e(val, ord) order by e.ord loop
      v_nom := v_nom || case when v_nom = '' then '' else ' › ' end || v_elem.nom;
      if not v_manque then
        v_parent := private.import_rayon(p_boutique_id, v_parent, v_elem.slug, v_elem.nom);
        v_manque := v_parent is null;
      end if;
      if v_manque and not v_nom = any (v_nouveaux) then
        v_nouveaux := v_nouveaux || v_nom;
      end if;
    end loop;
  end loop;
  return (
  with l as (select * from pg_temp.import_l where refus = '{}')
  select jsonb_build_object(
    'lignes',              (select count(*) from pg_temp.import_l),
    'bonnes',              (select count(*) from l),
    'refusees',            (select count(*) from pg_temp.import_l where refus <> '{}'),
    'a_regarder',          (select count(*) from l where alertes <> '{}'),
    'produits',            (select count(distinct cible) from l),
    'produits_nouveaux',   (select count(distinct cible) from l where produit_id is null),
    'variantes_nouvelles', (select count(*) from l where variante_id is null),
    'variantes_modifiees', (select count(*) from l where variante_id is not null),
    'pieces',              (select coalesce(sum(coalesce(l.stock, 0) + coalesce((select sum(q.value::int) from jsonb_each_text(l.stock_lieux) q), 0)), 0) from l),
    'valeur',              (select coalesce(sum(coalesce(prix, x_prix) * (coalesce(l.stock, 0) + coalesce((select sum(q.value::int) from jsonb_each_text(l.stock_lieux) q), 0))), 0) from l),
    'codes_barres',        (select count(*) from l where code is not null),
    'avec_achat',          (select count(*) from l where achat is not null),
    'avec_pro',            (select count(*) from l where pro is not null),
    'avec_tva',            (select count(*) from l where tva is not null),
    'avec_poids',          (select count(*) from l where poids is not null),
    'avec_stock',          (select count(*) from l where stock is not null or stock_lieux <> '{}'::jsonb),
    'avec_publie',         (select count(*) from l where publie is not null),
    'fiches_techniques',   (select count(distinct cible) from l where car <> '{}'::jsonb),
    'caracteristiques',    (select coalesce(jsonb_agg(jsonb_build_object('cle', a.cle, 'label', a.label_fr, 'unite', a.unite, 'type', a.type) order by a.position, a.label_fr), '[]'::jsonb)
                              from public.attributs a where a.boutique_id = p_boutique_id and exists (select 1 from l where l.car ? a.cle)),
    'rayons_nouveaux',     (select coalesce(jsonb_agg(n order by n), '[]'::jsonb) from unnest(v_nouveaux) n),
    'refus',               (select coalesce(jsonb_agg(jsonb_build_object('ligne', ligne, 'reference', ref, 'produit', produit, 'motifs', to_jsonb(refus)) order by ligne), '[]'::jsonb)
                              from pg_temp.import_l where refus <> '{}'),
    -- Un signalement par ligne et par motif, les plus rares d'abord : une vente à perte ne se perd pas sous mille
    -- noms répétés. Trente lignes au plus par sorte de motif, et leur nombre.
    'alertes',             (select coalesce(jsonb_agg(jsonb_build_object('ligne', ligne, 'reference', ref, 'produit', nom, 'motifs', jsonb_build_array(motif), 'nombre', nombre) order by nombre, sorte, ligne), '[]'::jsonb)
                              from (select a.*, count(*) over (partition by a.sorte) as nombre, row_number() over (partition by a.sorte order by a.ligne) as rang
                                      from (select l.ligne, l.ref, coalesce(nullif(l.produit, ''), l.x_nom) as nom, m.motif,
                                                   regexp_replace(m.motif, '«[^»]*»|[0-9][0-9.,]*', '…', 'g') as sorte
                                              from l cross join lateral unnest(l.alertes) m(motif)) a) t
                             where t.rang <= 30)));
end;
$$;

create function private.import_verifier(p_acteur uuid, p_import_id uuid, p_entete integer, p_colonnes jsonb, p_axes jsonb, p_lignes jsonb, p_options jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_imp plateforme.imports;
begin
  select * into v_imp from plateforme.imports i where i.id = p_import_id for update;
  if v_imp.statut not in ('colonnes', 'pret') then
    raise exception 'Cet import est déjà fait : déposez de nouveau le fichier' using errcode = 'check_violation', hint = 'fait';
  end if;
  perform private.import_preparer(v_imp.boutique_id, p_lignes, p_options);
  update plateforme.imports set
    entete = coalesce(p_entete, entete), colonnes = coalesce(p_colonnes, '[]'::jsonb), axes = coalesce(p_axes, '[]'::jsonb), lignes = p_lignes,
    options = coalesce(p_options, '{}'::jsonb), rapport = private.import_rapport(v_imp.boutique_id, p_options), statut = 'pret'
  where id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Importer : les lignes bonnes, en une transaction
-- ---------------------------------------------------------------------
-- Le stock d'une déclinaison qui naît entre au journal sous le nom de ce qui
-- l'apporte (un import dit son fichier), « Stock initial » sinon.
create or replace function private.journalise_stock_initial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.stock > 0 then
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire, auteur_id)
    values (new.boutique_id, new.id, new.stock, new.stock, 'reception',
            coalesce(nullif(current_setting('skanecom.motif_stock', true), ''), 'Stock initial'), auth.uid());
  end if;
  return new;
end;
$$;

create function private.import_appliquer(p_acteur uuid, p_import_id uuid, p_options jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_imp        plateforme.imports;
  v_b          uuid;
  v_opt        jsonb;
  v_rapport    jsonb;
  v_motif      text;
  v_remplacer  boolean;
  v_lieux      boolean;
  v_lieu       uuid;
  v_debut      timestamptz;
  v_chemin     jsonb;
  v_elem       jsonb;
  v_parent     uuid;
  v_cat        uuid;
  v_position   integer;
  v_changees   integer;
  v_ajustes    integer := 0;
  v_rayons     text[] := '{}';
  v_slug       text;
  v_n          integer;
  s            record;
begin
  select * into v_imp from plateforme.imports i where i.id = p_import_id for update;
  if not found then
    raise exception 'Import introuvable' using errcode = 'no_data_found', hint = 'import';
  end if;
  -- Envoyé deux fois (un double clic, une page rechargée) : le second reçoit le résultat du premier.
  if v_imp.statut = 'applique' then
    return v_imp.bilan || jsonb_build_object('deja', true);
  end if;
  if v_imp.statut <> 'pret' then
    raise exception 'Vérifiez d''abord le fichier' using errcode = 'check_violation', hint = 'etape';
  end if;
  v_b := v_imp.boutique_id;
  v_opt := v_imp.options || coalesce(p_options, '{}'::jsonb);
  v_remplacer := coalesce(v_opt ->> 'fiches', 'garder') = 'remplacer';
  v_motif := left('Import ' || v_imp.fichier, 200);
  -- Un seul import à la fois par boutique.
  perform 1 from plateforme.boutiques b where b.id = v_b for no key update;

  perform private.import_preparer(v_b, v_imp.lignes, v_opt);
  v_rapport := private.import_rapport(v_b, v_opt);
  if (v_rapport ->> 'bonnes')::integer = 0 then
    raise exception 'Aucune ligne ne peut être importée : corrigez le fichier, puis déposez-le de nouveau' using errcode = 'check_violation', hint = 'refus';
  end if;
  delete from pg_temp.import_l where refus <> '{}';
  alter table pg_temp.import_l add column nouvel_id uuid, add column change boolean not null default false;
  update pg_temp.import_l set nouvel_id = gen_random_uuid() where variante_id is null;

  -- Le lieu du stock (réglage stock.lieux) : celui choisi, sinon celui qui reçoit les arrivages.
  v_lieux := coalesce((private.reglage(v_b, 'stock.lieux') #>> '{}')::boolean, false)
             and exists (select 1 from public.lieux_stock x where x.boutique_id = v_b);
  if v_lieux then
    if nullif(v_opt ->> 'lieu', '') is not null then
      perform private.exige_lieu(v_b, (v_opt ->> 'lieu')::uuid);
      v_lieu := (v_opt ->> 'lieu')::uuid;
    else
      select x.id into v_lieu from public.lieux_stock x where x.boutique_id = v_b order by x.recoit_les_arrivages desc, x.position limit 1;
    end if;
  end if;

  perform set_config('skanecom.motif_prix', v_motif, true);
  perform set_config('skanecom.motif_stock', v_motif, true);
  v_debut := clock_timestamp();

  -- Un produit par cible, avec les premières valeurs non vides de ses lignes.
  drop table if exists pg_temp.import_p;
  create temp table import_p on commit drop as
  select l.cible, (array_agg(l.produit_id))[1] as produit_id, null::uuid as nouvel_id, null::uuid as ici,
         (array_agg(l.produit order by l.ligne) filter (where l.produit <> ''))[1] as nom,
         (array_agg(l.adresse order by l.ligne) filter (where l.adresse <> ''))[1] as adresse,
         (array_agg(l.description order by l.ligne) filter (where l.description is not null))[1] as description,
         (array_agg(l.marque order by l.ligne) filter (where l.marque is not null))[1] as marque,
         (array_agg(l.rayon order by l.ligne) filter (where jsonb_array_length(l.rayon) > 0))[1] as rayon,
         (array_agg(l.tva order by l.ligne) filter (where l.tva is not null))[1] as tva,
         (array_agg(l.publie order by l.ligne) filter (where l.publie is not null))[1] as publie,
         null::uuid as categorie_id, '{}'::jsonb as car
    from pg_temp.import_l l
   group by l.cible;
  update pg_temp.import_p set nouvel_id = gen_random_uuid() where produit_id is null;
  update pg_temp.import_p set ici = coalesce(produit_id, nouvel_id);
  alter table pg_temp.import_p add primary key (ici);
  update pg_temp.import_p p set car = c.car
    from (select x.cible, jsonb_object_agg(x.cle, x.valeur) as car
            from (select distinct on (l.cible, e.key) l.cible, e.key as cle, e.value as valeur
                    from pg_temp.import_l l cross join lateral jsonb_each(l.car) e
                   where exists (select 1 from public.attributs a where a.boutique_id = v_b and a.cle = e.key)
                   order by l.cible, e.key, l.ligne) x
           group by x.cible) c
   where c.cible = p.cible;

  analyze pg_temp.import_l;
  analyze pg_temp.import_p;

  -- Les rayons, du plus général au plus précis ; un rayon existant n'est jamais déplacé. Sans les créer,
  -- l'article va au rayon le plus précis que la boutique connaît, ou reste sans rayon.
  for v_chemin in
    select distinct p.rayon from pg_temp.import_p p
      left join public.produits x on x.id = p.produit_id and x.boutique_id = v_b
     where p.rayon is not null and (p.produit_id is null or v_remplacer or x.categorie_id is null)
  loop
    v_parent := null;
    for v_elem in select e from jsonb_array_elements(v_chemin) e loop
      v_cat := private.import_rayon(v_b, v_parent, v_elem ->> 'slug', v_elem ->> 'nom');
      if v_cat is null then
        exit when coalesce(v_opt ->> 'rayons', 'creer') <> 'creer';
        -- Une adresse libre : « accessoires », sinon « accessoires-femme », sinon un numéro.
        v_slug := v_elem ->> 'slug';
        v_n := 1;
        while exists (select 1 from public.categories c where c.boutique_id = v_b and c.slug = v_slug) loop
          v_slug := case when v_n = 1 and v_parent is not null
                         then left(v_elem ->> 'slug', 40) || '-' || (select left(c.slug, 38) from public.categories c where c.id = v_parent)
                         else left(v_elem ->> 'slug', 74) || '-' || (v_n + 1) end;
          v_slug := btrim(regexp_replace(v_slug, '-+', '-', 'g'), '-');
          v_n := v_n + 1;
        end loop;
        select coalesce(max(c.position), -1) + 1 into v_position from public.categories c where c.boutique_id = v_b and c.parent_id is not distinct from v_parent;
        insert into public.categories (boutique_id, parent_id, slug, nom_fr, position)
        values (v_b, v_parent, v_slug, v_elem ->> 'nom', least(v_position, 32000)) returning id into v_cat;
        insert into plateforme.import_traces (import_id, boutique_id, genre, objet_id, cree) values (p_import_id, v_b, 'rayon', v_cat, true);
        v_rayons := v_rayons || (v_elem ->> 'nom');
      end if;
      v_parent := v_cat;
    end loop;
    update pg_temp.import_p set categorie_id = v_parent where rayon = v_chemin;
  end loop;

  -- Les produits à créer, en brouillon ou en vitrine (la colonne « Publié » du fichier l'emporte).
  insert into public.produits (id, boutique_id, slug, nom_fr, description_fr, marque, categorie_id, tva, publie, caracteristiques)
  select p.nouvel_id, v_b, p.cible, p.nom, p.description, p.marque, p.categorie_id, p.tva,
         coalesce(p.publie, coalesce(v_opt ->> 'etat', 'brouillon') = 'vitrine'), p.car
    from pg_temp.import_p p where p.produit_id is null;
  insert into plateforme.import_traces (import_id, boutique_id, genre, objet_id, cree, apres)
  select p_import_id, v_b, 'produit', x.id, true, private.import_etat_produit(x)
    from pg_temp.import_p p join public.produits x on x.id = p.nouvel_id;

  -- Ceux qui existent : leur fiche se complète, ou se reprend du fichier si on l'a demandé.
  with vise as (
    select x.id,
           case when v_remplacer then coalesce(p.nom, x.nom_fr) else x.nom_fr end as nom,
           case when v_remplacer then coalesce(p.description, x.description_fr) else coalesce(x.description_fr, p.description) end as description,
           case when v_remplacer then coalesce(p.marque, x.marque) else coalesce(x.marque, p.marque) end as marque,
           case when v_remplacer then coalesce(p.categorie_id, x.categorie_id) else coalesce(x.categorie_id, p.categorie_id) end as categorie_id,
           case when v_remplacer then x.caracteristiques || p.car else p.car || x.caracteristiques end as car,
           coalesce(p.tva, x.tva) as tva, coalesce(p.publie, x.publie) as publie, x as avant
      from pg_temp.import_p p join public.produits x on x.id = p.produit_id and x.boutique_id = v_b),
  fait as (
    update public.produits x set nom_fr = v.nom, description_fr = v.description, marque = v.marque, categorie_id = v.categorie_id,
           caracteristiques = v.car, tva = v.tva, publie = v.publie
      from vise v
     where x.id = v.id and x.boutique_id = v_b
       and (x.nom_fr, x.description_fr, x.marque, x.categorie_id, x.caracteristiques, x.tva, x.publie)
           is distinct from (v.nom, v.description, v.marque, v.categorie_id, v.car, v.tva, v.publie)
    returning x.id, private.import_etat_produit(v.avant) as avant, private.import_etat_produit(x) as apres)
  insert into plateforme.import_traces (import_id, boutique_id, genre, objet_id, cree, avant, apres)
  select p_import_id, v_b, 'produit', f.id, false, d.avant, d.apres
    from fait f cross join lateral private.import_ecart(f.avant, f.apres) d;

  -- Les axes (couleur, taille…), sous le nom de leur colonne.
  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  select distinct v_b, p.ici, a ->> 'cle', left(a ->> 'label', 80), (a ->> 'position')::smallint
    from pg_temp.import_l l
    join pg_temp.import_p p on p.cible = l.cible
    join jsonb_array_elements(v_imp.axes) a on l.opt ? (a ->> 'cle')
  on conflict (boutique_id, produit_id, cle) do nothing;

  -- Ce que chaque ligne range, et où : une ligne par lieu.
  drop table if exists pg_temp.import_s;
  create temp table import_s on commit drop as
  select l.ligne, coalesce(l.variante_id, l.nouvel_id) as variante_id, l.variante_id is null as nouvelle, x.lieu_id, x.quantite, x.a_vendre,
         row_number() over (partition by l.ligne order by x.quantite desc, x.lieu_id) as rang
    from pg_temp.import_l l
   cross join lateral (
     select e.key::uuid as lieu_id, e.value::integer as quantite, l.a_vendre from jsonb_each_text(l.stock_lieux) e where v_lieux
     union all
     select null, sum(e.value::integer)::integer, l.a_vendre from jsonb_each_text(l.stock_lieux) e where not v_lieux having count(*) > 0
     union all
     select v_lieu, l.stock, l.a_vendre where l.stock is not null and l.stock_lieux = '{}'::jsonb) x;
  analyze pg_temp.import_s;
  if exists (select 1 from pg_temp.import_s where lieu_id is not null and lieu_id not in (select y.id from public.lieux_stock y where y.boutique_id = v_b)) then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;

  -- Les déclinaisons à créer, lieu par lieu : leur stock y entre au journal (déclencheur).
  for s in
    select distinct q.lieu_id from pg_temp.import_l l left join pg_temp.import_s q on q.ligne = l.ligne and q.rang = 1 where l.variante_id is null
  loop
    perform set_config('skanecom.lieu', coalesce(s.lieu_id::text, ''), true);
    insert into public.variantes (id, boutique_id, produit_id, sku, code_barres, options, prix_millimes, prix_barre_millimes, stock, seuil_alerte_stock, poids_grammes, actif, position)
    select l.nouvel_id, v_b, p.ici, l.ref, l.code, l.opt, l.prix, l.barre, coalesce(q.quantite, 0), coalesce(l.seuil, 2), l.poids,
           coalesce(l.en_vente, true),
           least(coalesce(d.derniere, -1) + row_number() over (partition by l.cible order by l.ligne), 32000)
      from pg_temp.import_l l
      join pg_temp.import_p p on p.cible = l.cible
      left join pg_temp.import_s q on q.ligne = l.ligne and q.rang = 1
      left join lateral (select max(v.position) as derniere from public.variantes v where v.boutique_id = v_b and v.produit_id = p.produit_id) d on true
     where l.variante_id is null and q.lieu_id is not distinct from s.lieu_id
     order by l.ligne;
  end loop;
  perform set_config('skanecom.lieu', '', true);
  perform set_config('skanecom.motif_stock', '', true);

  -- Celles qui existent : ce qui change, avant et après.
  with changees as (
  insert into plateforme.import_traces (import_id, boutique_id, genre, objet_id, cree, avant, apres)
  select p_import_id, v_b, 'variante', l.variante_id, false, d.avant, d.apres
    from pg_temp.import_l l
    join public.variantes v on v.boutique_id = v_b and v.id = l.variante_id
   cross join lateral private.import_ecart(
     private.import_etat_variante(v),
     private.import_etat_variante(v) || jsonb_strip_nulls(jsonb_build_object(
       'prix', l.prix, 'barre', l.barre, 'code', l.code, 'poids', l.poids, 'seuil', l.seuil, 'actif', l.en_vente, 'options', l.opt, 'achat', l.achat, 'pro', l.pro))
     || case when l.barre_tombe then '{"barre": null}'::jsonb else '{}'::jsonb end) d
   where d.avant <> '{}'::jsonb
  returning objet_id)
  update pg_temp.import_l l set change = true from changees c where c.objet_id = l.variante_id;
  update public.variantes v set
    prix_millimes = coalesce(l.prix, v.prix_millimes),
    prix_barre_millimes = case when l.barre_tombe then null else coalesce(l.barre, v.prix_barre_millimes) end,
    code_barres = coalesce(l.code, v.code_barres), poids_grammes = coalesce(l.poids, v.poids_grammes),
    seuil_alerte_stock = coalesce(l.seuil, v.seuil_alerte_stock), actif = coalesce(l.en_vente, v.actif), options = l.opt
    from pg_temp.import_l l
   where v.boutique_id = v_b and v.id = l.variante_id and l.change;

  -- Le prix d'achat et le prix pro, à côté (jamais lisibles par la vitrine).
  insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)
  select v_b, coalesce(l.variante_id, l.nouvel_id), l.achat, p_acteur from pg_temp.import_l l where l.achat is not null
  on conflict (boutique_id, variante_id) do update set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by
    where public.couts_variantes.prix_achat_millimes <> excluded.prix_achat_millimes;
  insert into public.prix_pro (boutique_id, variante_id, prix_millimes, updated_by)
  select v_b, coalesce(l.variante_id, l.nouvel_id), l.pro, p_acteur from pg_temp.import_l l where l.pro is not null
  on conflict (boutique_id, variante_id) do update set prix_millimes = excluded.prix_millimes, updated_by = excluded.updated_by
    where public.prix_pro.prix_millimes <> excluded.prix_millimes;

  -- Une boutique vide vient de recevoir des centaines d'articles : tant que les statistiques ne le savent pas,
  -- chaque recherche « les déclinaisons de ce produit » relit toute la boutique (mesuré : vingt secondes au lieu
  -- de deux pour trois mille articles), ici, puis sur la vitrine jusqu'au prochain passage de l'autovacuum.
  if (select count(*) from pg_temp.import_l where variante_id is null) >= 200 then
    analyze public.produits, public.variantes, public.couts_variantes, public.stock_mouvements, public.stock_lieux, public.stock_mouvement_lieux;
  end if;

  -- Le stock : ce que le fichier compte dans ce lieu, moins les pièces promises à des commandes en cours
  -- (elles sont encore sur l'étagère que la caisse a comptée) ; un export de la boutique dit déjà « à vendre ».
  for s in
    select q.variante_id, q.lieu_id,
           case when q.nouvelle then q.quantite
                else case when q.a_vendre then q.quantite else greatest(q.quantite - coalesce(case when v_lieux then rl.reserve else r.reserve end, 0), 0) end
                     - case when v_lieux then coalesce(sl.quantite, 0) else v.stock end end as delta
      from pg_temp.import_s q
      join public.variantes v on v.boutique_id = v_b and v.id = q.variante_id
      left join public.stock_lieux sl on sl.boutique_id = v_b and sl.lieu_id = q.lieu_id and sl.variante_id = q.variante_id
      left join private.stock_reserve(v_b) r on not v_lieux and r.variante_id = q.variante_id
      left join private.stock_reserve_lieux(v_b) rl on v_lieux and rl.variante_id = q.variante_id and rl.lieu_id = q.lieu_id
     where not (q.nouvelle and q.rang = 1)
     order by q.ligne, q.rang
  loop
    continue when s.delta = 0;
    perform set_config('skanecom.lieu', coalesce(s.lieu_id::text, ''), true);
    perform public.mouvement_stock(v_b, s.variante_id, s.delta, 'correction', v_motif);
    v_ajustes := v_ajustes + 1;
  end loop;
  perform set_config('skanecom.lieu', '', true);
  perform set_config('skanecom.motif_prix', '', true);

  -- Un produit en vitrine garde une déclinaison en vente ; son prix « à partir de » suit ses déclinaisons.
  update public.produits x
     set publie = x.publie and m.prix is not null, prix_min_millimes = m.prix
    from (select p.ici, (select min(v.prix_millimes) from public.variantes v where v.boutique_id = v_b and v.produit_id = p.ici and v.actif) as prix
            from pg_temp.import_p p) m
   where x.boutique_id = v_b and x.id = m.ici and (x.prix_min_millimes is distinct from m.prix or (x.publie and m.prix is null));

  -- Les traces des déclinaisons créées, et les mouvements de stock de chacune : l'annulation ne reprend que
  -- celles dont le dernier mouvement est encore celui-ci.
  insert into plateforme.import_traces (import_id, boutique_id, genre, objet_id, cree, apres)
  select p_import_id, v_b, 'variante', v.id, true, private.import_etat_variante(v)
    from pg_temp.import_l l join public.variantes v on v.boutique_id = v_b and v.id = l.nouvel_id;
  insert into plateforme.import_traces (import_id, boutique_id, genre, objet_id, cree, apres)
  select p_import_id, v_b, 'variante', q.variante_id, false, jsonb_build_object('mouvements', m.ids)
    from (select distinct variante_id from pg_temp.import_s) q
   cross join lateral (select jsonb_agg(m.id order by m.created_at) as ids from public.stock_mouvements m
                        where m.boutique_id = v_b and m.variante_id = q.variante_id and m.created_at >= v_debut) m
   where m.ids is not null
  on conflict (import_id, genre, objet_id) do update set apres = plateforme.import_traces.apres || excluded.apres;

  select count(*) into v_changees from plateforme.import_traces t where t.import_id = p_import_id and t.genre = 'variante' and not t.cree;
  v_rapport := (v_rapport - 'refus' - 'alertes') || jsonb_build_object(
    'changees', v_changees, 'inchangees', (v_rapport ->> 'variantes_modifiees')::integer - v_changees, 'stocks_ajustes', v_ajustes,
    'rayons_crees', to_jsonb(v_rayons), 'etat', coalesce(v_opt ->> 'etat', 'brouillon'),
    'lieux', (select coalesce(jsonb_agg(jsonb_build_object('nom', z.nom, 'pieces', z.pieces) order by z.position), '[]'::jsonb)
                from (select x.nom, x.position, sum(q.quantite) as pieces from pg_temp.import_s q join public.lieux_stock x on x.id = q.lieu_id group by x.id, x.nom, x.position) z));
  update plateforme.imports set statut = 'applique', applique_le = now(), applique_par = p_acteur, options = v_opt, bilan = v_rapport where id = p_import_id;
  -- (l'annulation relit ces traces : qu'elle les sache nombreuses)
  analyze plateforme.import_traces;
  perform private.console_trace(p_acteur, v_b, 'catalogue.importer', v_imp.fichier, null,
    v_rapport - 'caracteristiques' || jsonb_build_object('import', p_import_id));
  return v_rapport;
end;
$$;

-- L'état d'un produit, d'une déclinaison, tel qu'un import le change ; et l'écart entre deux états.
create function private.import_etat_produit(p public.produits)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('nom', p.nom_fr, 'description', p.description_fr, 'marque', p.marque, 'rayon', p.categorie_id,
                            'tva', p.tva, 'publie', p.publie, 'car', p.caracteristiques);
$$;
create function private.import_etat_variante(v public.variantes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('prix', v.prix_millimes, 'barre', v.prix_barre_millimes, 'code', v.code_barres, 'poids', v.poids_grammes,
                            'seuil', v.seuil_alerte_stock, 'actif', v.actif, 'options', v.options,
                            'achat', (select c.prix_achat_millimes from public.couts_variantes c where c.boutique_id = v.boutique_id and c.variante_id = v.id),
                            'pro', (select pp.prix_millimes from public.prix_pro pp where pp.boutique_id = v.boutique_id and pp.variante_id = v.id));
$$;
create function private.import_ecart(p_avant jsonb, p_apres jsonb, out avant jsonb, out apres jsonb)
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(a.key, a.value), '{}'::jsonb), coalesce(jsonb_object_agg(a.key, p_apres -> a.key), '{}'::jsonb)
    from jsonb_each(p_avant) a where a.value is distinct from p_apres -> a.key;
$$;

-- ---------------------------------------------------------------------
-- 4. Annuler : ce qui n'a pas bougé depuis
-- ---------------------------------------------------------------------
create function private.import_defaire(p_acteur uuid, p_import_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_imp      plateforme.imports;
  v_b        uuid;
  v_motif    text;
  m          record;
  v_etat     jsonb;
  v_retires  integer;
  v_declin   integer;
  v_remis    integer;
  v_stocks   integer;
  v_rayons   integer := 0;
  v_n        integer;
  v_libelles constant jsonb := '{"prix": "prix", "barre": "prix barré", "code": "code-barres", "poids": "poids", "seuil": "alerte de stock", "actif": "mise en vente", "options": "déclinaison", "achat": "prix d''achat", "pro": "prix pro", "stock": "stock", "nom": "nom", "description": "description", "marque": "marque", "rayon": "rayon", "tva": "TVA", "publie": "mise en vitrine", "car": "fiche technique"}';
begin
  select * into v_imp from plateforme.imports i where i.id = p_import_id for update;
  if v_imp.statut = 'annule' then
    raise exception 'Cet import est déjà annulé' using errcode = 'check_violation', hint = 'annule';
  end if;
  if v_imp.statut is distinct from 'applique' or not exists (select 1 from plateforme.import_traces x where x.import_id = p_import_id) then
    raise exception 'Cet import ne peut pas s''annuler' using errcode = 'check_violation', hint = 'etat';
  end if;
  if v_imp.applique_le < now() - interval '30 days' then
    raise exception 'Un import s''annule dans les trente jours' using errcode = 'check_violation', hint = 'delai';
  end if;
  v_b := v_imp.boutique_id;
  v_motif := left('Import annulé : ' || v_imp.fichier, 200);
  perform 1 from plateforme.boutiques b where b.id = v_b for no key update;
  perform set_config('skanecom.motif_prix', v_motif, true);

  -- Tout se décide dans des tables de travail (avec leurs statistiques), puis s'écrit d'un bloc : une boucle
  -- par article tiendrait un import de cinq mille lignes pendant des minutes.
  drop table if exists pg_temp.import_gardes, pg_temp.import_crees, pg_temp.import_neufs, pg_temp.import_remis;
  create temp table import_gardes (article text, reference text, motif text) on commit drop;

  -- Les déclinaisons créées, restées telles quelles ou non : une seule raison suffit à garder l'article.
  create temp table import_crees on commit drop as
  select v.id as variante_id, v.produit_id, v.sku, tp.objet_id is not null as avec_produit,
         case
           when exists (select 1 from public.commande_lignes l where l.boutique_id = v_b and l.variante_id = v.id) then 'il a déjà été commandé'
           when exists (select 1 from public.devis_lignes l where l.boutique_id = v_b and l.variante_id = v.id) then 'il est dans un devis'
           when exists (select 1 from public.stock_mouvements s where s.boutique_id = v_b and s.variante_id = v.id
                         and not coalesce(x.apres -> 'mouvements', '[]'::jsonb) ? s.id::text
                       having sum(s.delta) <> 0) then 'son stock a bougé depuis'
           when private.import_etat_variante(v) - 'actif' is distinct from x.apres - 'mouvements' - 'actif' then 'son prix ou sa déclinaison a changé depuis'
         end as motif
    from plateforme.import_traces x
    join public.variantes v on v.boutique_id = v_b and v.id = x.objet_id
    left join plateforme.import_traces tp on tp.import_id = p_import_id and tp.genre = 'produit' and tp.objet_id = v.produit_id and tp.cree
   where x.import_id = p_import_id and x.genre = 'variante' and x.cree;
  alter table pg_temp.import_crees add primary key (variante_id);
  create index on pg_temp.import_crees (produit_id);
  analyze pg_temp.import_crees;
  -- Un produit créé part avec toutes ses déclinaisons, ou reste avec toutes.
  create temp table import_neufs on commit drop as
  select p.id, case
           when exists (select 1 from public.lot_produits lp where lp.boutique_id = v_b and lp.produit_id = p.id) then 'il est dans un pack'
           when exists (select 1 from public.produit_images i where i.boutique_id = v_b and i.produit_id = p.id) then 'des photos ont été ajoutées depuis'
           when exists (select 1 from public.variantes v where v.boutique_id = v_b and v.produit_id = p.id
                         and not exists (select 1 from pg_temp.import_crees c where c.variante_id = v.id)) then 'une déclinaison a été ajoutée depuis'
           when private.import_etat_produit(p) - 'publie' is distinct from x.apres - 'publie' then 'sa fiche a changé depuis'
           else (select min(c.motif) from pg_temp.import_crees c where c.produit_id = p.id) end as motif
    from plateforme.import_traces x join public.produits p on p.boutique_id = v_b and p.id = x.objet_id
   where x.import_id = p_import_id and x.genre = 'produit' and x.cree;
  alter table pg_temp.import_neufs add primary key (id);
  analyze pg_temp.import_neufs;
  update pg_temp.import_crees c set motif = k.motif from pg_temp.import_neufs k where c.avec_produit and c.produit_id = k.id;
  -- (une déclinaison ajoutée à un produit d'avant : elle ne part pas si elle est devenue la seule)
  update pg_temp.import_crees c set motif = 'c''est la seule déclinaison de son produit'
   where not c.avec_produit and c.motif is null
     and not exists (select 1 from public.variantes v where v.boutique_id = v_b and v.produit_id = c.produit_id
                      and not exists (select 1 from pg_temp.import_crees y where y.variante_id = v.id and y.motif is null));
  insert into pg_temp.import_gardes
  select coalesce(p.nom_fr, p.nom_ar), c.sku, c.motif from pg_temp.import_crees c join public.produits p on p.boutique_id = v_b and p.id = c.produit_id where c.motif is not null;
  delete from public.produits p using pg_temp.import_neufs k where p.boutique_id = v_b and p.id = k.id and k.motif is null;
  get diagnostics v_retires = row_count;
  delete from public.variantes v using pg_temp.import_crees c where v.boutique_id = v_b and v.id = c.variante_id and not c.avec_produit and c.motif is null;
  select count(*) into v_declin from pg_temp.import_crees c
   where c.motif is null and not exists (select 1 from plateforme.import_traces x where x.import_id = p_import_id and x.genre = 'produit' and x.cree and x.objet_id = c.produit_id);

  -- Les déclinaisons changées : chaque valeur encore telle que l'import l'a mise (rendre) reprend celle d'avant ;
  -- les autres (autres) restent. Le stock, seulement si son dernier mouvement est encore celui de l'import.
  create temp table import_remis on commit drop as
  select v.id, v.produit_id, v.sku, t.apres -> 'mouvements' as mouvements, e.etat,
         coalesce((select jsonb_object_agg(a.key, a.value) from jsonb_each(t.avant) a where e.etat -> a.key = t.apres -> a.key), '{}'::jsonb) as rendre,
         coalesce((select array_agg(a.key) from jsonb_each(t.avant) a where e.etat -> a.key <> t.apres -> a.key), '{}'::text[]) as autres
    from plateforme.import_traces t
    join public.variantes v on v.boutique_id = v_b and v.id = t.objet_id
   cross join lateral (select private.import_etat_variante(v) as etat) e
   where t.import_id = p_import_id and t.genre = 'variante' and not t.cree;
  alter table pg_temp.import_remis add primary key (id);
  analyze pg_temp.import_remis;
  update pg_temp.import_remis r set rendre = r.rendre - 'code', autres = r.autres || 'code'::text
   where r.rendre ->> 'code' is not null
     and exists (select 1 from public.variantes v where v.boutique_id = v_b and v.code_barres = r.rendre ->> 'code' and v.id <> r.id);
  update pg_temp.import_remis r set rendre = r.rendre - 'options', autres = r.autres || 'options'::text
   where r.rendre ? 'options'
     and exists (select 1 from public.variantes v where v.boutique_id = v_b and v.produit_id = r.produit_id and v.options = r.rendre -> 'options' and v.id <> r.id);
  update pg_temp.import_remis r set mouvements = null, autres = r.autres || 'stock'::text
   where r.mouvements is not null
     and (exists (select 1 from public.stock_mouvements s where s.boutique_id = v_b and s.variante_id = r.id and r.mouvements ? s.id::text and s.motif = 'vente')
          -- (compensés entre eux, lieu par lieu, les mouvements d'après ne comptent pas : un second import annulé)
          or exists (select 1 from public.stock_mouvements s
                       left join public.stock_mouvement_lieux ml on ml.boutique_id = s.boutique_id and ml.mouvement_id = s.id
                      where s.boutique_id = v_b and s.variante_id = r.id
                        and s.created_at > (select max(y.created_at) from public.stock_mouvements y where y.boutique_id = v_b and y.variante_id = r.id and r.mouvements ? y.id::text)
                      group by ml.lieu_id having sum(coalesce(ml.delta, s.delta)) <> 0));
  update pg_temp.import_remis r set etat = r.etat || r.rendre where r.rendre <> '{}'::jsonb;
  update pg_temp.import_remis r set etat = r.etat || '{"barre": null}'::jsonb where (r.etat ->> 'barre')::bigint <= (r.etat ->> 'prix')::bigint;

  update public.variantes v set prix_millimes = (r.etat ->> 'prix')::bigint, prix_barre_millimes = (r.etat ->> 'barre')::bigint, code_barres = r.etat ->> 'code',
         poids_grammes = (r.etat ->> 'poids')::integer, seuil_alerte_stock = (r.etat ->> 'seuil')::integer, actif = (r.etat ->> 'actif')::boolean, options = r.etat -> 'options'
    from pg_temp.import_remis r
   where v.boutique_id = v_b and v.id = r.id and r.rendre - 'achat' - 'pro' <> '{}'::jsonb;
  delete from public.couts_variantes c using pg_temp.import_remis r
   where c.boutique_id = v_b and c.variante_id = r.id and r.rendre ? 'achat' and r.rendre ->> 'achat' is null;
  update public.couts_variantes c set prix_achat_millimes = (r.rendre ->> 'achat')::bigint, updated_at = now(), updated_by = p_acteur
    from pg_temp.import_remis r where c.boutique_id = v_b and c.variante_id = r.id and r.rendre ->> 'achat' is not null;
  delete from public.prix_pro c using pg_temp.import_remis r
   where c.boutique_id = v_b and c.variante_id = r.id and r.rendre ? 'pro' and r.rendre ->> 'pro' is null;
  update public.prix_pro c set prix_millimes = (r.rendre ->> 'pro')::bigint, updated_by = p_acteur
    from pg_temp.import_remis r where c.boutique_id = v_b and c.variante_id = r.id and r.rendre ->> 'pro' is not null;

  -- Le stock : un mouvement contraire, là où l'import l'avait mis.
  for m in
    select r.id, s.lieu_id, s.delta
      from pg_temp.import_remis r
     cross join lateral (select ml.lieu_id, sum(coalesce(ml.delta, y.delta))::integer as delta
                           from public.stock_mouvements y
                           left join public.stock_mouvement_lieux ml on ml.boutique_id = y.boutique_id and ml.mouvement_id = y.id
                          where y.boutique_id = v_b and y.variante_id = r.id and r.mouvements ? y.id::text
                          group by ml.lieu_id) s
     where r.mouvements is not null and s.delta <> 0
     order by s.delta
  loop
    perform set_config('skanecom.lieu', coalesce(m.lieu_id::text, ''), true);
    perform public.mouvement_stock(v_b, m.id, -m.delta, 'correction', v_motif);
  end loop;
  perform set_config('skanecom.lieu', '', true);
  select count(*) filter (where rendre <> '{}'::jsonb or mouvements is not null), count(*) filter (where mouvements is not null)
    into v_remis, v_stocks from pg_temp.import_remis;
  insert into pg_temp.import_gardes
  select coalesce(p.nom_fr, p.nom_ar), r.sku, 'changé depuis : ' || (select string_agg(coalesce(v_libelles ->> k, k), ', ') from unnest(r.autres) k)
    from pg_temp.import_remis r join public.produits p on p.boutique_id = v_b and p.id = r.produit_id where r.autres <> '{}';

  -- Les fiches changées, de même.
  for m in
    select x.objet_id, x.avant, x.apres, private.import_etat_produit(p) as etat, coalesce(p.nom_fr, p.nom_ar) as nom
      from plateforme.import_traces x join public.produits p on p.boutique_id = v_b and p.id = x.objet_id
     where x.import_id = p_import_id and x.genre = 'produit' and not x.cree
  loop
    v_etat := m.etat || coalesce((select jsonb_object_agg(a.key, a.value) from jsonb_each(m.avant) a where m.etat -> a.key = m.apres -> a.key), '{}'::jsonb);
    update public.produits p set nom_fr = v_etat ->> 'nom', description_fr = v_etat ->> 'description', marque = v_etat ->> 'marque', tva = (v_etat ->> 'tva')::smallint,
           categorie_id = (select c.id from public.categories c where c.boutique_id = v_b and c.id = (v_etat ->> 'rayon')::uuid),
           publie = (v_etat ->> 'publie')::boolean, caracteristiques = v_etat -> 'car'
     where p.boutique_id = v_b and p.id = m.objet_id;
    insert into pg_temp.import_gardes
    select m.nom, null, 'changé depuis : ' || string_agg(coalesce(v_libelles ->> a.key, a.key), ', ')
      from jsonb_each(m.avant) a where m.etat -> a.key <> m.apres -> a.key having count(*) > 0;
  end loop;

  -- Les rayons créés que plus rien n'habite (du plus précis au plus général).
  loop
    delete from public.categories c using plateforme.import_traces x
     where x.import_id = p_import_id and x.genre = 'rayon' and c.boutique_id = v_b and c.id = x.objet_id and c.image_chemin is null
       and not exists (select 1 from public.produits p where p.boutique_id = v_b and p.categorie_id = c.id)
       and not exists (select 1 from public.categories e where e.boutique_id = v_b and e.parent_id = c.id);
    get diagnostics v_n = row_count;
    exit when v_n = 0;
    v_rayons := v_rayons + v_n;
  end loop;

  -- Le prix « à partir de », et la vitrine : un produit sans déclinaison en vente n'y reste pas.
  update public.produits x
     set prix_min_millimes = k.prix, publie = x.publie and k.prix is not null
    from (select q.produit_id, (select min(v.prix_millimes) from public.variantes v where v.boutique_id = v_b and v.produit_id = q.produit_id and v.actif) as prix
            from (select produit_id from pg_temp.import_remis union select produit_id from pg_temp.import_crees) q) k
   where x.boutique_id = v_b and x.id = k.produit_id and (x.prix_min_millimes is distinct from k.prix or (x.publie and k.prix is null));
  perform set_config('skanecom.motif_prix', '', true);

  update plateforme.imports set statut = 'annule', annule_le = now(), annule_par = p_acteur where id = p_import_id;
  v_etat := jsonb_build_object('articles_retires', v_retires, 'declinaisons_retirees', v_declin, 'remis', v_remis, 'stocks_rendus', v_stocks, 'rayons_retires', v_rayons,
    'gardes_total', (select count(*) from pg_temp.import_gardes),
    'gardes', (select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) from (select * from pg_temp.import_gardes order by article limit 200) g));
  perform private.console_trace(p_acteur, v_b, 'catalogue.import_annule', v_imp.fichier, null, v_etat - 'gardes' || jsonb_build_object('import', p_import_id));
  return v_etat;
end;
$$;

-- Ce que l'annulation ferait, sans la faire : elle est jouée pour de bon, puis défaite (une exception rattrapée
-- rend la base telle quelle). L'écran annonce exactement ce qui se passera.
create function private.import_annuler(p_acteur uuid, p_import_id uuid, p_simuler boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r jsonb;
begin
  if not coalesce(p_simuler, false) then
    return private.import_defaire(p_acteur, p_import_id);
  end if;
  begin
    v_r := private.import_defaire(p_acteur, p_import_id);
    raise exception 'simulation' using errcode = 'SK001';
  exception when sqlstate 'SK001' then
    return v_r || jsonb_build_object('simule', true);
  end;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Lire un import, étape par étape
-- ---------------------------------------------------------------------
create function private.import_lire(p_import_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'fichier', i.fichier, 'statut', i.statut, 'origine', i.origine, 'created_at', i.created_at,
    'applique_le', i.applique_le, 'annule_le', i.annule_le,
    'acteur', (select u.email from auth.users u where u.id = i.acteur),
    'applique_par', (select u.email from auth.users u where u.id = i.applique_par),
    'annule_par', (select u.email from auth.users u where u.id = i.annule_par),
    'entete', i.entete, 'colonnes', i.colonnes, 'axes', i.axes, 'options', i.options, 'bilan', i.bilan,
    'lisible', i.tableau is not null, 'nb_lignes', coalesce(jsonb_array_length(i.tableau), 0),
    'tete', (select coalesce(jsonb_agg(x.l order by x.n), '[]'::jsonb) from jsonb_array_elements(i.tableau) with ordinality x(l, n) where x.n <= 80),
    -- (les listes entières se téléchargent : l'écran en montre le début)
    'rapport', i.rapport || jsonb_build_object(
      'refus', (select coalesce(jsonb_agg(x.r order by x.n), '[]'::jsonb) from jsonb_array_elements(coalesce(i.rapport -> 'refus', '[]'::jsonb)) with ordinality x(r, n) where x.n <= 100),
      'alertes', (select coalesce(jsonb_agg(x.r order by x.n), '[]'::jsonb) from jsonb_array_elements(coalesce(i.rapport -> 'alertes', '[]'::jsonb)) with ordinality x(r, n) where x.n <= 300)),
    'apercu', (select coalesce(jsonb_agg(x.l order by x.n), '[]'::jsonb) from (
                 select l, n from jsonb_array_elements(i.lignes) with ordinality y(l, n)
                  where not exists (select 1 from jsonb_array_elements(coalesce(i.rapport -> 'refus', '[]'::jsonb)) r where r ->> 'ligne' = y.l ->> 'ligne')
                  order by n limit 12) x),
    'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom),
    'contexte', jsonb_build_object(
      'attributs', (select coalesce(jsonb_agg(jsonb_build_object('cle', a.cle, 'label', a.label_fr, 'unite', a.unite, 'type', a.type) order by a.position, a.label_fr), '[]'::jsonb)
                      from public.attributs a where a.boutique_id = b.id),
      'lieux', case when coalesce((private.reglage(b.id, 'stock.lieux') #>> '{}')::boolean, false) then
                 (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.nom, 'recoit', x.recoit_les_arrivages) order by x.position), '[]'::jsonb)
                    from public.lieux_stock x where x.boutique_id = b.id) else '[]'::jsonb end,
      'tva_defaut', private.tva_defaut(b.id),
      'achats', private.achats_actif(b.id),
      'pros', exists (select 1 from plateforme.modules_actifs ma where ma.boutique_id = b.id and ma.module = 'comptes_pro' and ma.actif),
      'articles', (select count(*) from public.produits p where p.boutique_id = b.id)))
    from plateforme.imports i join plateforme.boutiques b on b.id = i.boutique_id
   where i.id = p_import_id;
$$;

-- Les lignes refusées, telles qu'elles étaient dans le fichier, avec leur motif : à corriger et à redéposer.
create function private.import_refus(p_import_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'fichier', i.fichier,
    'entetes', case when i.entete >= 0 then i.tableau -> i.entete else '[]'::jsonb end,
    'lignes', (select coalesce(jsonb_agg(jsonb_build_object('cellules', i.tableau -> ((r ->> 'ligne')::integer - 1), 'motifs', r -> 'motifs') order by (r ->> 'ligne')::integer), '[]'::jsonb)
                 from jsonb_array_elements(coalesce(i.rapport -> 'refus', '[]'::jsonb)) r))
    from plateforme.imports i where i.id = p_import_id and i.tableau is not null;
$$;

revoke execute on function private.import_deposer(uuid, uuid, text, text, jsonb, integer), private.import_preparer(uuid, jsonb, jsonb),
  private.import_rapport(uuid, jsonb), private.import_rayon(uuid, uuid, text, text), private.import_verifier(uuid, uuid, integer, jsonb, jsonb, jsonb, jsonb), private.import_appliquer(uuid, uuid, jsonb),
  private.import_etat_produit(public.produits), private.import_etat_variante(public.variantes), private.import_ecart(jsonb, jsonb),
  private.import_defaire(uuid, uuid), private.import_annuler(uuid, uuid, boolean), private.import_lire(uuid), private.import_refus(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. Les deux portes : le backoffice (propriétaire, administrateur), la console (son équipe)
-- ---------------------------------------------------------------------
-- Un gros fichier prend plus que les huit secondes de l'API : chaque porte se donne deux minutes
-- (PostgREST applique le statement_timeout de la fonction appelée).
create function private.import_exige(p_boutique_id uuid, p_import_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not exists (select 1 from plateforme.imports i where i.id = p_import_id and i.boutique_id = p_boutique_id) then
    raise exception 'Import introuvable' using errcode = 'no_data_found', hint = 'import';
  end if;
end;
$$;
revoke execute on function private.import_exige(uuid, uuid) from public, anon, authenticated;

create function public.gestion_import_deposer(p_boutique_id uuid, p_fichier text, p_tableau jsonb, p_entete integer)
returns uuid language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return private.import_deposer(auth.uid(), p_boutique_id, 'boutique', p_fichier, p_tableau, p_entete);
end;
$$;

create function public.gestion_import(p_boutique_id uuid, p_import_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.import_exige(p_boutique_id, p_import_id);
  return private.import_lire(p_import_id);
end;
$$;

create function public.gestion_import_tableau(p_boutique_id uuid, p_import_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.import_exige(p_boutique_id, p_import_id);
  return (select i.tableau from plateforme.imports i where i.id = p_import_id);
end;
$$;

create function public.gestion_import_verifier(p_boutique_id uuid, p_import_id uuid, p_entete integer, p_colonnes jsonb, p_axes jsonb, p_lignes jsonb, p_options jsonb)
returns void language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
begin
  perform private.import_exige(p_boutique_id, p_import_id);
  perform private.import_verifier(auth.uid(), p_import_id, p_entete, p_colonnes, p_axes, p_lignes, p_options);
end;
$$;

create function public.gestion_import_appliquer(p_boutique_id uuid, p_import_id uuid, p_options jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
declare
  v_r jsonb;
begin
  perform private.import_exige(p_boutique_id, p_import_id);
  v_r := private.import_appliquer(auth.uid(), p_import_id, p_options);
  -- Des prix d'achat dans le fichier, et le patron veut les suivre : le réglage s'allume avec eux.
  if coalesce((p_options ->> 'suivre_achats')::boolean, false) and not coalesce((v_r ->> 'deja')::boolean, false) then
    perform public.gestion_enregistrer_reglages(p_boutique_id, '{"achats.suivi": true}'::jsonb);
  end if;
  return v_r;
end;
$$;

create function public.gestion_import_refus(p_boutique_id uuid, p_import_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.import_exige(p_boutique_id, p_import_id);
  return private.import_refus(p_import_id);
end;
$$;

create function public.gestion_import_annuler(p_boutique_id uuid, p_import_id uuid, p_simuler boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
begin
  perform private.import_exige(p_boutique_id, p_import_id);
  return private.import_annuler(auth.uid(), p_import_id, p_simuler);
end;
$$;

-- Les derniers imports de la boutique (ceux de SkanEcom compris) : le fichier, qui, quand, ce qu'il a fait.
create function public.gestion_imports(p_boutique_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return coalesce((
    select jsonb_agg(x.i order by x.created_at desc) from (
      select i.created_at, jsonb_build_object('id', i.id, 'fichier', i.fichier, 'statut', i.statut, 'origine', i.origine, 'created_at', i.created_at,
               'applique_le', i.applique_le, 'annule_le', i.annule_le, 'acteur', (select u.email from auth.users u where u.id = coalesce(i.applique_par, i.acteur)),
               'bonnes', coalesce(i.bilan, i.rapport) -> 'bonnes', 'refusees', coalesce(i.bilan, i.rapport) -> 'refusees',
               'annulable', i.statut = 'applique' and i.applique_le > now() - interval '30 days'
                            and exists (select 1 from plateforme.import_traces t where t.import_id = i.id)) as i
        from plateforme.imports i where i.boutique_id = p_boutique_id order by i.created_at desc limit 12) x), '[]'::jsonb);
end;
$$;

-- La console : les mêmes gestes, au nom de l'administrateur (service_role), tracés à son compte.
drop function public.console_preparer_import(uuid, uuid, text, jsonb, jsonb);
drop function public.console_appliquer_import(uuid, uuid);
drop function public.console_import(uuid);

create function public.console_import_deposer(p_acteur uuid, p_boutique_id uuid, p_fichier text, p_tableau jsonb, p_entete integer)
returns uuid language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
begin
  perform private.console_exige_admin(p_acteur);
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id) then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  return private.import_deposer(p_acteur, p_boutique_id, 'console', p_fichier, p_tableau, p_entete);
end;
$$;

create function public.console_import(p_acteur uuid, p_import_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.import_lire(p_import_id);
end;
$$;

create function public.console_import_tableau(p_acteur uuid, p_import_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return (select i.tableau from plateforme.imports i where i.id = p_import_id);
end;
$$;

create function public.console_import_verifier(p_acteur uuid, p_import_id uuid, p_entete integer, p_colonnes jsonb, p_axes jsonb, p_lignes jsonb, p_options jsonb)
returns void language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
begin
  perform private.console_exige_admin(p_acteur);
  perform private.import_verifier(p_acteur, p_import_id, p_entete, p_colonnes, p_axes, p_lignes, p_options);
end;
$$;

create function public.console_import_appliquer(p_acteur uuid, p_import_id uuid, p_options jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.import_appliquer(p_acteur, p_import_id, p_options);
end;
$$;

create function public.console_import_refus(p_acteur uuid, p_import_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.import_refus(p_import_id);
end;
$$;

create function public.console_import_annuler(p_acteur uuid, p_import_id uuid, p_simuler boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' set statement_timeout = '120s' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.import_annuler(p_acteur, p_import_id, p_simuler);
end;
$$;

revoke execute on function public.gestion_import_deposer(uuid, text, jsonb, integer), public.gestion_import(uuid, uuid), public.gestion_import_tableau(uuid, uuid),
  public.gestion_import_verifier(uuid, uuid, integer, jsonb, jsonb, jsonb, jsonb), public.gestion_import_appliquer(uuid, uuid, jsonb),
  public.gestion_import_refus(uuid, uuid), public.gestion_import_annuler(uuid, uuid, boolean), public.gestion_imports(uuid) from public, anon;
grant execute on function public.gestion_import_deposer(uuid, text, jsonb, integer), public.gestion_import(uuid, uuid), public.gestion_import_tableau(uuid, uuid),
  public.gestion_import_verifier(uuid, uuid, integer, jsonb, jsonb, jsonb, jsonb), public.gestion_import_appliquer(uuid, uuid, jsonb),
  public.gestion_import_refus(uuid, uuid), public.gestion_import_annuler(uuid, uuid, boolean), public.gestion_imports(uuid) to authenticated;
revoke execute on function public.console_import_deposer(uuid, uuid, text, jsonb, integer), public.console_import(uuid, uuid), public.console_import_tableau(uuid, uuid),
  public.console_import_verifier(uuid, uuid, integer, jsonb, jsonb, jsonb, jsonb), public.console_import_appliquer(uuid, uuid, jsonb),
  public.console_import_refus(uuid, uuid), public.console_import_annuler(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.console_import_deposer(uuid, uuid, text, jsonb, integer), public.console_import(uuid, uuid), public.console_import_tableau(uuid, uuid),
  public.console_import_verifier(uuid, uuid, integer, jsonb, jsonb, jsonb, jsonb), public.console_import_appliquer(uuid, uuid, jsonb),
  public.console_import_refus(uuid, uuid), public.console_import_annuler(uuid, uuid, boolean) to service_role;
