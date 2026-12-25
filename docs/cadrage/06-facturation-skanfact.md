# 06 — La facturation des clients SkanEcom, par SkanFact

*01/10/2026. Décision D20 (Skander) : « on pourrait utiliser mon logiciel afin de faire ça avec une API, et
éviter de refaire le même métier sur cette app ». L'API de SkanFact a été lue ce jour-là dans
`saouthq/skanfact-plateforme` (commit `7f2bf79`), en lecture seule.*

**La règle.** Les factures des clients de SkanEcom (mise en place, abonnement, options), leurs
encaissements, la TVA, le timbre, la retenue à la source, la facture électronique (El Fatoora) et la
comptabilité vivent dans **SkanFact**. SkanEcom n'en refait rien. La console lit la situation de chaque
client dans SkanFact et la montre là où l'on pilote les boutiques ; elle ne facture pas, n'encaisse pas,
ne calcule aucune taxe.

---

## 1. Qui fait quoi

| SkanFact (la vérité) | SkanEcom, la console |
|---|---|
| La société cliente : raison sociale, matricule fiscal, adresse | Le lien entre une boutique et son client SkanFact |
| Les factures (mise en place, chaque mois d'abonnement, options), leur numéro, leur fichier TEIF, l'envoi à la TTN | La lecture : factures, échéance, montant, reste à payer |
| Les règlements (virement, chèque, espèces, en ligne), la retenue à la source, les avoirs, les relances | « À jour », « à régler », « en retard de 12 jours » ; le dernier règlement |
| La comptabilité, la TVA du mois | Rien |
| L'abonnement : le prix, le début, l'engagement, la fin (quand les factures périodiques existeront, § 3) | L'offre et les modules de la boutique (déjà dans la console) |

La console ne touche jamais seule à une boutique pour un impayé (pas de suspension automatique) : elle le
dit, Skander décide.

---

## 2. Ce que l'API de SkanFact sait déjà faire (lu le 01/10/2026)

- **L'accès** : une clé par entreprise, `Authorization: Bearer skf_…`. Elle porte une liste de gestes (jamais
  plus que les droits de qui l'a créée), n'est montrée qu'une fois, expire au plus tard au bout de 366 jours,
  se révoque, et ses appels sont limités (en-têtes `ratelimit-limit`, `ratelimit-remaining`, `retry-after`).
  Les montants entrent et sortent **en texte exact** (« 250.000 »), jamais en nombre à virgule.
- **Les clients** : `POST /v1/entreprises/:entreprise/clients` (raison sociale, nature, identifiant et son
  type — le matricule —, adresse, pays, e-mail, téléphone) rend l'identifiant du client ;
  `GET /v1/entreprises/:entreprise/clients` les liste par ordre alphabétique, page par page (curseur `apres`).
- **Les factures** : `POST /v1/entreprises/:entreprise/ventes` crée un brouillon (type, client, date,
  échéance, lignes avec désignation, quantité, prix, taux de TVA ; taux de retenue ; timbre ; objet) ;
  `POST …/ventes/:piece/emettre` l'émet (numéro, scellement, fichier TEIF si l'entreprise est soumise) ;
  `GET …/ventes?type=facture` les liste, la plus récente d'abord, avec le net à payer et **le reste à payer**
  (règlements et avoirs retranchés) ; `GET …/ventes/:piece` lit une pièce.
- **Les avis** (webhooks) : signés (`skanfact-signature: t=…,v1=…`, HMAC-SHA256 de « t.corps »), vers une
  adresse https publique seulement. **Un seul événement aujourd'hui : `facture.emise`.**
- **La documentation** : `GET /v1/documentation` (OpenAPI, écrite depuis les routes).
- **Fermé aux clés, par choix de SkanFact** : enregistrer un règlement, partager le lien d'espace client
  d'une facture, signer et envoyer à la TTN. Cela se fait dans SkanFact, par une personne. Pour SkanEcom,
  c'est très bien : l'argent se traite dans SkanFact.

---

## 3. Ce qu'il manque à SkanEcom — à demander à SkanFact

Par ordre de priorité. Le **P1** suffit à la première version de la console ; le **P2** fait les abonnements.

### P1 — lire la situation d'un client

1. **Les factures d'un client** : `GET …/ventes?type=facture&client=<id du client>`, et un filtre
   `reste=non_nul` (seulement ce qui reste à payer). Chaque ligne avec son **échéance** (`echeance`), pour
   dire « en retard de 12 jours » : la liste d'aujourd'hui ne la donne pas.
