-- =====================================================================
-- LA SIGNATURE DU PIED DE PAGE — le nom en très grand, au choix
--
-- Le pied de page éditorial finissait toujours par le nom de la boutique
-- (ou son logo) sur toute la largeur. Avec un nom simplement écrit, sous
-- une ouverture qui est déjà ce même nom en grand, la page s'ouvre et se
-- ferme sur les mêmes mots : du remplissage plus qu'une signature.
--
-- Ici : un réglage de la vitrine, `vitrine.signature_pied`, éteint par
-- défaut. Il se règle dans l'éditeur (panneau « En-tête et pied »), à
-- côté de la vraie vitrine : on voit ce que ça donne avant de publier.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('vitrine.signature_pied', 'booleen', null, 'false', 'vitrine', null, true,
     'Nom en grand au pied de page',
     'Le nom de la boutique (ou son logo) sur toute la largeur, au bas de chaque page. Se règle dans l''éditeur de la vitrine.', 46);

create or replace function private.reglages_editeur()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['vitrine.annonce', 'contact.instagram', 'contact.facebook', 'contact.tiktok', 'contact.horaires', 'vitrine.whatsapp_flottant', 'vitrine.signature_pied']
$$;
