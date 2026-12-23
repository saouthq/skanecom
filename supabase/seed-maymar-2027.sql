-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : MAYMAR, chaussures, sur blanc
-- =====================================================================
-- La boutique de chaussures (supabase/seed-maymar-chaussures*.sql) quitte le
-- crème : du blanc, un gris de vitrine derrière les souliers, et le bordeaux
-- des escarpins Terry pour le texte et les gestes. Plus de surtitres en
-- capitales. Catalogue et photos inchangés.
-- Pour l'aperçu en ligne seulement. Rejouable ; sans effet sans la boutique.
-- =====================================================================

update public.themes t set
  couleurs = '{"fond": "#FFFFFF", "surface": "#FFFFFF", "surface_2": "#F2F1F0", "filet": "#E6E2E0", "filet_fort": "#CBC2BF", "contour_champ": "#8A7B78",
               "encre": "#3B0F18", "encre_doux": "#73575A", "accent": "#8E1F35", "accent_clair": "#E8BFB2"}',
  sections = (select jsonb_agg(case when e.v ? 'textes' then jsonb_set(e.v, '{textes}', (e.v -> 'textes') - 'etiquette_fr') else e.v end order by e.o)
                from jsonb_array_elements(t.sections) with ordinality e(v, o))
where t.boutique_id = (select id from plateforme.boutiques where slug = 'maymar');
