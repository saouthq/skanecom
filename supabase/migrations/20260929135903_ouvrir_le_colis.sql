-- « Puis-je ouvrir le colis avant de payer ? »
--
-- C'est la première question de quelqu'un qui n'a jamais rien acheté en ligne (alpha, clients N077, et déjà le 18
-- janvier) : la vitrine disait quatre fois « si l'article ne convient pas, refusez-le », jamais si l'on peut ouvrir
-- pour voir s'il convient. SkanEcom ne peut pas répondre à la place de la boutique : cela dépend d'elle et de son
-- livreur. Un réglage à trois réponses ; tant qu'elle n'a rien dit, la vitrine ne dit rien de plus qu'avant.
insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('livraison.ouvrir_colis', 'choix', '["non_precise", "oui", "non"]', '"non_precise"', 'livraison', null, true, 'Ouvrir le colis avant de payer',
   'Oui = le client peut ouvrir le colis devant le livreur avant de payer. Non = le colis s''ouvre une fois payé. Non précisé = la vitrine n''en parle pas. Votre réponse se lit sur la fiche, la page Livraison et retours, les questions fréquentes, les conditions de vente et au moment de commander.', 16);
