-- =====================================================================
-- SkanEcom · jeu de démonstration : ATELIER OCRE, la maison ouverte
-- =====================================================================
-- Atelier Ocre (supabase/seed-studio.sql, seed-studio-2026.sql) prend
-- l'allure du Studio refait en décembre 2026 : la photo d'un bord à l'autre,
-- le blanc autour, un seul aplat de couleur. Les couleurs sont celles du
-- pigment : le texte en terre d'ombre, l'aplat en ocre jaune, le reste blanc.
-- Les titres et le texte sont en Archivo, élargi pour les titres.
--
-- Toutes les photos sont neuves (CC0, supabase/fichiers-demo/CREDITS.md),
-- choisies pour que celles d'un projet aillent ensemble ; la brasserie et les
-- bureaux gardent les leurs, qui montrent un même lieu.
--
-- Contrastes : texte sur blanc 14,3:1, texte doux 5,9:1, texte sur l'ocre
-- jaune 6,8:1, contour des champs 4,1:1.
--
-- Un fichier à part : l'aperçu en ligne joue chaque jeu une fois, par son
-- nom. Rejouable sans dommage ; sans effet si la boutique n'existe pas.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000006';
begin
  if not exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  update public.themes set
    couleurs = '{"fond": "#FFFFFF", "surface": "#FFFFFF", "surface_2": "#EDEBE6", "filet": "#E4E1DB", "filet_fort": "#CFCAC1", "contour_champ": "#857C71",
                 "encre": "#33261B", "encre_doux": "#6E6158", "accent": "#8A5A0B", "accent_clair": "#DDA63A"}',
    polices = '{"titres": "archivo", "texte": "archivo"}',
    style = '{"coins": "droits", "boutons": "pleins", "cartes": "nues", "photos": "4-5", "titres": "ample", "densite": "normale", "animations": "oui"}',
    sections = $j$[
      {"type": "hero", "lien": "/catalogue",
       "textes": {"titre_fr": "Des lieux où l'on reste un peu plus longtemps.",
                  "chapo_fr": "Atelier Ocre dessine des intérieurs à Tunis et sur la côte : appartements, villas, cafés, maisons d'hôtes, bureaux.",
                  "cta_fr": "Voir les réalisations",
                  "image_alt_fr": "Une longue table et un banc en bois devant un lambris vert, des carreaux de ciment au sol, de grandes plantes près de la fenêtre"},
       "image": {"chemin": "atelier-ocre/2027/ouverture-2600.webp", "chemin_portrait": "atelier-ocre/2027/ouverture-portrait-1400.webp"}},
      {"type": "texte",
       "textes": {"texte_fr": "Avant de dessiner, nous venons passer une journée chez vous. Nous regardons où tombe la lumière, où l'on pose ses clés, où tout le monde finit par s'asseoir. Le plan vient après."}},
      {"type": "selection", "nombre": 6, "textes": {"titre_fr": "Réalisations"}},
      {"type": "rayons", "textes": {"titre_fr": "Ce que nous dessinons"}},
      {"type": "services", "lien": "/contact",
       "textes": {"titre_fr": "Un seul interlocuteur, du premier relevé aux clés",
                  "chapo_fr": "Vous savez toujours où en est votre projet, et ce qu'il coûte.",
                  "s1_titre_fr": "Architecture d'intérieur", "s1_texte_fr": "Plans, volumes, lumière, matières : un projet complet, dessiné pour votre lieu et votre budget.",
                  "s2_titre_fr": "Rénovation complète", "s2_texte_fr": "Nous coordonnons les corps de métier et passons sur le chantier chaque semaine, jusqu'aux finitions.",
                  "s3_titre_fr": "Mobilier sur mesure", "s3_texte_fr": "Cuisines, bibliothèques, dressings : dessinés au millimètre, fabriqués par des ateliers d'ici.",
                  "s4_titre_fr": "Conseil et décoration", "s4_texte_fr": "Une visite, puis des couleurs, des luminaires et des meubles choisis avec vous, sans tout refaire.",
                  "cta_fr": "Nous écrire",
                  "image_alt_fr": "Un plan tracé à l'encre, une règle et un stylo posés dessus"},
       "image": {"chemin": "atelier-ocre/2027/plan-1600.webp"}},
      {"type": "etapes",
       "textes": {"titre_fr": "Comment se passe un projet",
                  "e1_titre_fr": "La rencontre", "e1_texte_fr": "Une première visite, sans engagement : vos envies, vos contraintes, votre budget.",
                  "e2_titre_fr": "L'esquisse", "e2_texte_fr": "Des plans, des échantillons de matières et deux ou trois partis pris, à regarder ensemble.",
                  "e3_titre_fr": "Le projet", "e3_texte_fr": "Plans détaillés, choix définitifs, devis des artisans : tout est chiffré avant de commencer.",
                  "e4_titre_fr": "Le chantier", "e4_texte_fr": "Nous suivons les travaux chaque semaine, jusqu'à la remise des clés."}},
      {"type": "editorial", "lien": "/le-studio",
       "textes": {"titre_fr": "Dessiné à La Marsa, fabriqué à une heure de route",
                  "texte_fr": "Menuisiers, ferronniers, céramistes : nous travaillons avec des artisans que nous connaissons depuis des années. Chaque pièce sur mesure est suivie de l'établi jusqu'à chez vous.",
                  "cta_fr": "Le studio",
                  "image_alt_fr": "Un menuisier au travail à son établi, des copeaux de bois devant lui"},
       "image": {"chemin": "atelier-ocre/2027/etabli-2400.webp"}},
      {"type": "contact",
       "textes": {"titre_fr": "Parlons de votre lieu.",
                  "chapo_fr": "Dites-nous où il est, ce qui vous y gêne et ce que vous y aimez. Nous vous rappelons pour fixer une première visite."}}
    ]$j$
  where boutique_id = b;

  update public.categories c set image_chemin = v.chemin
    from (values ('residentiel', 'atelier-ocre/2027/residentiel-1400.webp'), ('cafes-restaurants', 'atelier-ocre/2027/cafes-1400.webp'),
                 ('bureaux-commerces', 'atelier-ocre/2027/bureaux-1400.webp'), ('hotellerie', 'atelier-ocre/2027/hotellerie-1400.webp')) as v(slug, chemin)
   where c.boutique_id = b and c.slug = v.slug;

  -- L'ordre du mur : la villa ouvre, d'un bord à l'autre de l'écran.
  update public.produits p set position = v.position, mis_en_avant = v.position <= 6, description_fr = coalesce(v.texte, p.description_fr)
    from (values
      ('villa-gammarth', 1, $t$Une maison neuve, de grands volumes, une famille de cinq : il fallait que chacun y trouve sa place sans que la maison perde son calme. Le séjour sort de plain-pied sur la terrasse, et la terrasse descend jusqu'au bassin.

Nous avons dessiné l'intérieur, l'éclairage et le mobilier fixe, et suivi le chantier jusqu'aux dernières finitions.$t$),
      ('appartement-la-marsa', 2, $t$Un appartement des années 1980, cloisonné et sombre, rendu à la lumière de la mer. Nous avons ouvert la cuisine sur le séjour, déplacé la salle de bains pour libérer la façade, et choisi des matières qui supportent le sel : chaux, chêne huilé, lin lavé.

Les rangements disparaissent dans les murs, dessinés sur mesure et fabriqués par un menuisier de Ben Arous : le séjour garde toute sa largeur, et la vue toute la place.$t$),
      ('brasserie-berges-du-lac', 3, null),
      ('maison-hotes-sidi-bou-said', 4, $t$Une maison ancienne et son patio, transformés en huit chambres d'hôtes. À l'accueil, trois arcs dorés à la feuille répondent à ceux de la cour ; dans les chambres, la brique et la chaux sont restées visibles.

Chaque chambre a sa couleur et son mobilier, dessiné avec des artisans de la médina.$t$),
      ('duplex-carthage', 5, $t$Deux niveaux qui ne se parlaient pas : un escalier sombre, une cuisine fermée, des pièces trop petites. L'escalier est devenu le cœur de la maison, en chêne et plâtre blanc, et la lumière descend enfin jusqu'au séjour.

Un projet mené pendant que la famille habitait les lieux, par étapes, sans jamais couper l'eau plus d'une journée.$t$),
      ('bureaux-montplaisir', 6, null),
      ('cafe-mutuelleville', 7, $t$Un ancien local commercial devenu le café du quartier : un lambris vert, des carreaux de ciment, un long banc où l'on finit par rester. Le comptoir est placé pour que le service voie toute la salle ; les tables se déplacent pour les soirées.

Nous avons conçu la salle, le comptoir et l'éclairage, et coordonné les travaux pour une ouverture en trois mois.$t$),
      ('cuisine-ennasr', 8, $t$Une cuisine blanche, pensée pour une famille qui cuisine beaucoup : un îlot où l'on s'accoude, des rangements jusqu'au plafond, et des tiroirs dont chaque case a été mesurée avec ce qu'elle contient.

Dessinée au millimètre, fabriquée et posée en six semaines par un atelier de la région.$t$)
    ) as v(slug, position, texte)
   where p.boutique_id = b and p.slug = v.slug;

  delete from public.produit_images i using public.produits p
   where i.boutique_id = b and p.boutique_id = b and p.id = i.produit_id
     and p.slug in ('villa-gammarth', 'appartement-la-marsa', 'maison-hotes-sidi-bou-said', 'duplex-carthage', 'bureaux-montplaisir', 'cafe-mutuelleville', 'cuisine-ennasr');
  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position)
  select b, p.id, v.chemin, v.alt, v.position
    from (values
      ('villa-gammarth', 'atelier-ocre/2027/villa-gammarth-1-2400.webp', 'Une villa blanche au toit de bois, sa terrasse et un bassin ouvert sur les collines', 1),
      ('villa-gammarth', 'atelier-ocre/2027/villa-gammarth-2-2000.webp', 'Un séjour inondé de lumière, une grande table et des plantes', 2),
      ('villa-gammarth', 'atelier-ocre/2027/villa-gammarth-3-2000.webp', 'Une baignoire ovale posée sur de grandes dalles de marbre', 3),
      ('villa-gammarth', 'atelier-ocre/2027/villa-gammarth-4-2000.webp', 'Un coin repas clair, un miroir rayonnant au mur', 4),
      ('appartement-la-marsa', 'atelier-ocre/2027/appartement-la-marsa-1-2000.webp', 'Une chambre blanche au matin, une lampe de cuivre et un vase près du lit', 1),
      ('appartement-la-marsa', 'atelier-ocre/2027/appartement-la-marsa-2-2000.webp', 'Une table ronde et deux chaises dans un angle ensoleillé', 2),
      ('appartement-la-marsa', 'atelier-ocre/2027/appartement-la-marsa-3-1600.webp', 'Un tabouret en rondin et un livre sous une applique', 3),
      ('appartement-la-marsa', 'atelier-ocre/2027/appartement-la-marsa-4-2000.webp', 'Un hamac tissé tendu devant la fenêtre', 4),
      ('maison-hotes-sidi-bou-said', 'atelier-ocre/2027/maison-hotes-1-2000.webp', 'Un comptoir d''accueil sous trois arcs dorés ajourés', 1),
      ('maison-hotes-sidi-bou-said', 'atelier-ocre/2027/maison-hotes-2-1400.webp', 'Une banquette de bambou et des coussins blancs contre un mur de brique', 2),
      ('maison-hotes-sidi-bou-said', 'atelier-ocre/2027/maison-hotes-3-2000.webp', 'Une façade ancienne, l''ombre d''un arbre sur l''enduit', 3),
      ('duplex-carthage', 'atelier-ocre/2027/duplex-carthage-1-2000.webp', 'Un escalier en chêne entre deux garde-corps blancs courbes, vu d''en haut', 1),
      ('duplex-carthage', 'atelier-ocre/2027/duplex-carthage-2-2000.webp', 'Un séjour haut de plafond, un canapé bas et un tapis rouge', 2),
      ('duplex-carthage', 'atelier-ocre/produits/duplex-carthage-2-1600.webp', 'Îlot de cuisine en bois et tabourets en fil de métal', 3),
      ('duplex-carthage', 'atelier-ocre/2027/duplex-carthage-3-1400.webp', 'Des plantes, une étagère et un fauteuil dans un rayon de soleil', 4),
      ('bureaux-montplaisir', 'atelier-ocre/2027/bureaux-montplaisir-1-2000.webp', 'Une table ronde et une tapisserie dans une pièce blanche, parquet en chevrons', 1),
      ('bureaux-montplaisir', 'atelier-ocre/produits/bureaux-montplaisir-1-1600.webp', 'Plateau de bureaux clair, un salon et une longue table de réunion', 2),
      ('bureaux-montplaisir', 'atelier-ocre/produits/bureaux-montplaisir-2-1600.webp', 'Salle de réunion blanche, chaises sombres et parquet en chevrons', 3),
      ('bureaux-montplaisir', 'atelier-ocre/produits/villa-gammarth-1-1600.webp', 'Longue table blanche dans une pièce claire', 4),
      ('cafe-mutuelleville', 'atelier-ocre/2027/cafe-mutuelleville-1-2000.webp', 'Une tasse et un bouquet sur un comptoir de bois', 1),
      ('cafe-mutuelleville', 'atelier-ocre/2027/cafe-mutuelleville-2-2000.webp', 'Une longue table et un banc en bois devant un lambris vert', 2),
      ('cuisine-ennasr', 'atelier-ocre/2027/cuisine-ennasr-1-2000.webp', 'Une cuisine blanche, deux suspensions noires au-dessus de l''îlot', 1),
      ('cuisine-ennasr', 'atelier-ocre/2027/cuisine-ennasr-2-2000.webp', 'Un tiroir en bambou, chaque couvert dans sa case', 2),
      ('cuisine-ennasr', 'atelier-ocre/produits/cuisine-ennasr-3-1600.webp', 'Un vaisselier vitré près d''une baie, deux fauteuils sombres', 3)
    ) as v(slug, chemin, alt, position)
    join public.produits p on p.boutique_id = b and p.slug = v.slug;
end
$$;
