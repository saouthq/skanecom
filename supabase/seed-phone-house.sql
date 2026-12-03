-- =====================================================================
-- SkanEcom · jeu de démonstration : PHONE HOUSE TUNIS (téléphonie)
-- =====================================================================
-- La boutique de démonstration « voilà le site que je peux vous créer »
-- pour un vendeur de téléphones (demandée par Skander le 02/12/2026,
-- après l'avoir vue naître dans la console, par l'import d'un fichier).
-- Elle suit le préréglage « High-tech et téléphonie » : structure
-- Commerce, accent bleu, Archivo — sans passer par lui (l'aperçu en ligne
-- installe ses jeux de démo avant qu'un administrateur n'existe).
--
-- Ce premier jeu posait un catalogue d'exemple et des appareils dessinés.
-- La deuxième passe (seed-phone-house-2.sql) le met à jour sur place :
-- produits réels d'aujourd'hui et VRAIES photos des marques (règle de
-- Skander : jamais d'illustration) — les fichiers nommés ici n'existent
-- plus, ceux de la deuxième passe les remplacent. L'enseigne est fictive.
-- Aucun avis client inventé.
--
-- Un fichier à part : l'aperçu en ligne joue chaque jeu une fois
-- (supabase/functions/apercu-installer). Rejouable sans dommage.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000008';
begin
  if exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into plateforme.boutiques (id, slug, nom, statut, langues_actives, demonstration) values
    (b, 'phone-house-tunis', 'Phone House Tunis', 'active', '{fr}', true);
  insert into plateforme.domaines (hote, boutique_id, type, principal) values
    ('phone.localhost', b, 'sous_domaine', true);

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'commande.prefixe_numero',           '"PHO"'),
    (b, 'livraison.frais_fixes_millimes',    '7000'),
    (b, 'livraison.seuil_gratuite_millimes', '300000'),
    -- Les réglages du préréglage high-tech, et ce qui fait vendre un téléphone.
    (b, 'catalogue.favoris',                 'true'),
    (b, 'catalogue.prevenir_retour',         'true'),
    (b, 'catalogue.afficher_prix_barres',    'true'),
    (b, 'catalogue.ajout_carte',             'true'),
    (b, 'vitrine.partage',                   'true'),
    (b, 'vitrine.whatsapp_flottant',         'true'),
    (b, 'contact.telephone',                 '"21670000008"'),
    (b, 'contact.whatsapp',                  '"21670000008"'),
    (b, 'contact.horaires',                  '"Du lundi au samedi, de 9 h à 19 h"'),
    (b, 'legal.email',                       '"bonjour@phone-house.exemple.tn"'),
    (b, 'vitrine.annonce',                   '"Livraison offerte dès 300 dinars · paiement à la livraison"');

  insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position) values
    ('00000000-0000-4000-8001-000000000081', b, 'Grand Tunis',         7000, 1, 2, 1),
    ('00000000-0000-4000-8001-000000000082', b, 'Reste de la Tunisie', 7000, 2, 4, 2);
  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
  select b, g.code,
         case when g.code in ('tunis', 'ariana', 'ben-arous', 'manouba') then '00000000-0000-4000-8001-000000000081'::uuid
              else '00000000-0000-4000-8001-000000000082'::uuid end
  from public.gouvernorats g;

  -- Les rayons (leur photo : celle d'un de leurs produits, migration …_photos_des_rayons).
  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, position) values
    ('00000000-0000-4000-8002-000000000801', b, null, 'smartphones', 'Smartphones', 'Neufs, scellés, garantis.', 1),
    ('00000000-0000-4000-8002-000000000802', b, null, 'audio',       'Audio',       'Écouteurs et enceintes sans fil.', 2),
    ('00000000-0000-4000-8002-000000000803', b, null, 'accessoires', 'Accessoires', 'Chargeurs, câbles, coques et protections.', 3);
  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, position) values
    ('00000000-0000-4000-8002-000000000804', b, '00000000-0000-4000-8002-000000000803', 'chargeurs-et-cables',   'Chargeurs et câbles',   1),
    ('00000000-0000-4000-8002-000000000805', b, '00000000-0000-4000-8002-000000000803', 'coques-et-protections', 'Coques et protections', 2);

  insert into public.attributs (id, boutique_id, cle, label_fr, unite, type, filtrable, en_carte, position) values
    ('00000000-0000-4000-8006-000000000801', b, 'ecran',       'Écran',        'pouces', 'nombre', true,  true,  0),
    ('00000000-0000-4000-8006-000000000802', b, 'memoire',     'Mémoire vive', 'Go',     'nombre', true,  false, 1),
    ('00000000-0000-4000-8006-000000000803', b, 'connectique', 'Connectique',  null,     'texte',  true,  false, 2),
    ('00000000-0000-4000-8006-000000000804', b, 'garantie',    'Garantie',     'mois',   'nombre', true,  false, 3);
  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
  select b, c.id, a.id
    from public.categories c cross join public.attributs a
   where c.boutique_id = b and a.boutique_id = b
     and (a.cle = 'garantie'
          or (a.cle in ('ecran', 'memoire') and c.slug = 'smartphones')
          or (a.cle = 'connectique' and c.slug <> 'smartphones'));

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position) values
    ('00000000-0000-4000-8003-000000000801', b, '00000000-0000-4000-8002-000000000801', 'galaxy-a55-5g', 'Galaxy A55 5G',
     'Écran Super AMOLED 6,6 pouces, triple capteur 50 Mpx, batterie 5 000 mAh.', 'Samsung', null, true, true, 1),
    ('00000000-0000-4000-8003-000000000802', b, '00000000-0000-4000-8002-000000000801', 'redmi-note-13-pro', 'Redmi Note 13 Pro',
     'Capteur 200 Mpx, charge rapide 67 W, écran 120 Hz.', 'Xiaomi', null, true, true, 2),
    ('00000000-0000-4000-8003-000000000803', b, '00000000-0000-4000-8002-000000000801', 'iphone-15', 'iPhone 15',
     'Puce A16 Bionic, Dynamic Island, USB-C.', 'Apple', null, true, true, 3),
    ('00000000-0000-4000-8003-000000000804', b, '00000000-0000-4000-8002-000000000802', 'ecouteurs-buds-fe', 'Écouteurs Buds FE',
     'Réduction de bruit active, 30 heures d''autonomie avec le boîtier.', 'Samsung', null, true, true, 4),
    ('00000000-0000-4000-8003-000000000805', b, '00000000-0000-4000-8002-000000000802', 'enceinte-flip-6', 'Enceinte Flip 6',
     'Étanche IP67, 12 heures d''autonomie.', 'JBL', null, true, false, 5),
    ('00000000-0000-4000-8003-000000000806', b, '00000000-0000-4000-8002-000000000804', 'chargeur-rapide-25-w', 'Chargeur rapide 25 W',
     'USB-C, charge ultra rapide.', 'Samsung', null, true, false, 6),
    ('00000000-0000-4000-8003-000000000807', b, '00000000-0000-4000-8002-000000000805', 'coque-silicone-galaxy-a55', 'Coque silicone Galaxy A55',
     'Silicone doux, intérieur microfibre.', 'Samsung', null, true, false, 7),
    ('00000000-0000-4000-8003-000000000808', b, '00000000-0000-4000-8002-000000000804', 'cable-usb-c-vers-usb-c-1-m', 'Câble USB-C vers USB-C 1 m',
     'Charge et données, 60 W.', 'Xiaomi', null, true, false, 8),
    ('00000000-0000-4000-8003-000000000809', b, '00000000-0000-4000-8002-000000000805', 'verre-trempe-iphone-15', 'Verre trempé iPhone 15',
     'Dureté 9H, pose sans bulles.', null, null, true, false, 9);

  -- La clé « couleur » : la fiche montre des pastilles (application/src/lib/coloris.ts).
  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  select b, o.produit_id::uuid, o.cle, o.label, o.position
    from (values
      ('00000000-0000-4000-8003-000000000801', 'couleur',  'Couleur',  1),
      ('00000000-0000-4000-8003-000000000801', 'stockage', 'Stockage', 2),
      ('00000000-0000-4000-8003-000000000802', 'couleur',  'Couleur',  1),
      ('00000000-0000-4000-8003-000000000803', 'couleur',  'Couleur',  1),
      ('00000000-0000-4000-8003-000000000805', 'couleur',  'Couleur',  1)
    ) as o(produit_id, cle, label, position);

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, prix_barre_millimes, stock, poids_grammes, position)
  select b, v.produit_id::uuid, v.sku, v.options::jsonb, v.prix, v.barre, v.stock, v.poids, v.position
    from (values
      ('00000000-0000-4000-8003-000000000801', 'SAM-A55-128-NOIR',   '{"couleur": "Noir", "stockage": "128 Go"}', 1499000::bigint, 1649000::bigint, 12, 420, 1::smallint),
      ('00000000-0000-4000-8003-000000000801', 'SAM-A55-256-NOIR',   '{"couleur": "Noir", "stockage": "256 Go"}', 1699000::bigint, null::bigint,     8, 420, 2::smallint),
      ('00000000-0000-4000-8003-000000000801', 'SAM-A55-128-BLEU',   '{"couleur": "Bleu", "stockage": "128 Go"}', 1499000::bigint, 1649000::bigint,  5, 420, 3::smallint),
      ('00000000-0000-4000-8003-000000000802', 'XIA-RN13P-256-NOIR', '{"couleur": "Noir"}',                       1199000::bigint, null::bigint,    20, 400, 1::smallint),
      ('00000000-0000-4000-8003-000000000802', 'XIA-RN13P-256-VERT', '{"couleur": "Vert"}',                       1199000::bigint, null::bigint,     0, 400, 2::smallint),
      ('00000000-0000-4000-8003-000000000803', 'APL-IP15-128-NOIR',  '{"couleur": "Noir"}',                       3899000::bigint, null::bigint,     4, 380, 1::smallint),
      ('00000000-0000-4000-8003-000000000803', 'APL-IP15-128-ROSE',  '{"couleur": "Rose"}',                       3899000::bigint, null::bigint,     3, 380, 2::smallint),
      ('00000000-0000-4000-8003-000000000804', 'SAM-BUDSFE-BLANC',   '{}',                                         349000::bigint,  399000::bigint, 25, 120, 1::smallint),
      ('00000000-0000-4000-8003-000000000805', 'JBL-FLIP6-NOIR',     '{"couleur": "Noir"}',                        459000::bigint, null::bigint,    14, 650, 1::smallint),
      ('00000000-0000-4000-8003-000000000805', 'JBL-FLIP6-ROUGE',    '{"couleur": "Rouge"}',                       459000::bigint, null::bigint,     6, 650, 2::smallint),
      ('00000000-0000-4000-8003-000000000806', 'SAM-CH25W',          '{}',                                          69000::bigint, null::bigint,    60,  90, 1::smallint),
      ('00000000-0000-4000-8003-000000000807', 'SAM-COQ-A55-NOIR',   '{}',                                          39000::bigint, null::bigint,    40,  60, 1::smallint),
      ('00000000-0000-4000-8003-000000000808', 'XIA-CAB-USBC',       '{}',                                          25000::bigint, null::bigint,   100,  40, 1::smallint),
      ('00000000-0000-4000-8003-000000000809', 'GEN-VT-IP15',        '{}',                                          29000::bigint, null::bigint,    80,  40, 1::smallint)
    ) as v(produit_id, sku, options, prix, barre, stock, poids, position);

  -- Les visuels : un par coloris, attitré à ses déclinaisons (la fiche change de photo avec la couleur).
  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid,
         (select v.id from public.variantes v where v.boutique_id = b and v.sku = i.sku),
         'phone-house-tunis/produits/' || i.fichier || '-1200.webp', i.alt, i.position
    from (values
      ('00000000-0000-4000-8003-000000000801', 'SAM-A55-128-NOIR',   'galaxy-a55-noir',         'Smartphone noir, de dos et de face',             1),
      ('00000000-0000-4000-8003-000000000801', null,                 'galaxy-a55-noir-face',    'Smartphone noir vu de face',                     2),
      ('00000000-0000-4000-8003-000000000801', 'SAM-A55-128-BLEU',   'galaxy-a55-bleu',         'Smartphone bleu, de dos et de face',             3),
      ('00000000-0000-4000-8003-000000000802', 'XIA-RN13P-256-NOIR', 'redmi-note-13-pro-noir',  'Smartphone noir à deux objectifs',               1),
      ('00000000-0000-4000-8003-000000000802', 'XIA-RN13P-256-VERT', 'redmi-note-13-pro-vert',  'Smartphone vert à deux objectifs',               2),
      ('00000000-0000-4000-8003-000000000803', 'APL-IP15-128-NOIR',  'iphone-15-noir',          'Smartphone noir, de dos et de face',             1),
      ('00000000-0000-4000-8003-000000000803', 'APL-IP15-128-ROSE',  'iphone-15-rose',          'Smartphone rose, de dos et de face',             2),
      ('00000000-0000-4000-8003-000000000804', null,                 'ecouteurs-buds-fe-blanc', 'Écouteurs blancs au-dessus de leur boîtier',     1),
      ('00000000-0000-4000-8003-000000000805', 'JBL-FLIP6-NOIR',     'enceinte-flip-6-noir',    'Enceinte cylindrique noire',                     1),
      ('00000000-0000-4000-8003-000000000805', 'JBL-FLIP6-ROUGE',    'enceinte-flip-6-rouge',   'Enceinte cylindrique rouge',                     2),
      ('00000000-0000-4000-8003-000000000806', null,                 'chargeur-rapide-25w',     'Chargeur secteur blanc de 25 W',                 1),
      ('00000000-0000-4000-8003-000000000807', null,                 'coque-silicone-a55-noir', 'Coque noire en silicone, vue de dos',            1),
      ('00000000-0000-4000-8003-000000000808', null,                 'cable-usb-c-1m',          'Câble USB-C enroulé',                            1),
      ('00000000-0000-4000-8003-000000000809', null,                 'verre-trempe-iphone-15',  'Verre de protection transparent',                1)
    ) as i(produit_id, sku, fichier, alt, position);

  update public.produits p set caracteristiques = c.valeurs::jsonb
    from (values
      ('00000000-0000-4000-8003-000000000801', '{"ecran": "6.6", "memoire": "8", "garantie": "12"}'),
      ('00000000-0000-4000-8003-000000000802', '{"ecran": "6.67", "memoire": "8", "garantie": "12"}'),
      ('00000000-0000-4000-8003-000000000803', '{"ecran": "6.1", "memoire": "6", "garantie": "12"}'),
      ('00000000-0000-4000-8003-000000000804', '{"connectique": "Bluetooth 5.2", "garantie": "12"}'),
      ('00000000-0000-4000-8003-000000000805', '{"connectique": "Bluetooth 5.1, USB-C", "garantie": "12"}'),
      ('00000000-0000-4000-8003-000000000806', '{"connectique": "USB-C", "garantie": "6"}'),
      ('00000000-0000-4000-8003-000000000808', '{"connectique": "USB-C vers USB-C"}')
    ) as c(produit_id, valeurs)
   where p.boutique_id = b and p.id = c.produit_id::uuid;

  -- La marque : structure Commerce (l'en-tête noir, la recherche d'abord), l'accent bleu du métier.
  insert into public.themes (boutique_id, code, couleurs, polices, textes, sections) values
    (b, 'commerce', '{"accent": "#38BDF8"}', '{"titres": "archivo", "texte": "archivo"}',
     $t${"resume_fr": "Smartphones, audio et accessoires, neufs et garantis. Paiement à la livraison, partout en Tunisie.",
       "seo_titre_fr": "Phone House Tunis — smartphones et accessoires, paiement à la livraison",
       "origine_fr": "Tunis",
       "politique_retour_fr": "Produit neuf, scellé, garanti ; rétractation possible si l'emballage n'a pas été ouvert."}$t$,
     $s$[
       {"type": "hero", "lien": "/categorie/smartphones",
        "textes": {"etiquette_fr": "Neufs · scellés · garantis",
                   "titre_fr": "Le bon téléphone,\nlivré chez vous.",
                   "chapo_fr": "Smartphones, écouteurs, enceintes et accessoires : vous payez à la livraison, partout en Tunisie.",
                   "cta_fr": "Voir les smartphones",
                   "image_alt_fr": "Trois smartphones, bleu, noir et rose, sur un fond sombre"},
        "image": {"chemin": "phone-house-tunis/accueil/ouverture-2000.webp", "chemin_portrait": "phone-house-tunis/accueil/ouverture-portrait-1200.webp"}},
       {"type": "engagements"},
       {"type": "rayons"},
       {"type": "selection", "nombre": 8, "tri": "nouveautes", "textes": {"titre_fr": "Les nouveautés"}},
       {"type": "selection", "nombre": 4, "rayon": "accessoires", "textes": {"titre_fr": "Les indispensables"}},
       {"type": "marques"}
     ]$s$);

  -- Un backoffice « en production » : deux mois et demi de clients, de commandes à toutes
  -- les étapes, de visites et de paniers (migration simuler_activite ; aucun avis inventé).
  perform private.simuler_activite(b, 75);
  perform private.simuler_suites(b);
  perform private.nommer_paniers_demo(b);
end
$$;
