-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : TARAB AUDIO, un vrai magasin de son
-- =====================================================================
-- Dix articles et trois rayons, dont un d'un seul modèle : la boutique avait
-- l'air de commencer (supabase/seed-audio.sql). Deux rayons s'ouvrent : les
-- micros, et les platines et radios. Les écouteurs rejoignent les casques.
--
-- Les micros portent le nom d'une façon de chanter (mawal, layali,
-- istikhbar) ; la platine, celui d'une suite de malouf (nouba). Les deux
-- radios sont des pièces de collection : une seule de chaque.
--
-- Photos CC0 (supabase/fichiers-demo/CREDITS.md) ; le nom gravé sur trois
-- appareils a été effacé : la boutique et sa marque sont inventées.
--
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh). Rejouable sans dommage ; sans effet si la boutique
-- n'existe pas.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000011';
  casques constant uuid := '00000000-0000-4000-8002-000000002101';
  ecouteurs constant uuid := '00000000-0000-4000-8002-000000002103';
  micros constant uuid := '00000000-0000-4000-8002-000000002104';
  platines constant uuid := '00000000-0000-4000-8002-000000002105';
begin
  if not exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into public.categories (id, boutique_id, parent_id, slug, nom_fr, description_fr, image_chemin, position) values
    (micros,   b, null, 'micros',            'Micros',            'Pour chanter, enregistrer, ou se faire entendre.', 'tarab-audio/2027/scene-1200.webp',       3),
    (platines, b, null, 'platines-et-radios', 'Platines et radios', 'Le son d''avant, prêt à tourner ce soir.',          'tarab-audio/2027/platine-nouba-960.webp', 4)
  on conflict (id) do nothing;

  -- Un rayon d'un seul modèle fait vide : les écouteurs se rangent avec les casques.
  update public.categories set nom_fr = 'Casques et écouteurs', description_fr = 'Pour la rue, le studio, le canapé ou la poche.'
   where boutique_id = b and id = casques;
  update public.produits set categorie_id = casques where boutique_id = b and categorie_id = ecouteurs;
  update public.categories set actif = false, position = 9 where boutique_id = b and id = ecouteurs;

  insert into public.attributs (id, boutique_id, cle, label_fr, unite, type, filtrable, en_carte, position) values
    ('00000000-0000-4000-8006-000000002106', b, 'usage',    'Usage',    null,       'texte',  true,  false, 5),
    ('00000000-0000-4000-8006-000000002107', b, 'vitesses', 'Vitesses', 'tr/min',   'texte',  false, false, 6),
    ('00000000-0000-4000-8006-000000002108', b, 'epoque',   'Époque',   null,       'texte',  true,  false, 7)
  on conflict (id) do nothing;
  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
  select b, r.rayon, a.id
    from (values (micros, 'liaison'), (micros, 'usage'), (micros, 'garantie'),
                 (platines, 'liaison'), (platines, 'vitesses'), (platines, 'epoque'), (platines, 'garantie')) as r(rayon, cle)
    join public.attributs a on a.boutique_id = b and a.cle = r.cle
  on conflict do nothing;

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, marque, prix_min_millimes, publie, mis_en_avant, position) values
    ('00000000-0000-4000-8003-000000002111', b, micros, 'micro-mawal', 'Micro Mawal',
     $t$La grille chromée des grandes scènes, une voix d'aujourd'hui à l'intérieur. Il prend ce qui est devant lui et laisse la salle derrière.

Livré avec sa pince pour pied de micro. Le pied et le câble ne sont pas fournis.$t$, 'Tarab', null, true, true, 11),
    ('00000000-0000-4000-8003-000000002112', b, micros, 'micro-layali', 'Micro Layali',
     $t$Le micro de studio qui entend tout : le souffle, le doigt sur la corde, la fin de la note. Posez-le à vingt centimètres de la voix ou de l'oud, et ne touchez plus à rien.

Il lui faut une carte son avec alimentation 48 V.$t$, 'Tarab', null, true, true, 12),
    ('00000000-0000-4000-8003-000000002113', b, micros, 'micro-istikhbar', 'Micro Istikhbar, prêt à enregistrer',
     $t$Tout est dans la boîte : le micro, sa bonnette en mousse, le filtre qui arrête les « p » et les « b », la suspension et le bras articulé. On branche l'USB à l'ordinateur, on parle.

Pour un podcast, un cours en ligne, une première maquette.$t$, 'Tarab', null, true, true, 13),
    ('00000000-0000-4000-8003-000000002114', b, platines, 'platine-nouba', 'Platine Nouba',
     $t$Un plateau en aluminium, un socle noir mat, quatre pieds qui avalent les vibrations. Vous posez le disque, vous baissez le bras, vous vous asseyez.

Cellule montée et réglée. À brancher sur un amplificateur ou des enceintes actives.$t$, 'Tarab', null, true, true, 14),
    ('00000000-0000-4000-8003-000000002115', b, platines, 'radio-zaman', 'Radio Zaman, rouge grenat',
     $t$Une radio de collection en bakélite, son grand cadran doré, ses petites rayures. Nettoyée, révisée, elle capte les ondes moyennes et trône sur une étagère.

Une seule pièce : celle de la photo.$t$, null, null, true, false, 15),
    ('00000000-0000-4000-8003-000000002116', b, platines, 'radio-kahwa', 'Radio Kahwa',
     $t$La radio des cafés : une façade tissée, deux boutons striés, des noms de villes sur le cadran. Nettoyée et révisée, avec une entrée 3,5 mm ajoutée derrière pour y brancher un téléphone.

Une seule pièce : celle de la photo.$t$, null, null, true, false, 16)
  on conflict (id) do nothing;

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, poids_grammes, position)
  select b, v.produit_id::uuid, v.sku, '{}'::jsonb, v.prix, v.stock, v.poids, 1::smallint
    from (values
      ('00000000-0000-4000-8003-000000002111', 'TAR-MAWAL',     249000::bigint, 11,  620),
      ('00000000-0000-4000-8003-000000002112', 'TAR-LAYALI',    379000::bigint,  6,  540),
      ('00000000-0000-4000-8003-000000002113', 'TAR-ISTIKHBAR', 219000::bigint, 18, 1450),
      ('00000000-0000-4000-8003-000000002114', 'TAR-NOUBA',     789000::bigint,  5, 5600),
      ('00000000-0000-4000-8003-000000002115', 'TAR-ZAMAN',     420000::bigint,  1, 3200),
      ('00000000-0000-4000-8003-000000002116', 'TAR-KAHWA',     350000::bigint,  1, 4100)
    ) as v(produit_id, sku, prix, stock, poids)
   where not exists (select 1 from public.variantes x where x.boutique_id = b and x.sku = v.sku);

  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position)
  select b, i.produit_id::uuid, 'tarab-audio/2027/' || i.fichier || '-960.webp', i.alt, 1
    from (values
      ('00000000-0000-4000-8003-000000002111', 'micro-mawal',     'Micro chromé à grille striée, sur son pied, dans une salle vide'),
      ('00000000-0000-4000-8003-000000002112', 'micro-layali',    'Micro de studio argenté sur un bras noir, au-dessus d''une guitare'),
      ('00000000-0000-4000-8003-000000002113', 'micro-istikhbar', 'Micro noir dans sa suspension, une bonnette en mousse et un filtre rond devant lui'),
      ('00000000-0000-4000-8003-000000002114', 'platine-nouba',   'Platine vinyle noire sur une étagère, des disques rangés au-dessus'),
      ('00000000-0000-4000-8003-000000002115', 'radio-zaman',     'Radio ancienne rouge grenat, un grand cadran doré sur la façade'),
      ('00000000-0000-4000-8003-000000002116', 'radio-kahwa',     'Radio ancienne à façade tissée, posée sur une chaise en bois au milieu des herbes')
    ) as i(produit_id, fichier, alt)
   where not exists (select 1 from public.produit_images x where x.boutique_id = b and x.produit_id = i.produit_id::uuid);

  update public.produits p set caracteristiques = c.valeurs::jsonb
    from (values
      ('00000000-0000-4000-8003-000000002111', '{"liaison": "XLR", "usage": "Scène", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002112', '{"liaison": "XLR", "usage": "Studio", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002113', '{"liaison": "USB", "usage": "Maison et podcast", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002114', '{"liaison": "Câble RCA", "vitesses": "33 et 45", "epoque": "Neuve", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002115', '{"liaison": "Prise secteur", "epoque": "Années 50", "garantie": "24"}'),
      ('00000000-0000-4000-8003-000000002116', '{"liaison": "Entrée 3,5 mm", "epoque": "Années 50", "garantie": "24"}')
    ) as c(produit_id, valeurs)
   where p.boutique_id = b and p.id = c.produit_id::uuid;

  update public.themes set
    textes = textes || '{"resume_fr": "Casques, enceintes, micros et platines, choisis pour le son et garantis deux ans. Paiement à la livraison, partout en Tunisie.",
                         "seo_titre_fr": "Tarab Audio — casques, enceintes, micros et platines"}'::jsonb,
    sections = $s$[
       {"type": "hero", "lien": "/categorie/casques",
        "textes": {"etiquette_fr": "Le son, à Tunis",
                   "titre_fr": "Fermez les yeux.\nÉcoutez.",
                   "chapo_fr": "Le tarab, c'est l'émotion que donne la musique. Nous choisissons nos casques, nos enceintes et nos micros pour ça.",
                   "cta_fr": "Voir les casques",
                   "image_alt_fr": "Casque noir à coussinets surpiqués, posé sur un bois sombre"},
        "image": {"chemin": "tarab-audio/accueil/hero-1600.webp", "chemin_portrait": "tarab-audio/accueil/hero-portrait-960.webp"}},
       {"type": "engagements"},
       {"type": "rayons"},
       {"type": "selection", "nombre": 8, "textes": {"titre_fr": "Ceux qu'on écoute en ce moment"}},
       {"type": "editorial", "lien": "/categorie/micros",
        "textes": {"etiquette_fr": "Micros",
                   "titre_fr": "Donnez de la voix.",
                   "texte_fr": "Pour la scène, pour le studio, ou pour une première maquette dans la chambre : trois micros, et rien de trop compliqué.",
                   "cta_fr": "Voir les micros",
                   "image_alt_fr": "Un enfant crie de toutes ses forces dans un micro de studio"},
        "image": {"chemin": "tarab-audio/2027/voix-1200.webp"}},
       {"type": "selection", "nombre": 4, "rayon": "platines-et-radios", "textes": {"titre_fr": "Le son d'avant, ce soir"}},
       {"type": "editorial", "lien": "/produit/casque-malouf",
        "textes": {"etiquette_fr": "Casque Malouf",
                   "titre_fr": "La ville se tait.",
                   "texte_fr": "Vingt heures sans fil, puis un cordon rouge quand la batterie est vide : il ne s'arrête jamais au milieu d'une chanson.",
                   "cta_fr": "Découvrir le Malouf",
                   "image_alt_fr": "Un homme de dos, un casque noir sur les oreilles, sur un quai de métro"},
        "image": {"chemin": "tarab-audio/accueil/recit-1200.webp"}},
       {"type": "selection", "nombre": 3, "rayon": "enceintes", "textes": {"titre_fr": "Pour remplir la pièce"}}
     ]$s$
  where boutique_id = b;
end
$$;
