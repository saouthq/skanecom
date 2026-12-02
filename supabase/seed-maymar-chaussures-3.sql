-- =====================================================================
-- Maymar chaussures, troisième passe (APERÇU SEULEMENT) : les gestes
-- d'une boutique de souliers — la pointure en pastilles au-dessus des
-- rayons, le guide des pointures sur chaque fiche.
-- Rejouable sans effet.
-- =====================================================================
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'maymar');
begin
  if b is null then
    return;
  end if;
  insert into public.reglages (boutique_id, cle, valeur) values
    (b, 'catalogue.filtres_rapides', 'true'),
    (b, 'catalogue.guide_pointures', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

  -- La fiche : une photo de présentation en grand, les autres en vignettes (la couleur choisie passe en tête).
  update public.themes
     set style = coalesce(style, '{}'::jsonb) || '{"galerie": "vedette"}'::jsonb
   where boutique_id = b;
end
$$;
