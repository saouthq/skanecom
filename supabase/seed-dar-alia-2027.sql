-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : DAR ALIA, la vaisselle peinte
-- =====================================================================
-- La boutique de la maison (supabase/seed-maison.sql) s'ouvrait sur un salon
-- qui n'était à personne. Elle s'ouvre sur sa vaisselle peinte, et ses couleurs
-- sont celles de la faïence : du blanc, et le bleu peint à la main. Une seule
-- lettre, simple et moderne (DM Sans).
--
-- Six pièces nouvelles et leurs photos (CC0, supabase/fichiers-demo/CREDITS.md).
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh) : les parcours s'appuient sur le catalogue d'origine.
-- Rejouable sans dommage ; sans effet si la boutique n'existe pas.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000005';
  tables constant uuid := '00000000-0000-4000-8002-000000000501';
  deco constant uuid := '00000000-0000-4000-8002-000000000502';
  linge constant uuid := '00000000-0000-4000-8002-000000000503';
begin
  if not exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, prix_min_millimes, publie, mis_en_avant, position) values
    ('00000000-0000-4000-8003-000000002401', b, tables, 'bols-trois-couleurs', 'Trois bols, trois couleurs',
     'Faïence peinte à la main : un bol bleu à étoiles, un rose, un jaune. Ils s''empilent, passent au lave-vaisselle, et réveillent une étagère. Diamètre 14 cm.', 69000, true, true, -6),
    ('00000000-0000-4000-8003-000000002402', b, tables, 'grands-bols-bleus', 'Grand bol à fleurs bleues',
     'Un grand bol de faïence blanche semé de petites fleurs bleues, posées une à une au tampon. Pour la salade, les fruits, ou la chorba. Diamètre 22 cm.', 48000, true, true, -5),
    ('00000000-0000-4000-8003-000000002403', b, deco, 'vases-verre-couleur', 'Vase en verre de couleur',
     'Verre recyclé soufflé dans un moule à relief : la lumière y fait le reste. Hauteur 24 cm.', 39000, true, true, -4),
    ('00000000-0000-4000-8003-000000002404', b, deco, 'tabouret-ceramique-bleu', 'Tabouret en céramique bleue',
     'Une assise, une petite table, un support pour une plante : il vit dedans comme dehors. Émail bleu, croisillons en relief. Hauteur 45 cm.', 289000, true, true, -3),
    ('00000000-0000-4000-8003-000000002405', b, linge, 'serviettes-lin-lave', 'Serviettes en lin lavé, par quatre',
     'Lin lavé couleur sable, ourlet cousu main. Une ficelle, un brin de thym, et la table est mise. 45 × 45 cm.', 79000, true, true, -2),
    ('00000000-0000-4000-8003-000000002406', b, deco, 'vase-visage-blanc', 'Vase visage, faïence blanche',
     'Un visage qui dort, en faïence mate. Seul sur une étagère, ou avec trois branches. Hauteur 26 cm.', 95000, true, true, -1)
  on conflict (id) do nothing;

  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
  select b, '00000000-0000-4000-8003-000000002403', 'couleur', 'Couleur', 1
   where not exists (select 1 from public.produit_options x where x.boutique_id = b and x.produit_id = '00000000-0000-4000-8003-000000002403');

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, position)
  select b, v.id::uuid, v.sku, v.options::jsonb, v.prix, v.stock, v.rang
    from (values
      ('00000000-0000-4000-8003-000000002401', 'DAR-BOL3', '{}', 69000, 14, 1),
      ('00000000-0000-4000-8003-000000002402', 'DAR-BOLB', '{}', 48000, 21, 1),
      ('00000000-0000-4000-8003-000000002403', 'DAR-VER-TUR', '{"couleur": "Turquoise"}', 39000, 9, 1),
      ('00000000-0000-4000-8003-000000002403', 'DAR-VER-JAU', '{"couleur": "Jaune"}', 39000, 7, 2),
      ('00000000-0000-4000-8003-000000002403', 'DAR-VER-ORA', '{"couleur": "Orange"}', 39000, 5, 3),
      ('00000000-0000-4000-8003-000000002404', 'DAR-TAB', '{}', 289000, 4, 1),
      ('00000000-0000-4000-8003-000000002405', 'DAR-SERV', '{}', 79000, 18, 1),
      ('00000000-0000-4000-8003-000000002406', 'DAR-VIS', '{}', 95000, 6, 1)
    ) as v(id, sku, options, prix, stock, rang)
   where not exists (select 1 from public.variantes x where x.boutique_id = b and x.sku = v.sku);

  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position)
  select b, v.id::uuid, v.chemin, v.alt, v.position
    from (values
      ('00000000-0000-4000-8003-000000002401', 'dar-alia/2027/bols-roses-1-1600.webp', 'Trois bols peints, bleu, rose et jaune, empilés devant un mur rose', 1),
      ('00000000-0000-4000-8003-000000002402', 'dar-alia/2027/bols-bleus-1-1600.webp', 'Un grand bol blanc à fleurs bleues devant une pile de bols', 1),
      ('00000000-0000-4000-8003-000000002402', 'dar-alia/2027/bols-bleus-2-1800.webp', 'Des bols bleus et blancs empilés sur un plan de travail', 2),
      ('00000000-0000-4000-8003-000000002403', 'dar-alia/2027/vases-verre-1-1600.webp', 'Trois vases en verre, jaune, turquoise et orange, dans la lumière', 1),
      ('00000000-0000-4000-8003-000000002404', 'dar-alia/2027/tabouret-1-1600.webp', 'Un tabouret de céramique bleue à croisillons, une plante posée dessus', 1),
      ('00000000-0000-4000-8003-000000002405', 'dar-alia/2027/serviettes-1-1600.webp', 'Une serviette de lin roulée, nouée d''une ficelle avec un brin de verdure, sur une assiette blanche', 1),
      ('00000000-0000-4000-8003-000000002405', 'dar-alia/2027/serviettes-2-1600.webp', 'Le nœud de ficelle et le brin de verdure, de près', 2),
      ('00000000-0000-4000-8003-000000002406', 'dar-alia/2027/visage-1-1600.webp', 'Un vase blanc en forme de visage endormi', 1)
    ) as v(id, chemin, alt, position)
   where not exists (select 1 from public.produit_images i where i.boutique_id = b and i.produit_id = v.id::uuid and i.chemin = v.chemin);

  update public.categories c set image_chemin = v.chemin
    from (values ('cuisine-et-table', 'dar-alia/2027/bols-roses-1-1600.webp'), ('decoration', 'dar-alia/2027/vases-verre-1-1600.webp'), ('linge-de-maison', 'dar-alia/2027/serviettes-1-1600.webp')) as v(slug, chemin)
   where c.boutique_id = b and c.slug = v.slug;

  update public.themes set
    couleurs = '{"fond": "#FFFFFF", "surface": "#FFFFFF", "surface_2": "#F3F4F7", "filet": "#E1E4EA", "filet_fort": "#BEC4CE", "contour_champ": "#757C89",
                 "encre": "#151A22", "encre_doux": "#5A606B", "accent": "#23508A", "accent_clair": "#DDE5F2"}',
    polices = '{"titres": "dm-sans", "texte": "dm-sans"}',
    style = '{"coins": "doux", "boutons": "pleins", "titres": "ample", "cartes": "nues", "photos": "1-1"}',
    sections = $j$[
      {"type": "hero", "lien": "/categorie/cuisine-et-table",
       "textes": {"titre_fr": "Tourné, peint, cuit, posé sur votre table.",
                  "chapo_fr": "Grès de Nabeul, kilims de Kairouan, bois d'olivier de Sfax : des pièces qui sortent de l'atelier, pas de l'usine.",
                  "cta_fr": "Voir la vaisselle",
                  "image_alt_fr": "Des bols de faïence blanche à fleurs bleues, empilés"},
       "image": {"chemin": "dar-alia/2027/ouverture-2400.webp", "chemin_portrait": "dar-alia/2027/ouverture-portrait-1400.webp"}},
      {"type": "selection", "nombre": 8, "textes": {"titre_fr": "Les pièces du moment"}},
      {"type": "rayons", "textes": {"titre_fr": "Pièce par pièce"}},
      {"type": "editorial", "lien": "/categorie/cuisine-et-table",
       "textes": {"titre_fr": "Deux pièces ne se ressemblent jamais.",
                  "texte_fr": "Le bleu a coulé ici, le trait a tremblé là : c'est la main qui passe. Nous gardons ces écarts, et nous vous disons, sur chaque fiche, d'où vient la pièce.",
                  "cta_fr": "Toute la table",
                  "image_alt_fr": "L'étal d'un potier : des vases rouges, blancs et bleus, des assiettes empilées"},
       "image": {"chemin": "dar-alia/2027/etal-2000.webp"}},
      {"type": "avis", "nombre": 3},
      {"type": "engagements"}
    ]$j$
  where boutique_id = b;
end
$$;