2. **La situation d'un client en un appel** : `GET …/clients/:client` → sa fiche, et son encours : le reste à
   payer en tout, dont ce qui est échu, la plus vieille échéance dépassée, le dernier règlement (date,
   montant). L'encours existe déjà dans le moteur (`encoursClient`, brique 91).
3. **Retrouver un client par son matricule** : `GET …/clients?identifiant=…`, pour que la console ne crée pas
   un doublon d'un client qui existe déjà.
4. **Des événements de plus** pour les avis : `reglement.enregistre` (la facture, le montant, la retenue, le
   reste), `facture.reglee` (reste à zéro), `avoir.emis` ; et, si possible, `facture.echue` (le jour où une
   échéance passe sans règlement complet). Sans eux, la console doit relire à intervalles.
5. **L'adresse de l'écran** dans chaque réponse (une facture, un client) : un champ `lien` vers l'écran de
   SkanFact, pour un bouton « Ouvrir dans SkanFact ».

### P2 — les factures périodiques (l'abonnement)

6. **Un modèle de facture qui revient** : un client, ses lignes, le jour du mois, l'échéance (à J+N), la
   retenue, le timbre, un début, une fin (ou aucune) ; il s'émet seul chaque mois, se suspend, reprend,
   s'arrête, et son prix change pour les mois suivants. Par l'API : créer, lire, suspendre, reprendre,
   arrêter, changer le prix ; et la facture émise dit de quel modèle elle vient. Utile à tous les clients
   de SkanFact (abonnements, loyers, contrats de maintenance), pas seulement à SkanEcom.
