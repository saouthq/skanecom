import { unzipSync } from "fflate";
import { POIDS_MAX, deposerFichier, dimensionsImage, lireFichier, sansMetadonnees, typeImage } from "@/lib/gestion/fichiers";
import { chiffrerOctets, dechiffrerOctets } from "@/lib/gestion/chiffre";
import { clientService } from "@/lib/console/service";
import { cheminCapture, cheminDocument, contexteDocument } from "./assistance";

/* ============================================================================
   LA PIÈCE JOINTE D'UN MESSAGE DE TICKET.

   Une image (JPEG, PNG, WebP) : vérifiée d'après ses octets, ses métadonnées
   ôtées, déposée sous `<boutique>/assistance/c-<32 caractères>.<ext>`, comme
   avant. Un document (CSV, Excel, PDF ; alpha, console N008) : reconnu à ses
   octets aussi, CHIFFRÉ avant d'être déposé (un tableur porte des prix d'achat
   et des clients ; le dépôt, lui, est public pour qui aurait l'adresse), noté
   dans la base, et rendu seulement par une page qui revérifie qui demande.
   La base revérifie le chemin (private.ticket_capture). Pas de fichier : rien.
   ========================================================================== */

const IMAGES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export type TypeDocument = "csv" | "xlsx" | "pdf";
const TYPES: Record<TypeDocument, string> = {
  csv: "text/csv; charset=utf-8", pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const ascii = (o: Uint8Array, debut: number, fin: number) => String.fromCharCode(...o.subarray(debut, fin));

/** Ce qu'est vraiment un document : un PDF ou un classeur Excel à sa signature, un CSV à son texte.
 *  Un classeur à macros, une page web ou un programme renommé ne passent pas. */
export function typeDocument(o: Uint8Array, nom: string): { type: TypeDocument } | { erreur: string } {
  if (ascii(o, 0, 5) === "%PDF-") return { type: "pdf" };
  if (o[0] === 0x50 && o[1] === 0x4b) {
    const noms: string[] = [];
    // On lit la table de l'archive, sans rien décompresser.
    try { unzipSync(o, { filter: (f) => { noms.push(f.name.toLowerCase()); return false; } }); } catch { return { erreur: "Ce fichier Excel est abîmé : ouvrez-le, enregistrez-le de nouveau, puis joignez-le." }; }
    if (noms.some((n) => n.endsWith("vbaproject.bin"))) return { erreur: "Ce classeur contient des macros : enregistrez-le au format « Classeur Excel (.xlsx) », puis joignez-le." };
    return noms.includes("xl/workbook.xml") ? { type: "xlsx" } : { erreur: REFUS };
  }
  if (o[0] === 0xd0 && o[1] === 0xcf) return { erreur: "Un ancien fichier Excel (.xls) : enregistrez-le au format .xlsx, puis joignez-le." };
  if (/\.(csv|txt)$/i.test(nom)) {
    const utf16 = (o[0] === 0xff && o[1] === 0xfe) || (o[0] === 0xfe && o[1] === 0xff);
    const debut = o.subarray(0, 4096);
    const octetsDeTexte = utf16 || debut.every((x) => x >= 0x20 || x === 0x09 || x === 0x0a || x === 0x0d);
    if (octetsDeTexte && !/^[\s\uFEFF\u00ef\u00bb\u00bf]*</.test(ascii(debut, 0, 64))) return { type: "csv" };
  }
  return { erreur: REFUS };
}
const REFUS = "On joint une image (JPEG, PNG, WebP), un tableur (CSV, Excel .xlsx) ou un PDF.";

/** Le nom à garder : sans chemin, sans caractère qui casserait un en-tête, avec la bonne extension. */
export function nomDeDocument(nom: string, type: TypeDocument): string {
  const base = nom.split(/[\\/]/).pop()!.replace(/\.[^.]*$/, "").replace(/[\u0000-\u001f"<>|:*?;]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return `${base || "fichier"}.${type}`;
}

export async function deposeCapture(slug: string, fichier: FormDataEntryValue | null): Promise<{ chemin: string | null } | { erreur: string }> {
  if (!fichier || typeof fichier === "string" || fichier.size === 0) return { chemin: null };
  if (fichier.size > POIDS_MAX) return { erreur: "Ce fichier pèse plus de 10 Mo." };
  const brut = new Uint8Array(await fichier.arrayBuffer());
  const genre = typeImage(brut);
  if (!genre || !IMAGES[genre.type]) return deposeDocument(slug, brut, fichier.name);
  const octets = sansMetadonnees(brut);
  if (!dimensionsImage(octets)) return { erreur: "Cette image est illisible." };
  const chemin = cheminCapture(slug, IMAGES[genre.type]);
  try {
    await deposerFichier(chemin, octets.slice().buffer, genre.type);
  } catch (err) {
    console.error("assistance : dépôt de la capture en échec", err);
    return { erreur: "Le dépôt du fichier a échoué : recommencez dans un instant, ou envoyez le message sans lui." };
  }
  return { chemin };
}

async function deposeDocument(slug: string, octets: Uint8Array<ArrayBuffer>, nom: string): Promise<{ chemin: string } | { erreur: string }> {
  const vu = typeDocument(octets, nom);
  if ("erreur" in vu) return vu;
  const chemin = cheminDocument(slug, vu.type);
  const chiffre = await chiffrerOctets(octets, contexteDocument(chemin));
  if (!chiffre) return { erreur: "Les documents ne sont pas encore protégés sur ce serveur : joignez une image, ou prévenez SkanEcom." };
  try {
    // La base d'abord : un fichier sans sa ligne ne se retrouverait pas.
    const { error } = await clientService().rpc("ticket_noter_fichier", { p_slug: slug, p_chemin: chemin, p_nom: nomDeDocument(nom, vu.type), p_poids: octets.byteLength });
    if (error) throw new Error(error.message);
    await deposerFichier(chemin, chiffre.buffer, "application/octet-stream");
  } catch (err) {
    console.error("assistance : dépôt du document en échec", err);
    return { erreur: "Le dépôt du fichier a échoué : recommencez dans un instant, ou envoyez le message sans lui." };
  }
  return { chemin };
}

/** Un document rendu à qui a le droit de le prendre (la base vient de le dire) : toujours téléchargé, jamais ouvert dans la page. */
export async function rendreDocument(d: { chemin: string; nom: string } | null): Promise<Response> {
  const range = d ? await lireFichier(d.chemin) : null;
  const clair = d && range ? await dechiffrerOctets(range.slice(), contexteDocument(d.chemin)) : null;
  if (!d || !clair) return new Response("Ce fichier n'est plus là.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  const type = TYPES[d.chemin.split(".").pop() as TypeDocument];
  return new Response(clair, {
    headers: {
      "content-type": type, "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'", "cache-control": "private, no-store",
      "content-disposition": `attachment; filename="${d.nom.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "")}"; filename*=UTF-8''${encodeURIComponent(d.nom)}`,
    },
  });
}
