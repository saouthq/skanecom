import { chargeCadre } from "@/lib/boutique";
import { clientAcheteur } from "@/lib/supabase-acheteur";
import { memeOrigine } from "@/lib/origine";
import { POIDS_MAX, deposerFichier, retirerFichier, sansMetadonnees, typeImage } from "@/lib/gestion/fichiers";

/* Les photos d'un défaut, envoyées par « Un problème avec un article ? »
   (components/Compte.tsx) juste après la demande de service après-vente : le
   même chemin que celles d'un avis (compte/avis/photos) — lues, sans leurs
   métadonnées, déposées sous <boutique>/sav/<demande>/, puis inscrites par la
   base pour l'auteur de la demande seulement, trois au plus, dans l'heure
   (public.ajouter_photo_sav). Aucune page publique ne les montre : leur
   adresse ne se devine pas, l'équipe seule la lit. */

export const dynamic = "force-dynamic";

const ENVOI_MAX = 32 * 1024 * 1024;

const MESSAGES: Record<string, string> = {
  compte: "Reconnectez-vous pour joindre vos photos.",
  sav: "Demande introuvable.",
  delai: "Les photos se joignent au moment de la demande.",
  nombre: "Trois photos au plus par demande.",
  chemin: "Photo refusée.",
};

function reponse(passees: number, erreur: string | null, statut = 200): Response {
  return Response.json({ passees, erreur }, { status: statut, headers: { "cache-control": "private, no-store" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse(0, "Origine refusée.", 403);
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre) return reponse(0, MESSAGES.sav, 404);
  if (Number(req.headers.get("content-length") ?? 0) > ENVOI_MAX) return reponse(0, "Envoi trop lourd.", 413);

  const sb = await clientAcheteur();
  if (!(await sb.auth.getSession()).data.session) return reponse(0, MESSAGES.compte, 401);
  let f: FormData;
  try {
    f = await req.formData();
  } catch {
    return reponse(0, "Envoi illisible : recommencez.", 400);
  }
  const sav = String(f.get("sav_id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sav)) return reponse(0, MESSAGES.sav, 400);
  const fichiers = f.getAll("photos").filter((x): x is File => typeof x !== "string" && x.size > 0).slice(0, 3);

  let passees = 0;
  for (const fichier of fichiers) {
    if (fichier.size > POIDS_MAX) return reponse(passees, "Une photo pèse plus de 10 Mo.");
    // Sans ses métadonnées (le lieu de la prise de vue) : la boutique n'a pas à les lire.
    const octets = sansMetadonnees(new Uint8Array(await fichier.arrayBuffer()));
    const corps = octets.slice().buffer;
    const genre = typeImage(octets.subarray(0, 16));
    if (!genre) return reponse(passees, "Une photo n'est ni JPEG, ni PNG, ni WebP.");
    const chemin = `${cadre.boutique.slug}/sav/${sav}/${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}.${genre.extension}`;
    try {
      await deposerFichier(chemin, corps, genre.type);
    } catch (e) {
      console.error("service après-vente : dépôt de la photo en échec", e);
      return reponse(passees, "Le dépôt de la photo a échoué : votre demande est bien partie.");
    }
    const { error } = await sb.rpc("ajouter_photo_sav", { p_boutique_id: cadre.boutique.id, p_sav_id: sav, p_chemin: chemin });
    if (error) {
      await retirerFichier(chemin).catch(() => {});
      return reponse(passees, MESSAGES[error.hint ?? ""] ?? "Photo refusée.");
    }
    passees += 1;
  }
  return reponse(passees, null);
}