7. *(À trancher par Skander.)* Ouvrir à une clé la création du lien d'espace client d'une facture
   (`POST …/espace/liens`, fermé aux clés aujourd'hui), pour que SkanEcom puisse envoyer à son client
   « votre facture, à régler ici ».

### La réponse de SkanFact (01/10/2026)

D'accord sur le partage : les factures se font dans SkanFact, la console les lit. **Le P1 est en
construction**, aux adresses suivantes (les noms exacts des champs viendront à la publication de chaque
brique) :

1. `GET /v1/entreprises/{id}/ventes?client=…&aPayer=1`, avec l'échéance de chaque facture ;
2. `GET …/clients/{client}/situation` : reste dû, dont échu, retard, dernier règlement ;
3. `GET …/clients?identifiant=…` : retrouver un client par son matricule ;
4. les événements `reglement.enregistre` et `facture.reglee`, en plus de `facture.emise` (abonnement aux
   avis : `POST …/avis-abonnements`, avis signés) ;
5. un lien `ecran` dans les réponses, vers la facture ou le client dans SkanFact.

Puis le P2 : les factures périodiques émises par le serveur. La signature électronique et l'envoi à la TTN
restent un geste humain dans SkanFact. `avoir.emis` et `facture.echue` ne sont pas annoncés : la console
relira la situation d'un client à l'ouverture de sa page et à chaque avis reçu.

---

## 4. Ce que fera la console SkanEcom

- **La configuration de la plateforme**, en secrets du Worker (posés par Skander, jamais dans le dépôt ni
  dans le navigateur) : l'adresse de SkanFact, l'identifiant de l'entreprise SkanEcom dans SkanFact, la clé
  de l'API, le secret des avis.
- **Le lien d'une boutique à son client SkanFact** : retrouver le client par son matricule, ou le créer à
  partir des informations légales que la boutique a déjà saisies au backoffice (Réglages → Informations
  légales : raison sociale, matricule fiscal, siège, e-mail). Le lien est tracé au journal de la console.
- **Un onglet « Facturation »** dans chaque boutique : la situation (à jour, à régler, en retard de N jours),
  les factures (numéro, date, échéance, montant, reste), le dernier règlement, « Ouvrir dans SkanFact ».
- **L'accueil de la console** : dans la synthèse, ce qui reste à encaisser et ce qui est en retard ; dans
  « À surveiller », un client en retard de plus de 15 jours, une boutique ouverte sans client SkanFact, la
  clé de l'API qui expire dans 30 jours.
- **Jamais bloquante** : lue à chaque ouverture de l'onglet et à chaque avis, la dernière lecture gardée. Si
  SkanFact ne répond pas, la console le dit et montre la dernière situation connue, avec son heure.
- **Les avis reçus** sont vérifiés (signature, horodatage de moins de cinq minutes) et rejouables sans effet
  double.
- **Les boutiques de démonstration** (Maison Selma, Dar Alia, Yasmine Beauté, la Quincaillerie du Sud),
  marquées comme telles dans la console depuis le 01/10 (migration 78), n'ont pas de client SkanFact.

La clé de SkanEcom ne porte que les gestes nécessaires : `ventes.pieces.voir` (lire) et
`ventes.client.modifier` (créer un client). Pas l'émission : c'est SkanFact qui facture.

*(Précisé par SkanFact le 01/10 : la clé n'a que `ventes.pieces.voir` ; le client se crée dans SkanFact.)*

---

## 4 bis. Ce qui est branché (01/10/2026, brique 127 de SkanFact)

Lu dans `docs/api-situation.md` de la plateforme (S1 à S5) et `serveur/avis.ts` (la signature des avis).

| Côté SkanEcom | Fichiers |
|---|---|
| Le lien boutique ↔ client SkanFact, tracé (`facturation.lier`, `facturation.delier`) ; jamais pour une démonstration ; la dernière situation lue, gardée telle quelle avec son heure ; les avis déjà reçus | migration 79, `supabase/tests/79_facturation_skanfact.sql` |
| La lecture : S1 le client par son matricule, S2 ses factures à payer (page par page, cinq pages de 200 au plus), S3 sa situation, S5 le lien vers l'écran (relatif, préfixé de `SKANFACT_URL`, jamais une autre adresse) ; six secondes au plus par appel ; les montants restent du texte | `application/src/lib/console/skanfact.ts` |
| L'onglet **Facturation** de chaque boutique : chercher le client (le matricule déclaré dans ses mentions légales pré-rempli), le relier (son nom et son matricule relus dans SkanFact), la situation par devise, le retard, le dernier règlement, les factures à payer, les liens vers SkanFact, délier ; SkanFact injoignable : la dernière lecture, avec son heure | `app/_console/(protegee)/boutiques/[slug]/facturation/` |
| Les avis : `POST https://<console>/crochets/skanfact`, signature `t=…,v1=…` vérifiée (cinq minutes au plus), puis la situation du client relue et gardée ; rejoué : sans effet double ; SkanFact injoignable : 502, SkanFact renverra l'avis. Les trois événements (`facture.emise`, `reglement.enregistre`, `facture.reglee`, quel que soit son `par`) font la même chose : relire | `app/_console/crochets/skanfact/route.ts`, `lib/console/avis-skanfact.ts` |
| « À surveiller » (accueil) : une facture échue depuis plus de **15 jours** (comptés depuis son échéance, sans relire SkanFact), une boutique ouverte sans client SkanFact (quand SkanFact est branché) | `lib/console/pilotage.ts` |
| L'abonnement : le contrat créé, repris, suivi, suspendu, repris (brique 130) | `facturation/abonnement/route.ts`, `components/console/AbonnementSkanFact.tsx`, migration 80 |
| SkanFact simulé en local et en CI (entreprise, clé, secret de développement ; deux clients fictifs, un contrat fait « à l'écran » ; régler, émettre, faire échoir un contrat, panne) | `outils/skanfact-dev.mjs`, `outils/api-locale.sh` |

**Les secrets du Worker** (posés par Skander) : `SKANFACT_URL` (l'adresse de SkanFact), `SKANFACT_ENTREPRISE`
(l'identifiant de l'entreprise SkanEcom), `SKANFACT_CLE` (une clé de cette entreprise, geste
`ventes.pieces.voir` seulement), `SKANFACT_AVIS_SECRET` (le secret rendu par l'abonnement aux avis). Déclarés
dans `cloudflare.config.ts`, donc exigés au déploiement : l'aperçu en ligne reçoit « aucune » (SkanFact non
branché) quand ils manquent, sans écraser une valeur posée à la main.

**Le geste à faire une fois dans SkanFact**, par une personne (pas par la clé) : l'abonnement aux avis,
`POST /v1/entreprises/:e/avis-abonnements` avec `{"url":"https://<console>/crochets/skanfact","evenements":["facture.emise","reglement.enregistre","facture.reglee"]}` ;
son secret va dans `SKANFACT_AVIS_SECRET`.

**L'abonnement** de chaque boutique (briques 129 et 130, branché le 02/10) : un contrat de Facturation
récurrente au nom de son client, dans l'entreprise SkanEcom, **créé depuis l'onglet Facturation** (objet avec
`{mois}` `{annee}`, désignation, prix HT, TVA, période, première facture, « Émise seule ») ou repris parmi ceux
déjà faits à l'écran de SkanFact ; suivi (prix, rythme, prochaine et dernière facture, refus de SkanFact),
suspendu ou repris depuis la console, chaque geste au journal (migration 80). « Émise seule » : SkanFact émet
la facture à sa date et la console la reçoit par l'avis `facture.emise`. Pour créer ou changer un contrat, la
clé `SKANFACT_CLE` porte aussi le geste `ventes.contrat.modifier`, et, pour « Émise seule », elle est créée par
le propriétaire ou un administrateur de l'entreprise SkanEcom.

**Pas encore** : la synthèse « reste à encaisser » de l'accueil, l'expiration de la clé, la création du client
depuis la console, le lien d'espace client (§ 3.7).

---

## 4 ter. Les commerçants facturent dans LEUR SkanFact (briques 131 à 133, branché le 02/10)

Le contrat de SkanFact : `docs/boutique.md` de la plateforme, B0 à B4. Le module **Facturation SkanFact**
(`skanfact`, coupé par défaut, allumé par la console) relie la boutique à l'entreprise du commerçant dans
SkanFact ; SkanEcom ne refait ni la facturation ni la comptabilité.

| Ce qui se passe | Où |
|---|---|
| **B0 « Connecter SkanFact »** : un état de 32 octets tiré au hasard, gardé dans la base (la boutique, le membre, dix minutes, une fois) et dans un cookie httpOnly de ce navigateur ; le navigateur part sur `SKANFACT_URL/connecter?partenaire=skanecom&retour=…&etat=…` ; au retour, l'état doit être celui du cookie ET celui de la base pour ce membre, sinon rien ; le code s'échange au serveur (`POST /v1/partenaires/skanecom/echanger`, `Authorization: Bearer <SKANFACT_SECRET>`) ; la clé d'un an est chiffrée (AES-GCM, `SKANFACT_CHIFFRE`, la boutique en contexte) avant d'entrer dans la base ; « Connecté à <nom> » | `gestion/[slug]/skanfact/connecter/route.ts`, `_console/skanfact/retour/route.ts`, `lib/gestion/chiffre.ts` |
| L'accès qui finit : prévenu à 30 jours (« Renouveler la connexion ») ; un **401** de SkanFact coupe la boutique (la clé oubliée, « Reconnecter SkanFact ») ; « Déconnecter » oublie la clé chez SkanEcom (ce qui est fait reste) | page `gestion/[slug]/skanfact`, navigation (pastille) |
| **Une clé quittée est coupée dans SkanFact** (brique 135) : déconnectée, ou remplacée par une reconnexion ou un renouvellement, elle entre dans une file de coupures (le commerçant, lui, n'attend pas) ; le serveur appelle `POST /v1/partenaires/skanecom/deconnecter` (`Bearer <SKANFACT_SECRET>`, `{ cle }`) : 200 ou 404, c'est fini ; panne, 5xx ou 401 (le secret) : renvoyée plus tard, la même clé (« Un ancien accès attend d'être coupé », « Renvoyer maintenant »). Une clé que SkanFact a déjà refusée (401) n'y entre pas | migration 82, `couperCles()` |
| Les réglages du commerçant : ses taux de TVA (produits, livraison ; rien ne part avant), le moment de la facture (**à la confirmation**, par défaut, ou **à la livraison** — les deux défendables, donc un réglage) | migration 81 (`gestion_skanfact_regler`) |
| **La file des envois** : chaque envoi naît dans la base (déclencheurs sur les commandes, retours), une fois par clé ; son corps est figé au premier essai ; une panne (réseau, 429, 5xx) le renvoie **à l'identique** à 1 min, 5 min, 30 min, 2 h puis toutes les 6 h ; un refus (400, 403, 404, 409) attend, avec la phrase de SkanFact sur la commande et « Réessayer » (le corps se refait, après correction). La file part après chaque geste de l'équipe, et en fond à chaque page du backoffice tant que quelque chose est dû | migration 81, `lib/gestion/skanfact.ts` |
| **B1** la facture : les lignes figées, TTC au millime, la remise répartie au millime près (une ligne se coupe en deux quand sa quantité ne divise pas son prix remisé), la livraison à son taux, l'encaissement s'il est fait, `totalAttendu` = ce que le client paie, `timbre: false` (une commande SkanEcom ne fait pas payer de timbre) | `construire()` |
| **B3** le paiement à la livraison (une facture faite à la confirmation) ; **B4** le retour : toute la commande refusée à la livraison ou annulée après sa facture (le timbre de la facture, pas d'argent rendu), un article remboursé au SAV (depuis le 23/12, c'est le retour de la commande qui l'envoie, avec les pièces et le montant vraiment rendus : migration `…135040`) | déclencheur `commandes_skanfact`, `gestion_retour_client` |
| **Une commande réglée avec un avoir** (23/12) : la facture porte le prix entier (l'avoir a déjà réduit celle du retour). Une fois la commande livrée, l'envoi « avoir » fait deux appels, du même montant et du même jour, en mode `autre` : **B4** sur le retour dont il vient (le même `id`, avec son `remboursement`), puis **B3** sur la nouvelle facture (`id` : `avoir`). Il attend que l'avoir du retour soit chez SkanFact ; il vérifie ce que SkanFact dit avoir rendu avant d'encaisser. SkanFact ne rend l'argent d'un retour qu'une fois : un avoir pris en plusieurs fois, ou d'avant la connexion, laisse sa part due sur la facture, et l'écran dit quoi passer à la main (« C'est noté » : direction et comptabilité). Une facture partie avant cette règle garde son ancien total | migration `…135020`, `construireAvoir()`, `reporterAvoir()` |
| Les données : le client (nom ou raison sociale, référence, e-mail, téléphone, adresse, matricule d'un compte pro), les lignes, les paiements. Jamais les notes, ni le commentaire d'un refus : le motif d'un avoir est fixe | page SkanFact, « Ce qui part vers SkanFact » |
| **Le vrai SkanFact, de bout en bout** (rejoué le 02/10 contre son serveur d'essai, `main` de la plateforme) : connecter (sa connexion, son code, « Autoriser »), B1 à la confirmation, B3 à la livraison, B4 au SAV (l'avoir de 189,000 et 189,000 rendus) et au refus, renouveler puis déconnecter (l'ancienne clé reçoit 401 ; SkanFact arrêté pendant « Déconnecter », la coupure part au renvoi) — 17/17. Sur un poste : le serveur d'essai de SkanFact (`SKANFACT_ENVIRONNEMENT=test`, SkanEcom déclaré avec `http://console.localhost:4200/skanfact/retour` et l'empreinte du secret de développement), `SKANFACT_REEL=<son adresse> outils/api-locale.sh demarrer` sur une base fraîche, la vitrine relancée, puis `bun run essai:skanfact-reel` (avec `SKANFACT_REEL_ARRETER` et `SKANFACT_REEL_LANCER`, la panne en plus). Pas en CI : il faut le serveur de SkanFact | `application/essais/skanfact-reel.mjs` |
| SkanFact simulé : la page « Relier SkanEcom à SkanFact » (Autoriser, Refuser), l'échange (le secret reconnu à son empreinte, un code de dix minutes, une fois), B1 à B4 avec les refus de la plateforme ; **sans en-tête CORS**, comme le vrai (le relais ne l'ouvre pas pour lui) : « Connecter SkanFact » part par l'envoi ordinaire du formulaire (`data-rechargement`), jamais par un fetch, qui ne suit pas une redirection vers un autre site (défaut trouvé par SkanFact le 02/10, à l'essai avec son vrai serveur) | `outils/skanfact-dev.mjs`, `outils/relais-rest.mjs` |

**Les secrets** : `SKANFACT_SECRET` (32 octets tirés une fois par l'aperçu en ligne, `openssl rand -hex 32` ;
jamais écrit nulle part, seule son empreinte SHA-256 s'affiche) et `SKANFACT_CHIFFRE`. **SkanFact déclare
SkanEcom** avec l'adresse exacte de retour (`https://<console>/skanfact/retour`) et cette empreinte : la
console les montre (Boutique → Modules → Facturation SkanFact → « SkanEcom chez SkanFact »).

**À VÉRIFIER** (SkanFact le note aussi) : la ligne d'arrondi à 0 %, le timbre d'une vente en ligne à un
particulier ; et, avant le premier vrai client, la **déclaration INPDP** (des données personnelles partent
chez SkanFact — Skander s'en occupe). **Pas encore** : un tour de file sans activité au backoffice (une tâche
planifiée du Worker) ; l'argent rendu d'une commande payée en ligne puis annulée (Konnect est coupé).

---

## 5. À trancher par Skander

- **L'entreprise qui facture** : SkanEcom est-elle une entreprise à part dans SkanFact (sa raison sociale,
  son matricule) ?
- **Le seuil du retard** à surveiller : 15 jours après l'échéance ?
- **Maymar**, « au prix coûtant » (D5) : facturée dans SkanFact, ou sans facture ?
- **Le § 3.7** : le lien d'espace client ouvert à une clé, ou non.

---

## 6. Le message pour la session qui développe SkanFact

> SkanEcom va lire, par l'API de SkanFact, la situation de ses clients (les boutiques qu'il héberge). Ce qui
> existe suffit à créer un client et à lister les factures avec leur reste à payer. Il manque, par priorité :
> (1) filtrer les factures par client et par reste non nul, avec l'échéance dans chaque ligne ;
> (2) `GET /clients/:client` avec l'encours (reste total, dont échu, plus vieille échéance dépassée, dernier
> règlement) ; (3) chercher un client par identifiant ; (4) les avis `reglement.enregistre`,
> `facture.reglee`, `avoir.emis`, et si possible `facture.echue` ; (5) un champ `lien` vers l'écran. Puis (6)
> les factures périodiques, avec leur API (créer, lire, suspendre, reprendre, arrêter, changer le prix).
> Les montants restent en texte exact, les gestes des clés inchangés : SkanEcom n'a besoin que de
> `ventes.pieces.voir` et `ventes.client.modifier`.

---

## 6 bis. À demander à SkanFact : régler une facture avec un avoir

Ce que SkanEcom fait aujourd'hui en deux appels (§ 4 ter) ne marche qu'une fois par retour. Le message :

> Une boutique donne un avoir à une cliente qui rend une pièce ; elle s'en sert ensuite, en une ou plusieurs
> commandes. Peux-tu accepter sur `POST …/commandes-en-ligne/:ref/paiements` un mode `avoir`, avec
> `avoir: { commande, retour }` (la commande et l'`id` du retour dont il vient) ? Un seul appel ferait les deux
> écritures : rendre la somme sur la facture d'origine, l'encaisser sur celle-ci. Autant de fois que nécessaire,
> tant que le total ne dépasse pas ce que ce retour laisse au client ; au-delà, un refus avec ce qui reste. Le même
> `id` de paiement renvoyé ne fait rien de plus, comme aujourd'hui.

Le jour où il l'accepte, « À passer à la main » disparaît, sauf pour les avoirs d'avant la connexion.

Deux autres points relevés le 23/12, à demander en même temps :

- **Le PDF d'une facture** (alpha, mourad N066) : l'API ne le donne pas, et rien n'est construit contre une adresse qui
  n'existe pas. Il manque un seul appel, en lecture : `GET …/factures/:facture/pdf`, avec le geste
  `ventes.pieces.voir` que la clé a déjà, qui rend le document tel que SkanFact l'imprime (`application/pdf`), et un
  404 pour une pièce encore en brouillon. En attendant, le commerçant lit le numéro, le montant et le RIB dans son
  backoffice et dans l'e-mail ; il demande le PDF d'un geste depuis Abonnement (un ticket déjà écrit), et la console le
  joint à la main (Boutiques → Facturation → « Joindre le PDF »), pris dans SkanFact. Le jour où l'appel existe, seule
  la route `gestion/[slug]/abonnement/facture` change : le PDF joint à la main d'abord, sinon celui de SkanFact.
- **Le timbre fiscal** : SkanFact ajoute 1 dinar à chaque facture de contrat. SkanEcom le dit partout où un prix
  d'abonnement se lit ; à savoir pour qui convient d'un prix tout compris.

## Ce que la console attend de SkanFact depuis le 28/12/2026 (alpha, N050, N059, N060)

Vérifié sur le simulateur (`outils/skanfact-dev.mjs`) seulement : à essayer sur le vrai SkanFact avant de
s'y fier.

- **Retrouver un client** : la console lit la liste entière (`GET …/clients`, page par page, curseur
  `apres`) et compare les matricules sans leurs barres ni leurs espaces, parce que `?identifiant=` ne
  trouve que l'écriture exacte. Elle dit quand la liste n'a pas pu être lue jusqu'au bout.
- **Un prix convenu tout compris** (49,000 TND) ne tombe pas toujours juste hors taxe : le contrat porte
  alors une seconde ligne « Arrondi » d'un millime, à 0 % de TVA. Si SkanFact la refuse, le prix se
  convient hors taxe.
- **Les factures du mois** (Revenus → Factures) lisent `GET …/contrats` sans client, pour dire qui sera
  facturé, et quand.
