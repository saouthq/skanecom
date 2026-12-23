-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : YASMINE BEAUTÉ, le savon vert
-- =====================================================================
-- La page de vente (supabase/seed-beaute.sql, seed-monoproduit.sql) vendait un
-- flacon photographié sur fond blanc : on ne le sentait pas, on ne le voyait
-- pas s'user. Elle vend maintenant un savon, montré sous toutes ses faces par
-- une même série de photos : sec, mouillé, dans sa mousse, dans son sachet.
-- Les couleurs sont les siennes : une encre verte presque noire, un vert
-- d'eau très clair, et du blanc.
--
-- Trois produits nouveaux et leurs photos (CC0, supabase/fichiers-demo/CREDITS.md) ;
-- le sérum et les autres soins restent au catalogue. Aucun avis inventé : la
-- section des avis paraîtra d'elle-même avec le premier.
--
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh) : les parcours s'appuient sur le catalogue d'origine.
-- Rejouable sans dommage ; sans effet si la boutique n'existe pas.
-- =====================================================================

do $$
declare
  b constant uuid := '00000000-0000-4000-8000-000000000004';
  bain constant uuid := '00000000-0000-4000-8002-000000000402';
  coffrets constant uuid := '00000000-0000-4000-8002-000000000406';
  vert constant uuid := '00000000-0000-4000-8003-000000002301';
  mauve constant uuid := '00000000-0000-4000-8003-000000002302';
  duo constant uuid := '00000000-0000-4000-8003-000000002303';
begin
  if not exists (select 1 from plateforme.boutiques where id = b) then
    return;
  end if;

  insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, description_fr, prix_min_millimes, publie, mis_en_avant, position) values
    (vert, b, bain, 'savon-vert', 'Le savon vert',
     $t$Huile d'olive du Sahel, romarin et argile verte. Coulé à froid, découpé à la main, puis laissé six semaines à sécher : il devient dur, il fond lentement, et il ne tiraille pas.

Pour le visage, le corps et les cheveux courts. 110 g.$t$, 18000, true, true, 1),
    (mauve, b, bain, 'savon-mauve', 'Le savon mauve',
     $t$Huile d'olive, argile rose et graines de figue moulues, qui gomment en douceur. Pour le corps, une ou deux fois par semaine. 110 g.$t$, 18000, true, true, 2),
    (duo, b, coffrets, 'les-deux-savons', 'Les deux savons, noués',
     $t$Un savon vert et un savon mauve, noués d'une ficelle de coton, prêts à offrir.$t$, 34000, true, true, 3)
  on conflict (id) do nothing;

  insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, position)
  select b, v.id, v.sku, '{}'::jsonb, v.prix, v.stock, 1
    from (values (vert, 'YAS-VERT', 18000, 64), (mauve, 'YAS-MAUVE', 18000, 41), (duo, 'YAS-DUO', 34000, 22)) as v(id, sku, prix, stock)
   where not exists (select 1 from public.variantes x where x.boutique_id = b and x.produit_id = v.id);

  -- Les offres du savon vert : 48,000 les trois, 84,000 les six.
  insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes) values (b, vert, 3, 48000), (b, vert, 6, 84000)
  on conflict (boutique_id, produit_id, quantite) do nothing;

  insert into public.produit_images (boutique_id, produit_id, chemin, alt_fr, position)
  select b, v.id, v.chemin, v.alt, v.position
    from (values
      (vert, 'yasmine-beaute/2027/savon-vert-1-2000.webp', 'Un savon vert couvert de mousse, posé dans un porte-savon blanc', 1),
      (vert, 'yasmine-beaute/2027/savon-vert-2-2000.webp', 'Le savon vert vu de dessus, des brins de romarin autour', 2),
      (vert, 'yasmine-beaute/2027/savon-vert-3-2000.webp', 'La mousse qui coule sur le savon vert', 3),
      (vert, 'yasmine-beaute/2027/savon-vert-4-2000.webp', 'Le savon vert sur son sachet de voile', 4),
      (vert, 'yasmine-beaute/2027/savon-vert-5-2000.webp', 'Le savon vert et le savon mauve, côte à côte sous une branche', 5),
      (mauve, 'yasmine-beaute/2027/savon-mauve-1-1600.webp', 'Un savon mauve moucheté de graines, des copeaux de savon dessus', 1),
      (mauve, 'yasmine-beaute/2027/savon-mauve-2-1600.webp', 'Le savon mauve dans son papier kraft', 2),
      (mauve, 'yasmine-beaute/2027/savon-mauve-3-1600.webp', 'Le savon mauve et ses copeaux sur une pierre claire', 3),
      (mauve, 'yasmine-beaute/2027/savon-mauve-4-1600.webp', 'Le savon mauve mouillé, des bulles à sa surface', 4),
      (duo, 'yasmine-beaute/2027/duo-1-1600.webp', 'Un savon vert noué d''une ficelle, un savon mauve derrière lui', 1),
      (duo, 'yasmine-beaute/2027/duo-2-1600.webp', 'Les deux savons vus de dessus, l''un noué', 2),
      (duo, 'yasmine-beaute/2027/duo-3-1600.webp', 'Les deux savons posés l''un contre l''autre', 3),
      (duo, 'yasmine-beaute/2027/duo-4-1600.webp', 'Le savon mauve posé sur le savon vert, près d''une fenêtre', 4)
    ) as v(id, chemin, alt, position)
   where not exists (select 1 from public.produit_images i where i.boutique_id = b and i.produit_id = v.id and i.chemin = v.chemin);

  update public.categories set image_chemin = 'yasmine-beaute/2027/duo-4-1600.webp' where boutique_id = b and slug = 'corps-et-bain';
  update public.categories set image_chemin = 'yasmine-beaute/2027/duo-1-1600.webp' where boutique_id = b and slug = 'coffrets';

  -- Ses questions parlaient du sérum : celles du savon.
  update public.pages_boutique set corps_fr = $t$Les réponses aux questions qu'on nous pose le plus. Une autre question ? Écrivez-nous sur WhatsApp.

