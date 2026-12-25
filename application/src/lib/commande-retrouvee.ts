import { envoiSansReponse, gardeCode, noteCommandePassee, oublieCleDeCommande } from "./commande";
import { videPanier } from "./panier";

/** La commande est passée (la réponse l'a dit, ou on l'a retrouvée au retour) : tout se range d'un bloc, sans
 *  attendre la page de fin. Fermée juste après « Confirmer », elle ne s'ouvrait jamais, le panier restait plein, et
 *  on commandait deux fois (alpha, clients N058). `aPart` : un achat express ou un devis n'avaient pas pris le
 *  panier, il ne bouge pas. */
export function rangeCommandePassee(boutique: string, numero: string, aPart: boolean): void {
  // Notée avant que le panier se vide : la page de commande, relue à cet instant, dit « déjà passée » et non « panier vide ».
  noteCommandePassee(boutique, numero, { aPart });
  if (!aPart) videPanier();
  gardeCode(boutique, null);
  oublieCleDeCommande(boutique);
}

/** La commande d'un envoi dont la réponse s'est perdue (/commande/retrouver) : son numéro, rangée comme si elle
 *  était arrivée, et la page de fin ouverte à ce navigateur. « rien » : aucune commande passée avec cette clé.
 *  « injoignable » : on ne sait pas encore. */
export async function retrouveCommande(boutique: string): Promise<{ numero: string } | "rien" | "injoignable"> {
  const envoi = envoiSansReponse(boutique);
  if (!envoi) return "rien";
  let r: { ok: boolean; numero?: string };
  try {
    const rep = await fetch("/commande/retrouver", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cle: envoi.cle, express: envoi.express }),
    });
    if (rep.status >= 500) return "injoignable";
    r = (await rep.json()) as typeof r;
  } catch {
    return "injoignable";
  }
  if (!r.ok || !r.numero) return "rien";
  rangeCommandePassee(boutique, r.numero, envoi.express);
  return { numero: r.numero };
}
