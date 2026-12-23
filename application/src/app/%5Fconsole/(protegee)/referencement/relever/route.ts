import { ecriture, vers } from "@/lib/console/http";
import { releverMaintenant } from "@/lib/search-console";

/* « Relever » une boutique depuis la page Référencement : la même lecture que le tour du jour, tout de
   suite ; la base tient la garde (un quart d'heure entre deux relevés). */
export async function POST(req: Request) {
  return ecriture(req, async ({ formulaire }) => {
    const r = await releverMaintenant(String(formulaire.get("boutique_id") ?? ""));
    const nom = String(formulaire.get("nom") ?? "").slice(0, 80);
    return vers(`/referencement?${new URLSearchParams({ [r.ok ? "ok" : "erreur"]: `${nom ? `${nom} : ` : ""}${r.message}` })}`);
  });
}
