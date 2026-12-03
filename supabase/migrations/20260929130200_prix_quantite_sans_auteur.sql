-- =====================================================================
-- SkanEcom · les prix par quantité sans l'auteur (revue de Luna, doc. 6)
-- =====================================================================
-- Les paliers des produits publiés sont des prix affichés : tout le monde
-- les lit. Mais la table portait aussi updated_by, l'identifiant interne
-- du membre de l'équipe qui les a changés, lisible sans connexion par
-- l'API. Le visiteur et le client lisent désormais les colonnes du prix,
-- pas celles de l'équipe (le backoffice passe par ses fonctions).
-- =====================================================================

revoke select on public.prix_quantite from anon, authenticated;
grant select (id, boutique_id, produit_id, quantite, prix_millimes, updated_at) on public.prix_quantite to anon, authenticated;
