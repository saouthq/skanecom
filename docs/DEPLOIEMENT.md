# Les deux environnements : dev et main

> Posé le 03/12/2026, à la demande de Skander.

| | **dev** | **main** |
|---|---|---|
| Ce que c'est | le travail en cours, vu en ligne | ce qui est en production, ou prêt à l'être |
| Environnement | **l'aperçu** : démos, essais, base `skanecom-apercu`, adresses `skanecom-apercu-*.workers.dev` | **la production** : vrais clients, base `skanecom-prod`, `app.skanecom.com`, `console.skanecom.com`, `<boutique>.skanecom.com` |
| Mise en ligne | **à chaque poussée** sur `dev` (workflow « Aperçu en ligne ») | **à la main**, depuis `main` seulement : « Production » → *Run workflow* → branche `main` → taper `PRODUCTION` |
| Contrôles | tests de la base et vérification rapide à chaque poussée ; tous les parcours avec `[complet]` dans le message | **tous les parcours à chaque poussée** ; le workflow « Production » refuse un commit dont la CI n'est pas verte |
| Données | démonstrations, rejouées | jamais de démonstration |

**Le chemin d'un changement**

1. Il arrive sur `dev` (poussée directe, ou fusion d'une branche de travail). L'aperçu se met à jour en une dizaine de minutes.
2. On le regarde sur l'aperçu : c'est là qu'on montre, qu'on essaie, qu'on corrige.
3. Quand `dev` est bon, on le **promeut** : une *pull request* `dev` → `main` sur GitHub (« Compare & pull request »), fusionnée quand ses contrôles sont verts. Rien ne va sur `main` autrement.
4. La production se met en ligne à la main depuis `main` (voir [`PRODUCTION.md`](PRODUCTION.md)). Un correctif urgent suit le même chemin, en plus court.

**Deux réglages du dépôt, à faire une fois sur GitHub par son propriétaire** (Settings) : `main` en branche par défaut (*General → Default branch*) — les tâches planifiées (« Sauvegarde », « Veille de la production ») tournent sur le code de la branche par défaut ; et une règle de protection sur `main` et `dev` (*Branches → Add rule* : pas d'effacement, pas de réécriture d'historique ; sur `main`, « Require a pull request before merging » et les contrôles verts).

Une branche créée sur un commit déjà poussé ne lance aucun workflow : l'aperçu se relance alors à la main (« Aperçu en ligne » → *Run workflow* → branche `dev`).

# Le déploiement en deux temps

Une version neuve de l'application démarre avec un cache de pages vide : le
cache du response store est rangé par version (`runtime-cache/<version>/` dans
le bucket `skanecom-application-response-store-cache-bodies`). Déployée d'un
coup, elle ferait attendre le premier visiteur de chaque page, boutique par
boutique. Le déploiement en deux temps prépare la version avant de lui donner
le trafic.

## Ce que fait `outils/deployer-deux-temps.sh`

1. **Dépôt sans trafic** : `vinext-cloudflare deploy --no-promote`
   (`wrangler versions upload`). La version qui sert ne change pas.
2. **À 0 %, à côté de celle qui sert** : `wrangler versions deploy
   <nouvelle>@0% <actuelle>@100%`. Un en-tête de version ne vise qu'une
   version présente dans le déploiement ; à 0 %, aucun visiteur ne la reçoit.
3. **Préchauffage, boutique par boutique** (`outils/prechauffer.mjs`) : pour
   chaque adresse de `CIBLES`, le plan du site (`/sitemap.xml`) est lu, puis
   chaque page est ouverte avec l'en-tête
   `Cloudflare-Workers-Version-Overrides: skanecom-application="<nouvelle>"`.
   Le rendu se fait par la nouvelle version, et le cache se remplit sous son
   préfixe. vinext ne sait préchauffer qu'une adresse (`--warm-cache-target`) ;
   une plateforme en sert plusieurs.
   - Un accueil qui ne répond pas 200 arrête tout : la version précédente
     reprend 100 % du trafic, rien n'est mis en service.
4. **En service** : `wrangler versions deploy <nouvelle>@100%`.
5. **Le cache des versions retirées s'efface** : une règle d'expiration R2 par
   préfixe (`runtime-cache/<version>/`, un jour). La version précédente garde
   le sien, pour pouvoir revenir en arrière d'une commande. La documentation du
   response store déconseille une expiration au seul âge, qui effacerait aussi
   des pages encore servies ; d'où une règle par version retirée. Une règle
   par déploiement ; R2 en accepte mille par bucket.

Variables : `CIBLES` (les adresses https des boutiques, séparées par des
espaces), `WORKER`, `BUCKET_CACHE`, `WRANGLER`. Le préchauffage lit aussi
`PAGES_MAX` (150 par boutique), `PARALLELE` (6) et `DELAI_MS` (15 000).

## Sur l'aperçu

`Aperçu en ligne` → *Run workflow* → cocher **deux_temps** : le déploiement
de l'aperçu passe par ce chemin et préchauffe les cinq boutiques de
démonstration (leurs routeurs transmettent l'en-tête de version à
l'application, par la liaison de service). Le bilan s'affiche dans le résumé
du workflow. Sans la case, l'aperçu se déploie comme avant, d'un coup.

## En production

Le workflow **Production** (`docs/PRODUCTION.md`) : cocher **deux_temps** dès le
deuxième déploiement — au premier, le Worker `skanecom-prod` n'existe pas
encore, et `versions upload` l'exige. Les adresses préchauffées sont les
domaines donnés au workflow.

Revenir en arrière : `wrangler versions deploy <précédente>@100% --name
skanecom-prod --yes`. Son cache est encore là.
