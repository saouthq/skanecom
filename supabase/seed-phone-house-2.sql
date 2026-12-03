-- =====================================================================
-- SkanEcom · PHONE HOUSE TUNIS, deuxième passe : de vraies photos
-- =====================================================================
-- Écrit par outils/demo-phone-house/generer.mjs : ne pas le retoucher à la main.
--
-- La première version montrait des appareils DESSINÉS. Règle de Skander
-- (03/12/2026) : jamais d'illustration, toujours de vraies photos. Les
-- modèles d'origine (2024) n'étant plus au catalogue des fabricants, chaque
-- produit passe à son équivalent d'aujourd'hui, lu sur le catalogue public
-- de LDLC : nom, référence et code-barres du fabricant, photos de la marque.
-- Les textes sont les nôtres, tirés des fiches ; les prix sont des prix
-- d'exemple (le prix public en euros, converti) ; aucun prix barré ni avis
-- inventé. Crédits : supabase/fichiers-demo/CREDITS.md.
--
-- Une mise à jour SUR PLACE : produits et déclinaisons gardent leurs
-- identifiants, les commandes simulées restent attachées et
-- prennent le nom du produit d'aujourd'hui. Rien n'est supprimé, sauf les
-- lignes de photos, remplacées. Sans effet si la passe a déjà été jouée.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000008';
  arrivage record;
