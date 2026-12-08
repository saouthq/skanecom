import { bindings, defineConfig, defineWorker, triggers } from "cf/config";
import { createWorkersResponseStoreServiceBindingConfig } from "@vinext/cloudflare/cache/config";

/* Les noms chez Cloudflare. L'aperçu garde ceux d'origine ; la production
   (.github/workflows/production.yml) pose SKANECOM_WORKER=skanecom-prod et
   SKANECOM_BUCKET_FICHIERS=skanecom-prod-fichiers : même compte, rien de
   commun entre les deux (Worker, response store, cache, photos). */
export const NOM_WORKER = process.env.SKANECOM_WORKER || "skanecom-application";
const BUCKET_FICHIERS = process.env.SKANECOM_BUCKET_FICHIERS || "skanecom-fichiers";

const responseStore = await createWorkersResponseStoreServiceBindingConfig({
  worker: {
    name: `${NOM_WORKER}-response-store`,
    compatibilityDate: "2026-09-28",
    compatibilityFlags: ["nodejs_compat"],
  },
  bucket: `${NOM_WORKER}-response-store-cache-bodies`,
});

export const responseStoreServiceBinding = responseStore.serviceBindingWorker;

export default defineConfig({
  worker: defineWorker({
    ...responseStore.applicationWorker,
    name: NOM_WORKER,
    // vinext, plus le déclencheur planifié de la surveillance (src/worker.ts).
    entrypoint: "./src/worker.ts",
    // Chaque heure : la surveillance des vitrines ouvertes (État technique),
    // puis, à la 17e minute, le relevé du trafic chez Cloudflare (l'heure
    // écoulée y est close, l'API des analyses n'est plus encombrée).
    triggers: [triggers.scheduled({ schedule: "0 * * * *" }), triggers.scheduled({ schedule: "17 * * * *" })],
    compatibilityDate: "2026-09-28",
    // global_fetch_strictly_public : sans lui, la vitrine ne peut pas appeler le
    // faux Supabase, qui est un autre Worker du même sous-domaine workers.dev
    // (erreur 1042). Inutile avec la vraie base Supabase.
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    assets: { notFoundHandling: "none" },
    env: {
      ...responseStore.applicationWorker.env,
      ASSETS: bindings.assets(),
      IMAGES: bindings.images(),
      // La rédaction des fiches par l'IA (module redaction, src/lib/gestion/claude.ts) :
      // l'API Claude d'Anthropic. Sa clé est un secret, posé par le déploiement
      // (« aucune » tant que Skander ne l'a pas donnée : les boutons ne paraissent
      // pas) ; en local et dans les parcours, une clé de développement, et le
      // simulateur du relais (outils/claude-dev.mjs) à l'adresse ANTHROPIC_ADRESSE.
      ANTHROPIC_API_KEY: bindings.secret(),
      // L'adresse de l'API (le simulateur local) et le modèle (si on change celui
      // par défaut) : lus dans l'environnement de la construction, passés tels quels.
      // Absents : l'API d'Anthropic, le modèle par défaut.
      ...(process.env.ANTHROPIC_ADRESSE ? { ANTHROPIC_ADRESSE: bindings.text(process.env.ANTHROPIC_ADRESSE) } : {}),
      ...(process.env.ANTHROPIC_MODELE ? { ANTHROPIC_MODELE: bindings.text(process.env.ANTHROPIC_MODELE) } : {}),
      // Photos des produits déposées par le backoffice (src/lib/gestion/fichiers.ts),
      // servies au public par le domaine du bucket (NEXT_PUBLIC_FICHIERS_URL).
      // En local, c'est le relais qui en tient lieu.
      FICHIERS: bindings.r2({ name: BUCKET_FICHIERS }),
      // La clé service_role, pour la console seule (src/lib/console/service.ts).
      // Production : `wrangler secret put SUPABASE_SERVICE_ROLE_KEY` ; local :
      // application/.dev.vars, écrit par outils/api-locale.sh.
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      // Les e-mails (src/lib/courriels) : la signature du crochet de Supabase
      // Auth, et l'envoi (« relais », « apercu » ou « resend:<clé>:<adresse> »).
      // Un secret déclaré est exigé partout — en local, seuls ceux-ci passent.
      COURRIELS_CROCHET_SECRET: bindings.secret(),
      COURRIELS_ENVOI: bindings.secret(),
      // Les SMS des codes de connexion (src/lib/sms/envoi.ts, crochet
      // /crochets/sms, signé du même secret que celui des e-mails) :
      // « relais » en local, « aucun » sur l'aperçu (ses codes passent par un
      // crochet Postgres), « twilio:<compte>:<jeton>:<expéditeur> » en production.
      SMS_ENVOI: bindings.secret(),
      // La facturation des clients, lue dans SkanFact (src/lib/console/skanfact.ts,
      // cadrage 06) : son adresse, l'entreprise SkanEcom, une clé qui n'a que le
      // geste ventes.pieces.voir, et le secret de l'abonnement aux avis.
      // « aucune » : SkanFact n'est pas branché (l'aperçu en ligne). En local :
      // SkanFact simulé par le relais (outils/skanfact-dev.mjs).
      SKANFACT_URL: bindings.secret(),
      SKANFACT_ENTREPRISE: bindings.secret(),
      SKANFACT_CLE: bindings.secret(),
      SKANFACT_AVIS_SECRET: bindings.secret(),
      // Le chiffrement des clés SkanFact que les commerçants confient à leur
      // boutique (module Facturation SkanFact, src/lib/gestion/chiffre.ts) :
      // 32 octets en base64, posés une fois — changé, les clés gardées ne se
      // relisent plus (chaque boutique se reconnecte).
      SKANFACT_CHIFFRE: bindings.secret(),
      // Le secret de SkanEcom, partenaire déclaré de SkanFact (« Connecter
      // SkanFact », B0) : 32 octets tirés au hasard, posé une fois ; SkanFact
      // n'en connaît que l'empreinte SHA-256 (src/lib/console/skanfact.ts).
      SKANFACT_SECRET: bindings.secret(),
      // Les domaines des boutiques chez Cloudflare (src/lib/console/domaines-cloudflare.ts) :
      // brancher le domaine qu'un commerçant possède (Cloudflare for SaaS,
      // « zone:<id de zone>:<jeton> », droits « SSL and Certificates: Edit »),
      // en acheter un (Registrar, « compte:<id de compte>:<jeton> », droits
      // Registrar). « aucun » : non branché, dit tel quel ; « relais » en local.
      CLOUDFLARE_DOMAINES: bindings.secret(),
      CLOUDFLARE_REGISTRAR: bindings.secret(),
      // Le trafic des Workers, lu chez Cloudflare (src/lib/console/trafic.ts) :
      // « compte:<id de compte>:<jeton> », droits « Account Analytics: Read »
      // (lecture seule) ; « aucun » : non branché ; « relais » en local.
      CLOUDFLARE_TRAFIC: bindings.secret(),
      // Google Search Console (src/lib/search-console.ts) : le JSON entier du compte de service
      // Google de la plateforme (portée webmasters.readonly), que chaque commerçant ajoute en
      // lecture à sa propriété. « aucun » : non branché, les écrans le disent ; en local, un
      // compte de développement (outils/api-locale.sh), lu par le simulateur du relais.
      GOOGLE_SEARCH_CONSOLE_COMPTE: bindings.secret(),
      // L'anti-robots de Cloudflare (src/lib/turnstile.ts) : la clé du widget
      // (publique) et son secret ; les deux posés, le formulaire de contact et
      // les codes par SMS vérifient le visiteur. « aucune » : rien ne change.
      TURNSTILE_CLE_SITE: bindings.secret(),
      TURNSTILE_SECRET: bindings.secret(),
    },
  }),
});