### Combien de temps dure un savon ?
Un mois et demi environ pour une personne, tous les jours. Posez-le au sec entre deux douches : dans l'eau, il fond deux fois plus vite.

### Convient-il au visage ?
Oui, c'est d'abord pour lui qu'il a été fait. Sur une peau très réactive, essayez-le quelques jours à l'intérieur du poignet.

### Pourquoi le vert n'est-il jamais tout à fait le même ?
La couleur vient de l'argile et de l'huile, pas d'un colorant : elle change un peu d'une coulée à l'autre, et pâlit avec le temps.

### Comment payer ?
À la livraison, en espèces, au livreur. Rien n'est à payer en ligne.

### Combien coûte la livraison ?
7 TND partout en Tunisie, offerte dès 150 TND d'achat. Votre colis arrive en 1 à 2 jours ouvrés dans le Grand Tunis, en 2 à 4 jours ailleurs.

### Puis-je refuser le colis ?
Oui. S'il ne vous convient pas, refusez-le au livreur : vous ne payez rien.$t$
   where boutique_id = b and slug = 'questions-frequentes';

  update public.themes set
    couleurs = '{"fond": "#FFFFFF", "surface": "#FFFFFF", "surface_2": "#F1F5F1", "filet": "#E0E7E1", "filet_fort": "#BAC8BD", "contour_champ": "#6E8574",
                 "encre": "#16211B", "encre_doux": "#56655B", "accent": "#2F6B4F", "accent_clair": "#DDE9E0"}',
    polices = '{"titres": "manrope", "texte": "manrope"}',
    style = '{"coins": "doux", "titres": "ample", "boutons": "pleins", "cartes": "nues", "photos": "4-5"}',
    textes = textes || '{"resume_fr": "Savons, huiles et parfums faits à Tunis, avec peu d''ingrédients. Paiement à la livraison, partout en Tunisie."}'::jsonb,
    sections = $j$[
      {"type": "piece", "produit": "savon-vert",
       "textes": {"titre_fr": "Un savon, trois ingrédients, six semaines de patience.",
                  "texte_fr": "De l'huile d'olive du Sahel, du romarin, de l'argile verte. Rien d'autre à lire sur l'étiquette.\n- Coulé à froid et découpé à la main, à Tunis\n- Pour le visage et le corps, même sensibles\n- 110 g : un mois et demi de douches"}},
      {"type": "editorial",
       "textes": {"titre_fr": "Tout commence par l'huile.",
                  "texte_fr": "Elle vient d'un moulin de Mahdia, de la première pression. On la verse tiède sur la lessive, on tourne lentement, on ajoute le romarin. Puis on attend : six semaines sur l'étagère, à l'ombre.",
                  "image_alt_fr": "De l'huile d'olive versée dans un bol de verre, des olives vertes à côté"},
       "image": {"chemin": "yasmine-beaute/2027/olive-1800.webp"}},
      {"type": "editorial", "lien": "/catalogue",
       "textes": {"titre_fr": "Une peau propre, et rien qui tire.",
                  "texte_fr": "Coulé à froid, le savon garde sa glycérine : elle retient l'eau dans la peau. Faites-le mousser dans les mains, passez, rincez. La crème, après, si vous voulez.",
                  "cta_fr": "Voir tous nos soins",
                  "image_alt_fr": "Une femme, une serviette blanche nouée sur les cheveux, la main sur la joue"},
       "image": {"chemin": "yasmine-beaute/2027/serviette-1800.webp"}},
      {"type": "avis", "nombre": 6},
      {"type": "selection", "nombre": 4, "textes": {"titre_fr": "À côté du savon vert"}},
      {"type": "questions", "page": "questions-frequentes", "nombre": 5, "textes": {"titre_fr": "Vos questions"}},
      {"type": "engagements"}
    ]$j$
  where boutique_id = b;
end
$$;
