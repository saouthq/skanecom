-- =====================================================================
-- SkanEcom · jeu de démonstration : TARAB AUDIO (casques et enceintes)
-- =====================================================================
-- La démonstration du métier « High-tech », sous un nom inventé : Phone House
-- et DEWALT, qui montrent aussi la structure Commerce, portent des noms de
-- marques réelles et ne paraissent pas sur le site de SkanEcom. Celle-ci, si.
-- C'est aussi la seule démonstration née en mode sombre.
--
-- Le tarab : l'émotion que donne la musique. Chaque pièce porte le nom d'un
-- instrument ou d'un chant d'ici (oud, rabab, kamanja, darbouka, malouf…).
--
-- Photos : Openverse, CC0 (supabase/fichiers-demo/CREDITS.md), choisies sans
-- marque visible. Plusieurs photos d'un produit : le même appareil, sous
-- plusieurs angles. La marque « Tarab » est fictive ; prix et fiches sont
-- des exemples. Aucun avis inventé.
--
-- Un fichier à part : l'aperçu en ligne joue chaque jeu une fois
-- (supabase/functions/apercu-installer). Rejouable sans dommage.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000011';
  arrivage record;
begin
  if exists (select 1 from plateforme.boutiques where id = b or slug = 'tarab-audio') then
    return;
  end if;

  insert into plateforme.boutiques (id, slug, nom, statut, langues_actives, demonstration, sur_le_site) values
    (b, 'tarab-audio', 'Tarab Audio', 'active', '{fr}', true, true);
  insert into plateforme.domaines (hote, boutique_id, type, principal) values
    ('audio.localhost', b, 'sous_domaine', true);

  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'commande.prefixe_numero',           '"TAR"'),
    (b, 'livraison.frais_fixes_millimes',    '7000'),
    (b, 'livraison.seuil_gratuite_millimes', '150000'),
    -- Les réglages du préréglage high-tech.
    (b, 'catalogue.favoris',                 'true'),
    (b, 'catalogue.prevenir_retour',         'true'),
    (b, 'catalogue.ajout_carte',             'true'),
    (b, 'vitrine.partage',                   'true'),
    (b, 'vitrine.whatsapp_flottant',         'true'),
    (b, 'sav.garantie_mois',                 '24'),
    (b, 'contact.telephone',                 '"21670000011"'),
    (b, 'contact.whatsapp',                  '"21670000011"'),
    (b, 'contact.horaires',                  '"Du mardi au samedi, de 10 h à 19 h"'),
    (b, 'legal.email',                       '"bonjour@tarab-audio.exemple.tn"'),
    (b, 'vitrine.annonce',                   '"Livraison offerte dès 150 dinars · paiement à la livraison"');
  insert into plateforme.modules_actifs (boutique_id, module) values (b, 'sav');

  insert into public.zones_livraison (id, boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position) values
    ('00000000-0000-4000-8001-000000000111', b, 'Grand Tunis',         7000, 1, 2, 1),
    ('00000000-0000-4000-8001-000000000112', b, 'Reste de la Tunisie', 7000, 2, 4, 2);
  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
  select b, g.code,
         case when g.code in ('tunis', 'ariana', 'ben-arous', 'manouba') then '00000000-0000-4000-8001-000000000111'::uuid
              else '00000000-0000-4000-8001-000000000112'::uuid end
  from public.gouvernorats g;

  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, image_chemin, position) values
    ('00000000-0000-4000-8002-000000002101', b, null, 'casques',   'Casques',   'Pour la rue, le studio ou le canapé.',             'tarab-audio/rayons/casques-960.webp', 1),
    ('00000000-0000-4000-8002-000000002102', b, null, 'enceintes', 'Enceintes', 'De la cuisine au salon, sans fil ou en paire.',    'tarab-audio/accueil/enceintes-1200.webp', 2),
    ('00000000-0000-4000-8002-000000002103', b, null, 'ecouteurs', 'Écouteurs', 'Dans la poche, prêts à partir.',                   'tarab-audio/produits/ecouteurs-fell-960.webp', 3);

  insert into public.attributs (id, boutique_id, cle, label_fr, unite, type, filtrable, en_carte, position) values
    ('00000000-0000-4000-8006-000000002101', b, 'liaison',   'Liaison',   null,   'texte',  true,  true,  0),
    ('00000000-0000-4000-8006-000000002102', b, 'port',      'Port',      null,   'texte',  true,  false, 1),
    ('00000000-0000-4000-8006-000000002103', b, 'autonomie', 'Autonomie', 'h',    'nombre', true,  false, 2),
    ('00000000-0000-4000-8006-000000002104', b, 'membrane',  'Membrane',  'mm',   'nombre', false, false, 3),
    ('00000000-0000-4000-8006-000000002105', b, 'garantie',  'Garantie',  'mois', 'nombre', false, false, 4);
  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
  select b, c.id, a.id
    from public.categories c cross join public.attributs a
   where c.boutique_id = b and a.boutique_id = b and not (a.cle = 'port' and c.slug = 'enceintes');

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position) values
    ('00000000-0000-4000-8003-000000002101', b, '00000000-0000-4000-8002-000000002101', 'casque-malouf', 'Casque Malouf',
     'Sans fil pour la rue, avec son cordon rouge quand la batterie est vide. Les commandes sont sur l''oreillette droite, l''arceau se plie, et il tient dans une poche de manteau.', 'Tarab', null, true, true, 1),
    ('00000000-0000-4000-8003-000000002102', b, '00000000-0000-4000-8002-000000002101', 'casque-oud', 'Casque Oud',
     'Le casque qu''on garde : coussinets surpiqués, étriers en métal, cordon tressé qui ne s''emmêle pas. Fermé, il laisse le bruit dehors et la musique dedans.', 'Tarab', null, true, true, 2),
    ('00000000-0000-4000-8003-000000002103', b, '00000000-0000-4000-8002-000000002101', 'casque-kamanja', 'Casque Kamanja',
     'Grand, blanc et léger : ses oreillettes entourent l''oreille sans la serrer. Pour les après-midi entiers, au parc ou au bureau.', 'Tarab', null, true, true, 3),
    ('00000000-0000-4000-8003-000000002104', b, '00000000-0000-4000-8002-000000002101', 'casque-mizan', 'Casque Mizan',
     'Fait pour répéter : un son droit, sans basses ajoutées, et un long cordon pour rester près de l''instrument.', 'Tarab', null, true, false, 4),
    ('00000000-0000-4000-8003-000000002105', b, '00000000-0000-4000-8002-000000002101', 'casque-rabab', 'Casque Rabab',
     'Un arceau fin, deux coussinets souples, presque rien sur la tête. Le casque des trajets et des appels.', 'Tarab', null, true, false, 5),
    ('00000000-0000-4000-8003-000000002106', b, '00000000-0000-4000-8002-000000002101', 'casque-zokra', 'Casque Zokra menthe',
     'Le plus petit et le plus gai de la maison : un fil, deux pastilles vert menthe, et c''est tout.', 'Tarab', null, true, true, 6),
    ('00000000-0000-4000-8003-000000002107', b, '00000000-0000-4000-8002-000000002102', 'enceinte-darbouka', 'Enceinte Darbouka',
     'Petite, noire, posée n''importe où : la cuisine, le bureau, le bord d''une fenêtre. Douze heures de musique, et on la recharge en USB.', 'Tarab', null, true, true, 7),
    ('00000000-0000-4000-8003-000000002108', b, '00000000-0000-4000-8002-000000002102', 'enceinte-jarre', 'Enceinte Jarre, céramique et bois',
     'Un corps en céramique blanche posé sur un berceau en bois : le son est rond, et l''objet se regarde. Vendue à l''unité, à brancher sur un amplificateur.', 'Tarab', null, true, true, 8),
    ('00000000-0000-4000-8003-000000002109', b, '00000000-0000-4000-8002-000000002102', 'enceintes-bendir', 'Enceintes Bendir, la paire',
     'Deux cubes blancs en équilibre sur leur pointe, tournés vers vous. De chaque côté de l''écran, elles remplissent un bureau.', 'Tarab', null, true, false, 9),
    ('00000000-0000-4000-8003-000000002110', b, '00000000-0000-4000-8002-000000002103', 'ecouteurs-fell', 'Écouteurs Fell',
     'Embouts souples en trois tailles, tiges en métal, cordon mat. Ils isolent bien, et ils se font oublier.', 'Tarab', null, true, true, 10);

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, poids_grammes, position)
  select b, v.produit_id::uuid, v.sku, '{}'::jsonb, v.prix, v.stock, v.poids, 1::smallint
    from (values
      ('00000000-0000-4000-8003-000000002101', 'TAR-MALOUF',   189000::bigint, 24,  310),
      ('00000000-0000-4000-8003-000000002102', 'TAR-OUD',      289000::bigint,  9,  360),
      ('00000000-0000-4000-8003-000000002103', 'TAR-KAMANJA',  149000::bigint, 16,  290),
      ('00000000-0000-4000-8003-000000002104', 'TAR-MIZAN',    129000::bigint, 12,  270),
      ('00000000-0000-4000-8003-000000002105', 'TAR-RABAB',     89000::bigint, 30,  180),
      ('00000000-0000-4000-8003-000000002106', 'TAR-ZOKRA',     69000::bigint, 21,  140),
      ('00000000-0000-4000-8003-000000002107', 'TAR-DARBOUKA',  99000::bigint, 35,  420),
      ('00000000-0000-4000-8003-000000002108', 'TAR-JARRE',    459000::bigint,  4, 3900),
      ('00000000-0000-4000-8003-000000002109', 'TAR-BENDIR-2', 179000::bigint,  8, 1600),
      ('00000000-0000-4000-8003-000000002110', 'TAR-FELL',      59000::bigint, 48,   70)
    ) as v(produit_id, sku, prix, stock, poids);

  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid, 'tarab-audio/produits/' || i.fichier || '-960.webp', i.alt, i.position
    from (values
      ('00000000-0000-4000-8003-000000002101', 'casque-malouf-1',     'Casque noir déplié sur fond blanc, un cordon rouge à l''oreillette', 1),
      ('00000000-0000-4000-8003-000000002101', 'casque-nay',          'Le même casque noir, vu de face',                                     2),
      ('00000000-0000-4000-8003-000000002101', 'casque-malouf-2',     'L''oreillette de près, le cordon rouge branché',                      3),
      ('00000000-0000-4000-8003-000000002101', 'casque-malouf-5',     'Une femme, le casque noir autour du cou',                             4),
      ('00000000-0000-4000-8003-000000002101', 'casque-malouf-3',     'Une main tient le casque sur un quai de métro',                       5),
      ('00000000-0000-4000-8003-000000002102', 'casque-oud',          'Casque noir à coussinets surpiqués, cordon tressé, sur un bois sombre', 1),
      ('00000000-0000-4000-8003-000000002103', 'casque-kamanja-1',    'Grand casque blanc posé sur une table, dehors',                       1),
      ('00000000-0000-4000-8003-000000002103', 'casque-kamanja-2',    'Une femme porte le casque blanc autour du cou, au bord d''une route', 2),
      ('00000000-0000-4000-8003-000000002103', 'casque-kamanja-3',    'Un homme assis sur un banc, le casque blanc branché à son téléphone', 3),
      ('00000000-0000-4000-8003-000000002104', 'casque-mizan',        'Casque noir accroché devant des feuilles d''accords',                 1),
      ('00000000-0000-4000-8003-000000002105', 'casque-rabab-1',      'Casque léger à arceau fin, posé sur un plateau en bois',              1),
      ('00000000-0000-4000-8003-000000002105', 'casque-rabab-2',      'Les coussinets du casque, de près',                                   2),
      ('00000000-0000-4000-8003-000000002106', 'casque-zokra',        'Petit casque vert menthe sur un fond menthe et corail',               1),
      ('00000000-0000-4000-8003-000000002107', 'enceinte-darbouka-1', 'Petite enceinte noire sur un bureau blanc',                           1),
      ('00000000-0000-4000-8003-000000002107', 'enceinte-darbouka-2', 'La même enceinte sur un plan de cuisine, à côté d''un saladier de citrons', 2),
      ('00000000-0000-4000-8003-000000002107', 'enceinte-darbouka-3', 'La même enceinte sur une étagère, devant un mur de briques',          3),
      ('00000000-0000-4000-8003-000000002108', 'enceinte-jarre',      'Enceinte en céramique blanche sur un berceau en bois',                1),
      ('00000000-0000-4000-8003-000000002109', 'enceintes-bendir',    'Deux petites enceintes blanches en forme de cube, posées sur la pointe', 1),
      ('00000000-0000-4000-8003-000000002110', 'ecouteurs-fell',      'Écouteurs intra-auriculaires noirs sur fond clair',                   1)
    ) as i(produit_id, fichier, alt, position);

  update public.produits p set caracteristiques = c.valeurs::jsonb
    from (values
      ('00000000-0000-4000-8003-000000002101', '{"liaison": "Bluetooth et cordon", "port": "Autour de l''oreille", "autonomie": "20", "membrane": "40", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002102', '{"liaison": "Cordon 3,5 mm", "port": "Autour de l''oreille", "membrane": "50", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002103', '{"liaison": "Cordon 3,5 mm", "port": "Autour de l''oreille", "membrane": "40", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002104', '{"liaison": "Cordon 3,5 mm", "port": "Autour de l''oreille", "membrane": "40", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002105', '{"liaison": "Cordon 3,5 mm", "port": "Sur l''oreille", "membrane": "30", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002106', '{"liaison": "Cordon 3,5 mm", "port": "Sur l''oreille", "membrane": "30", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002107', '{"liaison": "Bluetooth", "autonomie": "12", "membrane": "36", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002108', '{"liaison": "Bornes à vis", "membrane": "130", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002109', '{"liaison": "Cordon 3,5 mm", "membrane": "50", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002110', '{"liaison": "Cordon 3,5 mm", "port": "Dans l''oreille", "membrane": "10", "garantie": "24"}')
    ) as c(produit_id, valeurs)
   where p.boutique_id = b and p.id = c.produit_id::uuid;

  -- La structure Commerce, en mode sombre : le noir du bois et des coussinets, l'accent du cordon rouge.
  -- (Les treize couleurs : paletteDerivee('#131416', '#F3F1ED', '#FF6B45', 'sombre'), application/src/lib/apparence.ts.)
  insert into public.themes (boutique_id, code, couleurs, polices, style, textes, sections) values
    (b, 'commerce',
     '{"fond": "#131416", "surface": "#1F2022", "surface_2": "#28292B", "filet": "#323334", "filet_fort": "#525252", "contour_champ": "#838382", "encre": "#F3F1ED", "encre_doux": "#A5A4A2", "accent": "#FF6B45", "accent_clair": "#B34B30", "succes": "#7CC08E", "erreur": "#F08A78", "alerte": "#E3B65C"}',
     '{"titres": "archivo", "texte": "archivo"}',
     '{"mode": "sombre", "coins": "arrondis", "boutons": "pilule", "cartes": "nues", "photos": "1-1", "casse": "normale", "titres": "ample", "teinte": "accent"}',
     $t${"resume_fr": "Casques, écouteurs et enceintes, choisis pour le son et garantis deux ans. Paiement à la livraison, partout en Tunisie.",
       "seo_titre_fr": "Tarab Audio — casques et enceintes, paiement à la livraison",
       "origine_fr": "Tunis",
       "politique_retour_fr": "Retour possible sous 7 jours, appareil intact dans son emballage. Les écouteurs ouverts ne se reprennent pas, par hygiène."}$t$,
     $s$[
       {"type": "hero", "lien": "/categorie/casques",
        "textes": {"etiquette_fr": "Casques et enceintes",
                   "titre_fr": "Fermez les yeux.\nÉcoutez.",
                   "chapo_fr": "Le tarab, c'est l'émotion que donne la musique. Nous choisissons nos casques et nos enceintes pour ça.",
                   "cta_fr": "Voir les casques",
                   "image_alt_fr": "Casque noir à coussinets surpiqués, posé sur un bois sombre"},
        "image": {"chemin": "tarab-audio/accueil/hero-1600.webp", "chemin_portrait": "tarab-audio/accueil/hero-portrait-960.webp"}},
       {"type": "engagements"},
       {"type": "rayons"},
       {"type": "selection", "nombre": 9, "textes": {"titre_fr": "Ceux qu'on écoute en ce moment"}},
       {"type": "editorial", "lien": "/produit/casque-malouf",
        "textes": {"etiquette_fr": "Casque Malouf",
                   "titre_fr": "La ville se tait.",
                   "texte_fr": "Vingt heures sans fil, puis un cordon rouge quand la batterie est vide : il ne s'arrête jamais au milieu d'une chanson.",
                   "cta_fr": "Découvrir le Malouf",
                   "image_alt_fr": "Un homme de dos, un casque noir sur les oreilles, sur un quai de métro"},
        "image": {"chemin": "tarab-audio/accueil/recit-1200.webp"}},
       {"type": "selection", "nombre": 3, "rayon": "enceintes", "textes": {"titre_fr": "Pour remplir la pièce"}}
     ]$s$);

  -- Un backoffice « en production » : deux mois et demi de clients, de commandes à toutes les étapes, de
  -- visites et de paniers (migration simuler_activite ; aucun avis inventé).
  perform private.simuler_activite(b, 75);
  perform private.simuler_suites(b);
  perform private.nommer_paniers_demo(b);

  -- Les commandes simulées ont vidé les rayons : un arrivage les regarnit. Le Mizan reste épuisé, pour
  -- montrer « Prévenez-moi de son retour » ; il ne reste que trois Jarre.
  perform set_config('skanecom.ecriture_stock', 'on', true);
  for arrivage in
    select x.id, q.voulu, q.voulu - x.stock as delta
      from (values ('TAR-MALOUF', 24), ('TAR-OUD', 9), ('TAR-KAMANJA', 16), ('TAR-MIZAN', 0), ('TAR-RABAB', 30), ('TAR-ZOKRA', 21),
                   ('TAR-DARBOUKA', 35), ('TAR-JARRE', 3), ('TAR-BENDIR-2', 8), ('TAR-FELL', 48)) as q(sku, voulu)
      join public.variantes x on x.boutique_id = b and x.sku = q.sku
     where x.stock <> q.voulu
  loop
    update public.variantes set stock = arrivage.voulu where boutique_id = b and id = arrivage.id;
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire)
    values (b, arrivage.id, arrivage.delta, arrivage.voulu, (case when arrivage.delta > 0 then 'reception' else 'correction' end)::public.motif_mouvement_stock, 'Arrivage (jeu de démo)');
  end loop;
  perform set_config('skanecom.ecriture_stock', '', true);
end
$$;
