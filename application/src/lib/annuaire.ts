import instantane from "../annuaire.genere.json";
import principaux from "../principaux.genere.json";

/* ============================================================================
   L'ANNUAIRE — quel domaine mène à quelle boutique.

   Trois sources :
   1. la MÉMOIRE du Worker : les réponses de la base, gardées 5 minutes, et
      gardées au-delà si la base ne répond plus ;
   2. la BASE : elle seule sait qu'une boutique a été suspendue ou fermée
      depuis le dernier déploiement (public.etat_boutique, pour un domaine de
      l'instantané), et connaît un domaine ajouté depuis
      (public.resoudre_domaine) ;
   3. l'INSTANTANÉ embarqué au déploiement (outils/annuaire.mjs) : la réponse
      quand la base ne répond pas. C'est ce qui garde les pages en cache
      joignables pendant une panne.
   L'instantané ne passe plus devant la base : une boutique suspendue après
   un déploiement restait servie (ses pages en cache) ou tombait en « page
   introuvable » au lieu de « momentanément fermée ».
   Plus tard, un annuaire dans Workers KV remplacera l'instantané
   (docs/cadrage/02-infrastructure.md §2) : même rôle, sans redéploiement.
   ========================================================================== */

export type Resolution =
  /** `principal` : le domaine principal de la boutique, quand il est connu (un autre y redirige). */
  | { etat: "boutique"; slug: string; principal?: string }
  /** Pas servie : en préparation, suspendue (momentané) ou fermée (pour de bon). */
  | { etat: "fermee"; statut?: string; nom?: string | null; slug?: string }
  | { etat: "inconnu" }
  | { etat: "injoignable" };

type Entree = { resolution: Resolution; expire: number };

const DUREE_CONNU = 5 * 60_000;
const DUREE_INCONNU = 60_000;
// Une boutique fermée est souvent une boutique EN PRÉPARATION, qu'on va
// ouvrir depuis la console : on la redemande vite, pour qu'elle apparaisse
// dans les secondes qui suivent l'ouverture, pas cinq minutes plus tard.
const DUREE_FERMEE = 10_000;
// Une page introuvable redemande si la boutique est encore ouverte : une fois par seconde, pas à chaque robot.
const RELECTURE_INTROUVABLE = 1_000;
// La base ne répond pas : l'instantané sert, et on ne la redemande pas à chaque page.
const DUREE_SECOURS = 30_000;
const memoire = new Map<string, Entree>();
// Bornée : un robot qui essaie des milliers de domaines inventés ne fait pas grossir le Worker
// sans fin. La Map garde l'ordre d'insertion : la première entrée est la moins récemment servie.
const MEMOIRE_MAX = 2000;
function garder(hote: string, entree: Entree) {
  memoire.delete(hote);
  memoire.set(hote, entree);
  while (memoire.size > MEMOIRE_MAX) {
    const plusVieux = memoire.keys().next().value;
    if (plusVieux === undefined) break;
    memoire.delete(plusVieux);
  }
}
const ANNUAIRE = instantane as Record<string, string>;
/** Le domaine principal de chaque boutique, figé au déploiement (outils/annuaire.mjs). */
const PRINCIPAUX = principaux as Record<string, string>;

