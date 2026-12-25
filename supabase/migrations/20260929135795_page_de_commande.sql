-- =====================================================================
-- LE MOT « TUNNEL » (alpha, Nadia N102) : c'est le nôtre, pas celui d'une
-- commerçante. La description du rappel des paniers dit « la page de commande ».
-- =====================================================================
update plateforme.reglages_catalogue
   set description_fr = replace(description_fr, 'Le tunnel et la politique', 'La page de commande et la politique')
 where cle = 'commande.relance_paniers';
