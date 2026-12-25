import { accesEquipe, clientSession, versConnexion } from "./session";
import { clientService } from "./service";
import { memeOrigine, messageBase, vers, versAvecErreur } from "./http";
import { POIDS_MAX, deposerPhoto, nomDuJeton, retirerPhoto, typeImage } from "@/lib/gestion/fichiers";
import { AXES_SANS_ALLURE } from "@/lib/photos";

/* ============================================================================
   LES PHOTOS EN LOT, CÔTÉ SERVEUR — un seul moteur, deux portes, comme
   l'import du catalogue (import-serveur.ts) : la console (console_…,
   service_role, l'acteur tracé) et, depuis le constat N104, le commerçant
   (gestion_…, sa session, propriétaire et administrateur).

   Une photo par envoi, déjà réduite par le navigateur. Le serveur revérifie
   le poids et le type d'après les premiers octets ; il dépose le fichier sous
   `<slug>/produits/<produit>/`, puis la base l'inscrit dans son lot (elle
   revérifie le produit, la version, le dossier et les douze photos au plus).
   Si elle refuse, le fichier est retiré.

   La page nomme chaque photo une fois pour toutes (`jeton`) : arrivée, mais
   sa réponse perdue, la photo que « Reprendre » renvoie revient sous le même
   chemin, et la base rend celle qui est déjà rangée (20260929135883).
   ========================================================================== */

type Erreur = { code?: string; message?: string; hint?: string };
type Reponse = PromiseLike<{ data: unknown; error: Erreur | null }>;