/** Le domaine d'une requête, sans port ni point final, en minuscules. */
export function hoteDe(entete: string | null): string {
  return (entete ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/** Un domaine de l'instantané : sa boutique est-elle toujours ouverte ? Par le nom court — les
 *  adresses de l'aperçu (workers.dev) sont dans l'instantané sans être dans la base. Le domaine
 *  principal reste celui de l'instantané. */
async function etatDeLaBoutique(slug: string): Promise<Resolution> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const reponse = await fetch(`${url}/rest/v1/rpc/etat_boutique`, {
    method: "POST",
    headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
    body: JSON.stringify({ p_slug: slug }),
    signal: AbortSignal.timeout(1200),
  });
  if (!reponse.ok) throw new Error(`etat_boutique : HTTP ${reponse.status}`);
  const [ligne] = (await reponse.json()) as { slug: string; nom: string | null; statut: string }[];
  if (!ligne) return { etat: "inconnu" };
  return ligne.statut === "active"
    ? { etat: "boutique", slug, ...(PRINCIPAUX[slug] ? { principal: PRINCIPAUX[slug] } : {}) }
    : { etat: "fermee", statut: ligne.statut, nom: ligne.nom, slug };
}

async function demandeALaBase(hote: string): Promise<Resolution> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const reponse = await fetch(`${url}/rest/v1/rpc/resoudre_domaine`, {
    method: "POST",
    headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
    body: JSON.stringify({ p_hote: hote }),
    signal: AbortSignal.timeout(1500),
  });
  if (!reponse.ok) throw new Error(`resoudre_domaine : HTTP ${reponse.status}`);
  const [ligne] = (await reponse.json()) as { slug: string; nom: string | null; statut: string; hote_principal?: string | null }[];
  if (!ligne) return { etat: "inconnu" };
  return ligne.statut === "active"
    ? { etat: "boutique", slug: ligne.slug, ...(ligne.hote_principal ? { principal: ligne.hote_principal } : {}) }
    : { etat: "fermee", statut: ligne.statut, nom: ligne.nom, slug: ligne.slug };
}

export async function resoudre(hote: string): Promise<Resolution> {
  const connu = memoire.get(hote);
  if (connu && connu.expire > Date.now()) {
    garder(hote, connu);
    return connu.resolution;
  }

  // Un domaine de l'instantané : la base dit son état d'aujourd'hui (une seule
  // demande, courte) ; si elle ne répond pas, l'instantané reste la réponse.
  const slug = ANNUAIRE[hote];
  if (slug) {
    try {
      const resolution = await etatDeLaBoutique(slug);
      garder(hote, { resolution, expire: Date.now() + (resolution.etat === "boutique" ? DUREE_CONNU : resolution.etat === "inconnu" ? DUREE_INCONNU : DUREE_FERMEE) });
      return resolution;
    } catch {
      const resolution: Resolution = connu?.resolution ?? { etat: "boutique", slug, ...(PRINCIPAUX[slug] ? { principal: PRINCIPAUX[slug] } : {}) };
      garder(hote, { resolution, expire: Date.now() + DUREE_SECOURS });
      return resolution;
    }
  }

  try {
    // Une base lente une fois (le Worker qui démarre rend plusieurs pages
    // d'un coup) n'est pas une base en panne : un second essai, puis la
    // page de secours. Une base qui refuse (HTTP) échoue tout de suite.
    const resolution = await demandeALaBase(hote).catch((e) => {
      if (!["TimeoutError", "AbortError"].includes((e as Error)?.name)) throw e;
      return demandeALaBase(hote);
    });
    garder(hote, {
      resolution,
      expire: Date.now() + (resolution.etat === "inconnu" ? DUREE_INCONNU : resolution.etat === "fermee" ? DUREE_FERMEE : DUREE_CONNU),
    });
    return resolution;
  } catch {
    // Base injoignable : la dernière réponse connue reste valable.
    return connu?.resolution ?? { etat: "injoignable" };
  }
}

/** Une boutique qu'on vient de suspendre reste « ouverte » dans la mémoire d'un Worker jusqu'à cinq
 *  minutes, et ses pages y sont introuvables : le visiteur lisait « Page introuvable » de la console au
 *  lieu de « momentanément fermée » (alpha, 23/12). Avant de servir une page introuvable, le Worker
 *  redemande donc à la base (src/worker.ts) — une fois par seconde au plus : à dix secondes, comme avant,
 *  la page de la console paraissait encore juste après la suspension (alpha, N022, revu le 28/12). Vrai : la
 *  boutique n'est plus ouverte, la page se redemande. Une base muette : faux, rien ne change. */
export async function plusOuverte(hote: string): Promise<boolean> {
  const connu = memoire.get(hote);
  if (!connu || connu.resolution.etat !== "boutique" || connu.expire - Date.now() > DUREE_CONNU - RELECTURE_INTROUVABLE) return false;
  connu.expire = 0;
  return (await resoudre(hote)).etat !== "boutique";
}
