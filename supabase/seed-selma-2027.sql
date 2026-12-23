-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : MAISON SELMA, l'été en couleurs
-- =====================================================================
-- La boutique de mode (supabase/seed.sql, seed-suite.sql, seed-immersif.sql)
-- change d'allure et de photos : chaque robe devant son mur, au soleil. Du
-- blanc, une encre presque noire, le bleu du mur de l'ouverture, très clair,
-- pour l'aplat du récit ; une seule lettre, fine et droite (Instrument Sans).
--
-- Neuf pièces nouvelles et leurs photos (CC0, supabase/fichiers-demo/CREDITS.md) ;
-- quatre pièces dont la photo ne montrait pas le vêtement quittent la vitrine
-- (non publiées, rien n'est effacé).
--
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh) : les parcours s'appuient sur le catalogue d'origine.
-- Rejouable sans dommage ; sans effet si la boutique n'existe pas.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000003';
  robes constant uuid := '00000000-0000-4000-8002-000000000101';
  homme constant uuid := '00000000-0000-4000-8002-000000000104';
begin
  if not exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, prix_min_millimes, publie, mis_en_avant, position) values
    ('00000000-0000-4000-8003-000000002201', b, robes, 'robe-portefeuille-imprimee', 'Robe portefeuille imprimée',
     'Viscose fluide, imprimé cachemire blanc sur indigo, manches trois quarts. Elle se croise et se noue à la taille : elle suit la silhouette, et se glisse dans un sac sans se froisser.', 239000, true, true, 1),
    ('00000000-0000-4000-8003-000000002202', b, robes, 'robe-dentelle-jaune', 'Robe en dentelle jaune',
     'Dentelle de coton doublée, encolure montante ajourée, jupe ample. Le jaune du plein été, pour les mariages comme pour les déjeuners qui durent.', 259000, true, true, 2),
    ('00000000-0000-4000-8003-000000002203', b, robes, 'robe-plissee-dos-nu', 'Robe plissée à dos nu',
     'Voile léger, plis fins qui dansent au vent, dos dégagé et bretelles larges. Doublée jusqu''à mi-cuisse.', 279000, true, true, 4),
    ('00000000-0000-4000-8003-000000002204', b, robes, 'robe-col-crochet', 'Robe blanche à col de crochet',
     'Coton brodé, col au crochet fait à la main, sans manches. Elle se porte seule, ou sur un pantalon large.', 249000, true, true, 6),
    ('00000000-0000-4000-8003-000000002205', b, robes, 'robe-longue-fendue', 'Robe longue fendue',
     'Coton lavé bleu ciel, sans manches, fendue sur le côté. Droite, fraîche, facile : on l''enfile et on sort.', 219000, true, true, 7),
    ('00000000-0000-4000-8003-000000002206', b, robes, 'robe-bustier-pied-de-poule', 'Robe bustier pied-de-poule',
     'Lainage léger pied-de-poule noir et blanc, bretelles fines, coupe droite. Sur un pull fin, elle passe l''hiver.', 229000, true, false, 9),
    ('00000000-0000-4000-8003-000000002207', b, robes, 'robe-corail-dos-nu', 'Robe corail nouée dans le cou',
     'Crêpe souple couleur corail, nouée dans le cou, dos nu jusqu''à la taille. Longueur cheville.', 269000, true, true, 5),
    ('00000000-0000-4000-8003-000000002208', b, homme, 'costume-trois-pieces', 'Costume trois pièces bleu nuit',
     'Laine froide, revers en pointe, gilet à cinq boutons. Veste, gilet et pantalon ; l''ourlet est offert à la boutique.', 690000, true, false, 30),
    ('00000000-0000-4000-8003-000000002209', b, homme, 'veste-jean-delavee', 'Veste en jean délavée',
     'Denim épais, délavé à la pierre, deux poches poitrine à rabat. Elle s''assouplit avec les années.', 219000, true, true, 31)
  on conflict (id) do nothing;

  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  select b, p.id, o.cle, o.label, o.rang
    from public.produits p cross join (values ('couleur', 'Couleur', 1), ('taille', 'Taille', 2)) as o(cle, label, rang)
   where p.boutique_id = b and p.id between '00000000-0000-4000-8003-000000002201' and '00000000-0000-4000-8003-000000002209'
     and not exists (select 1 from public.produit_options x where x.boutique_id = b and x.produit_id = p.id and x.cle = o.cle);

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, position)
  select b, p.id, p.sku || '-' || t.taille, jsonb_build_object('couleur', p.couleur, 'taille', t.taille), p.prix, t.stock + p.plus, t.rang
    from (values
      ('00000000-0000-4000-8003-000000002201'::uuid, 'SEL21-IND', 'Indigo', 239000, 1),
      ('00000000-0000-4000-8003-000000002202'::uuid, 'SEL22-JAU', 'Jaune', 259000, 0),
      ('00000000-0000-4000-8003-000000002203'::uuid, 'SEL23-ECR', 'Écru', 279000, 0),
      ('00000000-0000-4000-8003-000000002204'::uuid, 'SEL24-BLA', 'Blanc', 249000, 2),
      ('00000000-0000-4000-8003-000000002205'::uuid, 'SEL25-CIE', 'Bleu ciel', 219000, 1),
      ('00000000-0000-4000-8003-000000002206'::uuid, 'SEL26-PDP', 'Noir et blanc', 229000, 0),
      ('00000000-0000-4000-8003-000000002207'::uuid, 'SEL27-COR', 'Corail', 269000, 1),
      ('00000000-0000-4000-8003-000000002208'::uuid, 'SEL28-NUI', 'Bleu nuit', 690000, 0),
      ('00000000-0000-4000-8003-000000002209'::uuid, 'SEL29-DEL', 'Bleu délavé', 219000, 3)
    ) as p(id, sku, couleur, prix, plus)
    cross join (values ('S', 2, 1), ('M', 4, 2), ('L', 3, 3)) as t(taille, stock, rang)
   where not exists (select 1 from public.variantes v where v.boutique_id = b and v.produit_id = p.id);

  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position)
  select b, v.id, v.chemin, v.alt, v.position
    from (values
      ('00000000-0000-4000-8003-000000002201'::uuid, 'maison-selma/2027/robe-portefeuille-1-1600.webp', 'Une femme aux cheveux rouges, robe portefeuille indigo à motifs blancs, devant un mur bleu', 1),
      ('00000000-0000-4000-8003-000000002201'::uuid, 'maison-selma/2027/ouverture-2048.webp', 'La même robe, le mur bleu en entier', 2),
      ('00000000-0000-4000-8003-000000002202'::uuid, 'maison-selma/2027/robe-dentelle-1-1600.webp', 'Une femme en robe de dentelle jaune, assise sur un banc blanc', 1),
      ('00000000-0000-4000-8003-000000002202'::uuid, 'maison-selma/2027/deux-jaunes-2400.webp', 'Deux sœurs en robe jaune, qui se regardent en souriant', 2),
      ('00000000-0000-4000-8003-000000002203'::uuid, 'maison-selma/2027/robe-plissee-1-1600.webp', 'Une femme de dos sur la plage, robe blanche plissée et grand chapeau', 1),
      ('00000000-0000-4000-8003-000000002203'::uuid, 'maison-selma/2027/robe-plissee-2-2000.webp', 'La robe plissée dans le vent, la mer derrière', 2),
      ('00000000-0000-4000-8003-000000002204'::uuid, 'maison-selma/2027/robe-crochet-1-1600.webp', 'Une femme en robe blanche à col de crochet et lunettes de soleil', 1),
      ('00000000-0000-4000-8003-000000002205'::uuid, 'maison-selma/2027/robe-ciel-1-1600.webp', 'Une femme en longue robe bleu ciel sur une passerelle de bois', 1),
      ('00000000-0000-4000-8003-000000002205'::uuid, 'maison-selma/2027/robe-ciel-2-2000.webp', 'La passerelle sous les arbres, la robe longue bleu ciel', 2),
      ('00000000-0000-4000-8003-000000002206'::uuid, 'maison-selma/2027/robe-bustier-1-1600.webp', 'Une femme en robe pied-de-poule sur un pull sombre, accoudée devant la mer', 1),
      ('00000000-0000-4000-8003-000000002207'::uuid, 'maison-selma/2027/robe-corail-1-1600.webp', 'Une femme de dos en robe corail nouée dans le cou', 1),
      ('00000000-0000-4000-8003-000000002208'::uuid, 'maison-selma/2027/costume-1-1600.webp', 'Un homme souriant en costume trois pièces bleu nuit et nœud papillon', 1),
      ('00000000-0000-4000-8003-000000002209'::uuid, 'maison-selma/2027/veste-jean-1-1200.webp', 'Un homme qui rit, veste en jean délavée et chapeau noir', 1)
    ) as v(id, chemin, alt, position)
   where not exists (select 1 from public.produit_images i where i.boutique_id = b and i.produit_id = v.id and i.chemin = v.chemin);

  -- L'ordre de la vitrine : les robes fortes d'abord ; les anciennes s'y glissent.
  update public.produits p set position = v.position, mis_en_avant = v.une
    from (values ('robe-longue-satin', 3, true), ('robe-bretelles-terracotta', 8, true), ('chemise-lin-ample', 10, true), ('combishort-fleurs', 11, true), ('robe-longue-boheme', 12, false)) as v(slug, position, une)
   where p.boutique_id = b and p.slug = v.slug;
  update public.produits set position = position + 40
   where boutique_id = b and position < 40 and id::text < '00000000-0000-4000-8003-000000002201'
     and slug not in ('robe-longue-satin', 'robe-bretelles-terracotta', 'chemise-lin-ample', 'combishort-fleurs', 'robe-longue-boheme');
  update public.produits set publie = false where boutique_id = b and slug in ('chemise-popeline', 'mocassins-cuir', 'gilet-grosse-maille', 'blazer-laine-froide');

  update public.categories c set image_chemin = v.chemin
    from (values ('robes', 'maison-selma/2027/robe-plissee-1-1600.webp'), ('homme', 'maison-selma/2027/veste-jean-1-1200.webp')) as v(slug, chemin)
   where c.boutique_id = b and c.slug = v.slug;

  update public.themes set
    couleurs = '{"fond": "#FFFFFF", "surface": "#FFFFFF", "surface_2": "#F3F4F5", "filet": "#E3E5E7", "filet_fort": "#C1C5CA", "contour_champ": "#787C82",
                 "encre": "#141414", "encre_doux": "#5D5F63", "accent": "#1D3F66", "accent_clair": "#DCE7EF"}',
    polices = '{"titres": "instrument-sans", "texte": "instrument-sans"}',
    style = '{"coins": "droits", "boutons": "pleins", "cartes": "nues", "photos": "4-5", "titres": "ample", "densite": "normale", "animations": "oui"}',
    sections = $j$[
      {"type": "hero", "lien": "/categorie/robes",
       "textes": {"titre_fr": "L'été se porte en couleurs.",
                  "chapo_fr": "Du lin, du coton, de la dentelle : des robes choisies à Tunis pour les jours trop beaux pour rentrer tôt.",
                  "cta_fr": "Voir les robes",
                  "image_alt_fr": "Une femme aux cheveux rouges, en robe indigo à motifs blancs, rit devant un mur bleu"},
       "image": {"chemin": "maison-selma/2027/ouverture-2048.webp", "chemin_portrait": "maison-selma/2027/ouverture-portrait-1400.webp"}},
      {"type": "selection", "rayon": "robes", "nombre": 8, "lien": "/categorie/robes", "textes": {"titre_fr": "Les robes de la saison"}},
      {"type": "lookbook",
       "textes": {"titre_fr": "Le même jaune, deux âges",
                  "image_alt_fr": "Deux sœurs en robe jaune sur un banc blanc, devant un mur de brique claire"},
       "image": {"chemin": "maison-selma/2027/deux-jaunes-2400.webp"},
       "points": [{"x": 51, "y": 74, "produit": "robe-dentelle-jaune"}]},
      {"type": "editorial", "lien": "/a-propos",
       "textes": {"titre_fr": "Moins de pièces, mieux choisies.",
                  "texte_fr": "Selma essaie tout avant de le vendre : la matière au toucher, la coupe en marchant, la couleur après trois lavages. Ce qui ne passe pas l'été ne passe pas la porte.",
                  "cta_fr": "La maison",
                  "image_alt_fr": "Une femme en robe rouge marche devant un grand mur de pierre, un palmier et un ciel très bleu"},
       "image": {"chemin": "maison-selma/accueil/palmiers-1200.webp"}},
      {"type": "piece", "produit": "robe-bretelles-terracotta"},
      {"type": "rayons", "textes": {"titre_fr": "Toute la maison"}},
      {"type": "avis", "nombre": 3},
      {"type": "selection", "rayon": "homme", "nombre": 4, "textes": {"titre_fr": "Et pour lui"}},
      {"type": "questions", "nombre": 4},
      {"type": "engagements"}
    ]$j$
  where boutique_id = b;
end
$$;
