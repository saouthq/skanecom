-- =====================================================================
-- SkanEcom — UN MODE DE PAIEMENT « À ÉCHÉANCE » (alpha, Mourad, N030)
-- =====================================================================
--
-- La moitié des ventes de Mourad aux entreprises se règle par chèque ou par
-- virement, à trente jours. Une commande ne savait dire que « payée au
-- livreur » (cod) ou « payée en ligne » (konnect).
--
-- La valeur seule, dans sa propre migration : Postgres ne laisse pas servir une
-- valeur d'énumération dans la transaction qui l'ajoute. Ce qu'elle veut dire,
-- le réglage qui l'ouvre et ce qui s'y branche : …_paiement_a_echeance.
-- Rien ne change pour une boutique existante : aucune commande ne la porte
-- tant que le réglage est éteint.

alter type public.mode_paiement add value if not exists 'echeance';
