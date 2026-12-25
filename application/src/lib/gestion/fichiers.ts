import { LARGEUR_MIN_DOUBLEE, cheminDemi, nomsDePhoto, urlFichier } from "@/lib/photos";

/* ============================================================================
   LE DÉPÔT DES FICHIERS — photos des produits, côté serveur.

   Production : le bucket R2 lié au Worker (liaison FICHIERS,
   cloudflare.config.ts), servi au public par son domaine
   (NEXT_PUBLIC_FICHIERS_URL).
   Local : le relais (outils/relais-rest.mjs) tient lieu de R2 — PUT et DELETE
   sur la même adresse publique, avec la clé de service comme clé de dépôt.
   On le reconnaît comme next.config.ts : l'adresse des fichiers est locale.

   La base a le dernier mot sur le chemin (dossier de la boutique,
   private.valide_chemin) ; ici, on vérifie ce que contient le fichier.
   ========================================================================== */

type R2 = {
  put(cle: string, corps: ArrayBuffer, options: { httpMetadata: { contentType: string; cacheControl: string } }): Promise<unknown>;
  delete(cle: string | string[]): Promise<void>;
  get(cle: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  list(options: { prefix: string; cursor?: string; limit?: number }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
};

/** Poids maximal d'une photo reçue (le navigateur les réduit d'ordinaire bien avant). */
export const POIDS_MAX = 10 * 1024 * 1024;

/** Le type d'une image d'après ses premiers octets — jamais d'après son nom
 *  ni d'après ce que le navigateur annonce. */
export function typeImage(o: Uint8Array): { type: string; extension: string } | null {
  if (o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return { type: "image/jpeg", extension: "jpg" };
  if (o[0] === 0x89 && o[1] === 0x50 && o[2] === 0x4e && o[3] === 0x47) return { type: "image/png", extension: "png" };
  const ascii = (debut: number, fin: number) => String.fromCharCode(...o.subarray(debut, fin));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { type: "image/webp", extension: "webp" };
  return null;
}

/** Largeur et hauteur d'une image PNG, JPEG ou WebP, lues dans son en-tête
 *  (le fichier n'est pas décodé). `null` si l'en-tête est illisible. */
export function dimensionsImage(o: Uint8Array): { largeur: number; hauteur: number } | null {
  const lu = new DataView(o.buffer, o.byteOffset, o.byteLength);
  const dans = (fin: number) => fin <= o.byteLength;
  const genre = typeImage(o);
  if (!genre) return null;
  if (genre.type === "image/png") {
    // Signature (8), longueur (4), « IHDR » (4), largeur, hauteur.
    return dans(24) ? { largeur: lu.getUint32(16), hauteur: lu.getUint32(20) } : null;
  }
  if (genre.type === "image/webp") {
    if (!dans(30)) return null;
    const bloc = String.fromCharCode(...o.subarray(12, 16));
    if (bloc === "VP8 ") return { largeur: lu.getUint16(26, true) & 0x3fff, hauteur: lu.getUint16(28, true) & 0x3fff };
    if (bloc === "VP8L") {
      const b = lu.getUint32(21, true);
      return { largeur: (b & 0x3fff) + 1, hauteur: ((b >> 14) & 0x3fff) + 1 };
    }
    if (bloc === "VP8X") {
      const l = o[24] | (o[25] << 8) | (o[26] << 16);
      const h = o[27] | (o[28] << 8) | (o[29] << 16);
      return { largeur: l + 1, hauteur: h + 1 };
    }
    return null;
  }
  // JPEG : on parcourt les segments jusqu'à l'en-tête de trame (SOF0 à SOF15,
  // sauf DHT C4, JPG C8 et DAC CC) : longueur, précision, hauteur, largeur.
  // Une photo prise téléphone tourné se montre tournée (l'orientation EXIF) : ses côtés s'échangent.
  let i = 2;
  let sens = 1;
  while (dans(i + 9)) {
    if (o[i] !== 0xff) return null;
    const marqueur = o[i + 1];
    if (marqueur === 0xff) { i += 1; continue; }
    if (marqueur === 0xd8 || (marqueur >= 0xd0 && marqueur <= 0xd7) || marqueur === 0x01) { i += 2; continue; }
    if (marqueur === 0xd9 || marqueur === 0xda) return null;
    if (marqueur >= 0xc0 && marqueur <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marqueur)) {
      const [largeur, hauteur] = [lu.getUint16(i + 7), lu.getUint16(i + 5)];
      return sens >= 5 ? { largeur: hauteur, hauteur: largeur } : { largeur, hauteur };
    }
    if (marqueur === 0xe1 && sens === 1) sens = orientationExif(o.subarray(i + 4, i + 2 + lu.getUint16(i + 2)));
    i += 2 + lu.getUint16(i + 2);
  }
  return null;
}

/** La même image sans ses métadonnées (EXIF, XMP, textes) : le lieu de la
 *  prise de vue, l'appareil, la date. Sans rien réencoder — on retire les
 *  segments (JPEG) ou les blocs (PNG, WebP) qui les portent. Le navigateur
 *  les a d'ordinaire déjà ôtées en réduisant la photo ; ceci vaut pour un
 *  envoi qui ne serait pas passé par lui. Une seule chose reste, d'une photo
 *  de téléphone : son sens (l'orientation EXIF), sans quoi un portrait se
 *  couche sur la vitrine. Illisible : l'image telle quelle. */
export function sansMetadonnees(o: Uint8Array): Uint8Array {
  const genre = typeImage(o);
  const lu = new DataView(o.buffer, o.byteOffset, o.byteLength);
  const ascii = (debut: number, fin: number) => String.fromCharCode(...o.subarray(debut, fin));
  try {
    if (genre?.type === "image/jpeg") {
      const morceaux: Uint8Array[] = [o.subarray(0, 2)];
      let i = 2;
      while (i + 4 <= o.byteLength && o[i] === 0xff) {
        const marqueur = o[i + 1];
        if (marqueur === 0xda) break; // le début de l'image : tout le reste est gardé tel quel
        const longueur = lu.getUint16(i + 2);
        // APP1 (EXIF, XMP), APP13 (IPTC), COM (commentaire) : retirés.
        if (![0xe1, 0xed, 0xfe].includes(marqueur)) morceaux.push(o.subarray(i, i + 2 + longueur));
        else if (marqueur === 0xe1) {
          const sens = orientationExif(o.subarray(i + 4, i + 2 + longueur));
          if (sens > 1) morceaux.push(exifOrientation(sens));
        }
        i += 2 + longueur;
      }
      morceaux.push(o.subarray(i));
      return concatene(morceaux);
    }
    if (genre?.type === "image/png") {
      const morceaux: Uint8Array[] = [o.subarray(0, 8)];
      let i = 8;
      while (i + 12 <= o.byteLength) {
        const longueur = lu.getUint32(i);
        const bloc = ascii(i + 4, i + 8);
        if (!["eXIf", "tEXt", "iTXt", "zTXt", "tIME"].includes(bloc)) morceaux.push(o.subarray(i, i + 12 + longueur));
        i += 12 + longueur;
      }
      return concatene(morceaux);
    }
    if (genre?.type === "image/webp") {
      const morceaux: Uint8Array[] = [];
      let i = 12;
      while (i + 8 <= o.byteLength) {
        const bloc = ascii(i, i + 4);
        const longueur = lu.getUint32(i + 4, true);
        const fin = Math.min(o.byteLength, i + 8 + longueur + (longueur & 1));
        if (bloc === "VP8X") {
          const copie = o.slice(i, fin);
          copie[8] &= ~(0x08 | 0x04); // les drapeaux EXIF et XMP
          morceaux.push(copie);
        } else if (bloc !== "EXIF" && bloc !== "XMP ") {
          morceaux.push(o.subarray(i, fin));
        }
        i = fin;
      }
      const corps = concatene(morceaux);
      const tete = new Uint8Array(12);
      tete.set(o.subarray(0, 12));
      new DataView(tete.buffer).setUint32(4, corps.byteLength + 4, true);
      return concatene([tete, corps]);
    }
  } catch {
    return o;
  }
  return o;
}

/** Le sens d'une photo (1 droite, 3 à l'envers, 6 et 8 couchée…) dans un bloc EXIF ; 1 s'il n'en dit rien. */
function orientationExif(bloc: Uint8Array): number {
  if (bloc.byteLength < 14 || String.fromCharCode(...bloc.subarray(0, 4)) !== "Exif") return 1;
  const v = new DataView(bloc.buffer, bloc.byteOffset + 6, bloc.byteLength - 6);
  const petit = v.getUint16(0) === 0x4949; // « II » : octets de poids faible d'abord
  const debut = v.getUint32(4, petit);
  if (debut + 2 > v.byteLength) return 1;
  for (let k = 0, n = v.getUint16(debut, petit); k < n && debut + 14 + k * 12 <= v.byteLength; k++) {
    const e = debut + 2 + k * 12;
    if (v.getUint16(e, petit) === 0x0112) {
      const sens = v.getUint16(e + 8, petit);
      return sens >= 1 && sens <= 8 ? sens : 1;
    }
  }
  return 1;
}

/** Un bloc EXIF qui ne dit que le sens de la photo. */
function exifOrientation(sens: number): Uint8Array {
  return Uint8Array.from([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8,
    0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, sens, 0, 0, 0, 0, 0, 0]);
}

function concatene(morceaux: Uint8Array[]): Uint8Array {
  const tout = new Uint8Array(morceaux.reduce((n, m) => n + m.byteLength, 0));
  let i = 0;
  for (const m of morceaux) { tout.set(m, i); i += m.byteLength; }
  return tout;
}

function depotLocal(): string | null {
  const base = process.env.NEXT_PUBLIC_FICHIERS_URL;
  if (!base) return null;
  // Une adresse illisible n'est pas celle du relais local (et ne fait pas
  // tomber l'état technique, qui vient justement la diagnostiquer).
  let hote: string;
  try { hote = new URL(base).hostname; } catch { return null; }
  return ["127.0.0.1", "localhost"].includes(hote) ? base : null;
}

/** Où partent les fichiers : le relais local, le bucket R2 lié au Worker, ou
 *  nulle part (la liaison manque) — pour l'état technique de la console. */
export async function modeFichiers(): Promise<"local" | "r2" | "manque"> {
  if (depotLocal()) return "local";
  try {
    const { env } = await import("cloudflare:workers");
    return env.FICHIERS ? "r2" : "manque";
  } catch {
    return "manque";
  }
}

async function bucket(): Promise<R2> {
  const { env } = await import("cloudflare:workers");
  const r2 = env.FICHIERS as R2 | undefined;
  if (!r2) throw new Error("Dépôt de fichiers : la liaison R2 FICHIERS manque au Worker (cloudflare.config.ts)");
  return r2;
}

function cleLocale(): string {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cle) throw new Error("Dépôt local : SUPABASE_SERVICE_ROLE_KEY manque (application/.dev.vars)");
  return cle;
}

/** Dépose un fichier. Ses noms sont uniques : il ne change jamais, on le
 *  garde un an en cache. */
export async function deposerFichier(chemin: string, corps: ArrayBuffer, type: string): Promise<void> {
  if (depotLocal()) {
    const r = await fetch(urlFichier(chemin), {
      method: "PUT",
      headers: { "content-type": type, "x-depot-cle": cleLocale() },
      body: corps,
    });
    if (!r.ok) throw new Error(`Dépôt local refusé (${r.status})`);
    return;
  }
  await (await bucket()).put(chemin, corps, {
    httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" },
  });
}

/** Retire un fichier ; sans erreur s'il n'y est déjà plus. */
export async function retirerFichier(chemin: string): Promise<void> {
  if (depotLocal()) {
    const r = await fetch(urlFichier(chemin), { method: "DELETE", headers: { "x-depot-cle": cleLocale() } });
    if (!r.ok && r.status !== 404) throw new Error(`Retrait local refusé (${r.status})`);
    return;
  }
  await (await bucket()).delete(chemin);
}

/** Lit un fichier entier (l'export des photos) ; `null` s'il n'est plus là. */
export async function lireFichier(chemin: string): Promise<Uint8Array | null> {
  if (depotLocal()) {
    const r = await fetch(urlFichier(chemin), { cache: "no-store" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Lecture locale refusée (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  }
  const o = await (await bucket()).get(chemin);
  return o ? new Uint8Array(await o.arrayBuffer()) : null;
}

/** Une image du dépôt, rendue par l'application elle-même : l'éditeur lit ainsi les pixels du logo posé (un navigateur
 *  ne laisse pas lire ceux d'une image servie par une autre adresse). */
export async function reponseImage(chemin: string | null | undefined): Promise<Response> {
  const octets = chemin ? await lireFichier(chemin) : null;
  const genre = octets ? typeImage(octets) : null;
  if (!octets || !genre) return new Response("Image introuvable", { status: 404 });
  return new Response(octets as unknown as BodyInit, { headers: { "content-type": genre.type, "x-content-type-options": "nosniff", "cache-control": "no-store" } });
}

/** Les fichiers d'une boutique, mille à la fois. Son dossier finit toujours par « / » :
 *  celui de « maymar » n'est pas celui de « maymar-2 ». */
export async function listerFichiers(slug: string, suite: string | null = null): Promise<{ chemins: string[]; suite: string | null }> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`Dossier de fichiers inattendu : « ${slug} »`);
  const prefixe = `${slug}/`;
  const local = depotLocal();
  if (local) {
    const r = await fetch(`${new URL(local).origin}/fichiers-liste?${new URLSearchParams({ prefixe, ...(suite ? { suite } : {}) })}`,
      { headers: { "x-depot-cle": cleLocale() }, cache: "no-store" });
    if (!r.ok) throw new Error(`Liste locale refusée (${r.status})`);
    return (await r.json()) as { chemins: string[]; suite: string | null };
  }
  const l = await (await bucket()).list({ prefix: prefixe, limit: 1000, ...(suite ? { cursor: suite } : {}) });
  return { chemins: l.objects.map((o) => o.key), suite: l.truncated ? l.cursor ?? null : null };
}

/** Retire plusieurs fichiers d'un coup (mille au plus, la limite de R2). */
export async function retirerFichiers(chemins: string[]): Promise<void> {
  if (chemins.length === 0) return;
  if (depotLocal()) {
    for (const c of chemins) await retirerFichier(c);
    return;
  }
  await (await bucket()).delete(chemins);
}

/* Une photo de produit et sa sœur à mi-largeur. Le navigateur envoie les deux
   (lib/reduire-photo.ts) ; on vérifie la sœur dans son en-tête — même type,
   la moitié de la largeur à un pixel près — avant de nommer la photo par sa
   largeur (lib/photos.ts) : la vitrine sert alors la petite aux téléphones.
   Sans sœur valable (navigateur sans JavaScript, vieille page), la photo
   garde un nom sans largeur, comme avant, et rien ne casse. */

/** Le nom au hasard d'un fichier : 12 caractères hexadécimaux, sans tiret. */
export function nomAuHasard(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

/** Le nom d'une photo que la page peut renvoyer : tiré du jeton qu'elle lui a donné, le même à chaque essai, il la range
 *  toujours au même endroit. Sans jeton (ou illisible), un nom au hasard. */
export function nomDuJeton(jeton: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(jeton) ? jeton.replace(/-/g, "").slice(0, 12) : nomAuHasard();
}

/** Dépose une photo (sans ses métadonnées) et sa sœur si elle tient ; rend le chemin à inscrire. */
export async function deposerPhoto(dossier: string, corps: ArrayBuffer, demi: File | null, nom = nomAuHasard()): Promise<string> {
  const octets = sansMetadonnees(new Uint8Array(corps));
  const genre = typeImage(octets);
  if (!genre) throw new Error("deposerPhoto : ce n'est pas une image");
  const base = `${dossier}/${nom}`;
  let soeur: { chemin: string; octets: Uint8Array } | null = null;
  const dims = dimensionsImage(octets);
  if (demi && demi.size > 0 && demi.size <= POIDS_MAX && dims && dims.largeur >= LARGEUR_MIN_DOUBLEE && dims.largeur <= 9999) {
    const petits = sansMetadonnees(new Uint8Array(await demi.arrayBuffer()));
    const sienne = dimensionsImage(petits);
    const noms = nomsDePhoto(base, dims.largeur, genre.extension);
    if (typeImage(petits)?.extension === genre.extension && sienne && Math.abs(sienne.largeur - Math.floor(dims.largeur / 2)) <= 1) {
      soeur = { chemin: noms.demi, octets: petits };
    }
  }
  const chemin = soeur && dims ? nomsDePhoto(base, dims.largeur, genre.extension).photo : `${base}.${genre.extension}`;
  const tampon = (o: Uint8Array) => o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength) as ArrayBuffer;
  if (soeur) await deposerFichier(soeur.chemin, tampon(soeur.octets), genre.type);
  try {
    await deposerFichier(chemin, tampon(octets), genre.type);
  } catch (e) {
    if (soeur) await retirerFichier(soeur.chemin).catch(() => {});
    throw e;
  }
  return chemin;
}

/** Retire une photo et sa sœur à mi-largeur s'il y en a une. */
export async function retirerPhoto(chemin: string): Promise<void> {
  const demi = cheminDemi(chemin);
  await Promise.all([retirerFichier(chemin), demi ? retirerFichier(demi) : Promise.resolve()]);
}
