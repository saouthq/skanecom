-- =====================================================================
-- SUPPRIMER UN PRODUIT OU UNE DÉCLINAISON : PAR LE BACKOFFICE SEULEMENT.
--
-- Les politiques d'origine laissaient un propriétaire ou un administrateur
-- supprimer une ligne de public.produits ou public.variantes en appelant
-- l'API directement, avec sa session. Il contournait ainsi tout ce que le
-- backoffice vérifie (public.gestion_supprimer_produit,
-- public.gestion_supprimer_declinaison) : le produit pris dans une commande
-- en cours, un devis ou un lot, la dernière déclinaison, les fichiers à
-- ranger — et rien n'était tracé au journal.
-- L'application ne supprime jamais par cette voie : les deux politiques
-- s'en vont. Les fonctions du backoffice, elles, continuent de supprimer
-- (elles s'exécutent avec les droits de leur propriétaire).
-- =====================================================================

drop policy "produits: la gestion supprime" on public.produits;
drop policy "variantes: la gestion supprime" on public.variantes;
