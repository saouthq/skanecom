import { POIDS_MAX, deposerFichier, dimensionsImage, sansMetadonnees, typeImage } from "@/lib/gestion/fichiers";
import { cheminCapture } from "./assistance";

/* ============================================================================
   LA CAPTURE D'ÉCRAN D'UN MESSAGE DE TICKET — une image (JPEG, PNG, WebP)
   jointe au formulaire, vérifiée d'après ses octets, ses métadonnées ôtées,
   déposée sous `<boutique>/assistance/c-<32 caractères>.<ext>`. La base
   revérifie le chemin (private.ticket_capture). Pas de fichier : rien.
   ========================================================================== */

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function deposeCapture(slug: string, fichier: FormDataEntryValue | null): Promise<{ chemin: string | null } | { erreur: string }> {
  if (!fichier || typeof fichier === "string" || fichier.size === 0) return { chemin: null };
  if (fichier.size > POIDS_MAX) return { erreur: "Cette capture pèse plus de 10 Mo." };
  const octets = sansMetadonnees(new Uint8Array(await fichier.arrayBuffer()));
  const genre = typeImage(octets);
  if (!genre || !EXTENSIONS[genre.type]) return { erreur: "La capture doit être une image JPEG, PNG ou WebP (une capture d'écran, une photo)." };
  if (!dimensionsImage(octets)) return { erreur: "Cette image est illisible." };
  const chemin = cheminCapture(slug, EXTENSIONS[genre.type]);
  try {
    await deposerFichier(chemin, octets.slice().buffer, genre.type);
  } catch (err) {
    console.error("assistance : dépôt de la capture en échec", err);
    return { erreur: "Le dépôt de la capture a échoué : recommencez dans un instant, ou envoyez le message sans elle." };
  }
  return { chemin };
}
