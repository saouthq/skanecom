import { headers } from "next/headers";
import { clientSession } from "@/lib/console/session";
import { adresseVitrine } from "@/lib/console/libelles";
import { parRequete } from "@/lib/par-requete";

/** L'adresse de la vitrine de chaque boutique du membre connecté (son domaine principal), par
 *  identifiant de boutique : « Voir la vitrine » sur le choix des boutiques et dans le bandeau
 *  d'une démonstration. Illisible : aucune (les liens ne paraissent pas). */
export const mesVitrines = parRequete("gestion.vitrines", async (): Promise<Map<string, string>> => {
  const sb = await clientSession();
  const [{ data, error }, hoteRequete] = await Promise.all([
    sb.rpc("mes_vitrines"),
    headers().then((h) => h.get("host")),
  ]);
  if (error || !data) return new Map();
  return new Map((data as { boutique_id: string; hote: string }[]).map((v) => [v.boutique_id, adresseVitrine(v.hote, hoteRequete)]));
});
