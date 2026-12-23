import { envoiSansReponse, gardeCode, noteCommandePassee, oublieCleDeCommande } from "./commande";
import { videPanier } from "./panier";

/** La commande d'un envoi dont la réponse s'est perdue (/commande/retrouver) : son numéro, le panier vidé et la
 *  page de fin ouverte à ce navigateur. « rien » : aucune commande passée avec cette clé. « injoignable » : on ne
 *  sait pas encore. Un achat express n'avait pas pris le panier : il n'y touche pas. */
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
  gardeCode(boutique, null);
  oublieCleDeCommande(boutique);
  // Notée avant que le panier se vide : la page de commande, relue à cet instant, dit « déjà passée » et non « panier vide ».
  if (!envoi.express) {
    noteCommandePassee(boutique, r.numero);
    videPanier();
  }
  return { numero: r.numero };
}
