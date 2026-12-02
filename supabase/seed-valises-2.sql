-- =====================================================================
-- Escale Bagages, deuxième passe (après seed-valises.sql) : l'ouverture
-- de l'accueil refaite.
--
-- La première image laissait sous les roues l'ombre claire des photos
-- d'origine (des plaques grises sur le fond nuit) et partait de photos
-- trop petites. La nouvelle (outils/demo-valises/ouverture.mjs) porte un
-- autre nom : aucun navigateur ne garde l'ancienne. Une boutique déjà
-- installée la prend ici ; rejouable sans effet.
-- =====================================================================
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'escale-bagages');
begin
  if b is null then
    return;
  end if;
  update public.themes
     set sections = replace(sections::text, 'accueil/ouverture-nuit-', 'accueil/ouverture-valises-')::jsonb
   where boutique_id = b and sections::text like '%accueil/ouverture-nuit-%';
  update public.themes_brouillons
     set contenu = replace(contenu::text, 'accueil/ouverture-nuit-', 'accueil/ouverture-valises-')::jsonb
   where boutique_id = b and contenu::text like '%accueil/ouverture-nuit-%';
end
$$;
