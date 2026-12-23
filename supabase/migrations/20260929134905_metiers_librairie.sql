-- ============================================================================
-- QUATRE MÉTIERS DE PLUS : la librairie, les enfants, l'électroménager, la parapharmacie
--
-- Vécu le 28/12 (alpha, console N052) : une librairie s'ouvre, et aucun des huit
-- préréglages n'est le sien ; ni rayons, ni « Auteur » sur les fiches, ni
-- structure conseillée. Les trois autres sont ceux qui manquaient le plus dans
-- les commerces qui vendent en ligne en Tunisie : une boutique pour enfants
-- n'est pas une boutique de mode, un frigo n'est pas un téléphone, et une
-- parapharmacie ne reprend pas comme une parfumerie.
--
-- Même forme que les huit premiers (105700, 105900, 111300) : la phrase sur les
-- échanges n'est qu'un exemple montré aux réglages (134350), jamais une promesse.
-- ============================================================================

insert into plateforme.metiers (code, nom, description, position, definition) values
('librairie', 'Librairie et papeterie', 'Romans, jeunesse, scolaire, papeterie ; l''auteur, l''éditeur et la langue de chaque livre.', 9, $j$
{"theme": "commerce",
 "couleurs": {"accent": "#7A3B2E", "fond": "#FAF7F2"},
 "polices": {"titres": "young-serif", "texte": "instrument-sans"},
 "exemple_echanges": "Échange possible sous 14 jours, livre non lu et en parfait état.",
 "rayons": [
   {"slug": "romans", "nom": "Romans", "enfants": [{"slug": "policiers", "nom": "Policiers"}, {"slug": "poesie", "nom": "Poésie"}]},
   {"slug": "jeunesse", "nom": "Jeunesse"}, {"slug": "bd-et-mangas", "nom": "BD et mangas"},
   {"slug": "scolaire", "nom": "Scolaire et parascolaire"}, {"slug": "essais", "nom": "Essais et histoire"}, {"slug": "papeterie", "nom": "Papeterie"}],
 "attributs": [
   {"cle": "auteur", "label": "Auteur", "type": "texte", "filtrable": true, "en_carte": true},
   {"cle": "langue", "label": "Langue", "type": "texte", "filtrable": true, "rayons": ["romans", "jeunesse", "bd-et-mangas", "scolaire", "essais"]},
   {"cle": "nombre_de_pages", "label": "Nombre de pages", "type": "nombre", "filtrable": false, "rayons": ["romans", "jeunesse", "bd-et-mangas", "scolaire", "essais"]},
   {"cle": "collection", "label": "Collection", "type": "texte", "filtrable": false}],
 "reglages": {"catalogue.favoris": true, "vitrine.partage": true, "catalogue.prevenir_retour": true},
 "sections": [{"type": "hero"}, {"type": "selection", "tri": "nouveautes", "nombre": 10}, {"type": "rayons"}, {"type": "selection", "nombre": 8}, {"type": "marques"}, {"type": "avis", "nombre": 6}, {"type": "engagements"}]}
$j$),
('enfants', 'Enfants et jouets', 'Vêtements, jouets, puériculture ; l''âge conseillé et la matière sur chaque fiche.', 10, $j$
{"theme": "bento",
 "couleurs": {"accent": "#A8461F", "fond": "#FBF7F1"},
 "polices": {"titres": "young-serif", "texte": "instrument-sans"},
 "exemple_echanges": "Échange possible sous 14 jours, article neuf dans son emballage ; les biberons et tétines ouverts ne se reprennent pas.",
 "rayons": [
   {"slug": "bebe", "nom": "Bébé", "enfants": [{"slug": "bodies-et-pyjamas", "nom": "Bodies et pyjamas"}, {"slug": "repas-et-toilette", "nom": "Repas et toilette"}]},
   {"slug": "fille", "nom": "Fille"}, {"slug": "garcon", "nom": "Garçon"},
   {"slug": "jouets", "nom": "Jouets", "enfants": [{"slug": "eveil", "nom": "Éveil"}, {"slug": "jeux-de-societe", "nom": "Jeux de société"}]},
   {"slug": "poussettes-et-sieges", "nom": "Poussettes et sièges"}],
 "attributs": [
   {"cle": "age", "label": "Âge conseillé", "type": "texte", "filtrable": true, "en_carte": true},
   {"cle": "matiere", "label": "Matière", "type": "texte", "filtrable": true},
   {"cle": "norme", "label": "Norme", "type": "texte", "filtrable": false, "rayons": ["jouets", "poussettes-et-sieges"]}],
 "reglages": {"catalogue.favoris": true, "vitrine.partage": true, "catalogue.prevenir_retour": true},
 "sections": [{"type": "hero"}, {"type": "rayons"}, {"type": "selection", "tri": "nouveautes", "nombre": 8}, {"type": "avis", "nombre": 6}, {"type": "selection", "nombre": 8}, {"type": "questions", "nombre": 5}, {"type": "engagements"}]}
$j$),
('electromenager', 'Électroménager', 'Froid, lavage, cuisson, petit électroménager ; capacité, puissance, classe d''énergie, garantie.', 11, $j$
{"theme": "commerce",
 "couleurs": {"accent": "#1F5FA8"},
 "polices": {"titres": "archivo", "texte": "archivo"},
 "exemple_echanges": "Retour possible sous 7 jours, appareil non branché, dans son emballage d'origine.",
 "rayons": [
   {"slug": "froid", "nom": "Réfrigérateurs et congélateurs"}, {"slug": "lavage", "nom": "Lave-linge et lave-vaisselle"},
   {"slug": "cuisson", "nom": "Cuisson"}, {"slug": "climatisation-et-chauffage", "nom": "Climatisation et chauffage"},
   {"slug": "petit-electromenager", "nom": "Petit électroménager"}, {"slug": "entretien-de-la-maison", "nom": "Entretien de la maison"}],
 "attributs": [
   {"cle": "capacite", "label": "Capacité", "unite": "L", "type": "nombre", "filtrable": true, "en_carte": true, "rayons": ["froid", "cuisson", "petit-electromenager"]},
   {"cle": "puissance", "label": "Puissance", "unite": "W", "type": "nombre", "filtrable": true, "rayons": ["cuisson", "climatisation-et-chauffage", "petit-electromenager", "entretien-de-la-maison"]},
   {"cle": "classe_energie", "label": "Classe d'énergie", "type": "texte", "filtrable": true, "rayons": ["froid", "lavage", "climatisation-et-chauffage"]},
   {"cle": "dimensions", "label": "Dimensions", "type": "texte", "filtrable": false},
   {"cle": "garantie", "label": "Garantie", "unite": "ans", "type": "nombre", "filtrable": true}],
 "reglages": {"catalogue.prevenir_retour": true, "catalogue.favoris": true},
 "sections": [{"type": "hero"}, {"type": "rayons"}, {"type": "selection", "tri": "nouveautes", "nombre": 10}, {"type": "marques"}, {"type": "avis", "nombre": 6}, {"type": "questions", "nombre": 5}, {"type": "engagements"}]}
$j$),
('parapharmacie', 'Parapharmacie', 'Visage, corps, bébé et maman, compléments, hygiène ; la contenance et le type de peau.', 12, $j$
{"theme": "commerce",
 "couleurs": {"accent": "#1E7A5A", "fond": "#F6FAF8"},
 "polices": {"titres": "instrument-sans", "texte": "instrument-sans"},
 "exemple_echanges": "Pour votre sécurité, un produit ouvert ne peut être ni repris ni échangé.",
 "rayons": [
   {"slug": "visage", "nom": "Visage"}, {"slug": "corps", "nom": "Corps"}, {"slug": "cheveux", "nom": "Cheveux"}, {"slug": "solaires", "nom": "Solaires"},
   {"slug": "bebe-et-maman", "nom": "Bébé et maman"}, {"slug": "complements-alimentaires", "nom": "Compléments alimentaires"}, {"slug": "hygiene", "nom": "Hygiène"}],
 "attributs": [
   {"cle": "contenance", "label": "Contenance", "unite": "ml", "type": "nombre", "filtrable": true, "en_carte": true},
   {"cle": "type_de_peau", "label": "Type de peau", "type": "texte", "filtrable": true, "rayons": ["visage", "corps", "solaires"]},
   {"cle": "indice", "label": "Indice de protection", "type": "texte", "filtrable": true, "rayons": ["solaires"]},
   {"cle": "conseils", "label": "Conseils d'utilisation", "type": "texte", "filtrable": false}],
 "reglages": {"catalogue.favoris": true, "catalogue.prevenir_retour": true},
 "sections": [{"type": "hero"}, {"type": "rayons"}, {"type": "selection", "nombre": 10}, {"type": "marques"}, {"type": "selection", "tri": "nouveautes", "nombre": 8}, {"type": "avis", "nombre": 6}, {"type": "questions", "nombre": 5}, {"type": "engagements"}]}
$j$);
