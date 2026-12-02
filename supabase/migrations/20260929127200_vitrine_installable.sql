-- =====================================================================
-- LA VITRINE SUR L'ÉCRAN D'ACCUEIL DU TÉLÉPHONE — réglage éteint par défaut
-- =====================================================================
-- `vitrine.installable` : la vitrine sert son manifeste (nom, icône d'onglet,
-- couleurs) et Safari la reçoit en plein écran ; le client l'ajoute à son
-- écran d'accueil comme une application. Aucun service worker : rien n'est
-- gardé hors ligne, la vitrine reste toujours à jour. Sans icône d'onglet,
-- le réglage reste sans effet (une application sans icône ne s'installe pas).
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('vitrine.installable', 'booleen', null, 'false', 'vitrine', null, true,
     'Installable sur le téléphone',
     'Vos clients ajoutent la boutique à l''écran d''accueil de leur téléphone, avec votre icône, comme une application. Il faut l''icône d''onglet.', 82)
on conflict (cle) do nothing;
