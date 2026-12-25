import { boutiqueNonServie } from "./boutique-non-servie";
import { COOKIE_COMMANDE } from "./commande";
import { clientService } from "./console/service";

/* ============================================================================
   LA COMMANDE D'UN ENVOI DONT LA RÉPONSE S'EST PERDUE, côté serveur : la base
   la retrouve par sa clé (public.commande_envoyee), que la boutique vende
   encore ou non. Lue par /commande/retrouver, et par ce qui répond « elle ne
   prend plus de commandes » : la cliente qui réessaie lisait « Rien n'a été
   commandé » alors que sa commande était passée.
   ========================================================================== */

export type Envoyee = { numero: string; jeton: string };

/** Les clés que la base accepte (passer_commande) : celle du tunnel, celle d'un devis accepté par son lien. */
const CLE = /^[A-Za-z0-9-]{16,100}$/;

/** `null` : aucune commande avec cette clé, depuis un jour. « panne » : on ne sait pas, il ne faut rien affirmer. */
export async function commandeEnvoyee(boutiqueId: string, cle: unknown): Promise<Envoyee | null | "panne"> {
  if (typeof cle !== "string" || !CLE.test(cle)) return null;
  const { data, error } = await clientService().rpc("commande_envoyee", { p_boutique_id: boutiqueId, p_cle: cle });
  if (error) {
    console.error(`retrouver une commande envoyée (${boutiqueId}) : ${error.code} ${error.message}`);
    return "panne";
  }
  return (data as Envoyee | null) ?? null;
}

/** Un geste envoyé à une boutique qui ne prend plus de commandes est peut-être le renvoi d'une commande déjà passée : le corps
 *  porte la même clé. */
export async function renvoiFerme(slug: string, corps: unknown): Promise<Envoyee | null | "panne"> {
  const cle = (corps as { cle?: unknown } | null)?.cle;
  if (typeof cle !== "string" || !CLE.test(cle)) return null;
  const b = await boutiqueNonServie(slug);
  return b ? commandeEnvoyee(b.id, cle) : "panne";
}

/** D'où venait l'envoi : le tunnel (`commande`) le dit dans son corps ; sinon, c'est le lien d'un devis qu'on accepte. */
export function origineDeLEnvoi(corps: unknown, commande: boolean): "" | "express" | "devis" {
  const c = corps as { devis?: unknown; origine?: unknown } | null;
  return !commande || typeof c?.devis === "string" ? "devis" : c?.origine === "express" ? "express" : "";
}

/** Le cookie qui ouvre la page de fin à ce navigateur : « numéro.jeton », et « express » ou « devis » quand la commande n'avait pas pris le panier. */
export function cookieDeCommande(req: Request, c: Envoyee, origine: "" | "express" | "devis") {
  return {
    name: COOKIE_COMMANDE, value: [c.numero, c.jeton, origine].filter(Boolean).join("."),
    httpOnly: true, sameSite: "lax" as const, secure: (req.headers.get("origin") ?? "").startsWith("https:"), path: "/commande", maxAge: 60 * 60 * 24 * 30,
  };
}
