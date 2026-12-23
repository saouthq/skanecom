# La production

> Écrit le 01/12/2026, à la création de la production. Tenu à jour à chaque changement.

## Ce qui tourne où

| | Aperçu (démos, essais) | **Production (vrais clients)** |
|---|---|---|
| Base Supabase | `skanecom-apercu` (`cxvbjwduaisdkvtfjxph`) | **`skanecom-prod`** (`tkblriupcblifhixypdc`), Paris, organisation SkanEcom (Pro) |
| Application (Worker) | `skanecom-application` | **`skanecom-prod`** (+ `skanecom-prod-response-store`) |
| Photos (R2) | `skanecom-fichiers` | **`skanecom-prod-fichiers`**, servies par `fichiers.skanecom.com` |
| Backoffice des boutiques (les commerçants) | `skanecom-apercu-gestion.<sous-domaine>.workers.dev` | **`app.skanecom.com`** |
| Console de la plateforme (l'équipe SkanEcom) | `skanecom-apercu-console.<sous-domaine>.workers.dev` | **`console.skanecom.com`** |
| Site public de SkanEcom (l'offre, les modèles, « Demander ma boutique ») | `skanecom-apercu-site.<sous-domaine>.workers.dev` | **`skanecom.com`** (`www.skanecom.com` y redirige) ; ses modèles sont les démonstrations que la console y met — en production, aucune tant qu'on n'en a pas créé (la section se cache), et le widget Turnstile doit connaître `skanecom.com` |
| Boutiques | `skanecom-apercu-<nom>.workers.dev` (les démos fixes) ; `<nom>-apercu.skanecom.com` pour celles créées dans la console, une fois `skanecom.com` chez Cloudflare | **`<nom>.skanecom.com`** d'office (gratuite), puis le domaine de chaque boutique (`maymar.tn`) |
| Données de démo | oui, rejouées | **jamais** |
| Branche | `dev` | **`main`** (branche par défaut ; on y arrive par une *pull request* depuis `dev`, voir [`DEPLOIEMENT.md`](DEPLOIEMENT.md)) |
| Mise en ligne | à chaque poussée sur `dev` | **à la main**, depuis `main` (`Production` → *Run workflow* → taper `PRODUCTION`) |
| Sauvegarde hors Supabase | non | chaque nuit, chiffrée, dans `skanecom-prod-sauvegardes` (R2, UE) |

Les deux vivent dans le même compte Cloudflare, sous des noms séparés
(`SKANECOM_WORKER`, `SKANECOM_BUCKET_FICHIERS`, lus par `application/cloudflare.config.ts`) :
rien de l'aperçu ne peut écraser la production. **Un compte Cloudflare séparé pour la
production est prévu quand la plateforme grandira** (décision de Skander, 01/12) : il
suffira d'un second jeton et d'un second identifiant de compte dans `production.yml`.

**Les photos de l'aperçu passent par l'adresse `r2.dev` du bucket**, que Cloudflare bride
(elle n'est pas faite pour la production) : il arrive qu'une photo qui existe ne s'affiche
pas du premier coup (vu le 01/12 : trois photos sur 42 pages). Le contrôle visuel de l'aperçu
la redemande et la signale comme « passagère ». La production n'est pas concernée
(`fichiers.skanecom.com`, domaine propre, mis en cache). Pour les démos montrées à un
prospect : une fois `skanecom.com` chez Cloudflare, relier aussi un domaine au bucket de
l'aperçu (`fichiers-apercu.skanecom.com`) et y pointer `NEXT_PUBLIC_FICHIERS_URL` dans
`apercu.yml`.

**Deux adresses, deux portes** (depuis le 01/12, `application/src/lib/console/portes.ts`) : les
commerçants entrent par `app.skanecom.com`, où aucune page de la console n'existe (404) ;
l'équipe SkanEcom par `console.skanecom.com`, qui refuse un commerçant en lui donnant son
adresse. Les sessions ne se partagent pas. L'accès support (entrer dans le backoffice d'un
client) se fait depuis la console, sans changer d'adresse. Pour aller plus loin un jour :
Cloudflare Access (Zero Trust, gratuit jusqu'à 50 personnes) devant `console.skanecom.com`,
en laissant passer `/crochets/*` (Supabase et SkanFact y écrivent).

**Chaque boutique naît avec une adresse gratuite** (depuis le 02/12, `NEXT_PUBLIC_DOMAINE_BOUTIQUES`,
`application/src/lib/console/domaines-cloudflare.ts`) : `<identifiant>.skanecom.com`, proposée
d'office par l'assistant de création — rien à acheter, rien à brancher. Son propre domaine
s'ajoute plus tard depuis sa fiche, et ne devient principal que lorsqu'il mène vraiment à la
vitrine (sinon la boutique serait injoignable). Le workflow « Production » pose ce qu'il faut
chez Cloudflare : un enregistrement DNS générique `*` (proxifié), la route
`*.skanecom.com/*` vers le Worker, et une route sans Worker sur `fichiers.skanecom.com/*` pour
que les photos ne passent pas par l'application. **Le jeton Cloudflare doit donc pouvoir
écrire le DNS et les routes de la zone** (« Zone → DNS → Edit », « Zone → Workers Routes →
Edit »). Les noms réservés (`www`, `app`, `console`, `fichiers`, `api`…) sont refusés comme
identifiant de boutique. Sur l'aperçu, le gabarit est `*-apercu.skanecom.com` : pas vérifié en
ligne tant que le domaine n'est pas chez Cloudflare (la priorité entre les deux routes
génériques reste à constater au premier déploiement).

**Ouvrir une boutique : pour son équipe d'abord, ou au public** (fiche de la boutique → « Ouvrir
la boutique »). « Pour l'équipe seulement » la passe active derrière une page « Ouverture
prochaine » (ses contacts y sont) ; son équipe voit la vitrine dans Apparence → Aperçu (jeton de
regard, migration `…_regard_equipe`). « Ouvrir au public », en haut de la fiche, lève la page.

**Le backoffice s'installe sur le téléphone** (`application/src/lib/gestion/application.ts`) :
« Mon compte » → « Sur votre téléphone ». Son service worker ne garde aucune page.

**La veille** (`.github/workflows/veille.yml`) regarde la production du dehors toutes les dix
minutes — backoffice, console, Supabase, chaque boutique ouverte — et écrit à l'administrateur
à la panne et au retour. La surveillance de l'application, elle, se tait si l'application ou
la base tombe : c'est la veille qui prévient alors.

## Les secrets (GitHub → Settings → Secrets and variables → Actions)

Jamais dans le dépôt, jamais dans une conversation.

| Secret | Ce que c'est | Pour |
|---|---|---|
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | déjà là (aperçu). Le jeton doit pouvoir : Workers Scripts, R2, Workers Routes/Domains, lire les zones | déployer |
| `SUPABASE_ACCESS_TOKEN` | déjà là : le jeton du compte Supabase | jouer les migrations, régler l'authentification |
| `PROD_SUPABASE_SERVICE_ROLE_KEY` | Supabase → `skanecom-prod` → Project Settings → API Keys → Legacy → `service_role` | l'application |
| `PROD_COURRIELS_ENVOI` | `brevo:<clé>:<adresse>` (ou `resend:…`), domaine de l'adresse vérifié chez le fournisseur | invitations, codes de connexion, suivi des commandes |
| `ADMIN_EMAIL` | l'adresse de l'administrateur de la plateforme (le dépôt est public : elle n'y est plus écrite) | l'inviter (aperçu et production), les alertes de la veille |
| `PROD_SUPABASE_DB_PASSWORD` | Supabase → `skanecom-prod` → Project Settings → Database → *Reset database password* | la sauvegarde de nuit |
| `PROD_SAUVEGARDE_CLE` | une longue phrase, **gardée aussi dans un gestionnaire de mots de passe** | chiffrer les sauvegardes — sans elle, elles sont illisibles |
| `CLOUDFLARE_LECTURE` | facultatif (déjà là) | le trafic dans la console |
| `GOOGLE_SEARCH_CONSOLE_COMPTE` | facultatif : le JSON entier d'un compte de service Google (Google Cloud → IAM → Comptes de service → Clés → JSON), API « Google Search Console » activée sur son projet ; aucun rôle Google Cloud à lui donner | relever chaque jour ce que Google voit de chaque boutique (console → Référencement, backoffice → « Votre boutique dans Google », rapport mensuel). Absent : un avertissement, jamais un échec ; rien n'est relevé |
| `PROD_ANTHROPIC_API_KEY` | facultatif : une clé de l'API Claude (console d'Anthropic → Settings → API Keys). Absente : un avertissement, la rédaction reste coupée | « Proposer avec l'IA » (module redaction) : titres et descriptions des fiches |

Une **variable** du dépôt (même écran, onglet *Variables*), facultative : `ANTHROPIC_MODELE`, un
autre modèle que celui de la rédaction par défaut (`application/src/lib/gestion/claude.ts`).

À poser plus tard, directement sur le Worker (`wrangler secret put <NOM> --name skanecom-prod`),
quand le service est choisi — le déploiement ne les écrase jamais : `SMS_ENVOI`
(`twilio:<compte>:<jeton>:<expéditeur>`), `TURNSTILE_CLE_SITE` et `TURNSTILE_SECRET`,
`SKANFACT_URL`, `SKANFACT_ENTREPRISE`, `SKANFACT_CLE`, `SKANFACT_AVIS_SECRET`,
`CLOUDFLARE_DOMAINES`, `CLOUDFLARE_REGISTRAR`.

## Prêt ? Le contrôle avant de mettre en ligne

**Actions → « Prêt pour la production ? » → Run workflow** : sans rien déployer ni rien changer,
il vérifie chaque point de ce document et de `MISE-EN-SERVICE.md` — branche par défaut, secrets
posés, jeton Cloudflare actif, zone `skanecom.com` active, offre Workers Paid, projet Supabase en
service et clé acceptée, migrations jouées, deux super-administrateurs, double authentification
exigée, alertes allumées, conditions publiées, prix des formules, clé et domaine d'envoi des
e-mails, secrets du Worker (SMS, Turnstile, SkanFact), domaines des boutiques. Le bilan, dans le
résumé du passage, dit pour chaque point ✓ prêt, ✗ manque (et ce qu'il faut faire) ou ·
facultatif. Aucun secret n'y est jamais écrit.

## Mettre en ligne

1. La CI du commit est verte (« Base de données », « Vitrine ») : le workflow le vérifie
   et refuse sinon.
2. GitHub → Actions → **Production** → *Run workflow* → `PRODUCTION`.
   - *Domaines* : ceux des boutiques ouvertes (`maymar.tn www.maymar.tn`). Un domaine dont
     la zone n'est pas encore active chez Cloudflare est laissé de côté, et dit.
   - *Deux temps* : à cocher dès le deuxième déploiement (cache préchauffé, aucune attente
     pour les visiteurs — `docs/DEPLOIEMENT.md`). Pas au premier : le Worker doit exister.
3. Le workflow, dans l'ordre : les migrations manquantes (chacune dans sa transaction ; une
   erreur arrête tout avant de toucher à l'application), les buckets, la compilation
   (l'annuaire des domaines y est figé), les secrets, le déploiement, les domaines, les
   réglages de l'authentification, l'invitation de l'administrateur (la première fois), puis
   la vérification en ligne.

Ce que le workflow règle dans l'authentification de Supabase : le crochet des e-mails vers
l'application (aucun e-mail rédigé par Supabase), les codes et liens d'accès valables une heure, les mots de
passe d'au moins 8 caractères, **refusés s'ils figurent dans une fuite connue**, le
téléphone coupé tant qu'aucun fournisseur de SMS n'est branché.

## Revenir en arrière

- **L'application** : `npx wrangler versions list --name skanecom-prod`, puis
  `npx wrangler versions deploy <précédente>@100% --name skanecom-prod --yes`. Son cache est
  encore là (un jour).
- **La base** : une migration ne se défait pas d'elle-même. La plupart n'ajoutent que
  (colonnes, tables, fonctions), mais **pas toutes** : une quinzaine remplacent une fonction en
  changeant ses paramètres (`drop function` puis `create`). Revenir à l'application précédente
  après une telle migration, c'est lui faire appeler une fonction qui n'existe plus. Donc, avant
  de revenir en arrière : `git diff <version précédente> HEAD -- supabase/migrations | grep -i "drop function"`.
  Rien : le retour de l'application seule est sûr. Quelque chose : corriger en avant (un
  nouveau commit, une nouvelle mise en ligne) plutôt que revenir. Si des données sont abîmées :
  la restauration, ci-dessous.
- **Pendant la mise en ligne**, les migrations passent quelques minutes avant la nouvelle
  application : pour une migration qui remplace une fonction, l'ancienne application peut
  échouer sur ce geste pendant ce temps. Mettre en ligne aux heures creuses.

## Sauvegardes et restauration

Trois filets :

1. **Supabase**, chaque jour (offre Pro, 7 jours) : Dashboard → Database → Backups →
   *Restore*. Le plus rapide ; remet toute la base à la veille.
2. **Notre sauvegarde de nuit** (`.github/workflows/sauvegarde.yml`, 03 h 40 à Tunis) :
   lue par `pg_dump`, **restaurée dans une base d'essai et comparée table par table**, puis
   chiffrée et déposée dans R2 (35 jours). Une sauvegarde qui ne se restaure pas fait
   échouer la nuit : GitHub prévient par e-mail.
3. **Les photos** sont dans R2 (`skanecom-prod-fichiers`), pas dans la base.

Essayé le 01/12 sur Postgres 16 et 17 (la version de la production), avec la base de
démonstration : 118 tables, 13 887 lignes, aucun écart.

### Quand une boutique part (fermer, rendre, effacer)

Tout se passe dans la console, onglet **Départ** de sa fiche (migration `…_depart_d_une_boutique`) :

1. **Fermer** : la vitrine s'arrête, le commerçant reçoit la date promise (Conditions → « Quand une
   boutique part », 90 jours au départ) et de quoi tout télécharger.
2. **Rendre** : lui, depuis Réglages → Vos données ; ou vous, depuis l'onglet Départ.
3. **Effacer** : un super-administrateur tape le nom de la boutique. **Rien ne s'efface seul** : la
   date passée, l'accueil le dit en urgent, et attend. Les photos partent de R2 juste après la base ;
   interrompu, « Terminer l'effacement des fichiers » reprend.

À faire à la main ensuite : arrêter son contrat dans SkanFact, retirer son domaine chez Cloudflare
(*Custom hostnames*). Les sauvegardes gardent encore ses données, 7 jours chez Supabase et 35 jours
dans R2 : c'est dit au commerçant. **Après une restauration, refaire les effacements** passés depuis la
date de la sauvegarde : le journal (« Données de la boutique effacées ») les liste, mais lui aussi est
revenu en arrière ; l'e-mail « Les données de … sont effacées » en garde la date.

### Restaurer notre sauvegarde dans un projet Supabase neuf

```bash
# 1. Récupérer et déchiffrer (la clé : PROD_SAUVEGARDE_CLE)
npx wrangler r2 object get skanecom-prod-sauvegardes/<fichier>.tar.gz.gpg -J eu --remote --file s.gpg
gpg -d s.gpg | tar -xz -C sauvegarde/

# 2. Vérifier d'abord qu'elle se restaure (base locale, rien n'est touché en ligne)
outils/sauvegarde.sh essayer sauvegarde/

# 3. Dans le projet neuf : les migrations jusqu'à sauvegarde/migration.txt
#    (le workflow Production, PROD_REF changé — ou `supabase db push`)

# 4. Verser les données (URL du projet neuf, rôle postgres), sans déclencheurs.
#    Chez Supabase, postgres n'est pas superutilisateur : pas de --disable-triggers,
#    mais session_replication_role = replica, qu'il a le droit de poser.
export PGOPTIONS="-c session_replication_role=replica"
pg_restore -d "$URL" --data-only --no-owner --single-transaction sauvegarde/comptes.dump
pg_restore -d "$URL" --data-only --no-owner --single-transaction sauvegarde/donnees.dump
```

Avant l'étape 4, vider les lignes que les migrations posent (réglages, formules, métiers) :
la requête `truncate` de `outils/sauvegarde.sh` (fonction `essayer`). Puis changer `PROD_REF`,
l'adresse et la clé publique dans `production.yml`, poser la nouvelle clé `service_role`, et
remettre en ligne.

Si la version de GoTrue de Supabase ajoute un jour une colonne à `auth.users`, l'essai de
nuit échouera en le disant : relever `GOTRUE_VERSION` dans `outils/gotrue.sh`.

## Les versions sont verrouillées

L'application tourne chez Cloudflare par **vinext** (1.0) ; le module Vite de Cloudflare et
l'outil `cf` sont encore en préversion. Toutes les dépendances de `application/package.json`
sont donc écrites à la version exacte (plus de `^`) : aucune mise à jour n'arrive sans qu'on
la décide, la teste sur l'aperçu, puis la mette en production. `wrangler` est épinglé dans
`production.yml` et `sauvegarde.yml`.

**Plan de repli** (décision D1, `cadrage/04-risques-et-decisions.md`) : le code des pages est
du Next.js standard. Si vinext posait un problème bloquant, l'application se déploie chez
Vercel, ou chez Cloudflare par l'adaptateur OpenNext ; ce qui est propre à Cloudflare tient
en quatre endroits — le cache des pages (`vite.config.ts`), les photos (`lib/gestion/fichiers.ts`,
R2), les images, et le déclencheur horaire (`src/worker.ts`).

## Avant le premier vrai client (hors code)

- Console → Équipe SkanEcom → Sécurité : la double authentification **exigée**.
- Console → État technique → Alertes par e-mail : les allumer, « Envoyer un essai ».
- Cloudflare → Workers & Pages → `skanecom-prod` → Settings → Observability : journaux allumés.
- Cloudflare : **Workers Paid** (5 $/mois).
- INPDP, conditions de service relues par un avocat (`FEUILLE-DE-ROUTE.md` § I).
- **Un audit de sécurité externe** (séparation entre boutiques, paiement) avant le deuxième
  client payant.
