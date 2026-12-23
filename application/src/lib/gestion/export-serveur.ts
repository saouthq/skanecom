import { lireFichier } from "./fichiers";
import { PHOTOS_PAR_PARTIE, archive, photosExporter, partiesDePhotos, toutExporter } from "./export-complet";
import { urlFichier } from "@/lib/photos";

/* La réponse de l'export entier, la même au backoffice (le commerçant) et dans
   la console (SkanEcom, par un accès support) : toujours avec les droits de la
   personne connectée, jamais avec la clé de service. */

type Rpc = Parameters<typeof toutExporter>[1]["rpc"];
type Boutique = { id: string; slug: string; nom: string };
const LE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Tunis" });
const JOUR = new Intl.DateTimeFormat("fr-CA", { timeZone: "Africa/Tunis" });

/** L'archive ZIP, ou la raison d'un refus (lue avant d'envoyer le premier octet). `apres` : quoi qu'il arrive, à la fin. */
export async function reponseExport(rpc: Rpc, b: Boutique, quoi: "tout" | "photos", partie: number, req: Request, apres: () => PromiseLike<unknown> = async () => {}): Promise<Response | { erreur: string }> {
  const { data, error } = await rpc("gestion_export_photos", { p_boutique_id: b.id, p_partie: partie, p_par_partie: quoi === "photos" ? PHOTOS_PAR_PARTIE : 0 });
  if (error) {
    await apres();
    return { erreur: error.hint === "role" ? "Seuls le propriétaire et l'administrateur exportent les données." : error.message };
  }
  const { total, photos } = data as { total: number; photos: { chemin: string; nom: string }[] };
  const parties = partiesDePhotos(total);
  // La dernière partie seulement : avant elle, toutes les photos ne sont pas rendues.
  const fini = () => rpc("gestion_export_fini", { p_boutique_id: b.id, p_quoi: quoi });
  const le = new Date();
  const corps = archive(async function* (ajoute) {
    try {
      if (quoi === "tout") {
        yield* toutExporter(ajoute, { rpc, boutiqueId: b.id, nom: b.nom, le: LE.format(le), adressePhoto: (c) => new URL(urlFichier(c), req.url).href, fini });
      } else {
        yield* photosExporter(ajoute, { photos, lire: lireFichier, fini: partie >= parties ? fini : undefined });
      }
    } finally {
      await apres();
    }
  });
  const nom = quoi === "tout" ? `${b.slug}-donnees-${JOUR.format(le)}.zip` : `${b.slug}-photos${parties > 1 ? `-${partie}-sur-${parties}` : ""}.zip`;
  return new Response(corps, {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${nom}"`, "cache-control": "private, no-store" },
  });
}