begin
  if not exists (select 1 from public.produits where boutique_id = b and id = '00000000-0000-4000-8003-000000000801' and slug = 'galaxy-a55-5g') then
    return;
  end if;

  update public.produits p
     set slug = n.slug, nom_fr = n.nom, description_fr = n.description, marque = n.marque, caracteristiques = n.caracs::jsonb
    from (values
      ('00000000-0000-4000-8003-000000000801', 'galaxy-a57-5g', 'Galaxy A57 5G', 'Écran Super AMOLED Plus 6,7 pouces à 120 Hz, 8 Go de mémoire vive, batterie 5 000 mAh. Étanche IP68, double SIM, 5G.', 'Samsung', '{"ecran":"6.7","memoire":"8","garantie":"12"}'),
      ('00000000-0000-4000-8003-000000000802', 'redmi-note-17-pro-5g', 'Redmi Note 17 Pro 5G', 'Écran 6,83 pouces à 120 Hz, 6 Go de mémoire vive, 256 Go. Étanche IP68, double SIM, 5G.', 'Xiaomi', '{"ecran":"6.83","memoire":"6","garantie":"12"}'),
      ('00000000-0000-4000-8003-000000000803', 'iphone-17', 'iPhone 17', 'Puce A19, écran Super Retina XDR OLED 6,3 pouces, 256 Go. Étanche IP68, double SIM, 5G.', 'Apple', '{"ecran":"6.3","garantie":"12"}'),
      ('00000000-0000-4000-8003-000000000804', 'ecouteurs-tune-buds-2', 'Écouteurs Tune Buds 2', 'Sans fil, réduction de bruit adaptative, IP54. 12 heures d''autonomie, 36 de plus avec le boîtier.', 'JBL', '{"connectique":"Bluetooth 5.3","garantie":"12"}'),
      ('00000000-0000-4000-8003-000000000805', 'enceinte-flip-7', 'Enceinte Flip 7', 'Enceinte portable de 35 W, étanche IP68, 16 heures d''autonomie.', 'JBL', '{"connectique":"Bluetooth 5.4","garantie":"12"}'),
      ('00000000-0000-4000-8003-000000000806', 'chargeur-secteur-usb-c-25-w', 'Chargeur secteur USB-C 25 W', 'Chargeur secteur USB-C, 25 W.', 'Akashi', '{"connectique":"USB-C","garantie":"6"}'),
      ('00000000-0000-4000-8003-000000000807', 'coque-silicone-galaxy-a57-5g', 'Coque silicone Galaxy A57 5G', 'Silicone au toucher gomme, pour le Samsung Galaxy A57 5G.', 'Akashi', '{}'),
      ('00000000-0000-4000-8003-000000000808', 'cable-usb-c-vers-usb-c-1-m', 'Câble USB-C vers USB-C 1 m', 'Charge et synchronisation, fabriqué en matériaux recyclés.', 'Akashi', '{"connectique":"USB-C vers USB-C"}'),
      ('00000000-0000-4000-8003-000000000809', 'verre-trempe-iphone-17', 'Verre trempé iPhone 17', 'Film de protection intégral en verre trempé, pour l''iPhone 17.', 'Akashi', '{}')
    ) as n(id, slug, nom, description, marque, caracs)
   where p.boutique_id = b and p.id = n.id::uuid;

  -- La référence et le code-barres sont ceux du fabricant ; le stock ne bouge pas.
  update public.variantes v
     set sku = n.sku, code_barres = n.code_barres, options = n.options::jsonb, prix_millimes = n.prix, prix_barre_millimes = null
    from (values
      ('SAM-A55-128-NOIR', 'SM-A576BZABEUB', '8806099028145', '{"couleur":"Gris","stockage":"128 Go"}', 1938000::bigint),
      ('SAM-A55-256-NOIR', 'SM-A576BZADEUB', '8806099028121', '{"couleur":"Gris","stockage":"256 Go"}', 2244000::bigint),
      ('SAM-A55-128-BLEU', 'SM-A576BDBBEUB', '8806099028305', '{"couleur":"Bleu","stockage":"128 Go"}', 1938000::bigint),
      ('XIA-RN13P-256-NOIR', 'MZB0OVIEU', '6939093009963', '{"couleur":"Noir"}', 1292000::bigint),
      ('XIA-RN13P-256-VERT', 'MZB0OY2EU', '6939093005774', '{"couleur":"Bleu"}', 1292000::bigint),
      ('APL-IP15-128-NOIR', 'MG6J4F-A', '0195950643435', '{"couleur":"Noir"}', 3805000::bigint),
      ('APL-IP15-128-ROSE', 'MG6M4F-A', '0195950644036', '{"couleur":"Lavande"}', 3805000::bigint),
      ('SAM-BUDSFE-BLANC', 'JBLTBUDS2BLK', '1200130016356', '{}', 204000::bigint),
      ('JBL-FLIP6-NOIR', 'JBLFLIP7BLK', '1200130019272', '{"couleur":"Noir"}', 306000::bigint),
      ('JBL-FLIP6-ROUGE', 'JBLFLIP7RED', '1200130019296', '{"couleur":"Rouge"}', 306000::bigint),
      ('SAM-CH25W', 'ALTACGF25WH', '3614260032816', '{}', 44000::bigint),
      ('SAM-COQ-A55-NOIR', 'ALTCSTSA57BLK', '3614260033370', '{}', 37300::bigint),
      ('XIA-CAB-USBC', 'ALTECOTCBLK', '3614260029922', '{}', 33800::bigint),
      ('GEN-VT-IP15', 'ALTVTI17GLA', '3614260032984', '{}', 37200::bigint)
    ) as n(ancienne, sku, code_barres, options, prix)
   where v.boutique_id = b and v.sku = n.ancienne;

  -- Un arrivage : les commandes simulées avaient vidé le stock des appareils (tout le rayon en rupture).
  -- Les nouveaux modèles arrivent en quantité, écrits au journal du stock comme une réception.
  perform set_config('skanecom.ecriture_stock', 'on', true);
  for arrivage in
    update public.variantes x
       set stock = x.stock + n.quantite
      from (values
        ('SM-A576BZABEUB', 9),
        ('SM-A576BZADEUB', 5),
        ('SM-A576BDBBEUB', 6),
        ('MZB0OVIEU', 8),
        ('MZB0OY2EU', 7),
        ('MG6J4F-A', 4),
        ('MG6M4F-A', 3),
        ('JBLTBUDS2BLK', 14),
        ('JBLFLIP7BLK', 10),
        ('JBLFLIP7RED', 6)
      ) as n(sku, quantite)
     where x.boutique_id = b and x.sku = n.sku
    returning x.id, n.quantite, x.stock
  loop
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire)
    values (b, arrivage.id, arrivage.quantite, arrivage.stock, 'reception', 'Arrivage des nouveaux modèles (jeu de démo)');
  end loop;
  perform set_config('skanecom.ecriture_stock', '', true);

  -- L'historique des commandes simulées suit : le nom, la déclinaison et la référence d'aujourd'hui.
  update public.commande_lignes l
     set produit_nom = n.nom, variante_libelle = nullif(n.libelle, ''), sku = n.sku
    from (values
      ('SAM-A55-128-NOIR', 'SM-A576BZABEUB', 'Galaxy A57 5G', 'Gris · 128 Go'),
      ('SAM-A55-256-NOIR', 'SM-A576BZADEUB', 'Galaxy A57 5G', 'Gris · 256 Go'),
      ('SAM-A55-128-BLEU', 'SM-A576BDBBEUB', 'Galaxy A57 5G', 'Bleu · 128 Go'),
      ('XIA-RN13P-256-NOIR', 'MZB0OVIEU', 'Redmi Note 17 Pro 5G', 'Noir'),
      ('XIA-RN13P-256-VERT', 'MZB0OY2EU', 'Redmi Note 17 Pro 5G', 'Bleu'),
      ('APL-IP15-128-NOIR', 'MG6J4F-A', 'iPhone 17', 'Noir'),
      ('APL-IP15-128-ROSE', 'MG6M4F-A', 'iPhone 17', 'Lavande'),
      ('SAM-BUDSFE-BLANC', 'JBLTBUDS2BLK', 'Écouteurs Tune Buds 2', ''),
      ('JBL-FLIP6-NOIR', 'JBLFLIP7BLK', 'Enceinte Flip 7', 'Noir'),
      ('JBL-FLIP6-ROUGE', 'JBLFLIP7RED', 'Enceinte Flip 7', 'Rouge'),
      ('SAM-CH25W', 'ALTACGF25WH', 'Chargeur secteur USB-C 25 W', ''),
      ('SAM-COQ-A55-NOIR', 'ALTCSTSA57BLK', 'Coque silicone Galaxy A57 5G', ''),
      ('XIA-CAB-USBC', 'ALTECOTCBLK', 'Câble USB-C vers USB-C 1 m', ''),
      ('GEN-VT-IP15', 'ALTVTI17GLA', 'Verre trempé iPhone 17', '')
    ) as n(ancienne, sku, nom, libelle)
   where l.boutique_id = b and l.sku = n.ancienne;

  -- Les photos : celles des marques remplacent les visuels dessinés. La photo de tête (le premier
  -- coloris) et une seconde vue sont communes au produit ; chaque autre coloris a la sienne.
  delete from public.produit_images where boutique_id = b;
  insert into public.produit_images (boutique_id, produit_id, variante_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid,
         (select v.id from public.variantes v where v.boutique_id = b and v.sku = i.sku),
         'phone-house-tunis/produits/' || i.fichier || '-1200.webp', i.alt, i.position
    from (values
      ('00000000-0000-4000-8003-000000000801', null, 'sm-a576bzabeub', 'Samsung Galaxy A57 5G, gris', 1),
      ('00000000-0000-4000-8003-000000000801', null, 'sm-a576bzabeub-2', 'Samsung Galaxy A57 5G, autre vue', 2),
      ('00000000-0000-4000-8003-000000000801', 'SM-A576BDBBEUB', 'sm-a576bdbbeub', 'Samsung Galaxy A57 5G, bleu', 3),
      ('00000000-0000-4000-8003-000000000802', null, 'mzb0ovieu', 'Xiaomi Redmi Note 17 Pro 5G, noir', 1),
      ('00000000-0000-4000-8003-000000000802', null, 'mzb0ovieu-2', 'Xiaomi Redmi Note 17 Pro 5G, autre vue', 2),
      ('00000000-0000-4000-8003-000000000802', 'MZB0OY2EU', 'mzb0oy2eu', 'Xiaomi Redmi Note 17 Pro 5G, bleu', 3),
      ('00000000-0000-4000-8003-000000000803', null, 'mg6j4f-a', 'Apple iPhone 17, noir', 1),
      ('00000000-0000-4000-8003-000000000803', null, 'mg6j4f-a-2', 'Apple iPhone 17, autre vue', 2),
      ('00000000-0000-4000-8003-000000000803', 'MG6M4F-A', 'mg6m4f-a', 'Apple iPhone 17, lavande', 3),
      ('00000000-0000-4000-8003-000000000804', null, 'jbltbuds2blk', 'JBL Écouteurs Tune Buds 2', 1),
      ('00000000-0000-4000-8003-000000000804', null, 'jbltbuds2blk-2', 'JBL Écouteurs Tune Buds 2, autre vue', 2),
      ('00000000-0000-4000-8003-000000000805', null, 'jblflip7blk', 'JBL Enceinte Flip 7, noir', 1),
      ('00000000-0000-4000-8003-000000000805', null, 'jblflip7blk-2', 'JBL Enceinte Flip 7, autre vue', 2),
      ('00000000-0000-4000-8003-000000000805', 'JBLFLIP7RED', 'jblflip7red', 'JBL Enceinte Flip 7, rouge', 3),
      ('00000000-0000-4000-8003-000000000806', null, 'altacgf25wh', 'Akashi Chargeur secteur USB-C 25 W', 1),
      ('00000000-0000-4000-8003-000000000806', null, 'altacgf25wh-2', 'Akashi Chargeur secteur USB-C 25 W, autre vue', 2),
      ('00000000-0000-4000-8003-000000000807', null, 'altcstsa57blk', 'Akashi Coque silicone Galaxy A57 5G', 1),
      ('00000000-0000-4000-8003-000000000807', null, 'altcstsa57blk-2', 'Akashi Coque silicone Galaxy A57 5G, autre vue', 2),
      ('00000000-0000-4000-8003-000000000808', null, 'altecotcblk', 'Akashi Câble USB-C vers USB-C 1 m', 1),
      ('00000000-0000-4000-8003-000000000808', null, 'altecotcblk-2', 'Akashi Câble USB-C vers USB-C 1 m, autre vue', 2),
      ('00000000-0000-4000-8003-000000000809', null, 'altvti17gla', 'Akashi Verre trempé iPhone 17', 1),
      ('00000000-0000-4000-8003-000000000809', null, 'altvti17gla-2', 'Akashi Verre trempé iPhone 17, autre vue', 2)
    ) as i(produit_id, sku, fichier, alt, position);

  -- Les rayons : leur photo au format de la tuile (sans elle, la vitrine prend celle d'un produit, carrée).
  update public.categories c
     set image_chemin = 'phone-house-tunis/rayons/' || c.slug || '-1200.webp'
   where c.boutique_id = b and c.slug in ('smartphones', 'audio', 'accessoires');

  -- L'accueil : l'ouverture montée avec ces photos (outils/demo-phone-house/ouverture.mjs), et son texte.
  update public.themes t
     set sections = replace(replace(replace(t.sections::text,
           'phone-house-tunis/accueil/ouverture-2000.webp', 'phone-house-tunis/accueil/ouverture-photos-2000.webp'),
           'phone-house-tunis/accueil/ouverture-portrait-1200.webp', 'phone-house-tunis/accueil/ouverture-photos-portrait-1200.webp'),
           'Trois smartphones, bleu, noir et rose, sur un fond sombre', 'Trois smartphones : un iPhone 17 lavande, un Galaxy A57 bleu nuit et un Redmi Note 17 Pro noir, sur un fond sombre')::jsonb
   where t.boutique_id = b;
  -- Un brouillon de vitrine en cours, s'il y en a un, suit les mêmes chemins.
  update public.themes_brouillons t
     set contenu = replace(replace(t.contenu::text,
           'phone-house-tunis/accueil/ouverture-2000.webp', 'phone-house-tunis/accueil/ouverture-photos-2000.webp'),
           'phone-house-tunis/accueil/ouverture-portrait-1200.webp', 'phone-house-tunis/accueil/ouverture-photos-portrait-1200.webp')::jsonb
   where t.boutique_id = b;
end
$$;
