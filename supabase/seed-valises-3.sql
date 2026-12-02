-- =====================================================================
-- Escale Bagages, troisième passe (après seed-valises.sql) : la taille en
-- pastilles au-dessus des rayons, et une page d'aide sur le bagage cabine.
--
-- Les limites des compagnies ont été relevées le 02/12/2026 : Transavia
-- sur son site (55 × 40 × 25 cm, 10 kg avec l'accessoire) ; Tunisair
-- (115 cm au total, soit 55 × 40 × 20 cm, 8 kg) et Nouvelair
-- (55 × 35 × 25 cm, 8 kg) d'après la presse et des guides de voyage, leur
-- site ne les donnant pas en clair. La page le dit, et renvoie à la
-- compagnie avant le départ. Rejouable sans effet.
-- =====================================================================
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'escale-bagages');
begin
  if b is null then
    return;
  end if;
  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'catalogue.filtres_rapides', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

  -- La fiche : une photo de présentation en grand, les autres en vignettes (la couleur choisie passe en tête).
  -- Les fonds blancs des photos de studio prennent la teinte de leur cadre (style « fonds » : fondus).
  update public.themes
     set style = coalesce(style, '{}'::jsonb) || '{"galerie": "vedette", "fonds": "fondus"}'::jsonb,
         -- Le cadre des photos, gris froid comme le fond de la page (le crème du gabarit jurait avec lui).
         couleurs = coalesce(couleurs, '{}'::jsonb) || '{"surface_2": "#EBEDF0"}'::jsonb
   where boutique_id = b;

  insert into public.pages_boutique (boutique_id, slug, genre, titre_fr, corps_fr, publie, dans_pied, position)
  select b, 'bagage-cabine', 'texte', 'Bagage cabine : quelles dimensions ?',
$t$Une valise « cabine » ne passe pas en cabine partout : chaque compagnie a ses dimensions et son poids. Voici celles des compagnies les plus prises au départ de Tunisie, roues et poignées comprises.

## Les limites par compagnie

- **Tunisair** (classe économique) : 115 cm au total, soit 55 × 40 × 20 cm, 8 kg.
- **Nouvelair** : 55 × 35 × 25 cm, 8 kg.
- **Transavia** : 55 × 40 × 25 cm, 10 kg en comptant le petit sac à glisser sous le siège ; selon le billet, le bagage cabine est en option.

Relevé en décembre 2026. Les compagnies changent leurs règles d'une saison à l'autre : vérifiez sur le site de la vôtre avant le départ.

## Choisir sa valise

Nos valises cabine font 55 cm de haut. Regardez aussi la profondeur : une valise extensible, une fois ouverte, peut dépasser la limite. Et pesez-la pleine : à 8 kg, une valise de 2 à 3 kg laisse 5 à 6 kg d'affaires.

Un doute sur un modèle ? Écrivez-nous sur WhatsApp, nous vous donnons ses dimensions exactes.$t$,
         true, true, 5
  where not exists (select 1 from public.pages_boutique where boutique_id = b and slug = 'bagage-cabine');
end
$$;
