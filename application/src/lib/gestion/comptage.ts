import { QUANTITE } from "./quantite";

/* ============================================================================
   LE COMPTAGE EN COURS — gardé dans le navigateur, pour qu'un appel, un appui
   de trop ou une page rechargée n'efface pas une journée d'inventaire (alpha,
   mourad N068 : 1 644 références de visserie). Par boutique et par lieu ;
   chaque case garde ce qui était attendu quand on l'a comptée : si le stock a
   bougé depuis (une vente au comptoir), ce compte-là ne vaut plus rien, et se
   refait. Au bout d'une semaine, on l'oublie.

   Ce fichier ne touche pas au navigateur : des chaînes entrent et sortent, le
   composant s'occupe de localStorage. Il se teste donc sans rien.
   ========================================================================== */

/** [ce qu'on a compté, ce qui était attendu alors, quand (ms)] */
type Case = [string, number, number];
/** `envoi` : les cases parties avec le dernier « Enregistrer », dont on attend la réponse. */
export type Comptage = { cases: Record<string, Case>; envoi?: string[] };

const SEMAINE = 7 * 24 * 60 * 60 * 1000;
export const cleComptage = (boutique: string, lieu: string | null) => `skanecom:inventaire:${boutique}:${lieu ?? "tout"}`;

export function litComptage(brut: string | null, maintenant: number): Comptage {
  try {
    const lu = JSON.parse(brut ?? "null") as Partial<Comptage> | null;
    const cases: Record<string, Case> = {};
    for (const [id, c] of Object.entries(lu?.cases ?? {})) {
      if (Array.isArray(c) && typeof c[0] === "string" && QUANTITE.test(c[0]) && Number.isFinite(c[1]) && Number.isFinite(c[2])
        && maintenant - c[2] < SEMAINE && c[2] <= maintenant + 60_000) cases[id] = [c[0], c[1], c[2]];
    }
    return { cases, ...(Array.isArray(lu?.envoi) ? { envoi: lu.envoi.filter((x) => typeof x === "string") } : {}) };
  } catch {
    return { cases: {} };
  }
}

/** Rien à garder : null, la clé s'efface. */
export const ecritComptage = (c: Comptage) => (Object.keys(c.cases).length ? JSON.stringify(c) : null);

/** La réponse est arrivée : enregistré, ce qui est parti n'est plus à compter ; refusé, tout reste. */
export function apresEnvoi(c: Comptage, reponse: "ok" | "erreur" | null): Comptage {
  if (!c.envoi) return c;
  if (reponse !== "ok") return { cases: c.cases };
  const parties = new Set(c.envoi);
  return { cases: Object.fromEntries(Object.entries(c.cases).filter(([id]) => !parties.has(id))) };
}

/** Ce qui se reprend pour les lignes à l'écran ; `bouge` : comptées, mais leur stock a changé depuis. */
export function reprend(c: Comptage, lignes: { variante_id: string; attendu: number }[]) {
  const comptes: Record<string, string> = {};
  const bouge: string[] = [];
  let le = 0;
  for (const l of lignes) {
    const g = c.cases[l.variante_id];
    if (!g) continue;
    if (g[1] !== l.attendu) bouge.push(l.variante_id);
    else { comptes[l.variante_id] = g[0]; le = Math.max(le, g[2]); }
  }
  return { comptes, bouge, le: le || null };
}

/** Une case comptée, corrigée ou vidée. */
export function garde(c: Comptage, id: string, valeur: string, attendu: number, maintenant: number): Comptage {
  const cases = { ...c.cases };
  if (QUANTITE.test(valeur)) cases[id] = [valeur, attendu, maintenant];
  else delete cases[id];
  return { ...c, cases };
}

export function oublie(c: Comptage, ids: string[]): Comptage {
  const partis = new Set(ids);
  return { cases: Object.fromEntries(Object.entries(c.cases).filter(([id]) => !partis.has(id))) };
}

/** Ce que l'écran attendait pour chaque case comptée, tel qu'il l'envoie : { version: pièces }. */
export function litVus(brut: unknown): Record<string, number> | null {
  try {
    const lu = JSON.parse(typeof brut === "string" ? brut : "null") as unknown;
    if (!lu || typeof lu !== "object" || Array.isArray(lu)) return null;
    return Object.fromEntries(Object.entries(lu).filter((x): x is [string, number] => Number.isInteger(x[1]) && Math.abs(x[1] as number) < 1e6));
  } catch {
    return null;
  }
}

/** « À recompter, son stock a bougé pendant le comptage : Casque chantier. » */
export function phraseARecompter(noms: string[]): string {
  if (!noms.length) return "";
  const suite = noms.length - 4;
  return `À recompter, ${noms.length > 1 ? "leur" : "son"} stock a bougé pendant le comptage : ${noms.slice(0, 4).join(", ")}${suite > 0 ? ` et ${suite} autre${suite > 1 ? "s" : ""}` : ""}.`;
}
