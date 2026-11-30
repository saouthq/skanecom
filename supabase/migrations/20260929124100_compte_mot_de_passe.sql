-- =====================================================================
-- MON COMPTE : SE CONNECTER AUSSI AVEC UN MOT DE PASSE (30/11)
-- =====================================================================
-- Le client se connecte par un code à usage unique (SMS ou e-mail,
-- réglage compte.verification). Certains clients veulent un mot de
-- passe, pour ne pas attendre de code ; d'autres boutiques préfèrent le
-- code seul (rien à retenir, rien à se faire voler). Les deux, en
-- réglage, coupé par défaut :
--   · allumé, « Mon compte › Connexion et sécurité » propose de créer
--     (puis de changer) un mot de passe, et la page de connexion offre
--     « Se connecter avec un mot de passe » ; le code reste toujours
--     possible (c'est aussi le « mot de passe oublié »).
--   · coupé, la page dit que la connexion se fait par code, sans mot de
--     passe à retenir.
-- Le mot de passe est celui du compte (Supabase Auth) : la base n'en
-- garde que l'empreinte, l'équipe ne le voit jamais.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('compte.mot_de_passe', 'booleen', null, 'false', 'commande', null, true,
     'Mot de passe client',
     'Oui = le client peut, depuis « Mon compte », créer un mot de passe et s''en servir pour se connecter sans attendre de code (le code reste possible). Non = connexion par code seulement.', 2);
