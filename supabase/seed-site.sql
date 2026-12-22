-- =====================================================================
-- Le site public de SkanEcom (…_site_public) : les démonstrations aux noms
-- inventés y sont montrées, une par structure de vitrine.
--
-- DEWALT Tunisie et Phone House Tunis n'y sont pas : leurs noms sont ceux
-- de marques réelles. Sur le site, une démonstration laisse croire à une
-- boutique cliente ; la console les y met si Skander le décide (fiche de
-- la boutique → « Boutique de démonstration » → Sur le site de SkanEcom).
-- =====================================================================
update plateforme.boutiques set sur_le_site = true
 where demonstration
   and slug in ('atelier-ocre', 'dar-alia', 'escale-bagages', 'maison-selma', 'yasmine-beaute', 'quincaillerie-demo');