export type PortePhotos = {
  slug: string;
  /** La page des photos en lot. */
  base: string;
  /** Les caractéristiques d'une version (« Pointure » : « 38 »). */
  options: (varianteId: string) => Reponse;
  ajouter: (p: { p_lot: string; p_produit_id: string; p_variante_id: string | null; p_chemin: string; p_alt: string }) => Reponse;
  retirer: (lot: string) => Reponse;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const MESSAGES: Record<string, string> = {
  photos: "cet article a déjà douze photos",
  variante: "la version n'est pas celle de l'article",
  chemin: "dossier refusé",
  lot: "l'envoi est clos : rechargez la page",
  produit: "l'article n'existe plus",
  role: "seuls le propriétaire et l'administrateur déposent des photos",
};

const dit = (corps: { ok: boolean; message?: string }, status = 200) => Response.json(corps, { status, headers: { "cache-control": "no-store" } });

export function photosParLaConsole(slug: string, acteur: string, boutiqueId: string, ip: string | null): PortePhotos {
  const sb = clientService(ip);
  const p = { p_acteur: acteur, p_boutique_id: boutiqueId };
  return {
    slug, base: `/boutiques/${slug}/import/photos`,
    options: (id) => sb.from("variantes").select("options").eq("boutique_id", boutiqueId).eq("id", id).maybeSingle(),
    ajouter: (x) => sb.rpc("console_ajouter_photo", { ...p, ...x }),
    retirer: (p_lot) => sb.rpc("console_retirer_lot_photos", { ...p, p_lot }),
  };
}

/** Le backoffice : même origine, équipe de la boutique, double authentification ; la base revérifie le rôle.
 *  `refus` : la réponse à qui n'entre pas (une phrase en JSON pour l'envoi, une page pour le reste). */
export async function photosParLaBoutique(
  req: Request, slug: string, geste: (porte: PortePhotos) => Promise<Response>,
  refus?: (message: string, status: number) => Response,
): Promise<Response> {
  if (!memeOrigine(req)) return refus?.("origine refusée", 403) ?? new Response("Origine refusée", { status: 403 });
  const a = await accesEquipe();
  if (a.etat !== "ok") {
    if (refus) return refus("session à rouvrir", 401);
    return a.etat === "anonyme" ? vers(await versConnexion()) : vers(a.etat === "aal1" ? "/double-authentification" : "/refuse");
  }
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return refus?.("boutique introuvable", 404) ?? new Response("Boutique introuvable", { status: 404 });
  const sb = await clientSession();
  const p = { p_boutique_id: boutique.boutique_id };
  return geste({
    slug, base: `/gestion/${slug}/produits/importer/photos`,
    options: (id) => sb.from("variantes").select("options").eq("boutique_id", boutique.boutique_id).eq("id", id).maybeSingle(),
    ajouter: (x) => sb.rpc("gestion_ajouter_photo_du_lot", { ...p, ...x }),
    retirer: (p_lot) => sb.rpc("gestion_retirer_lot_photos", { ...p, p_lot }),
  });
}

/** Le refus d'un envoi, tel que la page le lit. */
export const refusEnvoi = (message: string, status = 200) => dit({ ok: false, message }, status);

/** Une photo de l'envoi. Réponse en JSON : { ok } ou { ok: false, message }. */
export async function recevoirPhoto(req: Request, porte: PortePhotos): Promise<Response> {
  if (Number(req.headers.get("content-length") ?? 0) > POIDS_MAX * 1.5 + 64 * 1024) return refusEnvoi("plus de 10 Mo", 413);
  let f: FormData;
  try {
    f = await req.formData();
  } catch {
    return refusEnvoi("envoi illisible", 400);
  }
  const lot = String(f.get("lot") ?? "");
  const produit = String(f.get("produit_id") ?? "");
  const variante = String(f.get("variante_id") ?? "");
  const photo = f.get("photo");
  if (!UUID.test(lot) || !UUID.test(produit) || (variante && !UUID.test(variante))) return refusEnvoi("envoi incomplet", 400);
  if (!photo || typeof photo === "string" || photo.size === 0) return refusEnvoi("photo manquante", 400);
  if (photo.size > POIDS_MAX) return refusEnvoi("plus de 10 Mo, même réduite");
  const corps = await photo.arrayBuffer();
  if (!typeImage(new Uint8Array(corps, 0, Math.min(16, corps.byteLength)))) return refusEnvoi("ce n'est pas une photo JPEG, PNG ou WebP");

  const demi = f.get("demi");
  let chemin: string;
  try {
    chemin = await deposerPhoto(`${porte.slug}/produits/${produit}`, corps, demi instanceof File ? demi : null, nomDuJeton(String(f.get("jeton") ?? "")));
  } catch (e) {
    console.error("photos en lot : dépôt en échec", e);
    return refusEnvoi("le dépôt a échoué, réessayez", 502);
  }
  // Nommée d'après une référence qui ne change pas l'allure de la pièce (une pointure, une taille) : c'est
  // la photo de l'ARTICLE, pas celle « du 38 » — elle vaut pour toutes ses versions.
  let attitree = variante;
  if (variante) {
    const { data: v } = await porte.options(variante);
    const cles = Object.keys(((v as { options?: unknown } | null)?.options ?? {}) as Record<string, unknown>);
    if (cles.length > 0 && cles.every((k) => AXES_SANS_ALLURE.test(k))) attitree = "";
  }
  const { error } = await porte.ajouter({
    p_lot: lot, p_produit_id: produit, p_variante_id: attitree || null, p_chemin: chemin, p_alt: String(f.get("alt") ?? "").slice(0, 200),
  });
  if (error) {
    // Un vrai refus de la base : le fichier ne sert à rien. Une panne, elle, ne dit pas si la photo est rangée : le
    // retirer casserait une photo que la vitrine montre ; gardé, le prochain essai le retrouve à sa place.
    if (error.hint && error.hint !== "role" && error.hint in MESSAGES) await retirerPhoto(chemin).catch(() => {});
    return refusEnvoi(MESSAGES[error.hint ?? ""] ?? error.message ?? "refusée");
  }
  return dit({ ok: true });
}

/** Un envoi entier retiré : ses photos quittent les articles, puis les fichiers que plus rien n'emploie quittent le dépôt. */
export async function retirerEnvoi(porte: PortePhotos, formulaire: FormData): Promise<Response> {
  const { data, error } = await porte.retirer(String(formulaire.get("lot") ?? ""));
  if (error) return versAvecErreur(porte.base, error.hint === "lot" ? `${error.message ?? ""}.` : messageBase(error));
  const r = data as { retirees: number; produits: number; orphelins: string[] };
  await Promise.all(r.orphelins.map((c) => retirerPhoto(c).catch((e) => console.error(`photos en lot : ${c} reste au dépôt`, e))));
  const s = (n: number) => (n > 1 ? "s" : "");
  const ok = `${r.retirees} photo${s(r.retirees)} retirée${s(r.retirees)} de ${r.produits} article${s(r.produits)}.`;
  return vers(`${porte.base}?${new URLSearchParams({ ok })}`);
}
