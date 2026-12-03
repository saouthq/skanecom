-- =====================================================================
-- SkanEcom · jeu de démonstration : COMPTOIR TRIPHASÉ (matériel électrique)
-- =====================================================================
-- Écrit par outils/demo-triphase/generer.mjs : ne pas le retoucher à la main.
--
-- La démonstration de la structure « Technique » (les grands catalogues :
-- filtres permanents, références, stock chiffré, prix TTC, ajout direct),
-- la seule qui n'avait pas la sienne dans la galerie des modèles de la
-- console (demandée par Skander le 03/12/2026). Un comptoir de matériel
-- électrique : 25 références, 56 déclinaisons, six rayons.
--
-- Les références sont RÉELLES (Expert by Facom, GGK, Knipex, Legrand, Miguélez, Nexans, Phase Neutre, Philips, Schneider Electric, Sefram, Wago),
-- avec les photos des marques, les références et les codes-barres des
-- fabricants. L'enseigne est fictive ; les textes sont les nôtres ; les prix
-- sont des prix d'exemple (le prix public en euros, converti) ; les stocks
-- sont inventés. Aucun avis client inventé.
-- Les photos restent celles des marques : supabase/fichiers-demo/CREDITS.md.
--
-- Sur l'aperçu seulement (.github/workflows/apercu.yml) : le jeu local des
-- parcours automatiques n'en a pas besoin. Démonstration hors de la liste
-- d'origine, son adresse workers.dev se crée toute seule au déploiement.
-- Un fichier à part : l'aperçu en ligne joue chaque jeu une fois. Rejouable
-- sans dommage.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000010';
begin
  if exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into plateforme.boutiques (id, slug, nom, statut, langues_actives, demonstration) values
    (b, 'comptoir-triphase', 'Comptoir Triphasé', 'active', '{fr}', true);
  insert into plateforme.domaines (hote, boutique_id, type, principal) values
    ('triphase.localhost', b, 'sous_domaine', true);

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'commande.prefixe_numero',           '"CTR"'),
    (b, 'livraison.frais_fixes_millimes',    '8000'),
    (b, 'livraison.seuil_gratuite_millimes', '300000'),
    (b, 'catalogue.favoris',                 'true'),
    (b, 'catalogue.prevenir_retour',         'true'),
    (b, 'catalogue.afficher_prix_barres',    'true'),
    (b, 'catalogue.ajout_carte',             'true'),
    (b, 'vitrine.partage',                   'true'),
    (b, 'vitrine.whatsapp_flottant',         'true'),
    (b, 'contact.telephone',                 '"21670000010"'),
    (b, 'contact.whatsapp',                  '"21670000010"'),
    (b, 'contact.horaires',                  '"Du lundi au samedi, de 7 h 30 à 17 h 30"'),
    (b, 'legal.email',                       '"comptoir@triphase.exemple.tn"'),
    (b, 'vitrine.annonce',                   '"Le stock affiché est celui du comptoir · livraison offerte dès 300 dinars"');

  insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position) values
    ('00000000-0000-4000-8001-000000001001', b, 'Sousse et Sahel',     6000, 1, 1, 1),
    ('00000000-0000-4000-8001-000000001002', b, 'Reste de la Tunisie', 8000, 2, 3, 2);
  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
  select b, g.code,
         case when g.code in ('sousse', 'monastir', 'mahdia') then '00000000-0000-4000-8001-000000001001'::uuid
              else '00000000-0000-4000-8001-000000001002'::uuid end
  from public.gouvernorats g;

  -- Les rayons (leur photo : celle d'un de leurs produits, migration …_photos_des_rayons).
  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, position) values
    ('00000000-0000-4000-8002-000000001001', b, null, 'tableau-electrique', 'Tableau électrique', 'Disjoncteurs, différentiels, parafoudres et coffrets.', 1),
    ('00000000-0000-4000-8002-000000001002', b, null, 'appareillage', 'Appareillage', 'Prises, interrupteurs et commandes, en trois finitions.', 2),
    ('00000000-0000-4000-8002-000000001003', b, null, 'cables-et-fils', 'Câbles et fils', 'Fils rigides, câbles et gaines, à la couronne.', 3),
    ('00000000-0000-4000-8002-000000001004', b, null, 'eclairage-led', 'Éclairage LED', 'Ampoules, spots, réglettes et projecteurs.', 4),
    ('00000000-0000-4000-8002-000000001005', b, null, 'mesure-et-outillage', 'Mesure et outillage', 'Multimètres, vérificateurs de tension et outils isolés 1 000 V.', 5),
    ('00000000-0000-4000-8002-000000001006', b, null, 'raccordement-et-pose', 'Raccordement et pose', 'Bornes, boîtes d''encastrement et goulottes.', 6);

  -- Les caractéristiques : celles qu'un électricien cherche, en filtres permanents du catalogue.
  insert into public.attributs (id, boutique_id, cle, label_fr, unite, type, filtrable, en_carte, position) values
    ('00000000-0000-4000-8006-000000001001', b, 'calibre',   'Calibre',                'A',   'nombre', true,  true,  0),
    ('00000000-0000-4000-8006-000000001002', b, 'puissance', 'Puissance',              'W',   'nombre', true,  true,  1),
    ('00000000-0000-4000-8006-000000001003', b, 'tension',   'Tension assignée',       'V',   'nombre', false, false, 2),
    ('00000000-0000-4000-8006-000000001004', b, 'ip',        'Indice de protection',   null,  'texte',  true,  true,  3),
    ('00000000-0000-4000-8006-000000001005', b, 'teinte',    'Température de couleur', 'K',   'nombre', true,  false, 4),
    ('00000000-0000-4000-8006-000000001006', b, 'norme',     'Norme',                  null,  'texte',  false, false, 5),
    ('00000000-0000-4000-8006-000000001007', b, 'garantie',  'Garantie',               'ans', 'nombre', true,  false, 6);
  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
  select b, c.id, a.id
    from public.categories c cross join public.attributs a
   where c.boutique_id = b and a.boutique_id = b
     and (a.cle in ('tension', 'norme', 'garantie')
          or (a.cle = 'calibre'   and c.slug in ('tableau-electrique', 'appareillage', 'raccordement-et-pose'))
          or (a.cle = 'puissance' and c.slug = 'eclairage-led')
          or (a.cle = 'ip'        and c.slug in ('eclairage-led', 'tableau-electrique'))
          or (a.cle = 'teinte'    and c.slug = 'eclairage-led'));

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position) values
    ('00000000-0000-4000-8003-000000001001', b, '00000000-0000-4000-8002-000000001001', 'disjoncteur-dnx3-ph-n-courbe-c', 'Disjoncteur DNX³ Ph+N courbe C 4,5 kA',
     'Un module, bornes à vis, pouvoir de coupure 4 500 A. La protection des circuits d''éclairage, de prises et de gros appareils du logement.', 'Legrand', null, true, true, 1),
    ('00000000-0000-4000-8003-000000001002', b, '00000000-0000-4000-8002-000000001001', 'interrupteur-differentiel-dx3-30-ma-type-ac', 'Interrupteur différentiel DX³ 30 mA type AC',
     'Deux modules, sensibilité 30 mA, bouton de test en façade. La protection des personnes, en tête de chaque rangée du tableau.', 'Legrand', null, true, true, 2),
    ('00000000-0000-4000-8003-000000001003', b, '00000000-0000-4000-8002-000000001001', 'parafoudre-monophase-autoprotege-type-2', 'Parafoudre monophasé autoprotégé type 2, 12 kA',
     'Protège l''installation des surtensions de foudre, sans disjoncteur de déconnexion à ajouter. Voyant de fin de vie.', 'Legrand', null, true, false, 3),
    ('00000000-0000-4000-8003-000000001004', b, '00000000-0000-4000-8002-000000001001', 'contacteur-jour-nuit-cx3-25-a', 'Contacteur jour-nuit CX³ 25 A',
     'Un module, sélecteur à trois positions : marche forcée, automatique, arrêt. Lance le chauffe-eau aux heures creuses.', 'Legrand', null, true, false, 4),
    ('00000000-0000-4000-8003-000000001005', b, '00000000-0000-4000-8002-000000001001', 'tableau-electrique-nu-resi9-13-modules', 'Tableau électrique nu Resi9, 13 modules par rangée',
     'Coffret en saillie livré nu : rails, borniers de terre et de neutre en place. Il se choisit d''après le nombre de rangées.', 'Schneider Electric', null, true, true, 5),
    ('00000000-0000-4000-8003-000000001006', b, '00000000-0000-4000-8002-000000001002', 'prise-de-courant-2p-t-dooxie', 'Prise de courant 2P+T dooxie 16 A',
     'Mécanisme à griffes avec son enjoliveur, bornes automatiques. Trois finitions ; la plaque de finition se choisit à part.', 'Legrand', null, true, true, 6),
    ('00000000-0000-4000-8003-000000001007', b, '00000000-0000-4000-8002-000000001002', 'interrupteur-va-et-vient-dooxie', 'Interrupteur va-et-vient dooxie 10 A',
     'Mécanisme à griffes avec sa large touche. Se monte en simple allumage ou en va-et-vient ; la plaque de finition se choisit à part.', 'Legrand', null, true, false, 7),
    ('00000000-0000-4000-8003-000000001008', b, '00000000-0000-4000-8002-000000001002', 'prise-2p-t-avec-chargeur-usb-c-dooxie', 'Prise 2P+T avec chargeur USB type C dooxie',
     'Une prise de courant et un port de charge USB type C dans une seule boîte d''encastrement. La plaque de finition se choisit à part.', 'Legrand', null, true, true, 8),
    ('00000000-0000-4000-8003-000000001009', b, '00000000-0000-4000-8002-000000001002', 'bouton-poussoir-dooxie', 'Bouton-poussoir dooxie 6 A',
     'Pour commander un télérupteur, une minuterie ou une sonnette. La plaque de finition se choisit à part.', 'Legrand', null, true, false, 9),
    ('00000000-0000-4000-8003-000000001010', b, '00000000-0000-4000-8002-000000001003', 'fil-rigide-h07v-u-couronne-de-100-m', 'Fil rigide H07V-U, couronne de 100 m',
     'Âme en cuivre massif, isolant PVC. 1,5 mm² pour l''éclairage, 2,5 mm² pour les prises, dans les trois couleurs de la norme.', 'Nexans', null, true, true, 10),
    ('00000000-0000-4000-8003-000000001011', b, '00000000-0000-4000-8002-000000001003', 'cable-rigide-u-1000-r2v-3g-couronne-de-50-m', 'Câble rigide U-1000 R2V 3G, couronne de 50 m',
     'Trois conducteurs en cuivre sous gaine noire, pour l''intérieur comme pour l''extérieur, en apparent ou enterré sous fourreau.', 'Nexans', null, true, false, 11),
    ('00000000-0000-4000-8003-000000001012', b, '00000000-0000-4000-8002-000000001003', 'gaine-icta-turbogliss-couronne-de-100-m', 'Gaine ICTA Turbogliss, couronne de 100 m',
     'Gaine annelée souple, non propagatrice de la flamme, à l''intérieur lubrifié : les fils glissent. À noyer dans la dalle ou à passer en cloison.', 'Legrand', null, true, false, 12),
    ('00000000-0000-4000-8003-000000001013', b, '00000000-0000-4000-8002-000000001003', 'cable-souple-h05vv-f-2x1-5-couronne-de-50-m', 'Câble souple H05VV-F 2×1,5 mm², couronne de 50 m',
     'Âmes souples multibrins : pour les rallonges, les luminaires et les appareils mobiles.', 'Miguélez', null, true, false, 13),
    ('00000000-0000-4000-8003-000000001014', b, '00000000-0000-4000-8002-000000001004', 'ampoule-led-e27-corepro-4000-k', 'Ampoule LED E27 CorePro, blanc neutre 4 000 K',
     'Allumage instantané, 15 000 heures. Pour remplacer une 100 W à la maison, ou l''équivalent 200 W pour un atelier.', 'Philips', null, true, true, 14),
    ('00000000-0000-4000-8003-000000001015', b, '00000000-0000-4000-8002-000000001004', 'spot-led-encastrable-6-w-100-mm', 'Spot LED encastrable 6 W, 100 mm, teinte réglable',
     'Compatible isolant, variable, trois teintes de blanc au choix sur le spot. En version fixe ou orientable.', 'Phase Neutre', null, true, true, 15),
    ('00000000-0000-4000-8003-000000001016', b, '00000000-0000-4000-8002-000000001004', 'reglette-led-etanche-4000-k', 'Réglette LED étanche, blanc neutre 4 000 K',
     'LED intégrée, corps étanche : pour le garage, l''atelier, la buanderie. Trois longueurs.', 'Phase Neutre', null, true, false, 16),
    ('00000000-0000-4000-8003-000000001017', b, '00000000-0000-4000-8002-000000001004', 'projecteur-exterieur-led-ip65', 'Projecteur extérieur LED IP65, teinte réglable',
     'Boîtier noir étanche, trois teintes de blanc au choix sur le projecteur. Pour une façade, une cour, un portail.', 'Phase Neutre', null, true, false, 17),
    ('00000000-0000-4000-8003-000000001018', b, '00000000-0000-4000-8002-000000001005', 'multimetre-numerique-de-poche-7212', 'Multimètre numérique de poche 7212, 6 000 points',
     'Tension, courant, résistance et continuité sonore dans un format de poche. Livré avec ses cordons.', 'Sefram', null, true, true, 18),
    ('00000000-0000-4000-8003-000000001019', b, '00000000-0000-4000-8002-000000001005', 'pince-amperemetrique-400-a-bk312c', 'Pince ampèremétrique 400 A AC, 600 V AC/DC',
     'Mesure le courant sans ouvrir le circuit. Fait aussi la tension, en alternatif comme en continu.', 'Sefram', null, true, false, 19),
    ('00000000-0000-4000-8003-000000001020', b, '00000000-0000-4000-8002-000000001005', 'verificateur-d-absence-de-tension-sefram-62', 'Vérificateur d''absence de tension Sefram 62',
     'À voyants LED et signal sonore : l''outil de la consignation, avant toute intervention sur un circuit.', 'Sefram', null, true, false, 20),
    ('00000000-0000-4000-8003-000000001021', b, '00000000-0000-4000-8002-000000001005', 'jeu-de-6-tournevis-isoles-1-000-v', 'Jeu de 6 tournevis isolés 1 000 V',
     'Plats et cruciformes, lame isolée jusqu''à la pointe : pour travailler au voisinage de pièces sous tension.', 'Expert by Facom', null, true, true, 21),
    ('00000000-0000-4000-8003-000000001022', b, '00000000-0000-4000-8002-000000001005', 'pince-a-denuder-automatique-evostrip', 'Pince à dénuder automatique Evostrip, 0,03 à 10 mm²',
     'Se règle toute seule sur la section du fil. Coupe-fil intégré, 200 mm.', 'Knipex', null, true, false, 22),
    ('00000000-0000-4000-8003-000000001023', b, '00000000-0000-4000-8002-000000001006', 'bornes-de-connexion-a-leviers-serie-222', 'Bornes de connexion à leviers série 222',
     'Pour fils souples et rigides, sans outil : on lève, on glisse, on rabat. En boîte de 2, 3 et 5 entrées mélangées.', 'Wago', null, true, true, 23),
    ('00000000-0000-4000-8003-000000001024', b, '00000000-0000-4000-8002-000000001006', 'boite-d-encastrement-multifix-air-67-mm', 'Boîte d''encastrement Multifix Air Ø 67 mm',
     'Pour cloison sèche, étanche à l''air, griffes de fixation. Deux profondeurs.', 'Schneider Electric', null, true, false, 24),
    ('00000000-0000-4000-8003-000000001025', b, '00000000-0000-4000-8002-000000001006', 'goulotte-electrique-65-x-100-mm-2-m', 'Goulotte électrique 65 × 100 mm, 2 m',
     'Blanche, couvercle clipsable : pour passer câbles et prises en apparent, au bureau comme à l''atelier.', 'GGK', null, true, false, 25);

  -- Ce qui distingue les déclinaisons d'une référence. La clé « couleur » : la fiche montre des pastilles
  -- (application/src/lib/coloris.ts).
  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  select b, o.produit_id::uuid, o.cle, o.label, o.position
    from (values
      ('00000000-0000-4000-8003-000000001001', 'calibre', 'Calibre', 1),
      ('00000000-0000-4000-8003-000000001002', 'calibre', 'Calibre', 1),
      ('00000000-0000-4000-8003-000000001005', 'taille', 'Taille', 1),
      ('00000000-0000-4000-8003-000000001006', 'couleur', 'Finition', 1),
      ('00000000-0000-4000-8003-000000001007', 'couleur', 'Finition', 1),
      ('00000000-0000-4000-8003-000000001008', 'couleur', 'Finition', 1),
      ('00000000-0000-4000-8003-000000001009', 'couleur', 'Finition', 1),
      ('00000000-0000-4000-8003-000000001010', 'section', 'Section', 1),
      ('00000000-0000-4000-8003-000000001010', 'couleur', 'Couleur', 2),
      ('00000000-0000-4000-8003-000000001011', 'section', 'Section', 1),
      ('00000000-0000-4000-8003-000000001012', 'diametre', 'Diamètre', 1),
      ('00000000-0000-4000-8003-000000001013', 'couleur', 'Couleur', 1),
      ('00000000-0000-4000-8003-000000001014', 'puissance', 'Puissance', 1),
      ('00000000-0000-4000-8003-000000001015', 'modele', 'Modèle', 1),
      ('00000000-0000-4000-8003-000000001016', 'longueur', 'Longueur', 1),
      ('00000000-0000-4000-8003-000000001017', 'puissance', 'Puissance', 1),
      ('00000000-0000-4000-8003-000000001023', 'boite', 'Boîte', 1),
      ('00000000-0000-4000-8003-000000001024', 'profondeur', 'Profondeur', 1)
    ) as o(produit_id, cle, label, position);

  -- La référence et le code-barres sont ceux du fabricant : le scanner du backoffice les reconnaît.
  insert into public.variantes (boutique_id, produit_id, sku, code_barres, options, prix_millimes, prix_barre_millimes, stock, poids_grammes, position)
  select b, v.produit_id::uuid, v.sku, v.code_barres, v.options::jsonb, v.prix, null::bigint, v.stock, v.poids, v.position
    from (values
      ('00000000-0000-4000-8003-000000001001', 'LEG406773', '3245064067737', '{"calibre":"10 A"}', 25800::bigint, 109, 104::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001001', 'LEG406774', '3245064067744', '{"calibre":"16 A"}', 25800::bigint, 111, 105::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001001', 'LEG406775', '3245064067751', '{"calibre":"20 A"}', 25800::bigint, 112, 107::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001001', 'LEG406777', '3245064067775', '{"calibre":"32 A"}', 39100::bigint, 115, 111::integer, 4::smallint),
      ('00000000-0000-4000-8003-000000001002', 'LEG411505', '3245064115056', '{"calibre":"40 A"}', 122100::bigint, 43, 209::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001002', 'LEG411506', '3245064115063', '{"calibre":"63 A"}', 125500::bigint, 44, 233::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001003', 'LEG003971', '3245060039714', '{}', 339800::bigint, 34, 159::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001004', 'LEG412501', '3245064125017', '{}', 151300::bigint, 22, 121::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001005', 'SCHR9H13401', '3606480927898', '{"taille":"1 rangée · 13 modules"}', 72300::bigint, 95, 1170::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001005', 'SCHR9H13402', '3606480927904', '{"taille":"2 rangées · 26 modules"}', 117300::bigint, 35, 1689::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001005', 'SCHR9H13403', '3606480927911', '{"taille":"3 rangées · 39 modules"}', 161500::bigint, 35, 1380::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001006', 'LEG600337', '3414971006133', '{"couleur":"Blanc"}', 12200::bigint, 44, 15::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001006', 'LEG600537', '3414972312073', '{"couleur":"Noir"}', 21600::bigint, 60, 46::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001006', 'LEG600437', '3414971006478', '{"couleur":"Aluminium"}', 18500::bigint, 288, 43::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001007', 'LEG600001', '3414971004252', '{"couleur":"Blanc"}', 11400::bigint, 288, 37::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001007', 'LEG600201', '3414972312011', '{"couleur":"Noir"}', 19700::bigint, 124, 37::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001007', 'LEG600101', '3414971004894', '{"couleur":"Aluminium"}', 18400::bigint, 172, 37::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001008', 'LEG600341', '3414971006164', '{"couleur":"Blanc"}', 115300::bigint, 18, 97::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001008', 'LEG600541', '3414972311229', '{"couleur":"Noir"}', 142800::bigint, 34, 100::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001008', 'LEG600441', '3414971006492', '{"couleur":"Aluminium"}', 146000::bigint, 4, 990::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001009', 'LEG600004', '3414971004313', '{"couleur":"Blanc"}', 17000::bigint, 300, 38::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001009', 'LEG600204', '3414972311953', '{"couleur":"Noir"}', 26900::bigint, 48, 33::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001009', 'LEG600104', '3414971004955', '{"couleur":"Aluminium"}', 27900::bigint, 64, 37::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273362', '3427500036419', '{"section":"1,5 mm²","couleur":"Rouge"}', 122100::bigint, 22, 1930::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273361', '3427500036402', '{"section":"1,5 mm²","couleur":"Bleu"}', 122100::bigint, 21, 1950::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273363', '3427500036426', '{"section":"1,5 mm²","couleur":"Vert-jaune"}', 122100::bigint, 14, 1940::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273368', '3427500036471', '{"section":"2,5 mm²","couleur":"Rouge"}', 200300::bigint, 25, 3000::integer, 4::smallint),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273367', '3427500036464', '{"section":"2,5 mm²","couleur":"Bleu"}', 200300::bigint, 24, 2950::integer, 5::smallint),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273373', '3427500036488', '{"section":"2,5 mm²","couleur":"Vert-jaune"}', 200300::bigint, 38, 3000::integer, 6::smallint),
      ('00000000-0000-4000-8003-000000001011', 'NEX10027484', '3427500438961', '{"section":"3G1,5 mm²"}', 186700::bigint, 37, 4770::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001011', 'NEX10027486', '3427500438992', '{"section":"3G2,5 mm²"}', 283900::bigint, 38, 6600::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001012', 'LEG05116', '3414971490031', '{"diametre":"16 mm"}', 220700::bigint, 39, 4900::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001012', 'LEG05120', '3414971490093', '{"diametre":"20 mm"}', 237700::bigint, 7, 4900::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001012', 'LEG05125', '3414971490215', '{"diametre":"25 mm"}', 404600::bigint, 9, 8600::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001013', 'MIG82010201-508705', '8435011844008', '{"couleur":"Blanc"}', 178500::bigint, 0, 4370::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001013', 'MIG82010201-508905', '8435011870663', '{"couleur":"Gris"}', 178500::bigint, 7, 3930::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001014', 'PHI377554', '8719514377554', '{"puissance":"10,5 W · 1 521 lm"}', 17700::bigint, 220, 100::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001014', 'PHI346697', '8719514346697', '{"puissance":"23 W · 3 452 lm"}', 39400::bigint, 73, 100::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001015', 'PHN000011', '8147809505465', '{"modele":"Fixe"}', 50700::bigint, 119, 244::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001015', 'PHN000012', '8164972662924', '{"modele":"Orientable"}', 54100::bigint, 120, 250::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001016', 'PHN003004', '6602991819384', '{"longueur":"60 cm · 15 W"}', 39600::bigint, 46, 520::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001016', 'PHN003005', '6626396179201', '{"longueur":"120 cm · 35 W"}', 48800::bigint, 48, 900::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001016', 'PHN003006', '6658000350003', '{"longueur":"150 cm · 50 W"}', 61000::bigint, 0, 1000::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001017', 'PHN004011', '6691795587544', '{"puissance":"10 W · 1 150 lm"}', 35200::bigint, 0, 418::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001017', 'PHN004012', '6697903871536', '{"puissance":"20 W · 2 300 lm"}', 56700::bigint, 34, 500::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001017', 'PHN004013', '6701837778097', '{"puissance":"30 W · 3 450 lm"}', 76300::bigint, 35, 635::integer, 3::smallint),
      ('00000000-0000-4000-8003-000000001018', 'SEFSEFRAM7212', '3701416003506', '{}', 268300::bigint, 38, 500::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001019', 'SEFBK312C', '3270390154790', '{}', 380500::bigint, 34, 470::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001020', 'SEFSEFRAM62', '3270390154868', '{}', 315900::bigint, 26, 330::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001021', 'EXPE160911', '3258951609118', '{}', 101700::bigint, 14, 480::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001022', 'KNI1240200', '4003773026662', '{}', 214500::bigint, 20, 181::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001023', 'WAG268294-L30-F', '3760162268294', '{"boite":"Panaché de 30"}', 43900::bigint, 36, 139::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001023', 'WAG264616-L50-F', '3760162264616', '{"boite":"Panaché de 50"}', 75500::bigint, 62, 333::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001024', 'SCHIMT35001', '3606485125299', '{"profondeur":"40 mm"}', 3200::bigint, 300, 22::integer, 1::smallint),
      ('00000000-0000-4000-8003-000000001024', 'SCHIMT35032', '3606480492211', '{"profondeur":"47 mm"}', 3300::bigint, 316, 27::integer, 2::smallint),
      ('00000000-0000-4000-8003-000000001025', 'GGKEAN8065', '4018475347281', '{}', 88100::bigint, 24, 2400::integer, 1::smallint)
    ) as v(produit_id, sku, code_barres, options, prix, stock, poids, position);

  -- Les photos des marques : une par déclinaison quand elle se voit (calibre, finition, couleur), attitrée à
  -- elle — la fiche change de photo avec le choix ; une seule pour la référence quand rien ne change à l'œil.
  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid,
         (select v.id from public.variantes v where v.boutique_id = b and v.sku = i.sku),
         'comptoir-triphase/produits/' || i.fichier || '-1200.webp', i.alt, i.position
    from (values
      ('00000000-0000-4000-8003-000000001001', 'LEG406773', 'leg406773', 'Disjoncteur DNX³ Ph+N courbe C 4,5 kA — 10 A', 1),
      ('00000000-0000-4000-8003-000000001001', 'LEG406774', 'leg406774', 'Disjoncteur DNX³ Ph+N courbe C 4,5 kA — 16 A', 2),
      ('00000000-0000-4000-8003-000000001001', 'LEG406775', 'leg406775', 'Disjoncteur DNX³ Ph+N courbe C 4,5 kA — 20 A', 3),
      ('00000000-0000-4000-8003-000000001001', 'LEG406777', 'leg406777', 'Disjoncteur DNX³ Ph+N courbe C 4,5 kA — 32 A', 4),
      ('00000000-0000-4000-8003-000000001002', 'LEG411505', 'leg411505', 'Interrupteur différentiel DX³ 30 mA type AC — 40 A', 1),
      ('00000000-0000-4000-8003-000000001002', 'LEG411506', 'leg411506', 'Interrupteur différentiel DX³ 30 mA type AC — 63 A', 2),
      ('00000000-0000-4000-8003-000000001003', null, 'leg003971', 'Parafoudre monophasé autoprotégé type 2, 12 kA', 1),
      ('00000000-0000-4000-8003-000000001004', null, 'leg412501', 'Contacteur jour-nuit CX³ 25 A', 1),
      ('00000000-0000-4000-8003-000000001005', 'SCHR9H13401', 'schr9h13401', 'Tableau électrique nu Resi9, 13 modules par rangée — 1 rangée · 13 modules', 1),
      ('00000000-0000-4000-8003-000000001005', 'SCHR9H13402', 'schr9h13402', 'Tableau électrique nu Resi9, 13 modules par rangée — 2 rangées · 26 modules', 2),
      ('00000000-0000-4000-8003-000000001005', 'SCHR9H13403', 'schr9h13403', 'Tableau électrique nu Resi9, 13 modules par rangée — 3 rangées · 39 modules', 3),
      ('00000000-0000-4000-8003-000000001006', 'LEG600337', 'leg600337', 'Prise de courant 2P+T dooxie 16 A — Blanc', 1),
      ('00000000-0000-4000-8003-000000001006', 'LEG600537', 'leg600537', 'Prise de courant 2P+T dooxie 16 A — Noir', 2),
      ('00000000-0000-4000-8003-000000001006', 'LEG600437', 'leg600437', 'Prise de courant 2P+T dooxie 16 A — Aluminium', 3),
      ('00000000-0000-4000-8003-000000001007', 'LEG600001', 'leg600001', 'Interrupteur va-et-vient dooxie 10 A — Blanc', 1),
      ('00000000-0000-4000-8003-000000001007', 'LEG600201', 'leg600201', 'Interrupteur va-et-vient dooxie 10 A — Noir', 2),
      ('00000000-0000-4000-8003-000000001007', 'LEG600101', 'leg600101', 'Interrupteur va-et-vient dooxie 10 A — Aluminium', 3),
      ('00000000-0000-4000-8003-000000001008', 'LEG600341', 'leg600341', 'Prise 2P+T avec chargeur USB type C dooxie — Blanc', 1),
      ('00000000-0000-4000-8003-000000001008', 'LEG600541', 'leg600541', 'Prise 2P+T avec chargeur USB type C dooxie — Noir', 2),
      ('00000000-0000-4000-8003-000000001008', 'LEG600441', 'leg600441', 'Prise 2P+T avec chargeur USB type C dooxie — Aluminium', 3),
      ('00000000-0000-4000-8003-000000001009', 'LEG600004', 'leg600004', 'Bouton-poussoir dooxie 6 A — Blanc', 1),
      ('00000000-0000-4000-8003-000000001009', 'LEG600204', 'leg600204', 'Bouton-poussoir dooxie 6 A — Noir', 2),
      ('00000000-0000-4000-8003-000000001009', 'LEG600104', 'leg600104', 'Bouton-poussoir dooxie 6 A — Aluminium', 3),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273362', 'nex01273362', 'Fil rigide H07V-U, couronne de 100 m — 1,5 mm², Rouge', 1),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273361', 'nex01273361', 'Fil rigide H07V-U, couronne de 100 m — 1,5 mm², Bleu', 2),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273363', 'nex01273363', 'Fil rigide H07V-U, couronne de 100 m — 1,5 mm², Vert-jaune', 3),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273368', 'nex01273368', 'Fil rigide H07V-U, couronne de 100 m — 2,5 mm², Rouge', 4),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273367', 'nex01273367', 'Fil rigide H07V-U, couronne de 100 m — 2,5 mm², Bleu', 5),
      ('00000000-0000-4000-8003-000000001010', 'NEX01273373', 'nex01273373', 'Fil rigide H07V-U, couronne de 100 m — 2,5 mm², Vert-jaune', 6),
      ('00000000-0000-4000-8003-000000001011', 'NEX10027484', 'nex10027484', 'Câble rigide U-1000 R2V 3G, couronne de 50 m — 3G1,5 mm²', 1),
      ('00000000-0000-4000-8003-000000001011', 'NEX10027486', 'nex10027486', 'Câble rigide U-1000 R2V 3G, couronne de 50 m — 3G2,5 mm²', 2),
      ('00000000-0000-4000-8003-000000001012', 'LEG05116', 'leg05116', 'Gaine ICTA Turbogliss, couronne de 100 m — 16 mm', 1),
      ('00000000-0000-4000-8003-000000001012', 'LEG05120', 'leg05120', 'Gaine ICTA Turbogliss, couronne de 100 m — 20 mm', 2),
      ('00000000-0000-4000-8003-000000001012', 'LEG05125', 'leg05125', 'Gaine ICTA Turbogliss, couronne de 100 m — 25 mm', 3),
      ('00000000-0000-4000-8003-000000001013', 'MIG82010201-508705', 'mig82010201-508705', 'Câble souple H05VV-F 2×1,5 mm², couronne de 50 m — Blanc', 1),
      ('00000000-0000-4000-8003-000000001013', 'MIG82010201-508905', 'mig82010201-508905', 'Câble souple H05VV-F 2×1,5 mm², couronne de 50 m — Gris', 2),
      ('00000000-0000-4000-8003-000000001014', 'PHI377554', 'phi377554', 'Ampoule LED E27 CorePro, blanc neutre 4 000 K — 10,5 W · 1 521 lm', 1),
      ('00000000-0000-4000-8003-000000001014', 'PHI346697', 'phi346697', 'Ampoule LED E27 CorePro, blanc neutre 4 000 K — 23 W · 3 452 lm', 2),
      ('00000000-0000-4000-8003-000000001015', 'PHN000011', 'phn000011', 'Spot LED encastrable 6 W, 100 mm, teinte réglable — Fixe', 1),
      ('00000000-0000-4000-8003-000000001015', 'PHN000012', 'phn000012', 'Spot LED encastrable 6 W, 100 mm, teinte réglable — Orientable', 2),
      ('00000000-0000-4000-8003-000000001016', 'PHN003004', 'phn003004', 'Réglette LED étanche, blanc neutre 4 000 K — 60 cm · 15 W', 1),
      ('00000000-0000-4000-8003-000000001016', 'PHN003005', 'phn003005', 'Réglette LED étanche, blanc neutre 4 000 K — 120 cm · 35 W', 2),
      ('00000000-0000-4000-8003-000000001016', 'PHN003006', 'phn003006', 'Réglette LED étanche, blanc neutre 4 000 K — 150 cm · 50 W', 3),
      ('00000000-0000-4000-8003-000000001017', 'PHN004011', 'phn004011', 'Projecteur extérieur LED IP65, teinte réglable — 10 W · 1 150 lm', 1),
      ('00000000-0000-4000-8003-000000001017', 'PHN004012', 'phn004012', 'Projecteur extérieur LED IP65, teinte réglable — 20 W · 2 300 lm', 2),
      ('00000000-0000-4000-8003-000000001017', 'PHN004013', 'phn004013', 'Projecteur extérieur LED IP65, teinte réglable — 30 W · 3 450 lm', 3),
      ('00000000-0000-4000-8003-000000001018', null, 'sefsefram7212', 'Multimètre numérique de poche 7212, 6 000 points', 1),
      ('00000000-0000-4000-8003-000000001019', null, 'sefbk312c', 'Pince ampèremétrique 400 A AC, 600 V AC/DC', 1),
      ('00000000-0000-4000-8003-000000001020', null, 'sefsefram62', 'Vérificateur d''absence de tension Sefram 62', 1),
      ('00000000-0000-4000-8003-000000001021', null, 'expe160911', 'Jeu de 6 tournevis isolés 1 000 V', 1),
      ('00000000-0000-4000-8003-000000001022', null, 'kni1240200', 'Pince à dénuder automatique Evostrip, 0,03 à 10 mm²', 1),
      ('00000000-0000-4000-8003-000000001023', 'WAG268294-L30-F', 'wag268294-l30-f', 'Bornes de connexion à leviers série 222 — Panaché de 30', 1),
      ('00000000-0000-4000-8003-000000001023', 'WAG264616-L50-F', 'wag264616-l50-f', 'Bornes de connexion à leviers série 222 — Panaché de 50', 2),
      ('00000000-0000-4000-8003-000000001024', 'SCHIMT35001', 'schimt35001', 'Boîte d''encastrement Multifix Air Ø 67 mm — 40 mm', 1),
      ('00000000-0000-4000-8003-000000001024', 'SCHIMT35032', 'schimt35032', 'Boîte d''encastrement Multifix Air Ø 67 mm — 47 mm', 2),
      ('00000000-0000-4000-8003-000000001025', null, 'ggkean8065', 'Goulotte électrique 65 × 100 mm, 2 m', 1)
    ) as i(produit_id, sku, fichier, alt, position);

  update public.produits p set caracteristiques = c.valeurs::jsonb
    from (values
      ('00000000-0000-4000-8003-000000001001', '{"tension":"230","norme":"NF EN 60898-1","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001002', '{"tension":"230","norme":"NF EN 61008-1","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001003', '{"tension":"230","norme":"NF EN 61643-11","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001004', '{"calibre":"25","tension":"230","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001005', '{"ip":"IP30","norme":"NF EN 60670-24","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001006', '{"calibre":"16","tension":"250","norme":"NF C 61-314","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001007', '{"calibre":"10","tension":"250","norme":"NF EN 60669-1","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001008', '{"calibre":"16","tension":"250","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001009', '{"calibre":"6","tension":"250","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001010', '{"tension":"750","norme":"NF C 32-201","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001011', '{"tension":"1000","norme":"NF C 32-321","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001012', '{"norme":"NF EN 61386-22","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001013', '{"tension":"500","norme":"NF EN 50525-2-11","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001014', '{"teinte":"4000","tension":"230","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001015', '{"puissance":"6","tension":"230","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001016', '{"ip":"IP65","teinte":"4000","tension":"230","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001017', '{"ip":"IP65","tension":"230","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001018', '{"norme":"NF EN 61010-1","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001019', '{"norme":"NF EN 61010-2-032","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001020', '{"norme":"NF EN 61243-3","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001021', '{"norme":"NF EN 60900","garantie":"5"}'),
      ('00000000-0000-4000-8003-000000001022', '{"garantie":"5"}'),
      ('00000000-0000-4000-8003-000000001023', '{"calibre":"32","tension":"400","norme":"NF EN 60998","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001024', '{"norme":"NF EN 60670-1","garantie":"2"}'),
      ('00000000-0000-4000-8003-000000001025', '{"norme":"NF EN 50085-2-1","garantie":"2"}')
    ) as c(produit_id, valeurs)
   where p.boutique_id = b and p.id = c.produit_id::uuid;

  -- La marque : structure Technique, l'orange des repères, Archivo.
  insert into public.themes (boutique_id, code, couleurs, polices, textes, sections) values
    (b, 'technique', '{"accent": "#F97316"}', '{"titres": "archivo", "texte": "archivo"}',
     $t${"resume_fr": "Matériel électrique pour les artisans et les particuliers : tableau, appareillage, câbles, éclairage LED, mesure. Le stock affiché est celui du comptoir ; paiement à la livraison, partout en Tunisie.",
       "seo_titre_fr": "Comptoir Triphasé — matériel électrique, paiement à la livraison",
       "origine_fr": "Sousse",
       "politique_retour_fr": "Retour possible sous 7 jours, matériel non posé, dans son emballage d'origine. Les câbles coupés à la demande ne sont pas repris."}$t$,
     $s$[
       {"type": "hero", "lien": "/categorie/tableau-electrique",
        "textes": {"etiquette_fr": "Au comptoir et en ligne",
                   "titre_fr": "Le matériel électrique,\nen stock\net chiffré.",
                   "chapo_fr": "Disjoncteurs, appareillage, câbles, éclairage LED et outils de mesure : la référence du fabricant, le prix TTC et le stock du comptoir sous chaque pièce.",
                   "cta_fr": "Voir le tableau électrique",
                   "image_alt_fr": "Un interrupteur différentiel et trois disjoncteurs alignés, une bobine de fil et un multimètre, sur un fond sombre"},
        "image": {"chemin": "comptoir-triphase/accueil/ouverture-2000.webp", "chemin_portrait": "comptoir-triphase/accueil/ouverture-portrait-1200.webp"}},
       {"type": "engagements"},
       {"type": "rayons"},
       {"type": "selection", "nombre": 10, "textes": {"titre_fr": "Les références qui sortent le plus"}},
       {"type": "selection", "nombre": 5, "rayon": "eclairage-led", "textes": {"titre_fr": "Éclairage LED"}},
       {"type": "selection", "nombre": 5, "rayon": "cables-et-fils", "textes": {"titre_fr": "Câbles et fils, à la couronne"}},
       {"type": "marques"}
     ]$s$);

  -- Un backoffice « en production » : deux mois et demi de clients, de commandes à toutes
  -- les étapes, de visites et de paniers (migration simuler_activite ; aucun avis inventé).
  perform private.simuler_activite(b, 75);
  perform private.simuler_suites(b);
  perform private.nommer_paniers_demo(b);
end
$$;
