import { cookies } from "next/headers";

/* ============================================================================
   UNE SAISIE REFUSÉE, RENDUE AU FORMULAIRE — sans passer par l'adresse de la
   page : un nom, un numéro ou un matricule fiscal n'ont rien à faire dans
   l'historique du navigateur ni dans les journaux du serveur (alpha, Mourad
   N074). Un cookie que le script de la page ne lit pas, pour cette page
   seulement, deux minutes.
   ========================================================================== */

const COOKIE = "saisie-gardee";
const DUREE = 120;

/** À l'envoi, sur un refus : ce qui était tapé, pour la page qui va se rouvrir. */
export async function gardeSaisie(req: Request, page: string, valeurs: Record<string, string>): Promise<void> {
  (await cookies()).set(COOKIE, encodeURIComponent(JSON.stringify(valeurs)), {
    httpOnly: true, sameSite: "strict", secure: new URL(req.url).protocol === "https:", path: page, maxAge: DUREE,
  });
}

/** À la page, seulement quand elle revient avec une erreur. */
export async function saisieGardee(): Promise<Record<string, string>> {
  const brut = (await cookies()).get(COOKIE)?.value;
  if (!brut) return {};
  try {
    const v = JSON.parse(decodeURIComponent(brut)) as unknown;
    return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter((x): x is [string, string] => typeof x[1] === "string")) : {};
  } catch {
    return {};
  }
}
