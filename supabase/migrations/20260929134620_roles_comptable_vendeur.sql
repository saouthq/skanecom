-- =====================================================================
-- SkanEcom — DEUX RÔLES DE PLUS : COMPTABILITÉ ET MAGASIN (1/2, les noms)
-- =====================================================================
--
-- « Sonia fait la comptabilité ; Tarek tient le magasin de Gabès. Aucun rôle ne
-- leur va : Lecture ne sort pas une facture, Préparation ouvre tout le reste. »
-- (alpha, Mourad, N022)
--
-- Une valeur d'énumération ne peut pas servir dans la transaction qui l'ajoute :
-- elles sont donc nommées ici, et ce qu'elles ouvrent vient juste après
-- (…_droits_des_roles).

alter type plateforme.role_membre add value if not exists 'vendeur' after 'preparateur';
alter type plateforme.role_membre add value if not exists 'comptable' after 'vendeur';
