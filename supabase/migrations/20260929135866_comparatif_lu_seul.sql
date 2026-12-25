-- =====================================================================
-- Le tableau des formules se comprend seul, au téléphone
--
-- Vécu (testeurs, console, « Le site ») : « trois lignes parlent de facture
-- sans dire la différence ». La facture de chaque commande, la demande de
-- facture faite par une société, et les factures qui partent toutes seules
-- chez SkanFact portaient presque le même nom ; au téléphone, la phrase qui
-- les distinguait était cachée. La page la montre maintenant : ces phrases
-- doivent donc parler à un commerçant, pas à nous (« prix pro par variante »,
-- « conversion », « le compte marchand du client »).
--
-- Seuls les textes changent : ni une fonction, ni une formule.
-- =====================================================================
update plateforme.droits d
   set libelle_fr = coalesce(x.libelle, d.libelle_fr), description_fr = x.description
  from (values
    ('commande.facture_societe', 'Une société demande sa facture en commandant', 'Elle donne son nom et son matricule fiscal en ligne, sans vous appeler. La facture, elle, se fait dans toutes les formules.'),
    ('module.skanfact', 'Les factures toutes seules, avec SkanFact', 'Aucun bouton à toucher : chaque commande devient une facture dans le SkanFact de la boutique, avec ses paiements et ses retours. La comptabilité, sans rien retaper.'),
    ('module.paiement_en_ligne', null, 'Par carte, avec Konnect ou Flouci : l''argent arrive sur le compte de la boutique.'),
    ('module.comptes_pro', null, 'Des clients professionnels, acceptés par la boutique, qui voient leurs propres prix.'),
    ('module.conseil_whatsapp', null, 'Un bouton sur la fiche ouvre WhatsApp, avec le nom de l''article déjà écrit.'),
    ('module.devis', null, 'Le client envoie son panier, la boutique répond avec un prix.'),
    ('module.promotions', null, 'Des codes de réduction à taper en commandant, et des prix barrés sur tout un rayon, remis comme avant d''un geste.'),
    ('module.redaction', null, 'La description d''un article et son texte pour Google, proposés par l''IA à partir de sa fiche. La boutique relit, retouche ou écarte : rien ne s''enregistre sans elle.'),
    ('module.retrait_magasin', null, 'Le client vient chercher sa commande : c''est gratuit, avec l''adresse, les horaires et le délai de préparation.'),
    ('module.sav', null, 'Le client signale un problème en ligne, avec une photo ; la boutique suit sa demande jusqu''au bout.'),
    ('catalogue.afficher_prix_barres', null, 'L''ancien prix barré à côté du nouveau, pendant les soldes et les promotions.'),
    ('catalogue.achetes_ensemble', null, 'Sur la fiche, les articles que les clients prennent avec celui-ci.'),
    ('catalogue.ajout_carte', null, 'Un « + » sur la photo met l''article au panier, sans ouvrir sa fiche.'),
    ('catalogue.recherche_phrase', null, 'Le rayon, la taille, la couleur et le prix, compris dans une phrase : « robe rouge à moins de 100 dinars ».'),
    ('commande.achat_express', null, 'Un bouton « Commander maintenant » sur la fiche, sans passer par le panier.'),
    ('commande.relance_paniers', null, 'Un client part sans commander : un message WhatsApp est prêt à lui envoyer, une seule fois par panier.'),
    ('vitrine.lettre', null, 'Les visiteurs laissent leur e-mail en bas de page, avec leur accord, pour recevoir les nouveautés.'),
    ('vitrine.whatsapp_flottant', null, 'Un bouton qui reste à l''écran pendant toute la visite.'),
    ('vitrine.statistiques', null, 'Combien de visiteurs, d''où ils viennent, ce qu''ils regardent, combien commandent. Sans cookie.'),
    ('pub.pixel_meta', null, 'Mesurer les publicités Facebook et Instagram, avec l''accord du visiteur.'),
    ('pub.pixel_tiktok', null, 'Mesurer les publicités TikTok, avec l''accord du visiteur.')
  ) as x (code, libelle, description)
 where d.code = x.code;
