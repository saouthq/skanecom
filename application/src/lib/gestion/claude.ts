import Anthropic, {
  APIConnectionError,
  APIError,
  AuthenticationError,
  BadRequestError,
  PermissionDeniedError,
  RateLimitError,
} from "@anthropic-ai/sdk";
import { CONSIGNES, SCHEMAS, demande, lireProposition, refusLisible, verifier, type EtatRedaction, type Faits, type Genre, type Proposition } from "./redaction";

/* ============================================================================
   CLAUDE, L'IA QUI ÉCRIT (module redaction, lib/gestion/redaction.ts) —
   l'appel à l'API d'Anthropic, par son SDK officiel.

   · La clé : le secret ANTHROPIC_API_KEY du Worker (jamais dans le dépôt).
     Absente, ou « aucune » (posée ainsi par le déploiement tant que Skander
     ne l'a pas donnée) : la rédaction se tait, les boutons ne paraissent pas.
   · Le modèle : MODELE_PAR_DEFAUT, remplaçable sans toucher au code par la
     variable ANTHROPIC_MODELE (cloudflare.config.ts la passe au Worker).
   · L'adresse de l'API : ANTHROPIC_ADRESSE (en local et dans les parcours,
     le simulateur du relais, outils/claude-dev.mjs) ; absente : l'API
     d'Anthropic, toujours dite au SDK — jamais l'ANTHROPIC_BASE_URL qu'un
     outil du poste aurait posée dans l'environnement de la construction.
   · Une demande : la consigne (mise en cache : elle ne change pas d'une
     fiche à l'autre), les données de la fiche, la sortie imposée en JSON
     (SCHEMAS), un effort bas (une courte rédaction, pas un raisonnement), et
     le repli du serveur sur un autre modèle si celui-ci décline.
   · Le coût : les jetons de la réponse, au tarif du modèle (TARIFS), en
     millionièmes de dollar ; la base les additionne (gestion_redaction_noter)
     et la console les montre (État technique).
   ========================================================================== */

/** Le modèle de la rédaction : le seul endroit où il est nommé. */
export const MODELE_PAR_DEFAUT = "claude-opus-5-5";

/** Une courte rédaction : un effort bas suffit (l'effort pilote la réflexion et le coût). */
export const EFFORT = "low" as const;

/** Le plafond d'une réponse (réflexion comprise) : un titre et une description, ou une fiche, en tiennent dix fois moins. */
export const MAX_JETONS = 4000;

/** Le tarif des modèles, en dollars par million de jetons (millionièmes de dollar par jeton) :
 *  entrée, sortie, consigne relue depuis le cache, consigne mise en cache (cinq minutes). */
export const TARIFS: Record<string, { entree: number; sortie: number; cacheLu: number; cacheEcrit: number }> = {
  "claude-opus-5-5": { entree: 4, sortie: 20, cacheLu: 0.2, cacheEcrit: 5 },
  "claude-sonnet-5-5": { entree: 2, sortie: 10, cacheLu: 0.1, cacheEcrit: 2.5 },
  "claude-haiku-5-5": { entree: 0.1, sortie: 0.5, cacheLu: 0.01, cacheEcrit: 0.125 },
};

/** Le modèle employé : ANTHROPIC_MODELE s'il est posé, sinon celui par défaut. */
export function modeleIA(): string {
  return (process.env.ANTHROPIC_MODELE ?? "").trim() || MODELE_PAR_DEFAUT;
}

/** La clé de l'API ; `null` si elle manque (ou vaut « aucune ») : la rédaction est alors coupée. */
export function cleIA(): string | null {
  const cle = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  return cle && !/^aucune?$/i.test(cle) ? cle : null;
}

/** L'API d'Anthropic. */
export const API_ANTHROPIC = "https://api.anthropic.com";

/** L'adresse de l'API si elle est remplacée (le simulateur local) ; `null` : celle d'Anthropic. */
export function adresseIA(): string | null {
  return (process.env.ANTHROPIC_ADRESSE ?? "").trim().replace(/\/+$/, "") || null;
}

/** Les boutons paraissent-ils ? Le module ouvert pour la boutique, la clé posée, la rédaction pas suspendue. */
export function redactionOuverte(etat: Pick<EtatRedaction, "actif" | "limite"> | null): boolean {
  return Boolean(etat?.actif) && (etat?.limite ?? 0) > 0 && cleIA() !== null;
}

/** Les modèles qui savent passer la main à un autre, côté serveur, quand ils déclinent une demande. */
const AVEC_REPLI = /^claude-(opus-5|fable-5|mythos-5|sonnet-5-5)/;

export type Usage = { modele: string; entree: number; sortie: number; cache: number; coutMicroUsd: number };
export type Resultat =
  | { ok: true; proposition: Proposition; usage: Usage }
  /** `usage` : ce que l'appel a coûté s'il a abouti (une réponse refusée est payée). */
  | { ok: false; raison: string; usage: Usage | null };

/** Le coût d'un appel, en millionièmes de dollar ; un modèle sans tarif connu est compté à celui du modèle par défaut. */
export function coutMicroUsd(modele: string, jetons: { entree: number; sortie: number; cacheLu: number; cacheEcrit: number }): number {
  const t = TARIFS[modele] ?? TARIFS[MODELE_PAR_DEFAUT];
  return Math.round(jetons.entree * t.entree + jetons.sortie * t.sortie + jetons.cacheLu * t.cacheLu + jetons.cacheEcrit * t.cacheEcrit);
}

type UsageApi = { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };

