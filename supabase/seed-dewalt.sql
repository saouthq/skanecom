-- =====================================================================
-- SkanEcom · jeu de démonstration : DEWALT TUNISIE (outillage, marque)
-- =====================================================================
-- FICHIER GÉNÉRÉ par outils/demo-dewalt/generer.py — ne pas modifier à
-- la main : relancer le générateur.
--
-- La boutique de présentation demandée par la marque : son catalogue
-- DEWALT et STANLEY tel que son distributeur le publie (emg.com.tn),
-- 209 produits avec photo et prix, les noms réécrits en clair, les
-- descriptions nettoyées, les caractéristiques extraites. Structure
-- Commerce, aux couleurs de la marque (jaune et noir). TEMPORAIRE :
-- données et photos restent celles de la marque et de son distributeur.
-- Rejouable sans dommage.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000007';
begin
  if exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into plateforme.boutiques (id, slug, nom, statut, langues_actives, demonstration) values
    (b, 'dewalt-tunisie', 'DEWALT Tunisie', 'active', '{fr}', true);
  insert into plateforme.domaines (hote, boutique_id, type, principal) values
    ('dewalt.localhost', b, 'sous_domaine', true);

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'commande.prefixe_numero',           '"DWT"'),
    (b, 'livraison.frais_fixes_millimes',    '8000'),
    (b, 'livraison.seuil_gratuite_millimes', '500000'),
    (b, 'catalogue.favoris',                 'true'),
    (b, 'compte.mot_de_passe',               'true'),
    (b, 'stock.retour_au_colis_revenu',      'true'),
    (b, 'achats.suivi',                      'true'),
    (b, 'catalogue.prevenir_retour',         'true'),
    (b, 'catalogue.ajout_carte',             'true'),
    (b, 'vitrine.partage',                   'true'),
    (b, 'vitrine.whatsapp_flottant',         'true'),
    (b, 'contact.telephone',                 '"+216 70 000 007"'),
    (b, 'contact.whatsapp',                  '"21670000007"'),
    (b, 'contact.horaires',                  '"Du lundi au samedi, de 8 h à 18 h"'),
    (b, 'legal.email',                       '"contact@dewalt-tunisie.exemple.tn"'),
    (b, 'vitrine.annonce',                   '"Boutique de démonstration · Livraison offerte dès 500 dinars, partout en Tunisie"');

  insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position) values
    ('00000000-0000-4000-8001-000000000071', b, 'Grand Tunis',         8000, 1, 2, 1),
    ('00000000-0000-4000-8001-000000000072', b, 'Reste de la Tunisie', 8000, 2, 4, 2);
  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
  select b, g.code,
         case when g.code in ('tunis', 'ariana', 'ben-arous', 'manouba') then '00000000-0000-4000-8001-000000000071'::uuid
              else '00000000-0000-4000-8001-000000000072'::uuid end
  from public.gouvernorats g;

  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, image_chemin, position) values
    ('00000000-0000-4000-8002-000000000701', b, null, 'electroportatif', 'Électroportatif', 'Perceuses, perforateurs, scies, meuleuses : sur batterie ou sur secteur.', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd796p2-18-v-5-ah-sans-charbon-1000.webp', 1),
    ('00000000-0000-4000-8002-000000000702', b, '00000000-0000-4000-8002-000000000701'::uuid, 'perceuses-visseuses', 'Perceuses et visseuses', 'Perceuses-visseuses, visseuses à choc, boulonneuses, perceuses à percussion.', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd796p2-18-v-5-ah-sans-charbon-1000.webp', 2),
    ('00000000-0000-4000-8002-000000000703', b, '00000000-0000-4000-8002-000000000701'::uuid, 'perforateurs', 'Perforateurs et burineurs', 'SDS-Plus et SDS-Max : perforateurs, marteaux piqueurs, carotteuses.', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-dch253m2-18-v-4-ah-24-mm-1000.webp', 3),
    ('00000000-0000-4000-8002-000000000704', b, '00000000-0000-4000-8002-000000000701'::uuid, 'scies', 'Scies', 'Circulaires, plongeantes, sauteuses, sabres, à table, à onglet, tronçonneuses.', 'dewalt-tunisie/produits/scie-circulaire-dcs565p2-165-mm-18-v-5-ah-1000.webp', 4),
    ('00000000-0000-4000-8002-000000000705', b, '00000000-0000-4000-8002-000000000701'::uuid, 'meuleuses', 'Meuleuses', 'Meuleuses d''angle de 115 à 230 mm, meuleuses droites, rainureuses.', 'dewalt-tunisie/produits/meuleuse-sans-fil-125-mm-18-v-5-ah-dcg405p2-616.webp', 5),
    ('00000000-0000-4000-8002-000000000706', b, '00000000-0000-4000-8002-000000000701'::uuid, 'poncage-rabotage', 'Ponçage, rabotage, défonçage', 'Ponceuses, rabots électriques, défonceuses et affleureuses.', 'dewalt-tunisie/produits/defonceuse-dwe625kt-2-300-w-1000.webp', 6),
    ('00000000-0000-4000-8002-000000000707', b, '00000000-0000-4000-8002-000000000701'::uuid, 'machines-chantier', 'Machines de chantier', 'Aspirateurs, décapeurs, malaxeurs, cloueurs, perceuses magnétiques.', 'dewalt-tunisie/produits/malaxeur-fatmax-fme190-1-600-w-1000.webp', 7),
    ('00000000-0000-4000-8002-000000000708', b, null, 'mesure-laser', 'Mesure et laser', 'Niveaux laser, télémètres, détecteurs, équerres et mètres.', 'dewalt-tunisie/produits/niveau-laser-dcle34031d1-3-360-18-v-faisceau-vert-616.webp', 8),
    ('00000000-0000-4000-8002-000000000709', b, null, 'outillage-a-main', 'Outillage à main', 'Tournevis, douilles, cutters, pinces, caisses à outils : l''outil de tous les jours.', 'dewalt-tunisie/produits/coffret-de-cles-a-douilles-24-pieces-1-2-464.webp', 9),
    ('00000000-0000-4000-8002-000000000710', b, null, 'accessoires', 'Accessoires et consommables', 'Lames, disques, forets, embouts, abrasifs : le bon consommable pour chaque machine.', 'dewalt-tunisie/produits/adaptateur-cisaille-a-tole-pour-visseuse-a-choc-1000.webp', 10),
    ('00000000-0000-4000-8002-000000000711', b, null, 'jardin', 'Jardin', 'Taille-haies, débroussailleuses, tondeuses, tronçonneuses à chaîne, souffleurs.', 'dewalt-tunisie/produits/debroussailleuse-dcmst561n1-18-v-5-ah-728.webp', 11);

  insert into public.attributs (id, boutique_id, cle, label_fr, unite, type, filtrable, en_carte, position) values
    ('00000000-0000-4000-8006-000000000701', b, 'alimentation', 'Alimentation', null, 'texte', true,  true,  0),
    ('00000000-0000-4000-8006-000000000702', b, 'puissance',    'Puissance',    null, 'texte', false, false, 1),
    ('00000000-0000-4000-8006-000000000703', b, 'poids',        'Poids',        null, 'texte', false, false, 2),
    ('00000000-0000-4000-8006-000000000704', b, 'reference',    'Référence',    null, 'texte', false, false, 3);
  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
  select b, c.id, a.id
    from public.categories c cross join public.attributs a
   where c.boutique_id = b and a.boutique_id = b;

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position, caracteristiques) values
    ('00000000-0000-4000-8003-000000000701', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-a-percussion-dcd796p2-18-v-5-ah-sans-charbon', 'Perceuse-visseuse à percussion DCD796P2 18 V, 5 Ah, sans charbon',
     '- ✅ Moteur Brushless pour une puissance et une autonomie supérieures
- ✅ Couple maximal de 70 Nm pour les applications les plus exigeantes
- ✅ 2 Batteries 18 V, 5 Ah Li-Ion pour une utilisation prolongée sans interruption
- ✅ Garantie 3 ans pour une tranquillité d''esprit totale', 'DEWALT', null, true, true, 1, '{"alimentation": "Batterie 18 V", "reference": "DCD796P2"}'::jsonb),
    ('00000000-0000-4000-8003-000000000702', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-dch253m2-18-v-4-ah-24-mm', 'Marteau perforateur SDS-Plus DCH253M2 18 V, 4 Ah, 24 mm',
     null, 'DEWALT', null, true, true, 2, '{"reference": "DCH253M2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000703', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-dcs565p2-165-mm-18-v-5-ah', 'Scie circulaire DCS565P2 Ø 165 mm, 18 V, 5 Ah',
     'Un interrupteur de verrouillage et un frein moteur électronique offrent un contrôle supplémentaire et une sécurité au travail.

- Spécification : vitesse à vide : 4 950/min
- Charge maximale : Profondeur de coupe : @ 45 ° 42 mm, @ 90 ° 55 mm
- Capacité de biseau : 50 ° Diamètre de la lame x alésage : 165 × 20 mm
- Poids : 2,8 kg (sans batterie)', 'DEWALT', null, true, true, 3, '{"reference": "DCS565P2-QW", "alimentation": "Batterie 18 V", "poids": "2,8 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000704', b, '00000000-0000-4000-8002-000000000702', 'visseuse-a-choc-dcf887-18-v-sans-charbon', 'Visseuse à choc DCF887 18 V, sans charbon',
     'Visseuse à choc avec 3 vitesses 18 V.

- Batterie : 2,0 Ah
- Emmanchement : 1/4″
- Vitesse à vide : 0-1000, 2800,3250 tr/min
- Couple Max : 205 Nm', 'DEWALT', null, true, true, 4, '{"reference": "DCF887D2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000705', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-sans-fil-125-mm-18-v-5-ah-dcg405p2', 'Meuleuse sans fil Ø 125 mm, 18 V, 5 Ah DCG405P2',
     '- Moteur 18 V brushless
- Le frein électronique arrête le disque rapidement lorsque la gâchette est relâchée
- L''embrayage électronique réduit la réaction de rebond dans le cas de blocage du disque
- Le système d''évacuation en maille limite la poussière aspirée dans le moteur
- Le surmoulage en caoutchouc procure une meilleure adhérence et plus de confort pour l''utilisateur
- La poignée latérale à deux positions offre un plus grand confort et un plus grand contrôle
- (1) Poignée latérale anti-vibration 2 positions
- Réf : dcg405p2-qw', 'DEWALT', null, true, true, 5, '{"alimentation": "Batterie 18 V", "reference": "DCG405P2"}'::jsonb),
    ('00000000-0000-4000-8003-000000000706', b, '00000000-0000-4000-8002-000000000711', 'debroussailleuse-dcmst561n1-18-v-5-ah', 'Débroussailleuse DCMST561N1 18 V, 5 Ah',
     '- Réf : dcmst561p2-qw', 'DEWALT', null, true, true, 6, '{"alimentation": "Batterie 18 V", "reference": "DCMST561N1"}'::jsonb),
    ('00000000-0000-4000-8003-000000000707', b, '00000000-0000-4000-8002-000000000708', 'niveau-laser-dcle34031d1-3-360-18-v-faisceau-vert', 'Niveau laser DCLE34031D1 3 × 360° 18 V, faisceau vert',
     '- Portée : 40 m
- Portée de travail avec détecteur : 100 m
- Nombre de faisceaux : 3
- Laser Beam Projection : 3 × 360
- Source d''alimentation de la batterie : 18 V
- Couleur du faisceau laser : Faisceau vert
- Type de mise à niveau : Auto-nivellement', 'DEWALT', null, true, true, 7, '{"reference": "DCLE34031D1-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000708', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-a-percussion-dcd805-18-v-powerstack-sans-charbon', 'Perceuse-visseuse à percussion DCD805 18 V PowerStack sans charbon',
     '- Capacité de la batterie : 18 V-1,7 Ah
- Couple (Dur/Mou) : 90 / 27 Nm
- Vitesse à vide : 0– 650/2000min-1
- Fréquence de frappe : 0-11050/34000 min-1
- Nombre de vitesses : 2
- Capacité du mandrin : 1,5-13 mm
- Poids : 1,6 kg', 'DEWALT', null, true, true, 8, '{"reference": "DCD805E2T-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000709', b, '00000000-0000-4000-8002-000000000702', 'boulonneuse-a-choc-dcf900-18-v-5-ah-sans-charbon-1396-nm', 'Boulonneuse à choc DCF900 18 V, 5 Ah, sans charbon, 1396 Nm',
     '- Boulonneuse de dernière génération XR 18 V, avec couple élevé
- Performance : couple de décollement pouvant atteindre 1898 Nm
- Fixation O''Ring : changement rapide des douilles
- Éclairage de la zone de travail : LED blanche brillante avec fonction de retard pour une visibilité améliorée
- Confort et contrôle utilisateur : poignée en caoutchouc confortable
- Moteur brushless : plus de puissance, d''efficacité et de durabilité
- (2) Batteries renforcées
- (1) Chargeur
- (1) Coque de protection
- (1) Mousse pour servante', 'DEWALT', null, true, true, 9, '{"reference": "DCF900NT_XJ", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000710', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-dcs575t2-190-mm-54-v', 'Scie circulaire DCS575T2 Ø 190 mm, 54 V',
     'Puissance de batterie XR 54 V FLEXVOLT.

- Diamètre de la lame : 190 mm
- Puissance utile : 1 300 W
- Vitesse à vide : 5800 tr/min
- Profondeur de coupe à 90° : 67 mm
- Poids : 4 kg', 'DEWALT', null, true, true, 10, '{"reference": "DCS575T2-QW", "alimentation": "Batterie 54 V FlexVolt", "puissance": "1 300 W", "poids": "4 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000711', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-max-dch481-54-v-5-kg', 'Marteau perforateur SDS-Max DCH481 54 V, 5 kg',
     '- Vitesse en charge : 540 tr/min
- Poids : 5,4 kg
- Energie de frappe : 6.1 Joules
- Coups par minute : 0-3150 cps/min
- Capacité de perçage Béton : 40 mm', 'DEWALT', null, true, true, 11, '{"reference": "DCH481X2-QW", "alimentation": "Batterie 54 V FlexVolt", "poids": "5,4 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000712', b, '00000000-0000-4000-8002-000000000704', 'decoupeuse-dcs690-beton-et-metal', 'Découpeuse DCS690 béton et métal',
     'Profondeur de coupe jusqu''à 83 mm en un seul.

- Poids net : 4,8 kg', 'DEWALT', null, true, true, 12, '{"reference": "DCS690X2-QW", "poids": "4,8 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000713', b, '00000000-0000-4000-8002-000000000708', 'niveau-laser-fmht1-77357-3-360-faisceau-rouge', 'Niveau laser FMHT1-77357 3 × 360°, faisceau rouge',
     '- Plage d''utilisation (m) : 20
- Plage de nivellement : 4°
- Durée des batteries : 24
- Nombre de lignes projetées : 6
- Classe laser : 2
- Type de niveau : Self levelling', 'STANLEY', null, true, true, 13, '{"reference": "FMHT1-77357"}'::jsonb),
    ('00000000-0000-4000-8003-000000000714', b, '00000000-0000-4000-8002-000000000707', 'malaxeur-fatmax-fme190-1-600-w', 'Malaxeur FatMax FME190 1 600 W',
     'Longueur du câble 4 m.', 'STANLEY', null, true, true, 14, '{"reference": "FME190-QS", "alimentation": "Secteur 230 V", "puissance": "1 600 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000715', b, '00000000-0000-4000-8002-000000000711', 'taille-haie-dcm563p1-18-v-5-ah', 'Taille-haie DCM563P1 18 V, 5 Ah',
     '- Autonomie prolongée : jusqu''à 75 min de coupe par charge (avec une batterie XR 18 V, 5 Ah Li-ion)
- Design compact et léger pour moins de fatigue', 'DEWALT', null, true, true, 15, '{"reference": "DCM563P1-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000716', b, '00000000-0000-4000-8002-000000000708', 'telemetre-laser-dw03201-200-m-camera-et-bluetooth', 'Télémètre laser DW03201 200 m caméra et Bluetooth',
     null, 'DEWALT', null, true, true, 16, '{"reference": "DW03201-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000000717', b, '00000000-0000-4000-8002-000000000702', 'perceuse-magnetique-dwe1622k', 'Perceuse magnétique DWE1622K',
     '- Puissance absorbée : 1 200 W
- Filetage de la la broche : 1/2″ x 20 U.N.F
- Vitesse à vide : 350/450 tr/min
- Porte-outils : 19 mm (3/4″)
- Pression de pointe du foret : 317 kg
- Force du clampage : 3800 N
- Course : 147 mm
- Poids : 14,55 kg', 'DEWALT', null, true, false, 17, '{"reference": "DWE1622K", "alimentation": "Secteur 230 V", "puissance": "1 200 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000718', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-a-percussion-dcd996-18-v-sans-charbon', 'Perceuse-visseuse à percussion DCD996 18 V, sans charbon',
     '- Perceuse-visseuse percussion Premium XRP 18 V brushless DEWALT', 'DEWALT', null, true, false, 18, '{"reference": "DCD996P2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000719', b, '00000000-0000-4000-8002-000000000702', 'boulonneuse-a-choc-dcf892p2-18-v-5-ah-sans-charbon', 'Boulonneuse à choc DCF892P2 18 V, 5 Ah, sans charbon',
     '- Gâchette à vitesse variable : risque de serrage excessif réduit
- Moteur brushless : plus de puissance, d''efficacité et de durabilité
- Fonction de sélection tactile 4 modes dont mode précision
- Accès aux espaces restreints et aux boulons les plus difficiles d''accès : compacte et légère
- (2) Batteries XR 18 V, 5 Ah Li-ion
- (1) Chargeur multi-voltage
- (1) Coffret TSTAK', 'DEWALT', null, true, false, 19, '{"reference": "DCF892P2T-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000720', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-a-percussion-dcd796-18-v-sans-charbon', 'Perceuse-visseuse à percussion DCD796 18 V, sans charbon',
     '- Voltage : 18 Volts
- Couple (Hard) : 70 Nm
- Couple (Soft) : 27 Nm
- Vitesse à vide : 0-550/2000 tr/min
- Coups par minute : 0-9350/34000 cps/min
- Capacité du mandrin : 1.5-13 mm
- Cap. de perçage maxi [Bois] : 40 mm
- Cap. de perçage maxi [Métal] : 13 mm
- Cap. de perçage maxi [Maçonnerie] : 13 mm', 'DEWALT', null, true, false, 20, '{"reference": "DCD796D2PK-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000721', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-dcd791p2-18-v-5-ah-sans-charbon', 'Perceuse-visseuse DCD791P2 18 V, 5 Ah, sans charbon',
     'Type de batterie XR Li-Ion.', 'DEWALT', null, true, false, 21, '{"reference": "DCD791P2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000722', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-dcd791d2-18-v-sans-charbon', 'Perceuse-visseuse DCD791D2 18 V, sans charbon',
     '- Nouvel interrupteur offrant une variation intelligente de la vitesse de perçage et un meilleur contrôle
- Grip ergonomique conçu pour améliorer le contrôle et le confort
- Dernière génération de Perceuse percussion 18 V dotée de la nouvelle technologie XR (eXtreme Runtime)
- 15 réglages de couple différents pour une précision optimale
- 2 vitesses, transmission tout métal, efficacité et durabilité accrue
- Mandrin 13 mm Autobloquant tout métal
- Chargeur polyvalent multi-voltage pour batterie 18 V, 14,4 V, 10,8 V
- Batterie Li-Ion à glissière pour une maniabilité optimale
- Compact et ergonomique, permet de travailler dans les endroits confinés
- Clip ceinture permettant d''accrocher la machine à la ceinture pour effectuer des applications manuelles
- Compatible avec les outils DEWALT XR 18 V
- (2) Batteries', 'DEWALT', null, true, false, 22, '{"reference": "DCD791D2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000723', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-dcd703-12-v-3-ah-4-tetes-sans-charbon', 'Perceuse-visseuse DCD703 12 V, 3 Ah 4 têtes sans charbon',
     '- Polyvalente dans les espaces restreints grâce à sa conception ergonomique et compacte
- Conception compacte et légère offrant plus de confort
- Seulement 0,7 kg (sans batterie) pour une portabilité et une facilité d''utilisation optimales
- Changement de têtes facile et rapide
- (1) Coffret TSTAK
- Réf : dcd703l2t-qw', 'DEWALT', null, true, false, 23, '{"alimentation": "Batterie 12 V", "reference": "DCD703"}'::jsonb),
    ('00000000-0000-4000-8003-000000000724', b, '00000000-0000-4000-8002-000000000702', 'boulonneuse-a-choc-dw294-3-4-710-w-440-nm', 'Boulonneuse à choc DW294 3/4″ 710 W, 440 Nm',
     '- Couple maximal : 440 Nm
- Puissance absorbée : 710 W
- Vitesse à vide : 2200 tr/min
- Impacts par minute : 2700 imp/min', 'DEWALT', null, true, false, 24, '{"reference": "DW294-QS", "alimentation": "Secteur 230 V", "puissance": "710 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000725', b, '00000000-0000-4000-8002-000000000702', 'boulonneuse-a-choc-dw292-1-2-710-w-440-nm', 'Boulonneuse à choc DW292 1/2″ 710 W, 440 Nm',
     '- Couple maximal : 440 Nm
- Puissance absorbée : 710 W
- Vitesse à vide : 2200 tr/min
- Impacts par minute : 2700 imp/min', 'DEWALT', null, true, false, 25, '{"reference": "DW292-QS", "alimentation": "Secteur 230 V", "puissance": "710 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000726', b, '00000000-0000-4000-8002-000000000702', 'visseuse-placo-dcf620d2-18-v', 'Visseuse placo DCF620D2 18 V',
     'Visseuse placo 18 V, sans charbon.', 'DEWALT', null, true, false, 26, '{"reference": "DCF620D2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000727', b, '00000000-0000-4000-8002-000000000702', 'visseuse-placo-dcf620d2k-18-v', 'Visseuse placo DCF620D2K 18 V',
     '- Batterie : 18 V, 2 Ah
- Emmanchement : 1/4″
- Puissance : 450 W
- Vitesse à vide : 0- 4400tr/min
- Couple Max : 5-30 Nm', 'DEWALT', null, true, false, 27, '{"reference": "DCF620D2K-QW", "alimentation": "Batterie 18 V", "puissance": "450 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000728', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-a-percussion-dcd778-18-v-sans-charbon', 'Perceuse-visseuse à percussion DCD778, 18 V, sans charbon',
     'Perceuse visseuse a percussion 2.', 'DEWALT', null, true, false, 28, '{"reference": "DCD778S2-GB", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000729', b, '00000000-0000-4000-8002-000000000702', 'perceuse-a-percussion-d21570-mandrin-16-mm-1-300-w', 'Perceuse à percussion D21570 mandrin 16 mm, 1 300 W',
     '- Filetage de la broche : 1/2″ X 20 U.N.F
- Puissance absorbée : 1 300 W
- Cap. de perçage maximale (Maçonnerie) : 100
- Vitesse à vide : 0-1100 0-2700 tr/min', 'DEWALT', null, true, false, 29, '{"reference": "D21570K-QS", "alimentation": "Secteur 230 V", "puissance": "1 300 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000730', b, '00000000-0000-4000-8002-000000000702', 'boulonneuse-a-choc-dcf813-10-8-v-2-ah', 'Boulonneuse à choc DCF813 10,8 V, 2 Ah',
     null, 'DEWALT', null, true, false, 30, '{"reference": "DCF813D2-QW", "alimentation": "Batterie 10,8 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000731', b, '00000000-0000-4000-8002-000000000702', 'visseuse-a-choc-dcf815-10-8-v-2-ah', 'Visseuse à choc DCF815 10,8 V, 2 Ah',
     null, 'DEWALT', null, true, false, 31, '{"reference": "DCF815D2-QW", "alimentation": "Batterie 10,8 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000732', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-a-percussion-sbh20-18-v-sans-charbon', 'Perceuse-visseuse à percussion SBH20 18 V, sans charbon',
     'Capacité de la batterie 2,0 Ah.', 'STANLEY', null, true, false, 32, '{"reference": "SBH20S2K-B5", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000733', b, '00000000-0000-4000-8002-000000000702', 'visseuse-dw268k-bois-metal-et-plastique', 'Visseuse DW268K bois, métal et plastique',
     '- Couple maximal : 4-26 Nm
- Puissance absorbée : 540 W
- Vitesse à vide : 0-2500 tr/min
- Diamètre de vis maximal : 6,3 mm', 'DEWALT', null, true, false, 33, '{"reference": "DW268K-QS", "alimentation": "Secteur 230 V", "puissance": "540 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000734', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-a-percussion-dcd776-18-v', 'Perceuse-visseuse à percussion DCD776, 18 V',
     '- Type de batterie : Lithium
- Voltage : 18 Volts
- Capacité de la batterie : 1,3 Ah
- Vitesse à vide : 0-450/500 tr/min
- Percussions par minute : 0-7650/25500
- Couple : 42 Nm', 'DEWALT', null, true, false, 34, '{"reference": "DCD776C2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000735', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-dcd771s2-18-v', 'Perceuse-visseuse DCD771S2, 18 V',
     '- Type de batterie : Lithium
- Voltage : 18 Volts
- Capacité de la batterie : 1,3 Ah
- Vitesse à vide : 0-450/1500 tr/min
- Capacité du mandrin : 1-13 mm
- Couple : 42 Nm', 'DEWALT', null, true, false, 35, '{"reference": "DCD771C2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000736', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-scd20s2-18-v', 'Perceuse-visseuse SCD20S2 18 V',
     '- Voltage : 18 V
- Capacité de la batterie : 1,5 Ah
- Couple de serrage max : 45 Nm
- Vitesse à vide : 0-350/0-1500 rpm
- Capacité du mandrin : 13 mm
- Capacité max de perçage(bois) : 35 mm
- Capacité max de perçage (métal) : 13 mm
- Poids : 1,66 kg', 'STANLEY', null, true, false, 36, '{"reference": "SCD20S2K-B5", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000737', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-dcd700c2-12-v', 'Perceuse-visseuse DCD700C2 12 V',
     'Perceuse visseuse 2 batteries 12 V.', 'DEWALT', null, true, false, 37, '{"reference": "DCD700C2-B5", "alimentation": "Batterie 12 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000738', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-sbd20-18-v-sans-charbon', 'Perceuse-visseuse SBD20 18 V, sans charbon',
     '- Voltage : 18 V
- Capacité de la batterie : 2,0 Ah
- Couple de serrage max : 55 Nm
- Vitesse à vide : 0-430/0-1700 rpm
- Capacité du mandrin : 13 mm
- Capacité max de perçage (bois) : 35 mm
- Capacité max de perçage (métal) : 13 mm
- Poids : 1,54 kg', 'STANLEY', null, true, false, 38, '{"reference": "SBD20S2K-B5", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000739', b, '00000000-0000-4000-8002-000000000702', 'perceuse-a-percussion-dw024-mandrin-13-mm-750-w', 'Perceuse à percussion DW024 mandrin 13 mm, 750 W',
     '- Capacité du mandrin : 1.5-13 mm
- Puissance absorbée : 701 W
- Couple maximal : 8.6 Nm
- Vitesse à vide : 0-2800 tr/min', 'DEWALT', null, true, false, 39, '{"reference": "DWD024-QS", "alimentation": "Secteur 230 V", "puissance": "750 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000740', b, '00000000-0000-4000-8002-000000000702', 'perceuse-visseuse-compacte-scd121s2k-12-v-lithium-ion', 'Perceuse-visseuse compacte SCD121S2K, 12 V lithium-ion',
     null, 'STANLEY', null, true, false, 40, '{"alimentation": "Batterie 12 V", "reference": "SCD121S2K"}'::jsonb),
    ('00000000-0000-4000-8003-000000000741', b, '00000000-0000-4000-8002-000000000702', 'perceuse-a-percussion-stdh8013-mandrin-13-mm-800-w', 'Perceuse à percussion STDH8013 mandrin 13 mm, 800 W',
     'Vitesse à vide 0-3000 rpm.', 'STANLEY', null, true, false, 41, '{"reference": "STDH8013K-B5", "alimentation": "Secteur 230 V", "puissance": "800 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000742', b, '00000000-0000-4000-8002-000000000702', 'visseuse-placo-stdr5206-520-w', 'Visseuse placo STDR5206 520 W',
     '- Poids : 15,5 kg Puissance absorbée : 520 W
- Couple maximal : 8 Nm
- Vitesse à vide : 0-4500 trs/min
- Diamètre de vis maximal : 6 mm
- Porte outils : 6,35 Hex
- Poids : 1,4 kg', 'STANLEY', null, true, false, 42, '{"reference": "STDR5206-B9", "alimentation": "Secteur 230 V", "puissance": "520 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000743', b, '00000000-0000-4000-8002-000000000702', 'perceuse-a-percussion-sdh600-mandrin-13-mm-600-w', 'Perceuse à percussion SDH600 mandrin 13 mm, 600 W',
     '- Puissance absorbée : 600 W
- Capacité du mandrin : 1,5-13 mm
- Coups par minute : 0-49300 cps/min
- Capacité de perçage max (Bois) : 25 mm
- Capacité de perçage max (Acier) : 13 mm
- Capacité de perçage max (Béton) : 13 mm
- Poids : 1,75 kg', 'STANLEY', null, true, false, 43, '{"reference": "SDH600-B9", "alimentation": "Secteur 230 V", "puissance": "600 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000744', b, '00000000-0000-4000-8002-000000000703', 'carotteuse-diamant-d21585-300-mm', 'Carotteuse diamant D21585 Ø 300 mm',
     '- Filetage de la broche : 1 1/4″ Mâle
- Puissance absorbée : 2 500 W
- Vitesse à vide : 500 / 1200 / 2000 tr/min', 'DEWALT', null, true, false, 44, '{"reference": "D21585", "alimentation": "Secteur 230 V", "puissance": "2 500 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000745', b, '00000000-0000-4000-8002-000000000703', 'carotteuse-diamant-d21583-202-mm', 'Carotteuse diamant D21583 Ø 202 mm',
     '- Système à eau pour le perçage de matériaux résistants jusqu''à 152 mm (pierre, béton, brique, béton armé)
- Perçage rapide et précis jusqu''à 202 mm dans les briques et la maçonnerie', 'DEWALT', null, true, false, 45, '{"reference": "D21583K"}'::jsonb),
    ('00000000-0000-4000-8003-000000000746', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-d25981-31-kg-2-100-w', 'Marteau piqueur SDS-Max D25981, 31 kg, 2 100 W',
     '- Puissance absorbée : 2 100 W
- Niveau de vibrations main/bras : 4,8 m/s2
- Coups par minute : 960
- Energie de frappe : 62 Joules', 'DEWALT', null, true, false, 46, '{"reference": "D25981-QS", "alimentation": "Secteur 230 V", "puissance": "2 100 W", "poids": "31 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000747', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-d25961-16-kg-1-600-w', 'Marteau piqueur SDS-Max D25961 16 kg, 1 600 W',
     '- Puissance absorbée : 1 600 W
- Niveau de vibrations main/bras : 6,8 m/s2
- Coups par minute : 1450
- Energie de frappe : 35 Joules', 'DEWALT', null, true, false, 47, '{"reference": "D25961K-QS", "alimentation": "Secteur 230 V", "puissance": "1 600 W", "poids": "16 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000748', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-max-d25773-11-kg-1-700-w', 'Marteau perforateur SDS-Max D25773 11 kg, 1 700 W',
     null, 'DEWALT', null, true, false, 48, '{"reference": "D25773K-QS", "alimentation": "Secteur 230 V", "puissance": "1 700 W", "poids": "11 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000749', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-d25951-13-kg-1-600-w', 'Marteau piqueur SDS-Max D25951 13 kg, 1 600 W',
     '- Puissance absorbée : 1 600 W
- Niveau de vibrations main/bras : 8,8 m/s2
- Coups par minute : 1620
- Energie de frappe : 24 Joule', 'DEWALT', null, true, false, 49, '{"reference": "D25951K-QS", "alimentation": "Secteur 230 V", "puissance": "1 600 W", "poids": "13 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000750', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-max-d25733-8-kg-1-600-w', 'Marteau perforateur SDS-Max D25733 8 kg, 1 600 W',
     null, 'DEWALT', null, true, false, 50, '{"reference": "D25733K-QS", "alimentation": "Secteur 230 V", "puissance": "1 600 W", "poids": "8 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000751', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-max-d25614-7-kg-1-350-w', 'Marteau perforateur SDS-Max D25614 7 kg, 1 350 W',
     null, 'DEWALT', null, true, false, 51, '{"reference": "D25614K-QS", "alimentation": "Secteur 230 V", "puissance": "1 350 W", "poids": "7 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000752', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-dch323-54-v-28-mm', 'Marteau perforateur SDS-Plus DCH323 54 V, 28 mm',
     '- Performance de perçage à grande vitesse de premier niveau, plus de 43 trous (18 mm, Ø x 80 mm) par charge
- Embrayage électronique pour un couple soutenu et plus de durabilité
- Lampe LED pour une meilleure visibilité
- (2) Batteries XR FLEXVOLT 6 Ah
- (1) Chargeur multi-voltage
- (1) Clip ceinture
- (1) Coffret TSTAK', 'DEWALT', null, true, false, 52, '{"reference": "DCH323T2-QW", "alimentation": "Batterie 54 V FlexVolt"}'::jsonb),
    ('00000000-0000-4000-8003-000000000753', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-d25902-11-kg-1-550-w', 'Marteau piqueur SDS-Max D25902 11 kg, 1 550 W',
     '- Puissance absorbée : 1 550 W
- Niveau de vibrations main/bras : 8 m/s2
- Coups par minute : 1020-2040
- Energie de frappe : 5-25 Joule', 'DEWALT', null, true, false, 53, '{"reference": "D25902K-QS", "alimentation": "Secteur 230 V", "puissance": "1 550 W", "poids": "11 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000754', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-d25899-10-kg-1-500-w', 'Marteau piqueur SDS-Max D25899 10 kg, 1 500 W',
     '- Puissance absorbée : 1 500 W
- Niveau de vibrations main/bras : 17 m/s2
- Coups par minute : 2040
- Energie de frappe : 18 Joules', 'DEWALT', null, true, false, 54, '{"reference": "D25899K-QS", "alimentation": "Secteur 230 V", "puissance": "1 500 W", "poids": "10 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000755', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-d25892-10-kg-1-700-w', 'Marteau piqueur SDS-Max D25892 10 kg, 1 700 W',
     null, 'DEWALT', null, true, false, 55, '{"reference": "D25892K-B5", "alimentation": "Secteur 230 V", "puissance": "1 700 W", "poids": "10 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000756', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-max-d25481k-6-kg-1-050-w', 'Marteau perforateur SDS-Max D25481K 6 kg, 1 050 W',
     null, 'DEWALT', null, true, false, 56, '{"reference": "D25481K-QS", "alimentation": "Secteur 230 V", "puissance": "1 050 W", "poids": "6 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000757', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-d25810-5-kg-1-050-w', 'Marteau piqueur SDS-Max D25810 5 kg, 1 050 W',
     '- Puissance absorbée : 1 050 W
- Vitesse en charge : 540 t/min
- Coups par minute : 3150 cps/min
- Energie de frappe : 7.1 Joules', 'DEWALT', null, true, false, 57, '{"reference": "D25810K-QS", "alimentation": "Secteur 230 V", "puissance": "1 050 W", "poids": "5 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000758', b, '00000000-0000-4000-8002-000000000703', 'marteau-piqueur-sds-max-sthm10-10-kg-1-600-w', 'Marteau piqueur SDS-Max STHM10 10 kg, 1 600 W',
     '- Puissance absorbée : 1 600 W
- Coups par minute : 900-1890 cps/min
- Energie de frappe : 5-25 J
- Porte-outils : SDS-Max
- Poids : 10,5 kg', 'STANLEY', null, true, false, 58, '{"reference": "STHM10K-B9", "alimentation": "Secteur 230 V", "puissance": "1 600 W", "poids": "10,5 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000759', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-dch133m1-18-v-4-ah-26-mm', 'Marteau perforateur SDS-Plus DCH133M1 18 V, 4 Ah, 26 mm',
     '- Niveau faible de vibrations pour une utilisation prolongée
- Embrayage électronique pour la protection des utilisateurs
- (1) Batterie XR 18 V, 4 Ah, avec indicateur de charge
- (1) Chargeur XR 18 V
- (1) Poignée latérale multi-positions
- (1) Coffret TSTAK', 'DEWALT', null, true, false, 59, '{"reference": "DCH133M1-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000000760', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-d25134k-3-kg-800-w', 'Marteau perforateur SDS-Plus D25134K 3 kg, 800 W',
     '- Fort mécanisme délivrant une puissance élevée avec des contraintes faibles sur les pièces « clés »
- Vitesse variable électronique permettant un contrôle de l''outil en toutes circonstances
- Fentes de ventilation disposées de façon à ne pas souffler d''air dans les yeux de l''utilisateur
- Poignée arrière revêtue de caoutchouc pour un meilleur confort d''utilisation
- Le débrayage de sécurité élimine le risque d''à-coups lorsque le foret se bloque
- Stop de frappe pour du perçage rotatif simple dans le bois, le métal, le carrelage
- Nouvelle poignée ergonomique, pour améliorer le confort d''utilisation
- Réalisation de petites saignées dans la brique
- Perçage dans du bois ou du métal, avec des forets adaptés
- Enlèvement de carrelages dans cuisines, salles de bains
- Perçage de trous traversants dans des matériaux de construction, pour le passage de gaines ou tuyaux
- Burinage léger dans des matériaux peu durs: briques, bétons légers', 'DEWALT', null, true, false, 60, '{"reference": "D25134K-QS", "alimentation": "Secteur 230 V", "puissance": "800 W", "poids": "3 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000761', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-d25133k-3-kg-800-w', 'Marteau perforateur SDS-Plus D25133K 3 kg, 800 W',
     null, 'DEWALT', null, true, false, 61, '{"reference": "D25133KW-B5", "alimentation": "Secteur 230 V", "puissance": "800 W", "poids": "3 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000762', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-5-kg-1-250-w', 'Marteau perforateur SDS-Plus 5 kg, 1 250 W',
     '- Tension d''entrée : 220-240 V
- Fréquence : 50/60 Hz
- Puissance absorbée : 1 250 W
- Vitesse nominale : 0-850/min
- Taux d''impact : 0-4100/min
- Énergie d''impact : 3,2 j
- Poids : 5,4 kg
- Béton : 32 mm
- Acier : 13 mm
- Bois : 40 mm', 'STANLEY', null, true, false, 62, '{"alimentation": "Secteur 230 V", "puissance": "1 250 W", "poids": "5,4 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000763', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-d25033k-2-5-kg-710-w', 'Marteau perforateur SDS-Plus D25033K 2,5 kg, 710 W',
     '- Puissance absorbée : 710 W
- Vitesse à vide : 0-1550 tr/min
- Coups par minute : 0-5680 cps/min
- Energie de frappe : 0-2.4 Joules
- Poids : 2,5 kg', 'DEWALT', null, true, false, 63, '{"reference": "D25033K-QS", "alimentation": "Secteur 230 V", "puissance": "710 W", "poids": "2,5 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000764', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-sthr272-4-kg-850-w', 'Marteau perforateur SDS-Plus STHR272 4 kg, 850 W',
     '- Puissance absorbée : 850 W
- Vitesse à vide : 700 trs/min
- Coups par minute : 3400 cps/min
- Energie de frappe : 4,1 J
- Porte-outils : SDS-Plus
- Capacité de perçage max (Béton) : 26 mm
- Poids : 5,1 kg', 'STANLEY', null, true, false, 64, '{"reference": "STHR272KS-B9", "alimentation": "Secteur 230 V", "puissance": "850 W", "poids": "5,1 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000765', b, '00000000-0000-4000-8002-000000000703', 'marteau-perforateur-sds-plus-shr263-2-6-kg-800-w', 'Marteau perforateur SDS-Plus SHR263 2,6 kg, 800 W',
     '- Puissance absorbée : 800 W
- Vitesse à vide : 0-1150 trs/min
- Coups par minute : 0-4300 cps/min
- Energie de frappe : 3,4 J
- Porte-outils : SDS-Plus
- Capacité de perçage max (Bois) : 30 mm
- Capacité de perçage max (Métal) : 13 mm
- Capacité de perçage max (Béton) : 26 mm
- Poids : 2,6 kg', 'STANLEY', null, true, false, 65, '{"reference": "SHR263KC-B45", "alimentation": "Secteur 230 V", "puissance": "800 W", "poids": "2,6 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000766', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-a-table-250-mm-2-000-w-avec-pietement', 'Scie circulaire à table Ø 250 mm, 2 000 W, avec piètement',
     '- Pietement puissance : 2 000 W
- Vitesse à vide : 4800 tr/min
- Diamètre de la lame : 250 mm
- Alésage de la lame : 30 mm
- Profondeur : 650 mm
- Longueur : 680 mm
- Hauteur : 330 mm', 'DEWALT', null, true, false, 66, '{"reference": "DWE7492-QS", "alimentation": "Secteur 230 V", "puissance": "2 000 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000767', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-a-table-dw743n', 'Scie circulaire à table DW743N',
     '- ✅ Changement rapide entre les modes table et onglet
- ✅ Table en fonte d''aluminium pour une surface de travail plane et précise
- ✅ Moteur puissant de 2 000 W pour une performance de coupe optimale
- ✅ Lame de 250 mm pour une capacité de coupe importante', 'DEWALT', null, true, false, 67, '{"reference": "DW743N", "alimentation": "Secteur 230 V", "puissance": "2 000 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000768', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-radiale-d27111-305-mm-1-500-w', 'Scie circulaire radiale D27111 Ø 305 mm, 1 500 W',
     '- Puissance absorbée : 1 500 W
- Vitesse de la lame : 3000 t/min
- Diamètre de la lame : 305 mm
- Alésage de la lame : 30 mm', 'DEWALT', null, true, false, 68, '{"reference": "D27111-QS", "alimentation": "Secteur 230 V", "puissance": "1 500 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000769', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-radiale-dc777-216-mm-54-v', 'Scie circulaire radiale DC777 Ø 216 mm, 54 V',
     '- Moteur brushless xr flexvolt 54v : plus de puissance et d''autonomie
- Grande capacité de coupe : 60 mm x 270 mm à 90°
- Design classique : inspiré du principe de la scie à tirer, amélioré et mis à jour pour l''utilisateur moderne
- Base et guide usinés : conçus, usinés et contrôlés pour répondre aux plus hauts standards de précision
- Butée coulissante à gauche : graduée, pour un meilleur maintien et guidage du matériau
- Indicateur de coupe xps shadowline : permet un alignement de la lame rapide et précis, sans ajustement
- Butées positives : butées intégrés à 15°, 22,5°, 30° et 45°
- Garantie 3 ans : outils couverts par une garantie étendue, sous réserve d''enregistrement
- Système flexvolt xr 54v sans fil : puissance du filaire, liberté du sans fil
- (2) Batteries
- (1) Chargeur
- (1) Lame carbure 24 dents', 'DEWALT', null, true, false, 69, '{"alimentation": "Batterie 54 V FlexVolt", "reference": "DC777"}'::jsonb),
    ('00000000-0000-4000-8003-000000000770', b, '00000000-0000-4000-8002-000000000704', 'scie-alligator-dcs398t2-54-v', 'Scie alligator DCS398T2 54 V',
     '- Idéale pour couper les blocs d''argile de classe 20 (Poroton)
- Moteur brushless durable et puissant pour les applications les plus difficiles
- Boîtier et roulements étanches à la poussière pour une meilleure durée de vie
- Boîtier en aluminium pour un poids réduit et une excellente durabilité
- Système de changement de lame rapide et facile avec espace de rangement intégré pour réduire les temps d''arrêt
- Verrouillage de l''interrupteur pour plus de sécurité
- (2) Batteries
- (1) Chargeur
- (1) Jeu de lames carbure brique haute densité
- (1) Clé Allen', 'DEWALT', null, true, false, 70, '{"reference": "DCS398T2-QW", "alimentation": "Batterie 54 V FlexVolt"}'::jsonb),
    ('00000000-0000-4000-8003-000000000771', b, '00000000-0000-4000-8002-000000000704', 'scie-plongeante-dws520-1-300-w', 'Scie plongeante DWS520 1 300 W',
     '- ✅ Coupe plongeante pour une polyvalence maximale
- ✅ Moteur de 1 300 W pour une puissance optimale
- ✅ Rail de guidage pour une précision inégalée
- ✅ Garantie de 3 ans pour une tranquillité d''esprit', 'DEWALT', null, true, false, 71, '{"reference": "DWS520KR-QS", "alimentation": "Secteur 230 V", "puissance": "1 300 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000772', b, '00000000-0000-4000-8002-000000000704', 'tronconneuse-disque-carbure-dw872-355-mm-2-200-w', 'Tronçonneuse disque carbure DW872 Ø 355 mm, 2 200 W',
     null, 'DEWALT', null, true, false, 72, '{"reference": "DW872-QS", "alimentation": "Secteur 230 V", "puissance": "2 200 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000773', b, '00000000-0000-4000-8002-000000000704', 'scie-alligator-dwe398-1-700-w', 'Scie alligator DWE398 1 700 W',
     '- Boîtier et roulements étanches à la poussière pour une meilleure durée de vie
- Lame carbure à 39 dents permettant de couper des briques de haute densité Classe 20
- Design ergonomique, pour assurer encore plus de confort à l''utilisateur et une excellente prise en main
- Moteur puissant répondant à tous les besoins
- Construction légère en aluminium offrant une durabilité exceptionnelle
- Changement simple et rapide des lames pour une perte de temps minimale
- Vitesse constante pour des capacités de coupes optimales
- (1) Clé Allen
- (1) Jeu de lames carbure pours briques de forte densité', 'DEWALT', null, true, false, 73, '{"reference": "DWE398-QS", "alimentation": "Secteur 230 V", "puissance": "1 700 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000774', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-a-table-sst1800-254-mm-1-800-w', 'Scie circulaire à table SST1800 Ø 254 mm, 1 800 W',
     '- Puissance absorbée : 1 800 W
- Vitesse à vide : 800 rpm
- Diamètre de la lame : 254 mm
- Alésage de lame : 30 mm
- Capacité de biseau : 45°
- Capacité d''onglet : 30°-90°
- Profondeur de coupe max à 90° : 80 mm
- Profondeur de coupe max à 45° : 50 mm
- Taille max du banc : 640mmx640 mm
- Poids : 31,5 kg', 'STANLEY', null, true, false, 74, '{"reference": "SST1800-B5", "alimentation": "Secteur 230 V", "puissance": "1 800 W", "poids": "31,5 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000775', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-radiale-sm18-254-mm-1-800-w', 'Scie circulaire radiale SM18 Ø 254 mm, 1 800 W',
     '- Puissance absorbée : 1 800 W
- Vitesse à vide : 4800RPM
- Coupe transversale 0° x 0° : 90 × 305 mm
- Coupe d''onglet 45° x 0° : 90 × 205 mm
- Coupe biseautée 0° x 45° gauche : 47 × 305 mm
- Coupe biseautée 0° x 45° droite : 35 × 305 mm
- Plage de coupe d''onglet : 47°/52°
- Plage de coupe biseautée : 45°/45°
- Poids : 19,7 kg', 'STANLEY', null, true, false, 75, '{"reference": "SM18-B5", "alimentation": "Secteur 230 V", "puissance": "1 800 W", "poids": "19,7 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000776', b, '00000000-0000-4000-8002-000000000704', 'scie-sabre-dwe305pk-1-100-w', 'Scie sabre DWE305PK 1 100 W',
     '- Avec une course de lame de 29 mm, la DWE305PK a d''excellentes performances de coupe
- Changement de lame sans outil, pour une meilleure productivité
- Moteur de 1 100 W conçu pour les applications les plus difficiles
- Système de fixation de la lame 4 positions pour réaliser des coupes dans toutes les situations
- Bande cuir d''effilage avec support ajustable pour pièces concaves ou convexes
- Idéal pour l''affûtage des outils pour le travail du bois
- Découpe de palettes (avec clous)
- Découpe plongeante pour la réalisation d''ouvertures (ex : porte)
- Découpe de tuyaux métalliques
- Découpe des tuyaux et sectionnement du métal
- Construction (planchers et charpentes)
- Découpe de goulottes pour câbles électriques', 'DEWALT', null, true, false, 76, '{"reference": "DWE305PK-QS", "alimentation": "Secteur 230 V", "puissance": "1 100 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000777', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-d23700-235-mm-1-750-w', 'Scie circulaire D23700 Ø 235 mm, 1 750 W',
     '- Puissance absorbée : 1 750 W
- Vitesse à vide : 4000 tr/min
- Diamètre de la lame : 235 mm
- Profondeur de coupe à 90° : 86 mm', 'DEWALT', null, true, false, 77, '{"reference": "D23700-QS", "alimentation": "Secteur 230 V", "puissance": "1 750 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000778', b, '00000000-0000-4000-8002-000000000704', 'dejointeuse-dw46105-125-mm-1-400-w', 'Déjointeuse DW46105 125 mm, 1 400 W',
     '- Puissante 1 400 W moteur et voile permettent la collection de la poussière dangereuse
- Compatible avec les aspirateurs DEWALT grâce au système Airlock
- Carter en acier pour plus de durabilité
- Carter réglable pour une protection optimale
- Ajustement de la profondeur
- Système d''éjection de poussière élimine la majorité des débris
- Anti lock bride
- Poignée latérale anti-vibration pour améliorer la confort
- Charbons autorupteurs pour une plus grande durée de vie du moteur
- Le bras de brosse d''une seule pièce empêche la brosse
- Verrouillage de la broche', 'DEWALT', null, true, false, 78, '{"reference": "DWE46105-QS", "alimentation": "Secteur 230 V", "puissance": "1 400 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000779', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-stsm1510-254-mm-1-500-w', 'Scie circulaire STSM1510 Ø 254 mm, 1 500 W',
     null, 'STANLEY', null, true, false, 79, '{"reference": "STSM1510-B9", "alimentation": "Secteur 230 V", "puissance": "1 500 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000780', b, '00000000-0000-4000-8002-000000000704', 'tronconneuse-a-disque-d28730-355-mm-2-300-w', 'Tronçonneuse à disque D28730 Ø 355 mm, 2 300 W',
     null, 'DEWALT', null, true, false, 80, '{"alimentation": "Secteur 230 V", "puissance": "2 300 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000781', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-dwe560-185-mm-1-350-w', 'Scie circulaire DWE560 Ø 185 mm, 1 350 W',
     '- Puissance : 1 350 W
- Diamètre de lame : 185 mm (alésage de 16 mm)
- Vitesse à vide : 5500 tr/min
- Profondeur de coupe max à 90° : 65 mm
- Capacité de coupe biseautée : Jusqu''à 45° []
- Légèreté : Conception compacte qui réduit la fatigue lors des coupes prolongées
- Soufflerie intégrée : Dégage la ligne de coupe de la sciure et des débris pour une meilleure visibilité
- Extraction de poussière : Compatible avec le système d''aspiration AirLock pour un chantier propre
- Sécurité : Gâchette sécurisée et double poignée pour une prise en main stable', 'DEWALT', null, true, false, 81, '{"reference": "DWE560-QS", "alimentation": "Secteur 230 V", "puissance": "1 350 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000782', b, '00000000-0000-4000-8002-000000000704', 'tronconneuse-ssc22-355-mm-2-000-w', 'Tronçonneuse SSC22 Ø 355 mm, 2 000 W',
     '- Puissance absorbée : 2 200 W
- Vitesse à vide : 3800 trs/min
- Diamètre disque : 355 mm x 2,5 mm
- Profil carré : 115 × 115 mm
- Profil rectangulaire : 115 × 130 mm
- Cornière : 115 × 137 mm
- Profil rond : 125 mm
- Profil carré : 98 × 98 mm , Profil rond 115 mm
- Profil rectangulaire : 105 × 95 mm
- Cornière : 95 mm
- Poids : 15,5 kg', 'STANLEY', null, true, false, 82, '{"reference": "SSC22-B5", "alimentation": "Secteur 230 V", "puissance": "2 000 W", "poids": "15,5 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000783', b, '00000000-0000-4000-8002-000000000704', 'scie-circulaire-sc16-190-mm-1-600-w', 'Scie circulaire SC16 Ø 190 mm, 1 600 W',
     '- Puissance absorbée : 1 600 W
- Vitesse à vide : 5500 rpm
- Diamètre de la lame : 190 mm
- Alésage de lame : 20/30 mm
- Capacité de biseau : 45°
- Profondeur de coupe max à 90° : 65 mm
- Profondeur de coupe max à 45° : 50 mm
- Poids : 3,9 kg', 'STANLEY', null, true, false, 83, '{"reference": "SC16-B5", "alimentation": "Secteur 230 V", "puissance": "1 600 W", "poids": "3,9 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000784', b, '00000000-0000-4000-8002-000000000704', 'scie-sabre-spt900-900-w', 'Scie sabre SPT900 900 W',
     '- Puissance absorbée : 900 W
- Vitesse à vide : 0-3200 rpm
- Longueur de frappe : 28 mm
- Capacité de coupe max (Bois) : 305 mm
- Capacité de coupe max (Acier) : 75 mm
- Capacité de coupe max (PVC) : 305 mm', 'STANLEY', null, true, false, 84, '{"reference": "SPT900-B9", "alimentation": "Secteur 230 V", "puissance": "900 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000785', b, '00000000-0000-4000-8002-000000000704', 'scie-sauteuse-dwe349-650-w', 'Scie sauteuse DWE349 650 W',
     '- Forme ergonomique et compacte pour une utilisation confortable
- La vitesse variable, grâce à la molette et à l''interrupteur, permet de couper des matériaux très variés', 'DEWALT', null, true, false, 85, '{"reference": "DWE349B", "alimentation": "Secteur 230 V", "puissance": "650 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000786', b, '00000000-0000-4000-8002-000000000704', 'scie-sauteuse-sj60k-600-w', 'Scie sauteuse SJ60K 600 W',
     '- Puissance absorbée : 600 W
- Vitesse à vide : 500-3000 rpm
- Longueur de frappe : 19 mm
- Capacité biseau : 0-45°
- Action pendulen : 4
- Capacité de coupe max (Bois) : 75 mm
- Capacité de coupe max (Acier) : 6 mm
- Capacité de coupe max (Alu) : 10 mm
- Poids : 1,9 kg', 'STANLEY', null, true, false, 86, '{"reference": "SJ60K-B5", "alimentation": "Secteur 230 V", "puissance": "600 W", "poids": "1,9 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000787', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-droite-dwe4997-1-300-w-sans-charbon', 'Meuleuse droite DWE4997 1 300 W, sans charbon',
     'Meuleuse droite 1 300 W – Dewalt | DWE4997.

- Puissance : 1 300 W
- Régime à vide (tr/min) : 6200 / 25000
- Pince de serrage (mm) : 6
- Interrupteur : À glissière
- Description technique à venir', 'DEWALT', null, true, false, 87, '{"reference": "DWE4997-QS", "alimentation": "Secteur 230 V", "puissance": "1 300 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000788', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-dwe4357-125-mm-1-700-w-sans-charbon', 'Meuleuse DWE4357 Ø 125 mm, 1 700 W, sans charbon',
     null, 'DEWALT', null, true, false, 88, '{"reference": "DWE4357-QS", "alimentation": "Secteur 230 V", "puissance": "1 700 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000789', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-dwe4579-230-mm-2-600-w', 'Meuleuse DWE4579 Ø 230 mm, 2 600 W',
     '- Puissance absorbée : 2 600 W
- Vitesse à vide : 6500 tr/min
- Diamètre maxi.des disques : 230 mm
- Filetage de la broche : M14', 'DEWALT', null, true, false, 89, '{"reference": "DWE4579", "alimentation": "Secteur 230 V", "puissance": "2 600 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000790', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-dwe4559-230-mm-2-400-w', 'Meuleuse DWE4559 Ø 230 mm, 2 400 W',
     '- Uissance absorbée : 2 400 W
- Vitesse à vide en (tr/min) : 6500 tr/min
- Diamètre maxi. des disques : 230 mm
- Filetage de la broche : M14', 'DEWALT', null, true, false, 90, '{"reference": "DWE4559", "alimentation": "Secteur 230 V", "puissance": "2 400 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000791', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-dwe492-230-mm-2-200-w', 'Meuleuse DWE492 Ø 230 mm, 2 200 W',
     '- Puissance absorbée : 2 200 W
- Vitesse à vide : 6500 tr/min
- Diamètre maxi.des disques : 230 mm
- Filetage de la broche : M14', 'DEWALT', null, true, false, 91, '{"reference": "DWE492-QS", "alimentation": "Secteur 230 V", "puissance": "2 200 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000792', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-dwe4233-125-mm-1-400-w', 'Meuleuse DWE4233 Ø 125 mm, 1 400 W',
     '- Puissance absorbée : 1 400 W
- Vitesse à vide : 11 500 tr/min
- Diamètre maxi. des disques : 125 mm
- Filetage de la broche : M14', 'DEWALT', null, true, false, 92, '{"reference": "DWE4233-QS", "alimentation": "Secteur 230 V", "puissance": "1 400 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000793', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-stgl2223-230-mm-2-200-w', 'Meuleuse STGL2223 Ø 230 mm, 2 200 W',
     '- Puissance absorbée : 2 200 W
- Vitesse à vide : 6500 trs/min
- Diamètre disque maximal : 230 mm
- Filetage de la broche : M14
- Poids : 6 kg', 'STANLEY', null, true, false, 93, '{"reference": "STGL2223-B9", "alimentation": "Secteur 230 V", "puissance": "2 200 W", "poids": "6 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000794', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-dwe490-230-mm-2-000-w', 'Meuleuse DWE490 Ø 230 mm, 2 000 W',
     '- Puissance absorbée : 2 000 W
- Vitesse à vide : 6500 tr/min
- Diamètre maxi.des disques : 230 mm
- Filetage de la broche : M14', 'DEWALT', null, true, false, 94, '{"reference": "DWE490", "alimentation": "Secteur 230 V", "puissance": "2 000 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000795', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-droite-stdg5006-500-w', 'Meuleuse droite STDG5006 500 W',
     '- Puissance absorbée : 500 W
- Vitesse à vide : 30000 trs/min
- Bague de serrage : 6 mm
- Poids : 2,0 kg', 'STANLEY', null, true, false, 95, '{"reference": "STDG5006-B5", "alimentation": "Secteur 230 V", "puissance": "500 W", "poids": "2,0 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000000796', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-fatmax-fmeg222k-125-mm-1-200-w-en-coffret', 'Meuleuse FatMax FMEG222K Ø 125 mm, 1 200 W, en coffret',
     'Vitesse à vide 11000 rpm.', 'STANLEY', null, true, false, 96, '{"reference": "FMEG222K-QS", "alimentation": "Secteur 230 V", "puissance": "1 200 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000797', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-sl209-230-mm-2-000-w', 'Meuleuse SL209 Ø 230 mm, 2 000 W',
     'Vitesse à vide 6500 rpm.', 'STANLEY', null, true, false, 97, '{"reference": "SL209-B9", "alimentation": "Secteur 230 V", "puissance": "2 000 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000798', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-dwe4157-125-mm-900-w', 'Meuleuse DWE4157 Ø 125 mm, 900 W',
     '- Puissance absorbée : 900 W
- Vitesse à vide : 11 800 tr/min
- Diamètre maxi .des disques : 125 mm
- Filetage de la broche : M14', 'DEWALT', null, true, false, 98, '{"reference": "DWE4157", "alimentation": "Secteur 230 V", "puissance": "900 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000000799', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-stgs9125-125-mm-900-w', 'Meuleuse STGS9125 Ø 125 mm, 900 W',
     '- Puissance absorbée : 900 W
- Vitesse à vide : 11000 trs/min
- Diamètre disque maximal : 115/125 mm
- Filetage de la broche : M14
- Poids : 2,2 kg', 'STANLEY', null, true, false, 99, '{"reference": "STGS9125-B9", "alimentation": "Secteur 230 V", "puissance": "900 W", "poids": "2,2 kg"}'::jsonb),
    ('00000000-0000-4000-8003-000000007100', b, '00000000-0000-4000-8002-000000000705', 'meuleuse-sg7115-115-mm-750-w', 'Meuleuse SG7115 Ø 115 mm, 750 W',
     null, 'STANLEY', null, true, false, 100, '{"reference": "SG7115-B5", "alimentation": "Secteur 230 V", "puissance": "750 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007101', b, '00000000-0000-4000-8002-000000000706', 'defonceuse-dwe625kt-2-300-w', 'Défonceuse DWE625KT 2 300 W',
     'Description générale Défonceuse 2 300 W – Dewalt | DWE625KT.

- Moteur de 2 300 W pour travailler les matériaux durs et épais
- Régulateur de vitesse pour travailler avec une vitesse constante
- Dispositif pour verrouiller la plongée actionnable en gardant les mains sur les poignées
- Base avec un revêtement bakélite pour assurer une bonne glisse sur le matériau sans l''abimer
- Lampe LED pour éclairer la surface de travail
- Puissance 2 300 W
- Régime à vide 8000-20000 tr/min
- Pince de serrage 6-8-12 mm
- Diamètre de fraisage max. 50 mm
- Profondeur de plongée max. 80 mm
- Démarrage progressif oui
- Poids 5,1 kg', 'DEWALT', null, true, false, 101, '{"reference": "DWE625KT-QS", "alimentation": "Secteur 230 V", "puissance": "2 300 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007102', b, '00000000-0000-4000-8002-000000000706', 'polisseuse-dwp849x-a-vitesse-variable', 'Polisseuse DWP849X à vitesse variable',
     null, 'DEWALT', null, true, false, 102, '{"reference": "DWP849X-QS"}'::jsonb),
    ('00000000-0000-4000-8003-000000007103', b, '00000000-0000-4000-8002-000000000706', 'rabot-electrique-dw680k-600-w-2-5-mm', 'Rabot électrique DW680K 600 W, 2,5 mm',
     '- Poignée avant servant au réglage de la profondeur, graduée avec précision au 1/10ème de mm
- L''arbre porte-fers de grande dimension assure un aspect de surface excellent
- Puissant moteur pour un travail très propre, même sur des bois durs
- Poignée avant caoutchoutée assurant une bonne tenue pour plus de confort et un meilleur contrôle de l''outil', 'DEWALT', null, true, false, 103, '{"reference": "DW680K-QS", "alimentation": "Secteur 230 V", "puissance": "600 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007104', b, '00000000-0000-4000-8002-000000000706', 'defonceuse-srr1200-1-200-w', 'Défonceuse SRR1200 1 200 W',
     '- Puissance absorbée : 1 200 W
- Vitesse à vide : 8000-27000 trs/min
- Plongée : 55 mm
- Dimensions bague de serrage : 6/6,35/8 mm
- Diamètre max de coupe : 30 mm
- Poids : 4 kg', 'STANLEY', null, true, false, 104, '{"reference": "SRR1200-B5", "alimentation": "Secteur 230 V", "puissance": "1 200 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007105', b, '00000000-0000-4000-8002-000000000706', 'ponceuse-orbitale-dwe6423-125-mm', 'Ponceuse orbitale DWE6423 125 mm',
     'Ponceuse excentrique diamètre 125 mm.

- Puissance absorbée : 280 W
- Vitesse de rotation : 14000 – 24000 t/min
- Orbites/min : 7000-12000 Orb/min
- Taille de l''orbite : 2,6 mm', 'DEWALT', null, true, false, 105, '{"reference": "DWE6423-B5", "alimentation": "Secteur 230 V", "puissance": "280 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007106', b, '00000000-0000-4000-8002-000000000706', 'rabot-electrique-stpp7502-750-w-2-mm', 'Rabot électrique STPP7502 750 W, 2 mm',
     '- Puissance absorbée : 750 W
- Vitesse à vide : 16500 trs/min
- Profondeur de coupe max : 2 mm
- Profondeur de feuillure : 12 mm
- Largeur de rabotage : 82 mm
- Longueur de la semelle : 290 mm
- Poids : 2,8 kg', 'STANLEY', null, true, false, 106, '{"reference": "STPP7502-B9", "alimentation": "Secteur 230 V", "puissance": "750 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007107', b, '00000000-0000-4000-8002-000000000706', 'ponceuse-vibrante-dwe6411', 'Ponceuse vibrante DWE6411',
     '- Puissance absorbée : 230 W
- Vitesse de rotation Orbites/min : 14000 Orb/min
- Taille de l''orbite : 1,6 mm', 'DEWALT', null, true, false, 107, '{"reference": "DWE6411", "alimentation": "Secteur 230 V", "puissance": "230 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007108', b, '00000000-0000-4000-8002-000000000706', 'ponceuse-a-bande-sb90-900-w', 'Ponceuse à bande SB90 900 W',
     '- Puissance absorbée : 900 W
- Vitesse de la courroie : 240 – 380 m/min
- Taille de la courroie : 76 × 533 mm
- Taille de ponçage : 76 × 130 mm
- Poids : 2,76 kg', 'STANLEY', null, true, false, 108, '{"reference": "SB90-B5", "alimentation": "Secteur 230 V", "puissance": "900 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007109', b, '00000000-0000-4000-8002-000000000706', 'affleureuse-st55-6-mm-550-w', 'Affleureuse ST55 6 mm, 550 W',
     'Le moteur puissant de 550 W.', 'STANLEY', null, true, false, 109, '{"reference": "ST55-B5", "alimentation": "Secteur 230 V", "puissance": "550 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007110', b, '00000000-0000-4000-8002-000000000706', 'ponceuse-orbitale-ss30-125-mm-300-w', 'Ponceuse orbitale SS30 Ø 125 mm, 300 W',
     '- Puissance absorbée : 300 W
- Vitesse de rotation : 0-13000 opm
- Diamètre de l''orbite : 2 mm
- Taille de la feuille : 125 mm
- Taille du pad : 125 mm
- Poids : 1,4 kg', 'STANLEY', null, true, false, 110, '{"reference": "SS30-B5", "alimentation": "Secteur 230 V", "puissance": "300 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007111', b, '00000000-0000-4000-8002-000000000706', 'ponceuse-vibrante-stss025-1-4-220-w', 'Ponceuse vibrante STSS025 1/4 220 W',
     '- Puissance absorbée : 220 W
- Vitesse de rotation : 16000 trs/min
- Diamètre de l''orbite : 1,6 mm
- Taille de l''abrasif : 114 × 109 mm
- Poids : 1,12 kg', 'STANLEY', null, true, false, 111, '{"reference": "STSS025-B9", "alimentation": "Secteur 230 V", "puissance": "220 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007112', b, '00000000-0000-4000-8002-000000000707', 'pompe-a-graisse-sans-fil-dcgg571m1-4-ah', 'Pompe à graisse sans fil DCGG571M1 4 Ah',
     '- Ceinture épaule inclus pour transport facile
- 690 bars de pression – flux de graisse 147 g / minute
- Compatible avec les cartouches 400 ml
- Travaillez plus rapidement et plus efficacement qu''une pompe manuelle
- Valve de purge, la pompe ne se désamorce pas
- Flexible 1 m
- Peut être rempli en vrac ou utilisé avec des cartouches de graisse standard de 400g
- Lampe LED pour une luminosité maximale lors de graissage dans les espaces peu éclairés
- Filtre spécifique évitant l''entrée des poussières
- Réf : dcgg571m1-qw', 'DEWALT', null, true, false, 112, '{"reference": "DCGG571M1"}'::jsonb),
    ('00000000-0000-4000-8003-000000007113', b, '00000000-0000-4000-8002-000000000707', 'cloueuse-dpn90c-clous-de-50-a-90-mm', 'Cloueuse DPN90C, clous de 50 à 90 mm',
     '- Diamètre de la tête des clous : 2.5-3,1 mm
- Longueur des clous : 50-90 mm
- Capacité magasin : 225-300 clous
- Pression d''utilisation : 4,8 à 8,3 bar', 'DEWALT', null, true, false, 113, '{"reference": "DPN90C-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007114', b, '00000000-0000-4000-8002-000000000707', 'aspirateur-eau-et-poussiere-dcv584-batterie-ou-secteur', 'Aspirateur eau et poussière DCV584, batterie ou secteur',
     null, 'DEWALT', null, true, false, 114, '{"reference": "DCV584L-QW"}'::jsonb),
    ('00000000-0000-4000-8003-000000007115', b, '00000000-0000-4000-8002-000000000707', 'cloueuse-de-finition-dpn1850-pointes-de-15-a-55-mm', 'Cloueuse de finition DPN1850, pointes de 15 à 55 mm',
     '- Longueur des clous : 15 à 50 mm
- Diamètre des clous : 1 à 1,25 mm
- Capacité du magasin : 100 clous
- Pression d''utilisation : 4,8 à 8,3 bar', 'DEWALT', null, true, false, 115, '{"reference": "DPN1850-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007116', b, '00000000-0000-4000-8002-000000000707', 'agrafeuse-pneumatique-dpssx38-agrafes-de-12-a-40-mm', 'Agrafeuse pneumatique DPSSX38, agrafes de 12 à 40 mm',
     '- Nez anti trace pour éviter d''abimer la surface de travail
- Echappement arrière
- Réglage de la profondeur
- Agrafeuse sans nécessité d''entretien et avec une grande durée de vie
- Fonctionne sans huile afin d''éliminer tout risques d''abimer la surface de travail
- Réf:', 'DEWALT', null, true, false, 116, '{}'::jsonb),
    ('00000000-0000-4000-8003-000000007117', b, '00000000-0000-4000-8002-000000000707', 'cloueur-agrafeur-dpsb2in1-de-15-a-40-mm', 'Cloueur-agrafeur DPSB2IN1, de 15 à 40 mm',
     '- Longueur des agrafes : 15-40 mm
- Diamètre de la tête des clous : 5,6 mm
- Capacité magasin : 100 clous
- Pression d''air nécessaire : 7 bars', 'DEWALT', null, true, false, 117, '{"reference": "DPSB2IN1-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007118', b, '00000000-0000-4000-8002-000000000707', 'decapeur-numerique-d26414-2-000-w', 'Décapeur numérique D26414 2 000 W',
     '- Puissance absorbée : 2 000 W
- Débit d''air : 250 / 650 l/min
- Poids : 0,85 kg
- Température de travail : 50-600°C', 'DEWALT', null, true, false, 118, '{"reference": "D26414-QS", "alimentation": "Secteur 230 V", "puissance": "2 000 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007119', b, '00000000-0000-4000-8002-000000000707', 'decapeur-stxh2000-2-000-w', 'Décapeur STXH2000 2 000 W',
     '- Puissance absorbée : 2 000 W
- Température de travail : 50-450 / 90-600°C
- Débit d''air : 300 / 500 l/min
- Poids : 0,8 kg', 'STANLEY', null, true, false, 119, '{"alimentation": "Secteur 230 V", "puissance": "2 000 W", "reference": "STXH2000"}'::jsonb),
    ('00000000-0000-4000-8003-000000007120', b, '00000000-0000-4000-8002-000000000708', 'niveau-laser-rotatif-fatmax-rl600-lithium-ion-faisceau-rouge', 'Niveau laser rotatif FatMax RL600, lithium-ion, faisceau rouge',
     '- Plage d''utilisation (m) : 60
- Indice d''étanchéité : IP66
- Batteries : Internal Li-Ion
- Autonomie : 40 h
- Classe laser : 2', 'STANLEY', null, true, false, 120, '{"reference": "FMHT77449-1"}'::jsonb),
    ('00000000-0000-4000-8003-000000007121', b, '00000000-0000-4000-8002-000000000708', 'niveau-laser-dce089-3-360-12-v-faisceau-rouge', 'Niveau laser DCE089 3 × 360° 12 V, faisceau rouge',
     '- Type de laser : 2, Réf: DCE089D1R-QW', 'DEWALT', null, true, false, 121, '{"alimentation": "Batterie 12 V", "reference": "DCE089"}'::jsonb),
    ('00000000-0000-4000-8003-000000007122', b, '00000000-0000-4000-8002-000000000708', 'niveau-laser-stht77524-multiligne-4-verticales-et-1-horizontale-a-360', 'Niveau laser STHT77524 multiligne, 4 verticales et 1 horizontale à 360°, faisceau vert',
     '- Plage d''utilisation (m) : 20
- Plage de nivellement : 4°
- Batteries : 4 x AA
- Autonomie : 6 h
- Classe laser : 2
- Précision de la mesure sur 10m (mm) : +/-', 'STANLEY', null, true, false, 122, '{"reference": "STHT77524-1"}'::jsonb),
    ('00000000-0000-4000-8003-000000007123', b, '00000000-0000-4000-8002-000000000708', 'telemetre-optique-dw096pk', 'Télémètre optique DW096PK',
     null, 'DEWALT', null, true, false, 123, '{"reference": "DW096PK"}'::jsonb),
    ('00000000-0000-4000-8003-000000007124', b, '00000000-0000-4000-8002-000000000708', 'telemetre-optique-al32-grossissement-32', 'Télémètre optique AL32, grossissement × 32',
     '- Lorem ipsum dolor sit amet, consectetur adipisicing elit, sed do eiusmod incid
- Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquipt
- Excepteur sint occaecat cupidatat non proident, sunt in culpa
- Ipsum dolor sit amet, consectetur adipisicing elit, sed do eiusmod tempor
- Enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi
- Rem ipsum dolor sit amet, consectetur adipisicing elit, sed do eiusmod
- Nim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut', 'STANLEY', null, true, false, 124, '{"reference": "1-77-245"}'::jsonb),
    ('00000000-0000-4000-8003-000000007125', b, '00000000-0000-4000-8002-000000000708', 'telemetre-laser-dw03101-100-m-fonction-pythagore', 'Télémètre laser DW03101 100 m fonction Pythagore',
     '- Type de laser : Class 2
- Précision : +/- 1 mm/m
- Nombre de faisceaux : 1
- Visibilité en intérieur : 100 m', 'DEWALT', null, true, false, 125, '{"reference": "DW03101"}'::jsonb),
    ('00000000-0000-4000-8003-000000007126', b, '00000000-0000-4000-8002-000000000708', 'niveau-laser-dw088-en-croix-faisceau-rouge', 'Niveau laser DW088 en croix, faisceau rouge',
     null, 'DEWALT', null, true, false, 126, '{"reference": "DW088K-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007127', b, '00000000-0000-4000-8002-000000000708', 'trepied-niveau-laser-de0735-3-m', 'Trépied niveau laser DE0735 3 m',
     null, 'DEWALT', null, true, false, 127, '{"reference": "DE0735-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007128', b, '00000000-0000-4000-8002-000000000708', 'detecteur-laser-de0892g-faisceau-vert', 'Détecteur laser DE0892G, faisceau vert',
     null, 'DEWALT', null, true, false, 128, '{"reference": "DE0892G-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007129', b, '00000000-0000-4000-8002-000000000708', 'detecteur-laser-de0892-faisceau-rouge', 'Détecteur laser DE0892, faisceau rouge',
     null, 'DEWALT', null, true, false, 129, '{"reference": "DE0892-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007130', b, '00000000-0000-4000-8002-000000000708', 'niveau-laser-stht77499-cubix-vert', 'Niveau laser STHT77499 Cubix Vert',
     '- Précision de la mesure sur 10m(mm) : +/ –
- Batteries : 2 x AA
- Plage d''utilisation (m) : 16
- Indice de protection : 50', 'STANLEY', null, true, false, 130, '{"reference": "STHT77499-1"}'::jsonb),
    ('00000000-0000-4000-8003-000000007131', b, '00000000-0000-4000-8002-000000000708', 'telemetre-laser-dw03050-50-m-fonction-pythagore', 'Télémètre laser DW03050 50 m fonction Pythagore',
     null, 'DEWALT', null, true, false, 131, '{"reference": "DW03050-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007132', b, '00000000-0000-4000-8002-000000000708', 'odometre', 'Odomètre',
     '- Portée en intérieur(diamèt en m) : 9999.99
- Unité de mesure : m,dm
- Diamètre de la roue (mm) : 318', 'STANLEY', null, true, false, 132, '{"reference": "1-77-174"}'::jsonb),
    ('00000000-0000-4000-8003-000000007133', b, '00000000-0000-4000-8002-000000000708', 'mire-graduee-2-4-m-alu-de0737', 'Mire graduée 2,4 m alu DE0737',
     '- Mire télescopique ajustable jusqu''à 2,4 m de haut
- Support latéral coulissant pour montage d''un détecteur facilitant une lecture rapide et une utilisation simple
- Niveau à bulle intégré pour nivellement horizontal', 'DEWALT', null, true, false, 133, '{"reference": "DE0737-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007134', b, '00000000-0000-4000-8002-000000000708', 'telemetre-laser-fmht77165-0-50-m-fonction-pythagore', 'Télémètre laser FMHT77165-0 50 m fonction Pythagore',
     'Portée de 50 m, avec une précision de +/-1,5.

- Mm Fonctions : prises de mesures directes et
- Batterie Li-Ion : permet de réaliser jusqu''à
- Résistant à l''eau et à la poussière : IP40', 'STANLEY', null, true, false, 134, '{"reference": "FMHT77165-0"}'::jsonb),
    ('00000000-0000-4000-8003-000000007135', b, '00000000-0000-4000-8002-000000000708', 'trepied-niveau-laser-de0881t-1-84-m', 'Trépied niveau laser DE0881T 1,84 m',
     'Hauteur de trépied de 0,75 m à 1,84 m.', 'DEWALT', null, true, false, 135, '{"reference": "DE0881T-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007136', b, '00000000-0000-4000-8002-000000000708', 'mire-graduee-alu-1-2-m-a-4-m', 'Mire graduée alu 1,2 m à 4 m',
     '- Boutons à ressort : permet un verrouillage sûr et un déverrouillage rapide des sections
- Graduations au dos : pour des mesures rapides de la hauteur totale
- Repères numériques rouges : pour une lecture facile', 'DEWALT', null, true, false, 136, '{"reference": "DE0734-XJ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007137', b, '00000000-0000-4000-8002-000000000708', 'telemetre-laser-stht77032-20-m', 'Télémètre laser STHT77032 20 m',
     '- Type de mesure : Laser
- Portée : 20 m
- Précision : 3 mm
- Alimentation : Batterie, Piles', 'STANLEY', null, true, false, 137, '{"reference": "STHT1-77032"}'::jsonb),
    ('00000000-0000-4000-8003-000000007138', b, '00000000-0000-4000-8002-000000000708', 'trepied-niveau-laser-1-55-m', 'Trépied niveau laser 1,55 m',
     null, 'STANLEY', null, true, false, 138, '{"reference": "1-77-201"}'::jsonb),
    ('00000000-0000-4000-8003-000000007139', b, '00000000-0000-4000-8002-000000000708', 'testeur-dhumidite', 'Testeur d’humidité',
     '- Équipé de broches en inox filetées
- Boîtier résistant aux chocs', 'STANLEY', null, true, false, 139, '{"reference": "0-77-030"}'::jsonb),
    ('00000000-0000-4000-8003-000000007140', b, '00000000-0000-4000-8002-000000000708', 'detecteur-mural-fmht0-77407', 'Détecteur mural FMHT0-77407',
     '- Type de batterie : 9 V
- Max AC warning depth : 51 mm
- Max stud detection depth – metal : 38 mm
- Max stud detection depth – wood : 38 mm
- Détection de câbles électriques « AC » : 51 mm', 'STANLEY', null, true, false, 140, '{"reference": "FMHT0-77407"}'::jsonb),
    ('00000000-0000-4000-8003-000000007141', b, '00000000-0000-4000-8002-000000000708', 'multimetre-numerique-stht77364', 'Multimètre numérique STHT77364',
     '- Type de produit : Multimètre
- Catégorie : III
- Mode : Numérique
- Courant : 10 A
- Poids : 259 g', 'STANLEY', null, true, false, 141, '{"reference": "STHT0-77364"}'::jsonb),
    ('00000000-0000-4000-8003-000000007142', b, '00000000-0000-4000-8002-000000000708', 'equerre-menuisier-400-200-mm', 'Équerre menuisier 400 × 200 mm',
     null, 'STANLEY', null, true, false, 142, '{"reference": "1-45-687"}'::jsonb),
    ('00000000-0000-4000-8003-000000007143', b, '00000000-0000-4000-8002-000000000708', 'equerre-menuisier-300-200-mm', 'Équerre menuisier 300 × 200 mm',
     null, 'STANLEY', null, true, false, 143, '{"reference": "1-45-686"}'::jsonb),
    ('00000000-0000-4000-8003-000000007144', b, '00000000-0000-4000-8002-000000000708', 'equerre-menuisier-250-140-mm', 'Équerre menuisier 250 × 140 mm',
     '- Largeur (mm) : 250
- Longueur (mm) : 140
- Hauteur (mm) : 250', 'STANLEY', null, true, false, 144, '{"reference": "1-45-685"}'::jsonb),
    ('00000000-0000-4000-8003-000000007145', b, '00000000-0000-4000-8002-000000000708', 'pied-a-coulisse-150-mm', 'Pied à coulisse 150 mm',
     null, 'STANLEY', null, true, false, 145, '{"reference": "1-35-603"}'::jsonb),
    ('00000000-0000-4000-8003-000000007146', b, '00000000-0000-4000-8002-000000000708', 'equerre-charpentier-600-400-mm', 'Équerre charpentier 600 × 400 mm',
     null, 'STANLEY', null, true, false, 146, '{"reference": "1-45-530"}'::jsonb),
    ('00000000-0000-4000-8003-000000007147', b, '00000000-0000-4000-8002-000000000708', 'fausse-equerre-210-mm', 'Fausse équerre 210 mm',
     null, 'STANLEY', null, true, false, 147, '{"reference": "0-46-825"}'::jsonb),
    ('00000000-0000-4000-8003-000000007148', b, '00000000-0000-4000-8002-000000000708', 'kit-cordeau-traceur-30-m', 'Kit cordeau traceur 30 m',
     null, 'STANLEY', null, true, false, 148, '{"reference": "0-47-443"}'::jsonb),
    ('00000000-0000-4000-8003-000000007149', b, '00000000-0000-4000-8002-000000000708', 'metre-porte-cles-1-m', 'Mètre porte-clés 1 m',
     '- Ruban d''un mètre avec anneau porte-clés
- Boîtier ergonomique antichoc en ABS chromé
- Blocage du ruban et retour automatique', 'STANLEY', null, true, false, 149, '{"reference": "0-39-055"}'::jsonb),
    ('00000000-0000-4000-8003-000000007150', b, '00000000-0000-4000-8002-000000000709', 'coffret-de-cles-a-douilles-24-pieces-1-2', 'Coffret de clés à douilles 24 pièces 1/2″',
     null, 'STANLEY', null, true, false, 150, '{"reference": "STMT82830-1"}'::jsonb),
    ('00000000-0000-4000-8003-000000007151', b, '00000000-0000-4000-8002-000000000709', 'coffret-de-cles-a-douilles-37-pieces-1-4', 'Coffret de clés à douilles 37 pièces 1/4″',
     null, 'STANLEY', null, true, false, 151, '{"reference": "STMT82672-0"}'::jsonb),
    ('00000000-0000-4000-8003-000000007152', b, '00000000-0000-4000-8002-000000000709', 'agrafeuse-cloueuse-manuelle-6-en-1', 'Agrafeuse-cloueuse manuelle 6 en 1',
     'Accepte 6 formats de consommables :.', 'STANLEY', null, true, false, 152, '{"reference": "FMHT6-70868TR75"}'::jsonb),
    ('00000000-0000-4000-8003-000000007153', b, '00000000-0000-4000-8002-000000000709', 'caisse-a-outils-metal', 'Caisse à outils métal',
     null, 'STANLEY', null, true, false, 153, '{"reference": "1-94-738"}'::jsonb),
    ('00000000-0000-4000-8003-000000007154', b, '00000000-0000-4000-8002-000000000709', 'coffret-de-cles-a-douilles-24-pieces-dt71516', 'Coffret de clés à douilles 24 pièces DT71516',
     null, 'DEWALT', null, true, false, 154, '{"reference": "DT71516-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007155', b, '00000000-0000-4000-8002-000000000709', 'caisse-a-outils-plastique-40-cm', 'Caisse à outils plastique 40 cm',
     null, 'STANLEY', null, true, false, 155, '{"reference": "1-79-216"}'::jsonb),
    ('00000000-0000-4000-8003-000000007156', b, '00000000-0000-4000-8002-000000000709', 'pince-a-sertir-stht0-75414-220-mm', 'Pince à sertir STHT0-75414 220 mm',
     'Sertissage de cosses tubulaires de 1.5 à 6.', 'STANLEY', null, true, false, 156, '{"reference": "STHT0-75414"}'::jsonb),
    ('00000000-0000-4000-8003-000000007157', b, '00000000-0000-4000-8002-000000000709', 'cutter-stht10268-18-mm', 'Cutter STHT10268 18 mm',
     null, 'STANLEY', null, true, false, 157, '{"reference": "STHT10268-0"}'::jsonb),
    ('00000000-0000-4000-8003-000000007158', b, '00000000-0000-4000-8002-000000000709', 'cutter-stht10500-18-mm-quick-snap', 'Cutter STHT10500 18 mm Quick Snap',
     'Molette crantée intègre un mécanisme unique.', 'STANLEY', null, true, false, 158, '{"reference": "STHT10500-0"}'::jsonb),
    ('00000000-0000-4000-8003-000000007159', b, '00000000-0000-4000-8002-000000000709', 'cutter-mpo-18-mm', 'Cutter MPO 18 mm',
     null, 'STANLEY', null, true, false, 159, '{"reference": "1-10-418"}'::jsonb),
    ('00000000-0000-4000-8003-000000007160', b, '00000000-0000-4000-8002-000000000709', 'tournevis-plat-6-5-150-mm', 'Tournevis plat 6,5 × 150 mm',
     null, 'STANLEY', null, true, false, 160, '{"reference": "0-64-919"}'::jsonb),
    ('00000000-0000-4000-8003-000000007161', b, '00000000-0000-4000-8002-000000000709', 'tournevis-cruciforme-ph2-100-mm', 'Tournevis cruciforme PH2 × 100 mm',
     null, 'STANLEY', null, true, false, 161, '{"reference": "0-64-940"}'::jsonb),
    ('00000000-0000-4000-8003-000000007162', b, '00000000-0000-4000-8002-000000000710', 'adaptateur-cisaille-a-tole-pour-visseuse-a-choc', 'Adaptateur cisaille à tôle pour visseuse à choc',
     'Coupe la tôle avec moins d''effort et un meilleur contrôle.', 'DEWALT', null, true, false, 162, '{"reference": "DT70620-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007163', b, '00000000-0000-4000-8002-000000000710', 'renvoi-dangle-droit-flexible-dt20502', 'Renvoi d’angle droit flexible DT20502',
     'Description générale Renvoi D''Angle Droit et Flexible – Dewalt | DT20502.

- Engrenages longue durée – pour une durée de vie 10x plus longue
- Profondeur de tête de 38 mm – Pour une accessibilité optimale
- Résistance aux chocs – Résiste à la puissance des tournevis à percussion actuels
- Aimanté : Retient la fixation pour une utilisation à une main
- Carter métallique avec éjection rapide de l''embout – Pour la durabilité et la commodité sur tous les chantiers
- Conception brevetée de la poignée – Réduit les vibrations pour plus de confort et de contrôle
- Description technique à venir
- Description Livré avec non disponible
- Tous les produits de la marque Dewalt proviennent de chez Dewalt France
- Master outillage est distributeur officiel de la marque Dewalt', 'DEWALT', null, true, false, 163, '{"reference": "DT20502-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007164', b, '00000000-0000-4000-8002-000000000710', 'coffret-d-accessoires-dt71569-100-pieces', 'Coffret d''accessoires DT71569, 100 pièces',
     null, 'DEWALT', null, true, false, 164, '{"reference": "DT71569-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007165', b, '00000000-0000-4000-8002-000000000710', 'burin-spatule-sds-max-80-300-mm', 'Burin spatule SDS-Max 80 × 300 mm',
     '- Meulé dans un acier coupe à droite, goujure de type N, angle de pointe de 118° meulé avec précision', 'DEWALT', null, true, false, 165, '{"reference": "DT6825"}'::jsonb),
    ('00000000-0000-4000-8003-000000007166', b, '00000000-0000-4000-8002-000000000710', 'lame-de-scie-circulaire-305-mm-24-dents-alesage-30-mm', 'Lame de scie circulaire Ø 305 mm, 24 dents, alésage 30 mm',
     '- Lames de scie qualité construction extrêmement robustes, résistantes aux clous', 'DEWALT', null, true, false, 166, '{"reference": "DT1958-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007167', b, '00000000-0000-4000-8002-000000000710', 'burin-plat-hex-pour-d25961-dt6809', 'Burin plat HEX pour D25961 DT6809',
     'Matériau de la poignée Métal.', 'DEWALT', null, true, false, 167, '{"reference": "DT6809-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007168', b, '00000000-0000-4000-8002-000000000710', 'burin-pointu-hex-pour-d25961-n074468', 'Burin pointu HEX pour D25961 N074468',
     '- Forme : Pointe effilée pour concentrer la force de frappe
- Emmanchement : Hexagonal (HEX), adapté aux emmanchements lourds de type D25961
- Application : Destruction de béton, de maçonnerie ou de dalles épaisses
- Porter des équipements de protection (lunettes, gants, casque antibruit)
- Vérifier la bonne fixation du burin dans le mandrin avant de démarrer l''outil
- Lubrifier légèrement l''emmanchement pour prolonger la durée de vie du mandrin', 'DEWALT', null, true, false, 168, '{"reference": "N074468"}'::jsonb),
    ('00000000-0000-4000-8003-000000007169', b, '00000000-0000-4000-8002-000000000710', 'lame-de-scie-circulaire-235-mm-40-dents-alesage-30-mm', 'Lame de scie circulaire Ø 235 mm, 40 dents, alésage 30 mm',
     '- Tôles pleines extrêmement robustes pour chantiers de construction répondant aux exigences les plus rigoureuses
- Conçues pour une coupe rapide des bois naturels et composites ainsi que les ossatures
- Idéales pour de bons résultats de coupes simples, transversales et longitudinales', 'DEWALT', null, true, false, 169, '{"reference": "DT1955-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007170', b, '00000000-0000-4000-8002-000000000710', 'jeu-de-5-lames-de-scie-sabre-bi-m-305-mm', 'Jeu de 5 lames de scie sabre BI-M, 305 mm',
     '- Géométrie des dents optimisée pour une plus grande durée de vie et une coupe rapide
- Lames bi-métal
- Denture avec revêtement pour une meilleure résistance à la chaleur', 'DEWALT', null, true, false, 170, '{"reference": "DT2350-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007171', b, '00000000-0000-4000-8002-000000000710', 'jeu-de-5-lames-de-scie-sabre-metal-152-mm', 'Jeu de 5 lames de scie sabre métal, 152 mm',
     null, 'DEWALT', null, true, false, 171, '{"reference": "DT99553-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007172', b, '00000000-0000-4000-8002-000000000710', 'lame-de-scie-circulaire-210-mm-36-dents-alesage-30-mm', 'Lame de scie circulaire Ø 210 mm, 36 dents, alésage 30 mm',
     '- Les fentes d''expansion atténuent le bruit et les vibrations
- Les dents en carbure ultra tranchantes réduisent l''arrachement
- Angles d''affûtage optimisés pour une meilleure qualité de coupe', 'DEWALT', null, true, false, 172, '{"reference": "DT99566-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007173', b, '00000000-0000-4000-8002-000000000710', 'burin-plat-sds-max-largeur-50-mm-dt6824', 'Burin plat SDS-Max, largeur 50 mm DT6824',
     null, 'DEWALT', null, true, false, 173, '{"reference": "DT6824"}'::jsonb),
    ('00000000-0000-4000-8003-000000007174', b, '00000000-0000-4000-8002-000000000710', 'lame-de-scie-circulaire-216-mm-40-dents-alesage-30-mm', 'Lame de scie circulaire Ø 216 mm, 40 dents, alésage 30 mm',
     '- Pastilles carbure de grande taille pouvant être affûtées une quinzaine de fois
- Les fentes de dilatation découpées au laser préservent de la surchauffe et des déformations
- Fentes de dilatation limitant l''échauffement de la lame et l''empêchant de se gondoler
- Pastilles en carbure K10 adaptées aux coupes dans le bois et l''aluminium
- Pour toutes les lames de scies circulaires – Emballage individuel, quantité minimum de commande 1
- La découpe précise au laser assure un corps de lame très plat
- Les pastilles carbure K10 pour usage général conviennent pour le bois et matériaux non ferreux', 'DEWALT', null, true, false, 174, '{"reference": "DT1953-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007175', b, '00000000-0000-4000-8002-000000000710', 'lame-de-scie-circulaire-190-mm-24-dents-alesage-30-mm', 'Lame de scie circulaire Ø 190 mm, 24 dents, alésage 30 mm',
     '- Pour utilisation avec scies portables et fixes
- Rainures de dilatation remplies de résine amortissant le bruit et les vibrations', 'DEWALT', null, true, false, 175, '{"reference": "DT99562-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007176', b, '00000000-0000-4000-8002-000000000710', 'burin-plat-sds-max-xlr-dt6812', 'Burin plat SDS-Max XLR DT6812',
     '- Acier haute durabilité résistant aux chocs et minimisant le risque de casse', 'DEWALT', null, true, false, 176, '{"reference": "DT6812"}'::jsonb),
    ('00000000-0000-4000-8003-000000007177', b, '00000000-0000-4000-8002-000000000710', 'meche-pilote-dt6772-sds-max', 'Mèche pilote DT6772 SDS-Max',
     '- Permettant des trous circulaires propres dans des parpaings, des briques et le béton léger', 'DEWALT', null, true, false, 177, '{"reference": "DT6772"}'::jsonb),
    ('00000000-0000-4000-8003-000000007178', b, '00000000-0000-4000-8002-000000000710', 'meche-pour-charniere-35-mm-carbure', 'Mèche pour charnière Ø 35 mm, carbure',
     '- Convient pour le perçage des panneaux durs, du contreplaqué et des bois durs et résineux naturels
- Tige antidérapante. Tige hexagonale pour une fixation sûre dans le mandrin de perçage', 'DEWALT', null, true, false, 178, '{"reference": "DT4543-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007179', b, '00000000-0000-4000-8002-000000000710', 'coffret-de-25-embouts-dt70708', 'Coffret de 25 embouts DT70708',
     '- Les coffrets sont emboîtables les uns avec les autres
- Compatible T-STAK pour garder tous vos coffrets d''accessoires au même endroit
- Compatible avec le système T-STAK via le Caddy et le Tough Case grand format
- Pointe de l''embout optimisée pour plus de précision', 'DEWALT', null, true, false, 179, '{"reference": "DT70708-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007180', b, '00000000-0000-4000-8002-000000000710', 'meche-sds-plus-14-260-mm-4-taillants', 'Mèche SDS-Plus 14 × 260 mm, 4 taillants',
     '- L''hélice à 4 taillants maximise l''élimination des débris pour un perçage rapide et des trous nets', 'DEWALT', null, true, false, 180, '{"reference": "DT8940"}'::jsonb),
    ('00000000-0000-4000-8003-000000007181', b, '00000000-0000-4000-8002-000000000710', 'meche-diamant-12-mm-dt6042', 'Mèche diamant Ø 12 mm DT6042',
     '- Fente d''éjection facilitant la dépose du matériau ''principal'' après le perçage dans des carreaux plus profonds', 'DEWALT', null, true, false, 181, '{"reference": "DT6042-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007182', b, '00000000-0000-4000-8002-000000000710', 'jeu-de-5-lames-de-scie-sabre-bois-152-mm', 'Jeu de 5 lames de scie sabre bois, 152 mm',
     '- Acier au carbone très flexible (HCS)
- Pour bois tendres, matériaux de bois, plastiques et autre matériaux tendres
- Emmanchement universel de 1/2″', 'DEWALT', null, true, false, 182, '{"reference": "DT99554-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007183', b, '00000000-0000-4000-8002-000000000710', 'couteau-a-herbe-4-lames-dt20655', 'Couteau à herbe 4 lames DT20655',
     '- Débroussailleuse Dewalt DT20655-QZ Lame à 4 dents pour coupe-bords
- Pour nettoyer le gazon dur et les broussailles, couper les épines
- Produit DeWalt authentique
- Poids du colis : 0,46 kilogrammes', 'DEWALT', null, true, false, 183, '{"reference": "DT20655-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007184', b, '00000000-0000-4000-8002-000000000710', 'burin-gouge-sds-max-xlr-dt6826', 'Burin gouge SDS-Max XLR DT6826',
     '- Une hélice de précision pour un forage rapide, une longue durée de vie et une excellente concentricité', 'DEWALT', null, true, false, 184, '{"reference": "DT6826"}'::jsonb),
    ('00000000-0000-4000-8003-000000007185', b, '00000000-0000-4000-8002-000000000710', 'couteau-a-herbe-3-dents-250-mm-pour-debroussailleuse-dt20653', 'Couteau à herbe 3 dents, 250 mm, pour débroussailleuse DT20653',
     '- Compatible avec les débroussailleuses DEWALT XR FLEXVOLT 54 V DCM571 et DCM5712 (avec adaptateur DT20657-QZ)​
- Réf : dt20653-qz', 'DEWALT', null, true, false, 185, '{"reference": "DT20653"}'::jsonb),
    ('00000000-0000-4000-8003-000000007186', b, '00000000-0000-4000-8002-000000000710', 'jeu-de-lames-de-scie-sauteuse-dt2213', 'Jeu de lames de scie sauteuse DT2213',
     '- Longue durée de vie et contrôle ultime
- Angle des dents optimisé
- Coupe rapide et précise', 'DEWALT', null, true, false, 186, '{"reference": "DT2213-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007187', b, '00000000-0000-4000-8002-000000000710', 'jeu-de-lames-de-scie-sauteuse-dt2085', 'Jeu de lames de scie sauteuse DT2085',
     '- Entièrement conçues en acier HSS durci pour augmenter la résistance et la durabilité
- Pour toutes les lames de scie sauteuse minimum à commander (1 paquet)', 'DEWALT', null, true, false, 187, '{"reference": "DT2085-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007188', b, '00000000-0000-4000-8002-000000000710', 'burin-pointu-hex-400-sta54441', 'Burin pointu HEX 400 STA54441',
     null, 'STANLEY', null, true, false, 188, '{"reference": "STA54441"}'::jsonb),
    ('00000000-0000-4000-8003-000000007189', b, '00000000-0000-4000-8002-000000000710', 'porte-embout-pivotant-dt7505', 'Porte embout pivotant DT7505',
     '- Pour utilisation avec des perceuses avec ou sans fil
- Durée de vie 2 fois plus longue (vs lames abrasives collées haute performance)', 'DEWALT', null, true, false, 189, '{"reference": "DT7505-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007190', b, '00000000-0000-4000-8002-000000000710', 'jeu-de-lames-de-scie-sauteuse-dt2221', 'Jeu de lames de scie sauteuse DT2221',
     'Ces lames de 100 mm de long disposent d''une attache en T et offrent une durée de vie prolongée.

- Marque : DeWalt
- Référence : DT2221-QZ
- Contenu : Jeu de 3 lames
- Matériau : Bimétal (extrême robustesse et résistance accrue)
- Longueur totale : 100 mm
- Longueur de travail : 70 mm
- Type d''emmanchement : Attache en T (compatible avec la majorité des scies sauteuses du marché) [ 1 ]
- Découpe de l''aluminium (fin et épais)
- Sciage des matières plastiques
- Coupe de profilés et tuyaux
- Géométrie de dent optimisée pour limiter l''écaillage et évacuer rapidement les copeaux', 'DEWALT', null, true, false, 190, '{"reference": "DT2221-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007191', b, '00000000-0000-4000-8002-000000000710', 'adaptateur-vissage-et-boulonnage-dt7508', 'Adaptateur vissage et boulonnage DT7508',
     'Adaptateur de Vissage pour boulonneuse à chocs 1/2″ permettant l''utilisation d''embouts de vissage standard 1/4″ (PH, PZ, TORX…).

- Extrême Impact pour plus de solidité et de durabilité
- Dimension 52 mm de longueur', 'DEWALT', null, true, false, 191, '{"reference": "DT7508-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007192', b, '00000000-0000-4000-8002-000000000710', 'adaptateur-vissage-et-boulonnage-dt7512', 'Adaptateur vissage et boulonnage DT7512',
     '- Impact adaptateur visseuses 1/4″ hex à 1/2 Hex
- Pour toutes applications de vissage
- Dimension de l''empreinte : 1/2″
- Type d''empreinte : Carré extérieur
- Dimension de raccordement : 1/4″
- Profil de connexion : Six pans extérieur
- Longueur : 52 mm', 'DEWALT', null, true, false, 192, '{"reference": "DT7512-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007193', b, '00000000-0000-4000-8002-000000000710', 'feuilles-abrasives-perforees-115-115-mm-grain-120-paquet-de-10', 'Feuilles abrasives perforées 115 × 115 mm, grain 120, paquet de 10',
     '- Type : 1/4 de feuille abrasive perforée pour ponceuse vibrante
- Dimensions : 115 × 115 mm
- Grain : 120 (fin/moyen, idéal pour le ponçage de finition ou de surfaces peintes)
- Nombre de trous : 8 perforations pour l''aspiration des poussières
- Quantité : Paquet de 10 pièces
- Utilisation : Bois tendres, peintures, enduits et métaux
- Conception : Revêtement en stéarate anti-encrassement et liant résine thermorésistant', 'DEWALT', null, true, false, 193, '{"reference": "DT3023-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007194', b, '00000000-0000-4000-8002-000000000710', 'feuilles-abrasives-perforees-115-115-mm-grain-80-dt3022', 'Feuilles abrasives perforées 115 × 115 mm, grain 80 DT3022',
     '- Dimensions : 115 × 115 mm (format 1/4 de feuille)
- Perforation : 8 trous pour l''aspiration des poussières
- Grain : 80 (grain moyen, idéal pour le dégrossissage et le ponçage)
- Fixation : Système auto-agrippant (Velcro)
- Quantité : Boîte ou sachet de 10 pièces', 'DEWALT', null, true, false, 194, '{"reference": "DT3022-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007195', b, '00000000-0000-4000-8002-000000000710', 'meche-sds-plus-8-160-mm-2-taillants-dt9827', 'Mèche SDS-Plus 8 × 160 mm, 2 taillants DT9827',
     null, 'DEWALT', null, true, false, 195, '{"reference": "DT9827-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007196', b, '00000000-0000-4000-8002-000000000710', 'lame-de-scie-sauteuse-dt2083-inox', 'Lame de scie sauteuse DT2083 inox',
     'Applications Lame bi-métal pour l''inox (épaisseur 3 mm).', 'DEWALT', null, true, false, 196, '{"reference": "DT2083"}'::jsonb),
    ('00000000-0000-4000-8003-000000007197', b, '00000000-0000-4000-8002-000000000710', 'bande-abrasive-75-533-mm-grain-120-dt3629', 'Bande abrasive 75 × 533 mm, grain 120 DT3629',
     '- Tissu de support très résistant', 'DEWALT', null, true, false, 197, '{"reference": "DT3629-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007198', b, '00000000-0000-4000-8002-000000000710', 'disque-abrasif-norgrip-150-mm-6-trous-grain-180', 'Disque abrasif Norgrip Ø 150 mm, 6 trous, grain 180',
     null, 'DEWALT', null, true, false, 198, '{"reference": "DT3136-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007199', b, '00000000-0000-4000-8002-000000000710', 'disque-abrasif-norgrip-125-mm-8-trous-grain-80', 'Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 80',
     null, 'DEWALT', null, true, false, 199, '{"reference": "DT3113-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007200', b, '00000000-0000-4000-8002-000000000710', 'disque-abrasif-norgrip-125-mm-8-trous-grain-60', 'Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 60',
     '- Grain d''oxyde de zirconium résistant et durable
- Modèle de type 27 pour le meulage d''angles de 0 à 15 degrés
- Conception de type 29 pour des angles de meulage de 15 à 25 degrés', 'DEWALT', null, true, false, 200, '{"reference": "DT3112-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007201', b, '00000000-0000-4000-8002-000000000710', 'embout-ph2-50-mm', 'Embout PH2, 50 mm',
     null, 'STANLEY', null, true, false, 201, '{}'::jsonb),
    ('00000000-0000-4000-8003-000000007202', b, '00000000-0000-4000-8002-000000000710', 'disque-abrasif-norgrip-125-mm-8-trous-grain-120', 'Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 120',
     '- Support robuste et flexible', 'DEWALT', null, true, false, 202, '{"reference": "DT3115-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007203', b, '00000000-0000-4000-8002-000000000710', 'disque-abrasif-norgrip-125-mm-8-trous-grain-180', 'Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 180',
     null, 'DEWALT', null, true, false, 203, '{"reference": "DT3116-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007204', b, '00000000-0000-4000-8002-000000000710', 'disque-abrasif-norgrip-125-mm-8-trous-grain-240', 'Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 240',
     '- Support robuste et flexible', 'DEWALT', null, true, false, 204, '{"reference": "DT3117-QZ"}'::jsonb),
    ('00000000-0000-4000-8003-000000007205', b, '00000000-0000-4000-8002-000000000711', 'tondeuse-a-gazon-dcm564p-2-18-v', 'Tondeuse à gazon DCM564P 2 × 18 V',
     null, 'DEWALT', null, true, false, 205, '{"reference": "DCMW564P2-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000007206', b, '00000000-0000-4000-8002-000000000711', 'tronconneuse-a-chaine-dcm565-guide-de-30-cm-18-v-5-ah', 'Tronçonneuse à chaîne DCM565, guide de 30 cm, 18 V, 5 Ah',
     null, 'DEWALT', null, true, false, 206, '{"reference": "DCM565P1-QW", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000007207', b, '00000000-0000-4000-8002-000000000711', 'souffleur-sans-fil-dcmbl562p1-18-v', 'Souffleur sans fil DCMBL562P1 18 V',
     '- Concentrateur compatible avec la conception du ventilateur axial', 'DEWALT', null, true, false, 207, '{"reference": "DT40257-QZ", "alimentation": "Batterie 18 V"}'::jsonb),
    ('00000000-0000-4000-8003-000000007208', b, '00000000-0000-4000-8002-000000000711', 'aspirateur-souffleur-stpt600-600-w', 'Aspirateur souffleur STPT600 600 W',
     '- Puissance absorbée : 600 W
- Débit d''air : 3,5 Ah/min
- Vitesse à vide : 0,16 rpm
- Poids : 1,7 kg', 'STANLEY', null, true, false, 208, '{"reference": "STPT600-B9", "alimentation": "Secteur 230 V", "puissance": "600 W"}'::jsonb),
    ('00000000-0000-4000-8003-000000007209', b, '00000000-0000-4000-8002-000000000711', 'fil-de-debroussailleuse-dt20650-15-2-m', 'Fil de débroussailleuse DT20650 15,2 m',
     '- Accessoire d''origine Dewalt
- Convient pour une utilisation avec le coupe-bordures DCM561P1/DCM561PB', 'DEWALT', null, true, false, 209, '{"reference": "DT20650-QZ"}'::jsonb);

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, prix_barre_millimes, stock, position) values
    (b, '00000000-0000-4000-8003-000000000701', 'DCD796P2', '{}', 1962251, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000000702', 'DCH253M2-QW', '{}', 2119296, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000000703', 'DCS565P2-QW', '{}', 2356884, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000000704', 'DCF887D2-QW', '{}', 1661419, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000000705', 'DCG405P2', '{}', 2372698, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000000706', 'DCMST561N1', '{}', 1906576, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000707', 'DCLE34031D1-QW', '{}', 2922326, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000000708', 'DCD805E2T-QW', '{}', 2035645, null, 8, 1),
    (b, '00000000-0000-4000-8003-000000000709', 'DCF900NT_XJ', '{}', 3468233, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000710', 'DCS575T2-QW', '{}', 2100751, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000000711', 'DCH481X2-QW', '{}', 4874441, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000000712', 'DCS690X2-QW', '{}', 3938181, null, 10, 1),
    (b, '00000000-0000-4000-8003-000000000713', 'FMHT1-77357', '{}', 2126244, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000000714', 'FME190-QS', '{}', 864385, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000000715', 'DCM563P1-QW', '{}', 1491495, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000716', 'DW03201-XJ', '{}', 2142953, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000000717', 'DWE1622K', '{}', 5274983, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000000718', 'DCD996P2-QW', '{}', 2501678, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000000719', 'DCF892P2T-QW', '{}', 2484153, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000000720', 'DCD796D2PK-QW', '{}', 1938247, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000000721', 'DCD791P2-QW', '{}', 1857688, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000000722', 'DCD791D2-QW', '{}', 1690370, null, 10, 1),
    (b, '00000000-0000-4000-8003-000000000723', 'DCD703', '{}', 1679334, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000000724', 'DW294-QS', '{}', 1632978, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000000725', 'DW292-QS', '{}', 1596929, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000000726', 'DCF620D2-QW', '{}', 1516985, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000000727', 'DCF620D2K-QW', '{}', 1400916, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000000728', 'DCD778S2-GB', '{}', 1400049, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000000729', 'D21570K-QS', '{}', 1339812, null, 10, 1),
    (b, '00000000-0000-4000-8003-000000000730', 'DCF813D2-QW', '{}', 1149258, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000731', 'DCF815D2-QW', '{}', 1059644, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000000732', 'SBH20S2K-B5', '{}', 994662, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000733', 'DW268K-QS', '{}', 973313, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000000734', 'DCD776C2-QW', '{}', 972482, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000000735', 'DCD771C2-QW', '{}', 907798, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000000736', 'SCD20S2K-B5', '{}', 804975, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000000737', 'DCD700C2-B5', '{}', 635396, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000000738', 'SBD20S2K-B5', '{}', 510253, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000739', 'DWD024-QS', '{}', 465233, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000000740', 'SCD121S2K', '{}', 350000, 715000, 17, 1),
    (b, '00000000-0000-4000-8003-000000000741', 'STDH8013K-B5', '{}', 320000, 363533, 17, 1),
    (b, '00000000-0000-4000-8003-000000000742', 'STDR5206-B9', '{}', 305658, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000000743', 'SDH600-B9', '{}', 209000, 236969, 23, 1),
    (b, '00000000-0000-4000-8003-000000000744', 'D21585', '{}', 13553000, 15945000, 12, 1),
    (b, '00000000-0000-4000-8003-000000000745', 'D21583K', '{}', 11760184, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000000746', 'D25981-QS', '{}', 7384018, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000000747', 'D25961K-QS', '{}', 5767785, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000000748', 'D25773K-QS', '{}', 4219683, null, 10, 1),
    (b, '00000000-0000-4000-8003-000000000749', 'D25951K-QS', '{}', 3962595, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000750', 'D25733K-QS', '{}', 3881913, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000000751', 'D25614K-QS', '{}', 3765441, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000000752', 'DCH323T2-QW', '{}', 3743327, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000000753', 'D25902K-QS', '{}', 3702856, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000000754', 'D25899K-QS', '{}', 3608627, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000000755', 'D25892K-B5', '{}', 3042400, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000000756', 'D25481K-QS', '{}', 3024919, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000000757', 'D25810K-QS', '{}', 2232556, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000000758', 'STHM10K-B9', '{}', 1669023, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000000759', 'DCH133M1-QW', '{}', 1619280, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000760', 'D25134K-QS', '{}', 1420098, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000000761', 'D25133KW-B5', '{}', 970386, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000000762', 'DWT-3257', '{}', 899724, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000000763', 'D25033K-QS', '{}', 831019, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000000764', 'STHR272KS-B9', '{}', 709012, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000000765', 'SHR263KC-B45', '{}', 619000, 701849, 15, 1),
    (b, '00000000-0000-4000-8003-000000000766', 'DWE7492-QS', '{}', 4700085, null, 8, 1),
    (b, '00000000-0000-4000-8003-000000000767', 'DW743N', '{}', 4389533, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000000768', 'D27111-QS', '{}', 3628103, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000000769', 'DC777', '{}', 3382705, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000770', 'DCS398T2-QW', '{}', 3256013, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000000771', 'DWS520KR-QS', '{}', 2594634, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000000772', 'DW872-QS', '{}', 2391646, null, 10, 1),
    (b, '00000000-0000-4000-8003-000000000773', 'DWE398-QS', '{}', 2092915, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000000774', 'SST1800-B5', '{}', 1928616, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000000775', 'SM18-B5', '{}', 1884782, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000000776', 'DWE305PK-QS', '{}', 1677093, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000000777', 'D23700-QS', '{}', 1652935, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000000778', 'DWE46105-QS', '{}', 1431614, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000000779', 'STSM1510-B9', '{}', 1139410, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000000780', 'DWT-7090', '{}', 904705, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000781', 'DWE560-QS', '{}', 729600, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000000782', 'SSC22-B5', '{}', 713197, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000000783', 'SC16-B5', '{}', 623682, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000000784', 'SPT900-B9', '{}', 597179, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000000785', 'DWE349B', '{}', 530421, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000000786', 'SJ60K-B5', '{}', 420156, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000000787', 'DWE4997-QS', '{}', 1744979, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000788', 'DWE4357-QS', '{}', 1285592, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000000789', 'DWE4579', '{}', 1028818, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000000790', 'DWE4559', '{}', 822560, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000000791', 'DWE492-QS', '{}', 679694, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000000792', 'DWE4233-QS', '{}', 559467, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000000793', 'STGL2223-B9', '{}', 544629, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000000794', 'DWE490', '{}', 538988, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000000795', 'STDG5006-B5', '{}', 477960, null, 10, 1),
    (b, '00000000-0000-4000-8003-000000000796', 'FMEG222K-QS', '{}', 430000, 490151, 16, 1),
    (b, '00000000-0000-4000-8003-000000000797', 'SL209-B9', '{}', 385000, 438117, 24, 1),
    (b, '00000000-0000-4000-8003-000000000798', 'DWE4157', '{}', 380164, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000000799', 'STGS9125-B9', '{}', 337696, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000007100', 'SG7115-B5', '{}', 227102, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007101', 'DWE625KT-QS', '{}', 2843199, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007102', 'DWP849X-QS', '{}', 1005713, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000007103', 'DW680K-QS', '{}', 958664, null, 10, 1),
    (b, '00000000-0000-4000-8003-000000007104', 'SRR1200-B5', '{}', 804175, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007105', 'DWE6423-B5', '{}', 589383, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000007106', 'STPP7502-B9', '{}', 573197, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000007107', 'DWE6411', '{}', 519183, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000007108', 'SB90-B5', '{}', 454543, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000007109', 'ST55-B5', '{}', 357618, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000007110', 'SS30-B5', '{}', 306248, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000007111', 'STSS025-B9', '{}', 230815, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007112', 'DCGG571M1', '{}', 2227382, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000007113', 'DPN90C-XJ', '{}', 2041177, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000007114', 'DCV584L-QW', '{}', 1591881, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007115', 'DPN1850-XJ', '{}', 817874, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000007116', 'DWT-10591', '{}', 761433, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007117', 'DPSB2IN1-XJ', '{}', 654069, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007118', 'D26414-QS', '{}', 356006, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007119', 'STXH2000', '{}', 149932, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007120', 'FMHT77449-1', '{}', 3762651, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000007121', 'DCE089', '{}', 2342869, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007122', 'STHT77524-1', '{}', 2047323, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000007123', 'DW096PK', '{}', 2026505, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000007124', '1-77-245', '{}', 1901736, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007125', 'DW03101', '{}', 1064691, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000007126', 'DW088K-XJ', '{}', 927901, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000007127', 'DE0735-XJ', '{}', 881071, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000007128', 'DE0892G-XJ', '{}', 662754, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000007129', 'DE0892-XJ', '{}', 536120, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007130', 'STHT77499-1', '{}', 478977, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007131', 'DW03050-XJ', '{}', 476490, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007132', '1-77-174', '{}', 361907, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000007133', 'DE0737-XJ', '{}', 330821, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000007134', 'FMHT77165-0', '{}', 309814, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000007135', 'DE0881T-XJ', '{}', 277431, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007136', 'DE0734-XJ', '{}', 275650, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007137', 'STHT1-77032', '{}', 207000, 237976, 19, 1),
    (b, '00000000-0000-4000-8003-000000007138', '1-77-201', '{}', 186842, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000007139', '0-77-030', '{}', 183059, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007140', 'FMHT0-77407', '{}', 129336, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007141', 'STHT0-77364', '{}', 111295, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000007142', '1-45-687', '{}', 103896, null, 13, 1),
    (b, '00000000-0000-4000-8003-000000007143', '1-45-686', '{}', 85935, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000007144', '1-45-685', '{}', 76852, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007145', '1-35-603', '{}', 65027, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000007146', '1-45-530', '{}', 42772, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000007147', '0-46-825', '{}', 31765, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007148', '0-47-443', '{}', 25390, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000007149', '0-39-055', '{}', 10085, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007150', 'STMT82830-1', '{}', 324662, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000007151', 'STMT82672-0', '{}', 199143, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007152', 'FMHT6-70868TR75', '{}', 161561, null, 23, 1),
    (b, '00000000-0000-4000-8003-000000007153', '1-94-738', '{}', 150000, 174485, 22, 1),
    (b, '00000000-0000-4000-8003-000000007154', 'DT71516-QZ', '{}', 117581, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000007155', '1-79-216', '{}', 95265, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007156', 'STHT0-75414', '{}', 32308, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007157', 'STHT10268-0', '{}', 27777, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000007158', 'STHT10500-0', '{}', 24817, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000007159', '1-10-418', '{}', 19281, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007160', '0-64-919', '{}', 11474, null, 11, 1),
    (b, '00000000-0000-4000-8003-000000007161', '0-64-940', '{}', 10440, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007162', 'DT70620-QZ', '{}', 335158, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007163', 'DT20502-QZ', '{}', 214093, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007164', 'DT71569-QZ', '{}', 159332, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000007165', 'DT6825', '{}', 139658, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007166', 'DT1958-QZ', '{}', 134677, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000007167', 'DT6809-QZ', '{}', 128739, null, 14, 1),
    (b, '00000000-0000-4000-8003-000000007168', 'N074468', '{}', 109001, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000007169', 'DT1955-QZ', '{}', 102844, null, 8, 1),
    (b, '00000000-0000-4000-8003-000000007170', 'DT2350-QZ', '{}', 99515, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000007171', 'DT99553-QZ', '{}', 95191, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000007172', 'DT99566-QZ', '{}', 90896, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007173', 'DT6824', '{}', 89288, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007174', 'DT1953-QZ', '{}', 80400, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000007175', 'DT99562-QZ', '{}', 78411, null, 8, 1),
    (b, '00000000-0000-4000-8003-000000007176', 'DT6812', '{}', 76370, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007177', 'DT6772', '{}', 76258, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007178', 'DT4543-QZ', '{}', 74888, null, 12, 1),
    (b, '00000000-0000-4000-8003-000000007179', 'DT70708-QZ', '{}', 74858, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007180', 'DT8940', '{}', 73301, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007181', 'DT6042-QZ', '{}', 71815, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007182', 'DT99554-QZ', '{}', 65156, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007183', 'DT20655-QZ', '{}', 64777, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007184', 'DT6826', '{}', 63318, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000007185', 'DT20653', '{}', 63300, null, 0, 1),
    (b, '00000000-0000-4000-8003-000000007186', 'DT2213-QZ', '{}', 60415, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000007187', 'DT2085-QZ', '{}', 57276, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007188', 'STA54441', '{}', 55031, null, 24, 1),
    (b, '00000000-0000-4000-8003-000000007189', 'DT7505-QZ', '{}', 35123, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007190', 'DT2221-QZ', '{}', 31866, null, 6, 1),
    (b, '00000000-0000-4000-8003-000000007191', 'DT7508-QZ', '{}', 28022, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000007192', 'DT7512-QZ', '{}', 26092, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007193', 'DT3023-QZ', '{}', 14833, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007194', 'DT3022-QZ', '{}', 14833, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000007195', 'DT9827-QZ', '{}', 13552, null, 16, 1),
    (b, '00000000-0000-4000-8003-000000007196', 'DT2083', '{}', 7990, null, 19, 1),
    (b, '00000000-0000-4000-8003-000000007197', 'DT3629-QZ', '{}', 5430, null, 7, 1),
    (b, '00000000-0000-4000-8003-000000007198', 'DT3136-QZ', '{}', 2783, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007199', 'DT3113-QZ', '{}', 2676, null, 18, 1),
    (b, '00000000-0000-4000-8003-000000007200', 'DT3112-QZ', '{}', 2658, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000007201', 'DWT-3256', '{}', 2509, null, 21, 1),
    (b, '00000000-0000-4000-8003-000000007202', 'DT3115-QZ', '{}', 2359, null, 0, 1),
    (b, '00000000-0000-4000-8003-000000007203', 'DT3116-QZ', '{}', 2196, null, 15, 1),
    (b, '00000000-0000-4000-8003-000000007204', 'DT3117-QZ', '{}', 2152, null, 20, 1),
    (b, '00000000-0000-4000-8003-000000007205', 'DCMW564P2-QW', '{}', 3320008, null, 9, 1),
    (b, '00000000-0000-4000-8003-000000007206', 'DCM565P1-QW', '{}', 1893117, null, 8, 1),
    (b, '00000000-0000-4000-8003-000000007207', 'DT40257-QZ', '{}', 1466675, null, 22, 1),
    (b, '00000000-0000-4000-8003-000000007208', 'STPT600-B9', '{}', 288675, null, 17, 1),
    (b, '00000000-0000-4000-8003-000000007209', 'DT20650-QZ', '{}', 14484, null, 12, 1);

  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position) values
    (b, '00000000-0000-4000-8003-000000000701', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd796p2-18-v-5-ah-sans-charbon-1000.webp', 'DEWALT Perceuse-visseuse à percussion DCD796P2 18 V, 5 Ah, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000702', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-dch253m2-18-v-4-ah-24-mm-1000.webp', 'DEWALT Marteau perforateur SDS-Plus DCH253M2 18 V, 4 Ah, 24 mm', 1),
    (b, '00000000-0000-4000-8003-000000000703', 'dewalt-tunisie/produits/scie-circulaire-dcs565p2-165-mm-18-v-5-ah-1000.webp', 'DEWALT Scie circulaire DCS565P2 Ø 165 mm, 18 V, 5 Ah', 1),
    (b, '00000000-0000-4000-8003-000000000704', 'dewalt-tunisie/produits/visseuse-a-choc-dcf887-18-v-sans-charbon-812.webp', 'DEWALT Visseuse à choc DCF887 18 V, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000705', 'dewalt-tunisie/produits/meuleuse-sans-fil-125-mm-18-v-5-ah-dcg405p2-616.webp', 'DEWALT Meuleuse sans fil Ø 125 mm, 18 V, 5 Ah DCG405P2', 1),
    (b, '00000000-0000-4000-8003-000000000706', 'dewalt-tunisie/produits/debroussailleuse-dcmst561n1-18-v-5-ah-728.webp', 'DEWALT Débroussailleuse DCMST561N1 18 V, 5 Ah', 1),
    (b, '00000000-0000-4000-8003-000000000707', 'dewalt-tunisie/produits/niveau-laser-dcle34031d1-3-360-18-v-faisceau-vert-616.webp', 'DEWALT Niveau laser DCLE34031D1 3 × 360° 18 V, faisceau vert', 1),
    (b, '00000000-0000-4000-8003-000000000708', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd805-18-v-powerstack-sans-charbon-380.webp', 'DEWALT Perceuse-visseuse à percussion DCD805 18 V PowerStack sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000709', 'dewalt-tunisie/produits/boulonneuse-a-choc-dcf900-18-v-5-ah-sans-charbon-1396-nm-616.webp', 'DEWALT Boulonneuse à choc DCF900 18 V, 5 Ah, sans charbon, 1396 Nm', 1),
    (b, '00000000-0000-4000-8003-000000000710', 'dewalt-tunisie/produits/scie-circulaire-dcs575t2-190-mm-54-v-812.webp', 'DEWALT Scie circulaire DCS575T2 Ø 190 mm, 54 V', 1),
    (b, '00000000-0000-4000-8003-000000000711', 'dewalt-tunisie/produits/marteau-perforateur-sds-max-dch481-54-v-5-kg-696.webp', 'DEWALT Marteau perforateur SDS-Max DCH481 54 V, 5 kg', 1),
    (b, '00000000-0000-4000-8003-000000000712', 'dewalt-tunisie/produits/decoupeuse-dcs690-beton-et-metal-812.webp', 'DEWALT Découpeuse DCS690 béton et métal', 1),
    (b, '00000000-0000-4000-8003-000000000713', 'dewalt-tunisie/produits/niveau-laser-fmht1-77357-3-360-faisceau-rouge-616.webp', 'STANLEY Niveau laser FMHT1-77357 3 × 360°, faisceau rouge', 1),
    (b, '00000000-0000-4000-8003-000000000714', 'dewalt-tunisie/produits/malaxeur-fatmax-fme190-1-600-w-1000.webp', 'STANLEY Malaxeur FatMax FME190 1 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000715', 'dewalt-tunisie/produits/taille-haie-dcm563p1-18-v-5-ah-616.webp', 'DEWALT Taille-haie DCM563P1 18 V, 5 Ah', 1),
    (b, '00000000-0000-4000-8003-000000000716', 'dewalt-tunisie/produits/telemetre-laser-dw03201-200-m-camera-et-bluetooth-616.webp', 'DEWALT Télémètre laser DW03201 200 m caméra et Bluetooth', 1),
    (b, '00000000-0000-4000-8003-000000000717', 'dewalt-tunisie/produits/perceuse-magnetique-dwe1622k-572.webp', 'DEWALT Perceuse magnétique DWE1622K', 1),
    (b, '00000000-0000-4000-8003-000000000718', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd996-18-v-sans-charbon-616.webp', 'DEWALT Perceuse-visseuse à percussion DCD996 18 V, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000719', 'dewalt-tunisie/produits/boulonneuse-a-choc-dcf892p2-18-v-5-ah-sans-charbon-616.webp', 'DEWALT Boulonneuse à choc DCF892P2 18 V, 5 Ah, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000720', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd796-18-v-sans-charbon-408.webp', 'DEWALT Perceuse-visseuse à percussion DCD796 18 V, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000721', 'dewalt-tunisie/produits/perceuse-visseuse-dcd791p2-18-v-5-ah-sans-charbon-928.webp', 'DEWALT Perceuse-visseuse DCD791P2 18 V, 5 Ah, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000722', 'dewalt-tunisie/produits/perceuse-visseuse-dcd791d2-18-v-sans-charbon-616.webp', 'DEWALT Perceuse-visseuse DCD791D2 18 V, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000723', 'dewalt-tunisie/produits/perceuse-visseuse-dcd703-12-v-3-ah-4-tetes-sans-charbon-616.webp', 'DEWALT Perceuse-visseuse DCD703 12 V, 3 Ah 4 têtes sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000724', 'dewalt-tunisie/produits/boulonneuse-a-choc-dw294-3-4-710-w-440-nm-812.webp', 'DEWALT Boulonneuse à choc DW294 3/4″ 710 W, 440 Nm', 1),
    (b, '00000000-0000-4000-8003-000000000725', 'dewalt-tunisie/produits/boulonneuse-a-choc-dw292-1-2-710-w-440-nm-812.webp', 'DEWALT Boulonneuse à choc DW292 1/2″ 710 W, 440 Nm', 1),
    (b, '00000000-0000-4000-8003-000000000726', 'dewalt-tunisie/produits/visseuse-placo-dcf620d2-18-v-812.webp', 'DEWALT Visseuse placo DCF620D2 18 V', 1),
    (b, '00000000-0000-4000-8003-000000000727', 'dewalt-tunisie/produits/visseuse-placo-dcf620d2k-18-v-744.webp', 'DEWALT Visseuse placo DCF620D2K 18 V', 1),
    (b, '00000000-0000-4000-8003-000000000728', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd778-18-v-sans-charbon-1000.webp', 'DEWALT Perceuse-visseuse à percussion DCD778, 18 V, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000729', 'dewalt-tunisie/produits/perceuse-a-percussion-d21570-mandrin-16-mm-1-300-w-348.webp', 'DEWALT Perceuse à percussion D21570 mandrin 16 mm, 1 300 W', 1),
    (b, '00000000-0000-4000-8003-000000000730', 'dewalt-tunisie/produits/boulonneuse-a-choc-dcf813-10-8-v-2-ah-812.webp', 'DEWALT Boulonneuse à choc DCF813 10,8 V, 2 Ah', 1),
    (b, '00000000-0000-4000-8003-000000000731', 'dewalt-tunisie/produits/visseuse-a-choc-dcf815-10-8-v-2-ah-928.webp', 'DEWALT Visseuse à choc DCF815 10,8 V, 2 Ah', 1),
    (b, '00000000-0000-4000-8003-000000000732', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-sbh20-18-v-sans-charbon-812.webp', 'STANLEY Perceuse-visseuse à percussion SBH20 18 V, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000733', 'dewalt-tunisie/produits/visseuse-dw268k-bois-metal-et-plastique-532.webp', 'DEWALT Visseuse DW268K bois, métal et plastique', 1),
    (b, '00000000-0000-4000-8003-000000000734', 'dewalt-tunisie/produits/perceuse-visseuse-a-percussion-dcd776-18-v-812.webp', 'DEWALT Perceuse-visseuse à percussion DCD776, 18 V', 1),
    (b, '00000000-0000-4000-8003-000000000735', 'dewalt-tunisie/produits/perceuse-visseuse-dcd771s2-18-v-1000.webp', 'DEWALT Perceuse-visseuse DCD771S2, 18 V', 1),
    (b, '00000000-0000-4000-8003-000000000736', 'dewalt-tunisie/produits/perceuse-visseuse-scd20s2-18-v-812.webp', 'STANLEY Perceuse-visseuse SCD20S2 18 V', 1),
    (b, '00000000-0000-4000-8003-000000000737', 'dewalt-tunisie/produits/perceuse-visseuse-dcd700c2-12-v-812.webp', 'DEWALT Perceuse-visseuse DCD700C2 12 V', 1),
    (b, '00000000-0000-4000-8003-000000000737', 'dewalt-tunisie/produits/perceuse-visseuse-dcd700c2-12-v-2-812.webp', 'DEWALT Perceuse-visseuse DCD700C2 12 V, vue 2', 2),
    (b, '00000000-0000-4000-8003-000000000738', 'dewalt-tunisie/produits/perceuse-visseuse-sbd20-18-v-sans-charbon-580.webp', 'STANLEY Perceuse-visseuse SBD20 18 V, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000739', 'dewalt-tunisie/produits/perceuse-a-percussion-dw024-mandrin-13-mm-750-w-812.webp', 'DEWALT Perceuse à percussion DW024 mandrin 13 mm, 750 W', 1),
    (b, '00000000-0000-4000-8003-000000000740', 'dewalt-tunisie/produits/perceuse-visseuse-compacte-scd121s2k-12-v-lithium-ion-812.webp', 'STANLEY Perceuse-visseuse compacte SCD121S2K, 12 V lithium-ion', 1),
    (b, '00000000-0000-4000-8003-000000000741', 'dewalt-tunisie/produits/perceuse-a-percussion-stdh8013-mandrin-13-mm-800-w-544.webp', 'STANLEY Perceuse à percussion STDH8013 mandrin 13 mm, 800 W', 1),
    (b, '00000000-0000-4000-8003-000000000742', 'dewalt-tunisie/produits/visseuse-placo-stdr5206-520-w-812.webp', 'STANLEY Visseuse placo STDR5206 520 W', 1),
    (b, '00000000-0000-4000-8003-000000000743', 'dewalt-tunisie/produits/perceuse-a-percussion-sdh600-mandrin-13-mm-600-w-812.webp', 'STANLEY Perceuse à percussion SDH600 mandrin 13 mm, 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000744', 'dewalt-tunisie/produits/carotteuse-diamant-d21585-300-mm-976.webp', 'DEWALT Carotteuse diamant D21585 Ø 300 mm', 1),
    (b, '00000000-0000-4000-8003-000000000745', 'dewalt-tunisie/produits/carotteuse-diamant-d21583-202-mm-564.webp', 'DEWALT Carotteuse diamant D21583 Ø 202 mm', 1),
    (b, '00000000-0000-4000-8003-000000000746', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25981-31-kg-2-100-w-812.webp', 'DEWALT Marteau piqueur SDS-Max D25981, 31 kg, 2 100 W', 1),
    (b, '00000000-0000-4000-8003-000000000747', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25961-16-kg-1-600-w-812.webp', 'DEWALT Marteau piqueur SDS-Max D25961 16 kg, 1 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000747', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25961-16-kg-1-600-w-2-812.webp', 'DEWALT Marteau piqueur SDS-Max D25961 16 kg, 1 600 W, vue 2', 2),
    (b, '00000000-0000-4000-8003-000000000748', 'dewalt-tunisie/produits/marteau-perforateur-sds-max-d25773-11-kg-1-700-w-812.webp', 'DEWALT Marteau perforateur SDS-Max D25773 11 kg, 1 700 W', 1),
    (b, '00000000-0000-4000-8003-000000000748', 'dewalt-tunisie/produits/marteau-perforateur-sds-max-d25773-11-kg-1-700-w-2-812.webp', 'DEWALT Marteau perforateur SDS-Max D25773 11 kg, 1 700 W, vue 2', 2),
    (b, '00000000-0000-4000-8003-000000000749', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25951-13-kg-1-600-w-812.webp', 'DEWALT Marteau piqueur SDS-Max D25951 13 kg, 1 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000750', 'dewalt-tunisie/produits/marteau-perforateur-sds-max-d25733-8-kg-1-600-w-812.webp', 'DEWALT Marteau perforateur SDS-Max D25733 8 kg, 1 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000751', 'dewalt-tunisie/produits/marteau-perforateur-sds-max-d25614-7-kg-1-350-w-812.webp', 'DEWALT Marteau perforateur SDS-Max D25614 7 kg, 1 350 W', 1),
    (b, '00000000-0000-4000-8003-000000000752', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-dch323-54-v-28-mm-616.webp', 'DEWALT Marteau perforateur SDS-Plus DCH323 54 V, 28 mm', 1),
    (b, '00000000-0000-4000-8003-000000000753', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25902-11-kg-1-550-w-812.webp', 'DEWALT Marteau piqueur SDS-Max D25902 11 kg, 1 550 W', 1),
    (b, '00000000-0000-4000-8003-000000000754', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25899-10-kg-1-500-w-812.webp', 'DEWALT Marteau piqueur SDS-Max D25899 10 kg, 1 500 W', 1),
    (b, '00000000-0000-4000-8003-000000000755', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25892-10-kg-1-700-w-812.webp', 'DEWALT Marteau piqueur SDS-Max D25892 10 kg, 1 700 W', 1),
    (b, '00000000-0000-4000-8003-000000000755', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25892-10-kg-1-700-w-2-812.webp', 'DEWALT Marteau piqueur SDS-Max D25892 10 kg, 1 700 W, vue 2', 2),
    (b, '00000000-0000-4000-8003-000000000756', 'dewalt-tunisie/produits/marteau-perforateur-sds-max-d25481k-6-kg-1-050-w-812.webp', 'DEWALT Marteau perforateur SDS-Max D25481K 6 kg, 1 050 W', 1),
    (b, '00000000-0000-4000-8003-000000000757', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-d25810-5-kg-1-050-w-812.webp', 'DEWALT Marteau piqueur SDS-Max D25810 5 kg, 1 050 W', 1),
    (b, '00000000-0000-4000-8003-000000000758', 'dewalt-tunisie/produits/marteau-piqueur-sds-max-sthm10-10-kg-1-600-w-1000.webp', 'STANLEY Marteau piqueur SDS-Max STHM10 10 kg, 1 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000759', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-dch133m1-18-v-4-ah-26-mm-616.webp', 'DEWALT Marteau perforateur SDS-Plus DCH133M1 18 V, 4 Ah, 26 mm', 1),
    (b, '00000000-0000-4000-8003-000000000760', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-d25134k-3-kg-800-w-616.webp', 'DEWALT Marteau perforateur SDS-Plus D25134K 3 kg, 800 W', 1),
    (b, '00000000-0000-4000-8003-000000000761', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-d25133k-3-kg-800-w-812.webp', 'DEWALT Marteau perforateur SDS-Plus D25133K 3 kg, 800 W', 1),
    (b, '00000000-0000-4000-8003-000000000762', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-5-kg-1-250-w-928.webp', 'STANLEY Marteau perforateur SDS-Plus 5 kg, 1 250 W', 1),
    (b, '00000000-0000-4000-8003-000000000763', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-d25033k-2-5-kg-710-w-812.webp', 'DEWALT Marteau perforateur SDS-Plus D25033K 2,5 kg, 710 W', 1),
    (b, '00000000-0000-4000-8003-000000000764', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-sthr272-4-kg-850-w-928.webp', 'STANLEY Marteau perforateur SDS-Plus STHR272 4 kg, 850 W', 1),
    (b, '00000000-0000-4000-8003-000000000765', 'dewalt-tunisie/produits/marteau-perforateur-sds-plus-shr263-2-6-kg-800-w-812.webp', 'STANLEY Marteau perforateur SDS-Plus SHR263 2,6 kg, 800 W', 1),
    (b, '00000000-0000-4000-8003-000000000766', 'dewalt-tunisie/produits/scie-circulaire-a-table-250-mm-2-000-w-avec-pietement-812.webp', 'DEWALT Scie circulaire à table Ø 250 mm, 2 000 W, avec piètement', 1),
    (b, '00000000-0000-4000-8003-000000000767', 'dewalt-tunisie/produits/scie-circulaire-a-table-dw743n-812.webp', 'DEWALT Scie circulaire à table DW743N', 1),
    (b, '00000000-0000-4000-8003-000000000768', 'dewalt-tunisie/produits/scie-circulaire-radiale-d27111-305-mm-1-500-w-928.webp', 'DEWALT Scie circulaire radiale D27111 Ø 305 mm, 1 500 W', 1),
    (b, '00000000-0000-4000-8003-000000000769', 'dewalt-tunisie/produits/scie-circulaire-radiale-dc777-216-mm-54-v-616.webp', 'DEWALT Scie circulaire radiale DC777 Ø 216 mm, 54 V', 1),
    (b, '00000000-0000-4000-8003-000000000769', 'dewalt-tunisie/produits/scie-circulaire-radiale-dc777-216-mm-54-v-2-616.webp', 'DEWALT Scie circulaire radiale DC777 Ø 216 mm, 54 V, vue 2', 2),
    (b, '00000000-0000-4000-8003-000000000769', 'dewalt-tunisie/produits/scie-circulaire-radiale-dc777-216-mm-54-v-3-616.webp', 'DEWALT Scie circulaire radiale DC777 Ø 216 mm, 54 V, vue 3', 3),
    (b, '00000000-0000-4000-8003-000000000770', 'dewalt-tunisie/produits/scie-alligator-dcs398t2-54-v-616.webp', 'DEWALT Scie alligator DCS398T2 54 V', 1),
    (b, '00000000-0000-4000-8003-000000000771', 'dewalt-tunisie/produits/scie-plongeante-dws520-1-300-w-336.webp', 'DEWALT Scie plongeante DWS520 1 300 W', 1),
    (b, '00000000-0000-4000-8003-000000000772', 'dewalt-tunisie/produits/tronconneuse-disque-carbure-dw872-355-mm-2-200-w-516.webp', 'DEWALT Tronçonneuse disque carbure DW872 Ø 355 mm, 2 200 W', 1),
    (b, '00000000-0000-4000-8003-000000000773', 'dewalt-tunisie/produits/scie-alligator-dwe398-1-700-w-616.webp', 'DEWALT Scie alligator DWE398 1 700 W', 1),
    (b, '00000000-0000-4000-8003-000000000774', 'dewalt-tunisie/produits/scie-circulaire-a-table-sst1800-254-mm-1-800-w-524.webp', 'STANLEY Scie circulaire à table SST1800 Ø 254 mm, 1 800 W', 1),
    (b, '00000000-0000-4000-8003-000000000775', 'dewalt-tunisie/produits/scie-circulaire-radiale-sm18-254-mm-1-800-w-1000.webp', 'STANLEY Scie circulaire radiale SM18 Ø 254 mm, 1 800 W', 1),
    (b, '00000000-0000-4000-8003-000000000776', 'dewalt-tunisie/produits/scie-sabre-dwe305pk-1-100-w-616.webp', 'DEWALT Scie sabre DWE305PK 1 100 W', 1),
    (b, '00000000-0000-4000-8003-000000000777', 'dewalt-tunisie/produits/scie-circulaire-d23700-235-mm-1-750-w-752.webp', 'DEWALT Scie circulaire D23700 Ø 235 mm, 1 750 W', 1),
    (b, '00000000-0000-4000-8003-000000000778', 'dewalt-tunisie/produits/dejointeuse-dw46105-125-mm-1-400-w-512.webp', 'DEWALT Déjointeuse DW46105 125 mm, 1 400 W', 1),
    (b, '00000000-0000-4000-8003-000000000779', 'dewalt-tunisie/produits/scie-circulaire-stsm1510-254-mm-1-500-w-812.webp', 'STANLEY Scie circulaire STSM1510 Ø 254 mm, 1 500 W', 1),
    (b, '00000000-0000-4000-8003-000000000780', 'dewalt-tunisie/produits/tronconneuse-a-disque-d28730-355-mm-2-300-w-812.webp', 'DEWALT Tronçonneuse à disque D28730 Ø 355 mm, 2 300 W', 1),
    (b, '00000000-0000-4000-8003-000000000781', 'dewalt-tunisie/produits/scie-circulaire-dwe560-185-mm-1-350-w-616.webp', 'DEWALT Scie circulaire DWE560 Ø 185 mm, 1 350 W', 1),
    (b, '00000000-0000-4000-8003-000000000782', 'dewalt-tunisie/produits/tronconneuse-ssc22-355-mm-2-000-w-268.webp', 'STANLEY Tronçonneuse SSC22 Ø 355 mm, 2 000 W', 1),
    (b, '00000000-0000-4000-8003-000000000783', 'dewalt-tunisie/produits/scie-circulaire-sc16-190-mm-1-600-w-616.webp', 'STANLEY Scie circulaire SC16 Ø 190 mm, 1 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000784', 'dewalt-tunisie/produits/scie-sabre-spt900-900-w-812.webp', 'STANLEY Scie sabre SPT900 900 W', 1),
    (b, '00000000-0000-4000-8003-000000000785', 'dewalt-tunisie/produits/scie-sauteuse-dwe349-650-w-616.webp', 'DEWALT Scie sauteuse DWE349 650 W', 1),
    (b, '00000000-0000-4000-8003-000000000786', 'dewalt-tunisie/produits/scie-sauteuse-sj60k-600-w-812.webp', 'STANLEY Scie sauteuse SJ60K 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000787', 'dewalt-tunisie/produits/meuleuse-droite-dwe4997-1-300-w-sans-charbon-596.webp', 'DEWALT Meuleuse droite DWE4997 1 300 W, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000788', 'dewalt-tunisie/produits/meuleuse-dwe4357-125-mm-1-700-w-sans-charbon-616.webp', 'DEWALT Meuleuse DWE4357 Ø 125 mm, 1 700 W, sans charbon', 1),
    (b, '00000000-0000-4000-8003-000000000789', 'dewalt-tunisie/produits/meuleuse-dwe4579-230-mm-2-600-w-572.webp', 'DEWALT Meuleuse DWE4579 Ø 230 mm, 2 600 W', 1),
    (b, '00000000-0000-4000-8003-000000000790', 'dewalt-tunisie/produits/meuleuse-dwe4559-230-mm-2-400-w-812.webp', 'DEWALT Meuleuse DWE4559 Ø 230 mm, 2 400 W', 1),
    (b, '00000000-0000-4000-8003-000000000791', 'dewalt-tunisie/produits/meuleuse-dwe492-230-mm-2-200-w-616.webp', 'DEWALT Meuleuse DWE492 Ø 230 mm, 2 200 W', 1),
    (b, '00000000-0000-4000-8003-000000000792', 'dewalt-tunisie/produits/meuleuse-dwe4233-125-mm-1-400-w-812.webp', 'DEWALT Meuleuse DWE4233 Ø 125 mm, 1 400 W', 1),
    (b, '00000000-0000-4000-8003-000000000793', 'dewalt-tunisie/produits/meuleuse-stgl2223-230-mm-2-200-w-812.webp', 'STANLEY Meuleuse STGL2223 Ø 230 mm, 2 200 W', 1),
    (b, '00000000-0000-4000-8003-000000000794', 'dewalt-tunisie/produits/meuleuse-dwe490-230-mm-2-000-w-572.webp', 'DEWALT Meuleuse DWE490 Ø 230 mm, 2 000 W', 1),
    (b, '00000000-0000-4000-8003-000000000795', 'dewalt-tunisie/produits/meuleuse-droite-stdg5006-500-w-812.webp', 'STANLEY Meuleuse droite STDG5006 500 W', 1),
    (b, '00000000-0000-4000-8003-000000000796', 'dewalt-tunisie/produits/meuleuse-fatmax-fmeg222k-125-mm-1-200-w-en-coffret-616.webp', 'STANLEY Meuleuse FatMax FMEG222K Ø 125 mm, 1 200 W, en coffret', 1),
    (b, '00000000-0000-4000-8003-000000000797', 'dewalt-tunisie/produits/meuleuse-sl209-230-mm-2-000-w-812.webp', 'STANLEY Meuleuse SL209 Ø 230 mm, 2 000 W', 1),
    (b, '00000000-0000-4000-8003-000000000798', 'dewalt-tunisie/produits/meuleuse-dwe4157-125-mm-900-w-812.webp', 'DEWALT Meuleuse DWE4157 Ø 125 mm, 900 W', 1),
    (b, '00000000-0000-4000-8003-000000000799', 'dewalt-tunisie/produits/meuleuse-stgs9125-125-mm-900-w-260.webp', 'STANLEY Meuleuse STGS9125 Ø 125 mm, 900 W', 1),
    (b, '00000000-0000-4000-8003-000000007100', 'dewalt-tunisie/produits/meuleuse-sg7115-115-mm-750-w-260.webp', 'STANLEY Meuleuse SG7115 Ø 115 mm, 750 W', 1),
    (b, '00000000-0000-4000-8003-000000007101', 'dewalt-tunisie/produits/defonceuse-dwe625kt-2-300-w-1000.webp', 'DEWALT Défonceuse DWE625KT 2 300 W', 1),
    (b, '00000000-0000-4000-8003-000000007102', 'dewalt-tunisie/produits/polisseuse-dwp849x-a-vitesse-variable-308.webp', 'DEWALT Polisseuse DWP849X à vitesse variable', 1),
    (b, '00000000-0000-4000-8003-000000007103', 'dewalt-tunisie/produits/rabot-electrique-dw680k-600-w-2-5-mm-928.webp', 'DEWALT Rabot électrique DW680K 600 W, 2,5 mm', 1),
    (b, '00000000-0000-4000-8003-000000007104', 'dewalt-tunisie/produits/defonceuse-srr1200-1-200-w-532.webp', 'STANLEY Défonceuse SRR1200 1 200 W', 1),
    (b, '00000000-0000-4000-8003-000000007105', 'dewalt-tunisie/produits/ponceuse-orbitale-dwe6423-125-mm-812.webp', 'DEWALT Ponceuse orbitale DWE6423 125 mm', 1),
    (b, '00000000-0000-4000-8003-000000007106', 'dewalt-tunisie/produits/rabot-electrique-stpp7502-750-w-2-mm-616.webp', 'STANLEY Rabot électrique STPP7502 750 W, 2 mm', 1),
    (b, '00000000-0000-4000-8003-000000007107', 'dewalt-tunisie/produits/ponceuse-vibrante-dwe6411-812.webp', 'DEWALT Ponceuse vibrante DWE6411', 1),
    (b, '00000000-0000-4000-8003-000000007108', 'dewalt-tunisie/produits/ponceuse-a-bande-sb90-900-w-812.webp', 'STANLEY Ponceuse à bande SB90 900 W', 1),
    (b, '00000000-0000-4000-8003-000000007109', 'dewalt-tunisie/produits/affleureuse-st55-6-mm-550-w-616.webp', 'STANLEY Affleureuse ST55 6 mm, 550 W', 1),
    (b, '00000000-0000-4000-8003-000000007110', 'dewalt-tunisie/produits/ponceuse-orbitale-ss30-125-mm-300-w-616.webp', 'STANLEY Ponceuse orbitale SS30 Ø 125 mm, 300 W', 1),
    (b, '00000000-0000-4000-8003-000000007111', 'dewalt-tunisie/produits/ponceuse-vibrante-stss025-1-4-220-w-812.webp', 'STANLEY Ponceuse vibrante STSS025 1/4 220 W', 1),
    (b, '00000000-0000-4000-8003-000000007112', 'dewalt-tunisie/produits/pompe-a-graisse-sans-fil-dcgg571m1-4-ah-616.webp', 'DEWALT Pompe à graisse sans fil DCGG571M1 4 Ah', 1),
    (b, '00000000-0000-4000-8003-000000007113', 'dewalt-tunisie/produits/cloueuse-dpn90c-clous-de-50-a-90-mm-928.webp', 'DEWALT Cloueuse DPN90C, clous de 50 à 90 mm', 1),
    (b, '00000000-0000-4000-8003-000000007114', 'dewalt-tunisie/produits/aspirateur-eau-et-poussiere-dcv584-batterie-ou-secteur-636.webp', 'DEWALT Aspirateur eau et poussière DCV584, batterie ou secteur', 1),
    (b, '00000000-0000-4000-8003-000000007115', 'dewalt-tunisie/produits/cloueuse-de-finition-dpn1850-pointes-de-15-a-55-mm-812.webp', 'DEWALT Cloueuse de finition DPN1850, pointes de 15 à 55 mm', 1),
    (b, '00000000-0000-4000-8003-000000007116', 'dewalt-tunisie/produits/agrafeuse-pneumatique-dpssx38-agrafes-de-12-a-40-mm-812.webp', 'DEWALT Agrafeuse pneumatique DPSSX38, agrafes de 12 à 40 mm', 1),
    (b, '00000000-0000-4000-8003-000000007117', 'dewalt-tunisie/produits/cloueur-agrafeur-dpsb2in1-de-15-a-40-mm-812.webp', 'DEWALT Cloueur-agrafeur DPSB2IN1, de 15 à 40 mm', 1),
    (b, '00000000-0000-4000-8003-000000007118', 'dewalt-tunisie/produits/decapeur-numerique-d26414-2-000-w-812.webp', 'DEWALT Décapeur numérique D26414 2 000 W', 1),
    (b, '00000000-0000-4000-8003-000000007119', 'dewalt-tunisie/produits/decapeur-stxh2000-2-000-w-532.webp', 'STANLEY Décapeur STXH2000 2 000 W', 1),
    (b, '00000000-0000-4000-8003-000000007120', 'dewalt-tunisie/produits/niveau-laser-rotatif-fatmax-rl600-lithium-ion-faisceau-rouge-348.webp', 'STANLEY Niveau laser rotatif FatMax RL600, lithium-ion, faisceau rouge', 1),
    (b, '00000000-0000-4000-8003-000000007121', 'dewalt-tunisie/produits/niveau-laser-dce089-3-360-12-v-faisceau-rouge-1000.webp', 'DEWALT Niveau laser DCE089 3 × 360° 12 V, faisceau rouge', 1),
    (b, '00000000-0000-4000-8003-000000007122', 'dewalt-tunisie/produits/niveau-laser-stht77524-multiligne-4-verticales-et-1-horizontale-a-360-524.webp', 'STANLEY Niveau laser STHT77524 multiligne, 4 verticales et 1 horizontale à 360°, faisceau vert', 1),
    (b, '00000000-0000-4000-8003-000000007123', 'dewalt-tunisie/produits/telemetre-optique-dw096pk-572.webp', 'DEWALT Télémètre optique DW096PK', 1),
    (b, '00000000-0000-4000-8003-000000007124', 'dewalt-tunisie/produits/telemetre-optique-al32-grossissement-32-616.webp', 'STANLEY Télémètre optique AL32, grossissement × 32', 1),
    (b, '00000000-0000-4000-8003-000000007124', 'dewalt-tunisie/produits/telemetre-optique-al32-grossissement-32-2-616.webp', 'STANLEY Télémètre optique AL32, grossissement × 32, vue 2', 2),
    (b, '00000000-0000-4000-8003-000000007125', 'dewalt-tunisie/produits/telemetre-laser-dw03101-100-m-fonction-pythagore-812.webp', 'DEWALT Télémètre laser DW03101 100 m fonction Pythagore', 1),
    (b, '00000000-0000-4000-8003-000000007125', 'dewalt-tunisie/produits/telemetre-laser-dw03101-100-m-fonction-pythagore-2-812.webp', 'DEWALT Télémètre laser DW03101 100 m fonction Pythagore, vue 2', 2),
    (b, '00000000-0000-4000-8003-000000007126', 'dewalt-tunisie/produits/niveau-laser-dw088-en-croix-faisceau-rouge-348.webp', 'DEWALT Niveau laser DW088 en croix, faisceau rouge', 1),
    (b, '00000000-0000-4000-8003-000000007127', 'dewalt-tunisie/produits/trepied-niveau-laser-de0735-3-m-812.webp', 'DEWALT Trépied niveau laser DE0735 3 m', 1),
    (b, '00000000-0000-4000-8003-000000007128', 'dewalt-tunisie/produits/detecteur-laser-de0892g-faisceau-vert-812.webp', 'DEWALT Détecteur laser DE0892G, faisceau vert', 1),
    (b, '00000000-0000-4000-8003-000000007129', 'dewalt-tunisie/produits/detecteur-laser-de0892-faisceau-rouge-812.webp', 'DEWALT Détecteur laser DE0892, faisceau rouge', 1),
    (b, '00000000-0000-4000-8003-000000007130', 'dewalt-tunisie/produits/niveau-laser-stht77499-cubix-vert-524.webp', 'STANLEY Niveau laser STHT77499 Cubix Vert', 1),
    (b, '00000000-0000-4000-8003-000000007131', 'dewalt-tunisie/produits/telemetre-laser-dw03050-50-m-fonction-pythagore-616.webp', 'DEWALT Télémètre laser DW03050 50 m fonction Pythagore', 1),
    (b, '00000000-0000-4000-8003-000000007132', 'dewalt-tunisie/produits/odometre-616.webp', 'STANLEY Odomètre', 1),
    (b, '00000000-0000-4000-8003-000000007133', 'dewalt-tunisie/produits/mire-graduee-2-4-m-alu-de0737-616.webp', 'DEWALT Mire graduée 2,4 m alu DE0737', 1),
    (b, '00000000-0000-4000-8003-000000007134', 'dewalt-tunisie/produits/telemetre-laser-fmht77165-0-50-m-fonction-pythagore-616.webp', 'STANLEY Télémètre laser FMHT77165-0 50 m fonction Pythagore', 1),
    (b, '00000000-0000-4000-8003-000000007135', 'dewalt-tunisie/produits/trepied-niveau-laser-de0881t-1-84-m-616.webp', 'DEWALT Trépied niveau laser DE0881T 1,84 m', 1),
    (b, '00000000-0000-4000-8003-000000007136', 'dewalt-tunisie/produits/mire-graduee-alu-1-2-m-a-4-m-616.webp', 'DEWALT Mire graduée alu 1,2 m à 4 m', 1),
    (b, '00000000-0000-4000-8003-000000007137', 'dewalt-tunisie/produits/telemetre-laser-stht77032-20-m-928.webp', 'STANLEY Télémètre laser STHT77032 20 m', 1),
    (b, '00000000-0000-4000-8003-000000007138', 'dewalt-tunisie/produits/trepied-niveau-laser-1-55-m-928.webp', 'STANLEY Trépied niveau laser 1,55 m', 1),
    (b, '00000000-0000-4000-8003-000000007139', 'dewalt-tunisie/produits/testeur-dhumidite-616.webp', 'STANLEY Testeur d’humidité', 1),
    (b, '00000000-0000-4000-8003-000000007140', 'dewalt-tunisie/produits/detecteur-mural-fmht0-77407-624.webp', 'STANLEY Détecteur mural FMHT0-77407', 1),
    (b, '00000000-0000-4000-8003-000000007141', 'dewalt-tunisie/produits/multimetre-numerique-stht77364-616.webp', 'STANLEY Multimètre numérique STHT77364', 1),
    (b, '00000000-0000-4000-8003-000000007142', 'dewalt-tunisie/produits/equerre-menuisier-400-200-mm-624.webp', 'STANLEY Équerre menuisier 400 × 200 mm', 1),
    (b, '00000000-0000-4000-8003-000000007143', 'dewalt-tunisie/produits/equerre-menuisier-300-200-mm-624.webp', 'STANLEY Équerre menuisier 300 × 200 mm', 1),
    (b, '00000000-0000-4000-8003-000000007144', 'dewalt-tunisie/produits/equerre-menuisier-250-140-mm-624.webp', 'STANLEY Équerre menuisier 250 × 140 mm', 1),
    (b, '00000000-0000-4000-8003-000000007145', 'dewalt-tunisie/produits/pied-a-coulisse-150-mm-812.webp', 'STANLEY Pied à coulisse 150 mm', 1),
    (b, '00000000-0000-4000-8003-000000007146', 'dewalt-tunisie/produits/equerre-charpentier-600-400-mm-812.webp', 'STANLEY Équerre charpentier 600 × 400 mm', 1),
    (b, '00000000-0000-4000-8003-000000007147', 'dewalt-tunisie/produits/fausse-equerre-210-mm-1000.webp', 'STANLEY Fausse équerre 210 mm', 1),
    (b, '00000000-0000-4000-8003-000000007148', 'dewalt-tunisie/produits/kit-cordeau-traceur-30-m-464.webp', 'STANLEY Kit cordeau traceur 30 m', 1),
    (b, '00000000-0000-4000-8003-000000007149', 'dewalt-tunisie/produits/metre-porte-cles-1-m-616.webp', 'STANLEY Mètre porte-clés 1 m', 1),
    (b, '00000000-0000-4000-8003-000000007150', 'dewalt-tunisie/produits/coffret-de-cles-a-douilles-24-pieces-1-2-464.webp', 'STANLEY Coffret de clés à douilles 24 pièces 1/2″', 1),
    (b, '00000000-0000-4000-8003-000000007151', 'dewalt-tunisie/produits/coffret-de-cles-a-douilles-37-pieces-1-4-624.webp', 'STANLEY Coffret de clés à douilles 37 pièces 1/4″', 1),
    (b, '00000000-0000-4000-8003-000000007152', 'dewalt-tunisie/produits/agrafeuse-cloueuse-manuelle-6-en-1-616.webp', 'STANLEY Agrafeuse-cloueuse manuelle 6 en 1', 1),
    (b, '00000000-0000-4000-8003-000000007153', 'dewalt-tunisie/produits/caisse-a-outils-metal-624.webp', 'STANLEY Caisse à outils métal', 1),
    (b, '00000000-0000-4000-8003-000000007154', 'dewalt-tunisie/produits/coffret-de-cles-a-douilles-24-pieces-dt71516-928.webp', 'DEWALT Coffret de clés à douilles 24 pièces DT71516', 1),
    (b, '00000000-0000-4000-8003-000000007155', 'dewalt-tunisie/produits/caisse-a-outils-plastique-40-cm-812.webp', 'STANLEY Caisse à outils plastique 40 cm', 1),
    (b, '00000000-0000-4000-8003-000000007156', 'dewalt-tunisie/produits/pince-a-sertir-stht0-75414-220-mm-716.webp', 'STANLEY Pince à sertir STHT0-75414 220 mm', 1),
    (b, '00000000-0000-4000-8003-000000007157', 'dewalt-tunisie/produits/cutter-stht10268-18-mm-624.webp', 'STANLEY Cutter STHT10268 18 mm', 1),
    (b, '00000000-0000-4000-8003-000000007158', 'dewalt-tunisie/produits/cutter-stht10500-18-mm-quick-snap-1000.webp', 'STANLEY Cutter STHT10500 18 mm Quick Snap', 1),
    (b, '00000000-0000-4000-8003-000000007159', 'dewalt-tunisie/produits/cutter-mpo-18-mm-812.webp', 'STANLEY Cutter MPO 18 mm', 1),
    (b, '00000000-0000-4000-8003-000000007160', 'dewalt-tunisie/produits/tournevis-plat-6-5-150-mm-624.webp', 'STANLEY Tournevis plat 6,5 × 150 mm', 1),
    (b, '00000000-0000-4000-8003-000000007161', 'dewalt-tunisie/produits/tournevis-cruciforme-ph2-100-mm-928.webp', 'STANLEY Tournevis cruciforme PH2 × 100 mm', 1),
    (b, '00000000-0000-4000-8003-000000007162', 'dewalt-tunisie/produits/adaptateur-cisaille-a-tole-pour-visseuse-a-choc-1000.webp', 'DEWALT Adaptateur cisaille à tôle pour visseuse à choc', 1),
    (b, '00000000-0000-4000-8003-000000007163', 'dewalt-tunisie/produits/renvoi-dangle-droit-flexible-dt20502-1000.webp', 'DEWALT Renvoi d’angle droit flexible DT20502', 1),
    (b, '00000000-0000-4000-8003-000000007164', 'dewalt-tunisie/produits/coffret-d-accessoires-dt71569-100-pieces-1000.webp', 'DEWALT Coffret d''accessoires DT71569, 100 pièces', 1),
    (b, '00000000-0000-4000-8003-000000007165', 'dewalt-tunisie/produits/burin-spatule-sds-max-80-300-mm-616.webp', 'DEWALT Burin spatule SDS-Max 80 × 300 mm', 1),
    (b, '00000000-0000-4000-8003-000000007166', 'dewalt-tunisie/produits/lame-de-scie-circulaire-305-mm-24-dents-alesage-30-mm-616.webp', 'DEWALT Lame de scie circulaire Ø 305 mm, 24 dents, alésage 30 mm', 1),
    (b, '00000000-0000-4000-8003-000000007167', 'dewalt-tunisie/produits/burin-plat-hex-pour-d25961-dt6809-516.webp', 'DEWALT Burin plat HEX pour D25961 DT6809', 1),
    (b, '00000000-0000-4000-8003-000000007168', 'dewalt-tunisie/produits/burin-pointu-hex-pour-d25961-n074468-616.webp', 'DEWALT Burin pointu HEX pour D25961 N074468', 1),
    (b, '00000000-0000-4000-8003-000000007169', 'dewalt-tunisie/produits/lame-de-scie-circulaire-235-mm-40-dents-alesage-30-mm-616.webp', 'DEWALT Lame de scie circulaire Ø 235 mm, 40 dents, alésage 30 mm', 1),
    (b, '00000000-0000-4000-8003-000000007170', 'dewalt-tunisie/produits/jeu-de-5-lames-de-scie-sabre-bi-m-305-mm-616.webp', 'DEWALT Jeu de 5 lames de scie sabre BI-M, 305 mm', 1),
    (b, '00000000-0000-4000-8003-000000007171', 'dewalt-tunisie/produits/jeu-de-5-lames-de-scie-sabre-metal-152-mm-616.webp', 'DEWALT Jeu de 5 lames de scie sabre métal, 152 mm', 1),
    (b, '00000000-0000-4000-8003-000000007172', 'dewalt-tunisie/produits/lame-de-scie-circulaire-210-mm-36-dents-alesage-30-mm-1000.webp', 'DEWALT Lame de scie circulaire Ø 210 mm, 36 dents, alésage 30 mm', 1),
    (b, '00000000-0000-4000-8003-000000007173', 'dewalt-tunisie/produits/burin-plat-sds-max-largeur-50-mm-dt6824-260.webp', 'DEWALT Burin plat SDS-Max, largeur 50 mm DT6824', 1),
    (b, '00000000-0000-4000-8003-000000007174', 'dewalt-tunisie/produits/lame-de-scie-circulaire-216-mm-40-dents-alesage-30-mm-1000.webp', 'DEWALT Lame de scie circulaire Ø 216 mm, 40 dents, alésage 30 mm', 1),
    (b, '00000000-0000-4000-8003-000000007175', 'dewalt-tunisie/produits/lame-de-scie-circulaire-190-mm-24-dents-alesage-30-mm-616.webp', 'DEWALT Lame de scie circulaire Ø 190 mm, 24 dents, alésage 30 mm', 1),
    (b, '00000000-0000-4000-8003-000000007176', 'dewalt-tunisie/produits/burin-plat-sds-max-xlr-dt6812-616.webp', 'DEWALT Burin plat SDS-Max XLR DT6812', 1),
    (b, '00000000-0000-4000-8003-000000007177', 'dewalt-tunisie/produits/meche-pilote-dt6772-sds-max-616.webp', 'DEWALT Mèche pilote DT6772 SDS-Max', 1),
    (b, '00000000-0000-4000-8003-000000007178', 'dewalt-tunisie/produits/meche-pour-charniere-35-mm-carbure-616.webp', 'DEWALT Mèche pour charnière Ø 35 mm, carbure', 1),
    (b, '00000000-0000-4000-8003-000000007179', 'dewalt-tunisie/produits/coffret-de-25-embouts-dt70708-1000.webp', 'DEWALT Coffret de 25 embouts DT70708', 1),
    (b, '00000000-0000-4000-8003-000000007180', 'dewalt-tunisie/produits/meche-sds-plus-14-260-mm-4-taillants-616.webp', 'DEWALT Mèche SDS-Plus 14 × 260 mm, 4 taillants', 1),
    (b, '00000000-0000-4000-8003-000000007181', 'dewalt-tunisie/produits/meche-diamant-12-mm-dt6042-616.webp', 'DEWALT Mèche diamant Ø 12 mm DT6042', 1),
    (b, '00000000-0000-4000-8003-000000007182', 'dewalt-tunisie/produits/jeu-de-5-lames-de-scie-sabre-bois-152-mm-616.webp', 'DEWALT Jeu de 5 lames de scie sabre bois, 152 mm', 1),
    (b, '00000000-0000-4000-8003-000000007183', 'dewalt-tunisie/produits/couteau-a-herbe-4-lames-dt20655-648.webp', 'DEWALT Couteau à herbe 4 lames DT20655', 1),
    (b, '00000000-0000-4000-8003-000000007184', 'dewalt-tunisie/produits/burin-gouge-sds-max-xlr-dt6826-616.webp', 'DEWALT Burin gouge SDS-Max XLR DT6826', 1),
    (b, '00000000-0000-4000-8003-000000007185', 'dewalt-tunisie/produits/couteau-a-herbe-3-dents-250-mm-pour-debroussailleuse-dt20653-616.webp', 'DEWALT Couteau à herbe 3 dents, 250 mm, pour débroussailleuse DT20653', 1),
    (b, '00000000-0000-4000-8003-000000007186', 'dewalt-tunisie/produits/jeu-de-lames-de-scie-sauteuse-dt2213-1000.webp', 'DEWALT Jeu de lames de scie sauteuse DT2213', 1),
    (b, '00000000-0000-4000-8003-000000007187', 'dewalt-tunisie/produits/jeu-de-lames-de-scie-sauteuse-dt2085-616.webp', 'DEWALT Jeu de lames de scie sauteuse DT2085', 1),
    (b, '00000000-0000-4000-8003-000000007188', 'dewalt-tunisie/produits/burin-pointu-hex-400-sta54441-1000.webp', 'STANLEY Burin pointu HEX 400 STA54441', 1),
    (b, '00000000-0000-4000-8003-000000007189', 'dewalt-tunisie/produits/porte-embout-pivotant-dt7505-616.webp', 'DEWALT Porte embout pivotant DT7505', 1),
    (b, '00000000-0000-4000-8003-000000007190', 'dewalt-tunisie/produits/jeu-de-lames-de-scie-sauteuse-dt2221-504.webp', 'DEWALT Jeu de lames de scie sauteuse DT2221', 1),
    (b, '00000000-0000-4000-8003-000000007191', 'dewalt-tunisie/produits/adaptateur-vissage-et-boulonnage-dt7508-596.webp', 'DEWALT Adaptateur vissage et boulonnage DT7508', 1),
    (b, '00000000-0000-4000-8003-000000007192', 'dewalt-tunisie/produits/adaptateur-vissage-et-boulonnage-dt7512-616.webp', 'DEWALT Adaptateur vissage et boulonnage DT7512', 1),
    (b, '00000000-0000-4000-8003-000000007193', 'dewalt-tunisie/produits/feuilles-abrasives-perforees-115-115-mm-grain-120-paquet-de-10-616.webp', 'DEWALT Feuilles abrasives perforées 115 × 115 mm, grain 120, paquet de 10', 1),
    (b, '00000000-0000-4000-8003-000000007194', 'dewalt-tunisie/produits/feuilles-abrasives-perforees-115-115-mm-grain-80-dt3022-616.webp', 'DEWALT Feuilles abrasives perforées 115 × 115 mm, grain 80 DT3022', 1),
    (b, '00000000-0000-4000-8003-000000007195', 'dewalt-tunisie/produits/meche-sds-plus-8-160-mm-2-taillants-dt9827-616.webp', 'DEWALT Mèche SDS-Plus 8 × 160 mm, 2 taillants DT9827', 1),
    (b, '00000000-0000-4000-8003-000000007196', 'dewalt-tunisie/produits/lame-de-scie-sauteuse-dt2083-inox-616.webp', 'DEWALT Lame de scie sauteuse DT2083 inox', 1),
    (b, '00000000-0000-4000-8003-000000007197', 'dewalt-tunisie/produits/bande-abrasive-75-533-mm-grain-120-dt3629-1000.webp', 'DEWALT Bande abrasive 75 × 533 mm, grain 120 DT3629', 1),
    (b, '00000000-0000-4000-8003-000000007198', 'dewalt-tunisie/produits/disque-abrasif-norgrip-150-mm-6-trous-grain-180-1000.webp', 'DEWALT Disque abrasif Norgrip Ø 150 mm, 6 trous, grain 180', 1),
    (b, '00000000-0000-4000-8003-000000007199', 'dewalt-tunisie/produits/disque-abrasif-norgrip-125-mm-8-trous-grain-80-1000.webp', 'DEWALT Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 80', 1),
    (b, '00000000-0000-4000-8003-000000007200', 'dewalt-tunisie/produits/disque-abrasif-norgrip-125-mm-8-trous-grain-60-616.webp', 'DEWALT Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 60', 1),
    (b, '00000000-0000-4000-8003-000000007201', 'dewalt-tunisie/produits/embout-ph2-50-mm-812.webp', 'STANLEY Embout PH2, 50 mm', 1),
    (b, '00000000-0000-4000-8003-000000007202', 'dewalt-tunisie/produits/disque-abrasif-norgrip-125-mm-8-trous-grain-120-616.webp', 'DEWALT Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 120', 1),
    (b, '00000000-0000-4000-8003-000000007203', 'dewalt-tunisie/produits/disque-abrasif-norgrip-125-mm-8-trous-grain-180-1000.webp', 'DEWALT Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 180', 1),
    (b, '00000000-0000-4000-8003-000000007204', 'dewalt-tunisie/produits/disque-abrasif-norgrip-125-mm-8-trous-grain-240-616.webp', 'DEWALT Disque abrasif Norgrip Ø 125 mm, 8 trous, grain 240', 1),
    (b, '00000000-0000-4000-8003-000000007205', 'dewalt-tunisie/produits/tondeuse-a-gazon-dcm564p-2-18-v-616.webp', 'DEWALT Tondeuse à gazon DCM564P 2 × 18 V', 1),
    (b, '00000000-0000-4000-8003-000000007206', 'dewalt-tunisie/produits/tronconneuse-a-chaine-dcm565-guide-de-30-cm-18-v-5-ah-812.webp', 'DEWALT Tronçonneuse à chaîne DCM565, guide de 30 cm, 18 V, 5 Ah', 1),
    (b, '00000000-0000-4000-8003-000000007207', 'dewalt-tunisie/produits/souffleur-sans-fil-dcmbl562p1-18-v-1000.webp', 'DEWALT Souffleur sans fil DCMBL562P1 18 V', 1),
    (b, '00000000-0000-4000-8003-000000007208', 'dewalt-tunisie/produits/aspirateur-souffleur-stpt600-600-w-696.webp', 'STANLEY Aspirateur souffleur STPT600 600 W', 1),
    (b, '00000000-0000-4000-8003-000000007209', 'dewalt-tunisie/produits/fil-de-debroussailleuse-dt20650-15-2-m-928.webp', 'DEWALT Fil de débroussailleuse DT20650 15,2 m', 1);

  -- La marque : structure Commerce (l'en-tête noir, la recherche d'abord), le
  -- jaune de la marque en accent, les coins nets, les titres en capitales.
  insert into public.themes (boutique_id, code, couleurs, polices, style, logo_chemin, logo_mode, logo_ratio, textes, sections) values
    (b, 'commerce', '{"accent": "#FEBD17", "accent_clair": "#FFD866", "encre": "#111111", "fond": "#F2F2F0"}',
     '{"titres": "archivo", "texte": "archivo"}',
     '{"coins": "droits", "boutons": "pleins", "teinte": "accent", "cartes": "cadre", "photos": "1-1", "titres": "ample", "casse": "majuscules", "densite": "serree"}',
     'dewalt-tunisie/marque/logo-dewalt.webp', 'image', 1.8,
     $t${"resume_fr": "Les outils DEWALT et STANLEY en Tunisie : électroportatif sans fil et filaire, mesure et laser, outillage à main, accessoires. Paiement à la livraison, partout en Tunisie.",
       "seo_titre_fr": "DEWALT Tunisie — outillage DEWALT et STANLEY, paiement à la livraison",
       "origine_fr": "Tunis",
       "politique_retour_fr": "Retour possible sous 7 jours, outil non utilisé, dans son emballage d'origine."}$t$,
     $s$[
       {"type": "hero", "lien": "/categorie/electroportatif",
        "textes": {"etiquette_fr": "DEWALT · STANLEY",
                   "titre_fr": "Les outils\ndes pros,\nlivrés en Tunisie.",
                   "chapo_fr": "Sans fil 18 V et 54 V FlexVolt, filaire, mesure et laser, outillage à main : 209 références, payées à la livraison.",
                   "image_alt_fr": "Un perforateur et une perceuse-visseuse DEWALT sans fil sur une bande jaune"},
        "image": {"chemin": "dewalt-tunisie/accueil/ouverture-2000.webp", "chemin_portrait": "dewalt-tunisie/accueil/ouverture-portrait-1200.webp"}},
       {"type": "engagements"},
       {"type": "rayons"},
       {"type": "selection", "nombre": 9, "textes": {"titre_fr": "Les machines phares"}},
       {"type": "selection", "nombre": 8, "rayon": "perforateurs", "textes": {"titre_fr": "Perforateurs et burineurs"}},
       {"type": "selection", "nombre": 8, "rayon": "mesure-laser", "textes": {"titre_fr": "Mesure et laser"}},
       {"type": "partenaires", "textes": {"titre_fr": "Nos marques", "chapo_fr": "Trois marques du même groupe, un seul interlocuteur en Tunisie."}, "diapos": [
         {"image": {"chemin": "dewalt-tunisie/marque/partenaire-dewalt.webp"}, "textes": {"nom_fr": "DEWALT"}},
         {"image": {"chemin": "dewalt-tunisie/marque/partenaire-stanley.webp"}, "textes": {"nom_fr": "STANLEY"}},
         {"image": {"chemin": "dewalt-tunisie/marque/partenaire-bostitch.webp"}, "textes": {"nom_fr": "BOSTITCH"}}
       ]},
       {"type": "selection", "nombre": 8, "rayon": "outillage-a-main", "textes": {"titre_fr": "Outillage à main"}}
     ]$s$);

  insert into plateforme.modules_actifs (boutique_id, module) values (b, 'avis');

  -- Un backoffice « en production » : deux mois et demi de clients, de commandes à toutes
  -- les étapes, de visites et de paniers (migration simuler_activite ; aucun avis inventé).
  perform private.simuler_activite(b, 75);
  -- Les livreurs ont reversé chaque semaine ; le stock est daté comme les commandes (migration simuler_suites).
  perform private.simuler_suites(b);
  perform private.nommer_paniers_demo(b);
  -- Les prix d'achat, le fournisseur : la démo montre ses marges (réglage achats.suivi).
  perform private.demo_achats(b);
  -- Les vieux refus sont revenus depuis longtemps (réglage stock.retour_au_colis_revenu) :
  -- seuls ceux des deux derniers jours sont encore « en retour ».
  perform private.rendre_stock_commande(b, c.id) from public.commandes c
   where c.boutique_id = b and c.statut = 'refusee' and not c.stock_reintegre and c.cloturee_at < now() - interval '2 days';
end
$$;

-- Les caractéristiques chiffrées de la démo en nombres (puissance en W, poids en kg), filtrables :
-- la vitrine filtre « de 1 000 à 2 000 W » (lot 89 ; même geste que « Passer en nombre »).
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'dewalt-tunisie');
  x record;
begin
  for x in select * from (values ('puissance', 'W'), ('poids', 'kg')) v(cle, unite) loop
    if exists (select 1 from public.attributs a where a.boutique_id = b and a.cle = x.cle and a.type = 'texte')
       and not exists (select 1 from public.produits p where p.boutique_id = b and p.caracteristiques ? x.cle
                        and private.nombre_lu(p.caracteristiques ->> x.cle) is null) then
      update public.produits p set caracteristiques = p.caracteristiques || jsonb_build_object(x.cle, private.nombre_lu(p.caracteristiques ->> x.cle)::text)
       where p.boutique_id = b and p.caracteristiques ? x.cle;
      update public.attributs set type = 'nombre', unite = x.unite, filtrable = true where boutique_id = b and cle = x.cle;
    end if;
  end loop;
end
$$;
