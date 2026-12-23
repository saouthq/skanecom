-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : ESCALE BAGAGES, le départ
-- =====================================================================
-- La boutique de valises (supabase/seed-valises*.sql) montrait ses modèles et
-- rien du voyage. Elle s'ouvre maintenant par le hublot, propose trois départs
-- (chacun mène aux bagages qui lui vont), et raconte les dunes avant de parler
-- de roulettes. Les couleurs viennent du ciel de l'ouverture : bleu de nuit
-- presque noir, blanc, un bleu d'altitude très clair. Les titres en Bodoni Moda, comme une affiche de compagnie.
--
-- Le catalogue ne change pas ; cinq photos nouvelles (CC0, CREDITS.md).
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh). Rejouable ; sans effet si la boutique n'existe pas.
-- =====================================================================

update public.themes set
  couleurs = '{"fond": "#FFFFFF", "surface": "#FFFFFF", "surface_2": "#F2F4F7", "filet": "#E1E5EA", "filet_fort": "#BCC4CE", "contour_champ": "#737D8A",
               "encre": "#10161F", "encre_doux": "#58606C", "accent": "#1F4E79", "accent_clair": "#DCE6F0"}',
  polices = '{"titres": "bodoni-moda", "texte": "dm-sans"}',
  style = '{"fonds": "fondus", "galerie": "vedette", "coins": "droits", "boutons": "pleins", "titres": "ample"}',
  sections = $j$[
    {"type": "hero", "lien": "/categorie/valises-rigides",
     "textes": {"titre_fr": "Demain, vous serez au-dessus des nuages.",
                "chapo_fr": "Reste à choisir la valise. De la cabine à la très grande soute, livrées partout en Tunisie et payées à la livraison.",
                "cta_fr": "Voir les valises",
                "image_alt_fr": "L'aile d'un avion au-dessus d'une mer de nuages, au lever du soleil"},
     "image": {"chemin": "escale-bagages/2027/ouverture-2600.webp", "chemin_portrait": "escale-bagages/2027/ouverture-portrait-1400.webp"}},
    {"type": "entrees", "textes": {"titre_fr": "Vous partez où ?"},
     "diapos": [
       {"image": {"chemin": "escale-bagages/2027/week-end-1400.webp"}, "lien": "/categorie/sacs-de-voyage", "textes": {"titre_fr": "Trois jours en ville", "cta_fr": "Un sac, et rien en soute"}},
       {"image": {"chemin": "escale-bagages/2027/mer-1400.webp"}, "lien": "/categorie/valises-rigides", "textes": {"titre_fr": "Quinze jours à la mer", "cta_fr": "Une valise rigide"}},
       {"image": {"chemin": "escale-bagages/2027/sud-1400.webp"}, "lien": "/categorie/sacs-a-dos", "textes": {"titre_fr": "Une semaine dans le Sud", "cta_fr": "Un sac à dos"}}
     ]},
    {"type": "selection", "nombre": 8, "textes": {"titre_fr": "Celles qu'on emporte le plus"}},
    {"type": "editorial", "lien": "/conseils",
     "textes": {"titre_fr": "Une bonne valise se fait oublier.",
                "texte_fr": "Elle roule droit d'une main, elle passe en cabine sans discussion, elle encaisse la soute. Le reste du temps, vous regardez dehors. Nos conseils vous aident à choisir la taille avant la couleur.",
                "cta_fr": "Lire nos conseils",
                "image_alt_fr": "Une silhouette seule marche dans des dunes roses, ses traces derrière elle"},
     "image": {"chemin": "escale-bagages/2027/dunes-2000.webp"}},
    {"type": "rayons", "textes": {"titre_fr": "Tous les bagages"}},
    {"type": "selection", "rayon": "valises-souples", "nombre": 3, "textes": {"titre_fr": "Les valises souples"}},
    {"type": "engagements"}
  ]$j$
where boutique_id = (select id from plateforme.boutiques where slug = 'escale-bagages');