/** Ce que l'API a compté : l'entrée (mise en cache comprise), la sortie (réflexion comprise), la consigne relue. */
export function usageDe(modele: string, u: UsageApi): Usage {
  const cacheLu = u.cache_read_input_tokens ?? 0;
  const cacheEcrit = u.cache_creation_input_tokens ?? 0;
  return {
    modele,
    entree: u.input_tokens + cacheEcrit,
    sortie: u.output_tokens,
    cache: cacheLu,
    coutMicroUsd: coutMicroUsd(modele, { entree: u.input_tokens, sortie: u.output_tokens, cacheLu, cacheEcrit }),
  };
}

/** Une erreur de l'API, dite au commerçant (la plus précise d'abord) ; le détail part au journal du serveur. */
export function raisonErreur(e: unknown): string {
  if (e instanceof AuthenticationError || e instanceof PermissionDeniedError) {
    console.error("Rédaction : la clé de l'API Claude est refusée", e.status, e.message);
    return "Le service de rédaction refuse la clé de la plateforme : SkanEcom doit la renouveler. Votre fiche n'a pas changé.";
  }
  if (e instanceof RateLimitError) return "Trop de demandes en ce moment : réessayez dans une minute. Votre fiche n'a pas changé.";
  if (e instanceof BadRequestError) {
    console.error("Rédaction : demande refusée par l'API", e.message);
    return "Le service de rédaction a refusé la demande. Votre fiche n'a pas changé.";
  }
  if (e instanceof APIConnectionError) return "Le service de rédaction est injoignable : réessayez dans un instant. Votre fiche n'a pas changé.";
  if (e instanceof APIError) {
    console.error("Rédaction : l'API répond en erreur", e.status, e.message);
    return `Le service de rédaction ne répond pas (erreur ${e.status ?? "inconnue"}) : réessayez dans un instant. Votre fiche n'a pas changé.`;
  }
  console.error("Rédaction : échec inattendu", e);
  return "La rédaction n'a pas abouti. Réessayez dans un instant ; votre fiche n'a pas changé.";
}

export type Options = { fetch?: typeof fetch; maxRetries?: number };

/** Une proposition pour une fiche : demandée, lue, vérifiée (rien d'inventé). Ne lève jamais : un échec dit pourquoi. */
export async function proposer(genre: Genre, faits: Faits, options: Options = {}): Promise<Resultat> {
  const cle = cleIA();
  if (!cle) return { ok: false, raison: "La rédaction par l'IA n'est pas branchée sur la plateforme.", usage: null };
  const modele = modeleIA();
  const client = new Anthropic({
    apiKey: cle,
    baseURL: adresseIA() ?? API_ANTHROPIC,
    // Une nouvelle tentative au plus (surcharge, limite de débit), 45 secondes chacune : un lot de vingt
    // fiches, quatre à la fois, ne fait jamais attendre le commerçant plus de quelques minutes.
    maxRetries: options.maxRetries ?? 1,
    timeout: 45_000,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  try {
    const reponse = await client.beta.messages.create({
      model: modele,
      max_tokens: MAX_JETONS,
      // Si le modèle décline (ses garde-fous), le serveur d'Anthropic passe la main à un autre, dans le même appel.
      ...(AVEC_REPLI.test(modele) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: EFFORT, format: { type: "json_schema", schema: SCHEMAS[genre] } },
      system: [{ type: "text", text: CONSIGNES[genre], cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: demande(genre, faits) }],
    });
    const usage = usageDe(reponse.model || modele, reponse.usage);
    if (reponse.stop_reason === "refusal") return { ok: false, raison: "Le modèle a refusé d'écrire pour cette fiche. Votre fiche n'a pas changé.", usage };
    if (reponse.stop_reason === "max_tokens") return { ok: false, raison: "La réponse a été coupée avant la fin : demandez une autre proposition.", usage };
    const texte = reponse.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const lue = lireProposition(genre, texte);
    if (!lue.ok) return { ok: false, raison: `Réponse inutilisable (${lue.raison}) : demandez une autre proposition.`, usage };
    const verdict = verifier(genre, lue.brute, faits);
    if (!verdict.ok) return { ok: false, raison: refusLisible(verdict.raisons), usage };
    return { ok: true, proposition: verdict.proposition, usage };
  } catch (e) {
    return { ok: false, raison: raisonErreur(e), usage: null };
  }
}

/** Plusieurs fiches, quelques-unes à la fois (un Worker ouvre six connexions au plus) ; l'ordre est gardé. */
export async function parPaquets<T, R>(elements: T[], ensemble: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const sortie: R[] = new Array(elements.length);
  let suivant = 0;
  const ouvrier = async () => {
    while (suivant < elements.length) {
      const i = suivant++;
      sortie[i] = await f(elements[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(ensemble, elements.length)) }, ouvrier));
  return sortie;
}

/** Ce qu'une série d'appels a coûté, pour public.gestion_redaction_noter : les refus (réponses payées mais
 *  écartées), les jetons, le coût, le dernier modèle. */
export function compte(resultats: Resultat[]): Record<string, number | string> {
  const payes = resultats.flatMap((r) => (r.usage ? [r.usage] : []));
  const somme = (cle: "entree" | "sortie" | "cache" | "coutMicroUsd") => payes.reduce((n, u) => n + u[cle], 0);
  return {
    refusees: resultats.filter((r) => !r.ok && r.usage).length,
    jetons_entree: somme("entree"),
    jetons_sortie: somme("sortie"),
    jetons_cache: somme("cache"),
    cout_micro_usd: somme("coutMicroUsd"),
    ...(payes.length ? { modele: payes[payes.length - 1].modele } : {}),
  };
}

/** Un coût en millionièmes de dollar, lisible : « 0,0123 $ » (petit), « 4,21 $ ». */
export function dollars(micro: number): string {
  const d = micro / 1_000_000;
  return `${d.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: d > 0 && d < 1 ? 4 : 2 })} $`;
}
