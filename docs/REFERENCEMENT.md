# Le référencement des boutiques

> Écrit le 01/12/2026 (demande de Skander : « le plus important, c'est le SEO des boutiques »).
> Migrations `…_referencement` et `…_referencement_boutique`, tests pgTAP 162 et 163, parcours `parcours:seo`.
> Complété le 08/12/2026 (« on doit être les meilleurs ») : la preuve (Search Console), Bing et Google Shopping,
> le contenu (rayons, pages, conseils), l'IA qui écrit — migrations `…_search_console`, `…_indexnow`,
> `…_referencement_rayons_pages`, `…_conseils`, `…_redaction_claude`, `…_conseils_indexnow` ; pgTAP 226 à 241.

## Ce que chaque vitrine fait d'elle-même

| Quoi | Où | Pour qui |
|---|---|---|
| Plan du site : accueil, rayons, pages, fiches (date de modification, photo) | `/sitemap.xml` | Google, Bing |
| `robots.txt` (recherche et filtres exclus) | `/robots.txt` | tous les robots |
| Adresses canoniques ; panier, compte, commande hors index | chaque page | Google, Bing |
| Données structurées de la boutique (nom, logo, réseaux, contact, retours) | accueil | Google, assistants |
| Données structurées des fiches : prix TND, stock, marque, GTIN, livraison, retours, avis réels ; une fiche à plusieurs déclinaisons est un **groupe de produits** (`ProductGroup`, chaque déclinaison avec son prix et son adresse `?declinaison=…`) | `/produit/…` | Google (résultats enrichis), Shopping |
| Fil d'Ariane et liste des pièces | fiches, rayons | Google |
| Résumé de la boutique pour les assistants | `/llms.txt` | ChatGPT, Gemini, Claude, Perplexity |
| Flux produits (réglage, coupé par défaut) : une ligne par déclinaison, son lien ouvre la bonne déclinaison, `canonical_link` vers la fiche | `/flux/google.xml` | Google Merchant Center |
| **IndexNow** : chaque heure, les pages qui ont changé (fiche publiée, prix, stock épuisé ou revenu, fiche retirée, rayon, page) sont annoncées ; la clé de la boutique est servie à `/indexnow.txt` | tâche de fond « indexnow » | Bing, et par lui ChatGPT, Copilot, DuckDuckGo ; Yandex, Seznam, Naver |
| La fiche partagée se présente comme un produit avec son prix (`og:type` « product », `product:price`, en `property=`) ; les pages 2 et suivantes d'une liste ont leur titre (« — page 2 ») | chaque page | Facebook, Instagram, WhatsApp, Pinterest ; Google |
| Titre et description « pour Google » des rayons et des pages (vides : composés comme avant) | `/categorie/…`, pages | Google |
| **Les conseils** (« Comment choisir sa valise cabine ») : la liste, chaque article en données `Article` (titre, image, dates, auteur, éditeur) et fil d'Ariane, au plan du site et à `llms.txt` ; une fiche et un rayon montrent les conseils qui les citent, un conseil ses produits (prix et stock réels). `/conseils` n'existe pas tant qu'aucun n'est en ligne | `/conseils`, `/conseils/…` | Google (recherches générales), assistants |

| Un seul domaine : les autres redirigent (308) vers le principal | `src/proxy.ts` | Google, les liens reçus |
| Un produit retiré de la vitrine mène à son rayon (307) | `/produit/…` | Google, les clients |

**Une boutique de démonstration ne se référence jamais** (`noindex` sur toutes ses pages), ni
aucune boutique servie sur une adresse `workers.dev` (l'aperçu en ligne) : un catalogue montré à
un prospect n'est pas le sien — contenu en double, marque d'un tiers.

Rien n'est inventé : une information que la boutique n'a pas réglée (retours, délai, marque)
n'est pas écrite. Aux prix masqués (site vitrine), ni prix ni flux.

## Chaque boutique selon ce qu'elle est

Ce qui sert un gros catalogue de marques ne sert pas une boutique à sa marque. La plateforme
décide d'après les produits ; la boutique peut toujours dire non (réglage).

| Boutique | Ce que la plateforme fait pour elle |
|---|---|
| Gros catalogue de marques (outillage, high-tech) | **Pages par marque et par critère** : une liste filtrée par un seul critère qui réunit au moins quatre produits devient une page pour Google, avec son titre (« Perceuses STANLEY »), son fil d'Ariane, sa place au plan du site (marques). Code-barres en GTIN. |
| Marque propre (mode, beauté, maison) | Aucune page de marque (une seule marque : le filtre n'existe pas). La matière, la couleur, le motif passent au flux Google depuis les déclinaisons **ou** la fiche technique. Photos au plan du site. |
| Petit catalogue | Sous le seuil, aucune liste filtrée n'est proposée : rien de vide. Les fiches, les rayons, les pages de conseils portent tout. |
| Produit unique | L'accueil est la page de vente : il porte les données du produit (prix, stock, avis). |
| Site vitrine (services) | Se déclare établissement (avec adresse) ou organisation, pas boutique en ligne ; ni prix ni flux. |

Le seuil (quatre produits, `SEUIL_PAGE_FILTREE`) et la règle « un seul critère, première page,
ordre par défaut, et un filtre qui retire vraiment quelque chose » sont dans `lib/seo.ts`.

## Ce que le commerçant règle (backoffice)

- **Votre boutique dans Google** (`/gestion/<boutique>/google`, depuis Réglages → Référencement et Visites) :
  ce que Google voit, relevé chaque jour dans Search Console — apparitions et clics des 28 derniers jours
  et leur évolution, position moyenne, position sur le nom de la boutique, principales recherches et
  pages, indexation de l'accueil et de trois fiches récentes, plan du site. Sans relevé : la marche à
  suivre, avec l'adresse du compte de SkanEcom à ajouter. Le **rapport mensuel** par e-mail au
  propriétaire (réglage `seo.rapport_mensuel`, éteint) : les chiffres du mois, comparés au précédent.
- **Rayons → Dans Google**, et la description pour Google d'une page dans l'éditeur de la vitrine,
  avec l'aperçu du résultat ; « Vos fiches, vues par Google » signale aussi les rayons à décrire.
- **Les conseils** : un onglet de l'éditeur de la vitrine (titre, chapô, texte, couverture, auteur,
  produits et rayons liés, titre et description pour Google), publiés avec le reste ; au menu sur
  réglage (`vitrine.conseils_menu`, éteint), au pied de page dès qu'un est en ligne.
- **« Proposer avec l'IA »** (module rédaction, la clé de la plateforme posée) : sur une fiche, le
  titre et la description pour Google, ou la description de la fiche ; en lot depuis « Vos fiches,
  vues par Google » (vingt à la fois), relues une à une. Rien ne s'enregistre sans le geste du
  commerçant ; **rien d'inventé** : le modèle ne reçoit que les données de la fiche, et chaque
  proposition est vérifiée après coup (un nombre, un nom, une matière, une garantie, un superlatif
  ou un montant absents de la fiche : refusée, la raison dite). Une limite par boutique et par jour
  (`redaction.par_jour`, console) ; l'usage et son coût se lisent à la console (État technique).

- **Réglages → Référencement** : le titre et la description de la boutique dans Google (avec
  l'aperçu du résultat ; vides : ceux de la marque posés par SkanEcom, puis une phrase
  composée), le code de validation Google et celui de Bing (la balise entière se colle, seul
  son code est gardé), le flux produits, les pages par marque et par critère (auto ou jamais),
  **votre marque** (pour les produits sans marque d'une boutique qui vend la sienne), les
  robots des assistants (autorisés par défaut, comme tout robot), et les quatre gestes à faire
  chez Google.
- **Réglages → Service client → « Inviter à donner son avis »** (module avis, coupé par
  défaut) : l'e-mail et le SMS de livraison invitent le client à donner son avis depuis son
  compte. Des avis de vrais clients, jamais d'autres.
- **Catalogue → fiche → « Dans Google »** : le titre et la description que le moteur affiche,
  avec l'aperçu du résultat ; vides, la vitrine les compose.
- **Vos fiches, vues par Google** (depuis Réglages → Référencement) : ce qui manque aux
  produits en vente — bloquant (sans photo, sans prix), important (description courte, sans
  marque, deux fiches du même nom), conseil (nom long, une seule photo, sans code-barres).

## À la mise en service d'une boutique (une demi-heure, avec le compte Google du client)

1. **Google Search Console** : ajouter la propriété (de préférence « Domaine », `maymar.tn` ; sinon
   « Préfixe de l'URL », méthode « Balise HTML » : coller la balise dans Réglages →
   Référencement) ; valider ; Sitemaps → `https://<boutique>/sitemap.xml` ; puis **Paramètres →
   Utilisateurs et autorisations → ajouter l'adresse du compte de SkanEcom** (elle est écrite dans
   « Votre boutique dans Google »), autorisation « Restreint » : dès le lendemain, les chiffres
   arrivent au backoffice et à la console.
2. **Google Merchant Center** (pays Tunisie, devise TND — la Tunisie est dans la liste de
   Google pour les fiches gratuites et les annonces Shopping) : allumer le flux, puis
   Produits → Sources de données → « Ajouter un fichier » → `https://<boutique>/flux/google.xml`.
   Renseigner chez Google la livraison et les retours (les mêmes que sur la vitrine).
3. **Fiche d'établissement Google** si la boutique a un magasin : lien de la boutique,
   horaires, photos ; demander des avis.
4. **Bing Webmaster Tools** : « Importer depuis Google Search Console ».

Puis : le lien de la boutique sur ses pages Instagram et Facebook, les fiches complétées
(l'écran dit lesquelles), une ou deux pages de conseils dans l'éditeur de la vitrine.

## La preuve : ce que Google voit, chaque jour

- **Console → Référencement** : toutes les boutiques en une table — domaine, référençable (une
  démonstration jamais), Google et Bing validés, flux, Search Console reliée et ses chiffres des 28
  jours, fiches complètes, vitesse au téléphone. D'un coup d'œil : qui est prêt, qui ne l'est pas.
- **Search Console** : un compte de service Google de la plateforme (secret
  `GOOGLE_SEARCH_CONSOLE_COMPTE`, lecture seule, `docs/PRODUCTION.md`), que chaque commerçant ajoute à
  sa propriété. La tâche de fond « search_console » relève chaque boutique une fois par jour (les
  jours que Google dit complets, gardés jour par jour en base) ; en erreur, elle réessaie trois heures
  plus tard. Rien d'inventé : aucun chiffre qui ne vienne de Google. En local, un simulateur
  (`outils/google-dev.mjs`).

## La vitesse réelle des pages

Google classe aussi une page sur sa vitesse **mesurée chez les visiteurs** (« Core Web Vitals »).
La vitrine la mesure elle-même (réglage des statistiques, `vitrine.statistiques`, que le visiteur
peut refuser) : à chaque page quittée, le navigateur rend l'affichage du plus grand élément (LCP),
la stabilité (CLS) et la réaction au toucher (INP). Elles sont comptées par tranches
(`public.vitesse_pages`) : aucune visite n'est gardée. **Backoffice → Visites → « La vitesse de
vos pages »** : la valeur que trois pages vues sur quatre ne dépassent pas, sur téléphone, avec
son verdict (rapide, à améliorer, lente — les seuils publics de Google : 2,5 s, 200 ms, 0,10),
par genre de page, et l'affichage sur ordinateur. Rien ne s'affiche avant vingt pages mesurées.

## Le garde-fou

`bun run parcours:seo` (CI « Vitrine », parcours « référencement ») : un robot lit chaque
vitrine de démonstration comme Google la lit — le HTML servi, sans navigateur — dans toutes
les structures (éditorial, immersif, commerce, bento, monoproduit, site vitrine, technique).
Il refuse : une page du plan qui ne répond pas, un titre ou une description absents ou en
double, plusieurs `<h1>`, une adresse canonique fausse, une démonstration ouverte à
l'indexation (ou une vraie boutique fermée), des données structurées illisibles ou une offre
incomplète, un prix écrit sur un site vitrine, une photo sans texte de remplacement, un second
domaine qui ne redirige pas, un produit retiré qui ne mène pas à son rayon. Dès son premier
passage (01/12), il a trouvé deux défauts, corrigés : des descriptions de rayon de 26
caractères, et pas de fil d'Ariane sur les rayons d'un site vitrine.

## Ce qu'on promet, et ce qu'on ne promet pas

- **Ce qu'on garantit, parce qu'on le fait et qu'on le prouve** : la boutique première sur son
  propre nom en une à trois semaines après la validation ; toutes ses fiches dans le plan du site,
  annoncées à Bing dans l'heure ; ses produits dans Google Shopping (fiches gratuites, flux
  allumé) ; lisible par les assistants (données structurées, `llms.txt`, Bing) ; **et la preuve
  chaque mois** (Votre boutique dans Google, le rapport mensuel). La phrase : « Votre boutique et
  tous vos produits trouvables sur Google, Google Shopping et les assistants IA — et la preuve
  chaque mois. »
- **Sur une recherche générale** (« valise cabine Tunisie ») : des mois de travail (contenu,
  avis, liens), face à des sites installés ; **personne ne peut garantir une position**, et
  on ne la vend jamais. On vend « référencement complet et suivi », ce qui est vrai.
- **Gemini et le mode IA de Google** prennent leurs produits dans le même catalogue que
  Google Shopping (Merchant Center) et dans les données structurées des pages : c'est ce
  que le flux et les fiches nourrissent. Aucune méthode ne force une citation.

## Reste à faire

- L'arabe (`hreflang`), avec l'interface en arabe (pas avant fin 2027).
- Mesurer la rédaction par l'IA sur de vraies fiches une fois la clé posée (la console montre le taux
  de propositions écartées), puis ajuster la consigne ; la proposer en lot pour la description des fiches.
- Les conseils dans la recherche de la vitrine ; un bouton « Relever maintenant » par boutique.
- Vérifier une fiche partagée avec l'outil de débogage de partage de Facebook, une fois en ligne.
- Le flux : la vitrine présélectionne la déclinaison dans le navigateur (`?declinaison=`), le HTML
  servi montre celle par défaut ; si Merchant Center signale des écarts de prix, servir la
  déclinaison demandée dès le serveur.
