# La mise en service d'une boutique — le jour J

Répété le 12/10/2026 sur une plateforme **vide** (`outils/base-locale.sh reinit --vide` :
les migrations seules, aucune boutique de démonstration), de la console à la première
commande : tout ce qui suit a été fait pour de vrai, dans cet ordre. Compter une heure,
le catalogue et les photos étant prêts.

## Ce qui doit exister avant (hors code)

| Quoi | Où | Pour |
| --- | --- | --- |
| Projet Supabase de production | organisation SkanEcom, région eu-west-3 | la base, l'authentification |
| Compte Cloudflare + jeton (Workers, R2, Workers AI) | secrets GitHub, jamais dans le dépôt | l'application, les photos, le studio |
| La rédaction par l'IA : `PROD_ANTHROPIC_API_KEY` (une clé de l'API Claude) | secret GitHub, posé sur le Worker (`ANTHROPIC_API_KEY`) à chaque mise en ligne | « Proposer avec l'IA » sur les fiches et en lot (module redaction, ouvert par la console) ; sans elle, les boutons ne paraissent pas, rien d'autre ne change. L'usage et son coût : console → État technique |
| Le domaine de la boutique (`maymar.tn`) | registrar tunisien agréé | l'adresse de la vitrine |
| Les SMS : `SMS_ENVOI` = `twilio:<compte>:<jeton>:<expéditeur>` | secret du Worker | le code de l'acheteur à la commande ; sans lui, Réglages → Commandes → vérification par e-mail |
| Les e-mails : `COURRIELS_ENVOI` = `resend:<clé>:<adresse>` ou `brevo:<clé>:<adresse>` | secret du Worker, domaine vérifié chez le fournisseur | invitations, suivi des commandes, codes par e-mail |
| L'anti-robots : `TURNSTILE_CLE_SITE` et `TURNSTILE_SECRET` (Cloudflare → Turnstile, un widget « Managed ») | secrets du Worker ; le domaine de la boutique ajouté au widget | le formulaire de contact, les codes par SMS et, depuis le 03/12, les codes de connexion par e-mail (un robot ne peut plus en faire envoyer au nom de la boutique) ; sans elles, rien ne change |
| **Cloudflare Workers Paid** (5 $/mois : Workers & Pages → Plans) | compte Cloudflare | l'offre gratuite limite chaque requête à 50 appels sortants et 10 ms de calcul : au-delà, l'écran casse (« Too many subrequests », vu sur l'aperçu le 08/11). Les écrans en font 10 à 27 aujourd'hui, la CI refuse au-delà de 40 — la marge ne suffit pas pour du vrai trafic. La surveillance de chaque heure, elle, vérifie toutes les vitrines en un passage (une requête par vitrine, plus fournisseurs et files) : sur l'offre gratuite, elle casserait vers une trentaine de boutiques ; payante, elle tient ses 200 |
| Les journaux du Worker allumés (`skanecom-prod` en production, `skanecom-application` sur l'aperçu) (Settings → Observability : logs, traces, issues) | tableau de bord Cloudflare, à revérifier après chaque déploiement | lire une erreur de production : la configuration `cf` ne sait pas les déclarer |

Le reste du déploiement : `docs/DEPLOIEMENT.md` (premier `vinext-cloudflare deploy`, puis le
déploiement en deux temps).

## Le jour J, dans l'ordre

1. **Console → Nouvelle boutique.** Le nom ; « Il a déjà son domaine » (`www.maymar.tn`) ;
   le métier **Bagages et voyage** (il pose les rayons Valises cabine, Valises soute, Sacs de
   voyage, Sacs à dos, Accessoires de voyage, les caractéristiques Volume, Poids, Dimensions,
   Roues, et l'accueil) ; la formule ; les modules (avis, conseil WhatsApp, SAV, studio photo,
   rédaction). **Ne pas** cocher « Boutique de démonstration ». Elle naît « en préparation ».
2. **Catalogue → importer** le fichier rempli (modèle : `docs/mise-en-service/`). Le rapport
   montre chaque ligne, les rayons retrouvés, la fiche technique reconnue ; rien n'est écrit
   avant « Importer ». Le métier doit être posé **avant** : sans lui, les colonnes Volume,
   Dimensions, Roues deviendraient des axes de variante (le rapport le montrerait).
3. **Catalogue → photos** : déposer le dossier, photos nommées par référence
   (`VAL55-NOIR.jpg`, `VAL55-NOIR-2.jpg`…) ; elles se rangent seules.
4. **Équipe → inviter le propriétaire** (le rôle Propriétaire est coché d'office tant que la
   boutique n'en a pas) ; envoyer le lien par WhatsApp. Il sert une fois, 24 heures.
5. **Le propriétaire**, sur son téléphone : le lien (il mène à `app.skanecom.com`, l'adresse des
   commerçants — pas à la console) → son mot de passe → la double authentification → le
   backoffice. Dans « Mon compte » → « Sur votre téléphone », il l'installe sur son écran d'accueil. Le bandeau « en préparation » mène à **Réglages**, qui
   liste ce qui manque avant d'ouvrir : informations légales, un numéro (WhatsApp ou
   téléphone), la livraison.
6. **Console → Ouvrir la boutique.** Deux choix : **pour l'équipe seulement** (ses visiteurs voient
   une page « Ouverture prochaine » avec ses contacts ; son équipe voit la vitrine dans Apparence →
   Aperçu et finit de la régler), puis **Ouvrir au public**, en haut de sa fiche, le jour venu — ou
   au public d'emblée. La vitrine est servie aussitôt.
   **Puis relancer le workflow « Production »** : l'annuaire des domaines, qui garde la vitrine
   joignable pendant une panne de la base, est figé à chaque mise en ligne — une boutique créée
   après la dernière n'y est pas encore (elle marche, mais par la base seulement).
7. **Une vraie commande** depuis un téléphone (code reçu **par e-mail** — tant qu'aucun fournisseur
   de SMS n'est branché, tous les codes partent par e-mail, quel que soit le réglage —, adresse,
   paiement à la livraison) : elle arrive dans le backoffice, « À confirmer ».

8. **Le référencement** (`docs/REFERENCEMENT.md`), avec le compte Google du client : Search
   Console (le code se colle dans Réglages → Référencement), le plan du site, Merchant Center
   et son flux, la fiche d'établissement, Bing. Une demi-heure ; Google met ensuite de
   quelques jours à trois semaines à tout lire.

## Ce que la répétition a corrigé

- L'invitation cochait « Confirmation » par défaut, même pour le premier membre ; après
  « Inviter », la carte du lien restait hors de vue.
- Le backoffice d'une boutique pas encore ouverte ne le disait nulle part (le bandeau).
- La console écrivait « 1 étapes sur 10 ».
- Un coloris nommé librement (« Bleu nuit ») prenait la pastille neutre : les teintes
  courantes des bagages sont ajoutées, et un nom inconnu garde sa teinte de base
  (« bleu nuit mat » → bleu nuit, « vert olive foncé » → vert olive).
- L'import acceptait quatre niveaux de rayons et tronquait au-delà ; il en accepte trois,
  comme le backoffice, et le dit ligne par ligne.
