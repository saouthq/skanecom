-- =====================================================================
-- SkanEcom — LE COMPARATIF DES FORMULES, EN CLAIR
-- =====================================================================
-- La facture simple est dans toutes les formules (…135590), et le tableau
-- du site public disait « Facture au nom d'une société : non incluse » à
-- qui lit la formule Essentiel. Cette fonction-là n'est que la demande,
-- faite par le client au moment de commander. « Au tunnel » est un mot
-- à nous : le commerçant ne le connaît pas.
-- =====================================================================

update plateforme.droits set libelle_fr = 'Facture de société demandée en ligne',
       description_fr = 'En commandant, le client donne sa société et son matricule fiscal. La facture, elle, se fait dans toutes les formules.'
 where code = 'commande.facture_societe';
update plateforme.droits set description_fr = replace(description_fr, 'à taper au tunnel', 'à taper en commandant') where code = 'module.promotions';
update plateforme.modules set description_fr = replace(description_fr, 'à taper au tunnel', 'à taper en commandant') where code = 'promotions';
update plateforme.droits set description_fr = replace(description_fr, 'Chaque commande devient une facture', 'Chaque commande devient toute seule une facture') where code = 'module.skanfact';
update plateforme.modules set description_fr = replace(description_fr, 'Chaque commande devient une facture', 'Chaque commande devient toute seule une facture') where code = 'skanfact';
