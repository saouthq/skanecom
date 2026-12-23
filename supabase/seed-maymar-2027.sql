-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : MAYMAR, chaussures, sur blanc
-- =====================================================================
-- La boutique de chaussures (supabase/seed-maymar-chaussures*.sql) quitte le
-- crème : du blanc, un gris de vitrine derrière les souliers, une encre
-- presque noire, et le bordeaux des escarpins Terry pour les gestes. Plus de surtitres en
-- capitales. Catalogue et photos inchangés.
-- Pour l'aperçu en ligne seulement. Rejouable ; sans effet sans la boutique.
-- =====================================================================

update public.themes t set
  couleurs = '{"fond": "#FFFFFF", "surface": "#FFFFFF", "surface_2": "#F5F4F4", "filet": "#E7E4E4", "filet_fort": "#C9C3C3", "contour_champ": "#807778",
               "encre": "#1A1214", "encre_doux": "#655B5D", "accent": "#8E1F35", "accent_clair": "#F1E4E3"}',
  sections = (select jsonb_agg(case when e.v ? 'textes' then jsonb_set(e.v, '{textes}', (e.v -> 'textes') - 'etiquette_fr') else e.v end order by e.o)
                from jsonb_array_elements(t.sections) with ordinality e(v, o))
where t.boutique_id = (select id from plateforme.boutiques where slug = 'maymar');
