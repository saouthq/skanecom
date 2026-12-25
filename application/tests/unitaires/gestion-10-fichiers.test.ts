import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

/* Le dépôt des fichiers (photos des produits) : ce que contient un fichier
   (type par les premiers octets, dimensions par l'en-tête, métadonnées
   retirées), puis où il part — le relais local (fetch PUT/DELETE) ou le
   bucket R2 lié au Worker. Le module « cloudflare:workers » n'existe que
   dans un Worker : il est remplacé ici par un double dont `env` est un objet
   que chaque test garnit (FICHIERS : un faux bucket qui note ses appels). */

const ENV = ["NEXT_PUBLIC_FICHIERS_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));

const envCf: Record<string, unknown> = {};
let runtimeIllisible = false;
mock.module("cloudflare:workers", () => ({
  env: new Proxy(envCf, {
    get(cible, cle) {
      if (runtimeIllisible) throw new Error("runtime illisible");
      return cible[cle as string];
    },
  }),
}));

const {
  POIDS_MAX, deposerFichier, deposerPhoto, dimensionsImage, lireFichier, listerFichiers, modeFichiers, nomAuHasard, nomDuJeton, reponseImage, retirerFichier, retirerFichiers, retirerPhoto, sansMetadonnees, typeImage,
} = await import("@/lib/gestion/fichiers");

const fetchAvant = globalThis.fetch;
type AppelFetch = { url: string; init: RequestInit };
let appelsFetch: AppelFetch[] = [];
let reponseFetch: (a: AppelFetch) => Response = () => new Response(null, { status: 200 });

type Put = { cle: string; corps: ArrayBuffer; options: { httpMetadata: { contentType: string; cacheControl: string } } };
let puts: Put[] = [];
let deletes: string[] = [];
let putEchoue: (cle: string) => boolean = () => false;
let deleteEchoue = false;
const bucket = {
  put: async (cle: string, corps: ArrayBuffer, options: Put["options"]) => {
    if (putEchoue(cle)) throw new Error(`R2 indisponible pour ${cle}`);
    puts.push({ cle, corps, options });
    return {};
  },
  delete: async (cle: string | string[]) => {
    if (deleteEchoue) throw new Error("R2 : retrait impossible");
    deletes.push(...[cle].flat());
  },
  get: async (cle: string) => (cle.endsWith("perdue.webp") ? null : { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }),
  list: async (o: { prefix: string; cursor?: string }) => {
    listes.push(o);
    return o.cursor ? { objects: [{ key: `${o.prefix}b.webp` }], truncated: false } : { objects: [{ key: `${o.prefix}a.webp` }], truncated: true, cursor: "suite" };
  },
};
const listes: { prefix: string; cursor?: string }[] = [];

function enProduction() {
  process.env.NEXT_PUBLIC_FICHIERS_URL = "https://fichiers.skanecom.tn";
  envCf.FICHIERS = bucket;
}
function enLocal(hote = "127.0.0.1") {
  process.env.NEXT_PUBLIC_FICHIERS_URL = `http://${hote}:54329`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-de-service-locale";
}

beforeEach(() => {
  for (const k of Object.keys(envCf)) delete envCf[k];
  runtimeIllisible = false;
  puts = [];
  deletes = [];
  putEchoue = () => false;
  deleteEchoue = false;
  appelsFetch = [];
  reponseFetch = () => new Response(null, { status: 200 });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = { url: String(url), init: init ?? {} };
    appelsFetch.push(a);
    return reponseFetch(a);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
afterAll(() => {
  for (const k of Object.keys(envCf)) delete envCf[k];
});

/* ---- Des images fabriquées octet par octet ----------------------------------- */

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function concat(morceaux: (Uint8Array | number[])[]): Uint8Array {
  const parts = morceaux.map((m) => (m instanceof Uint8Array ? m : Uint8Array.from(m)));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}
const lireAscii = (o: Uint8Array) => String.fromCharCode(...o);

/* PNG */
const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function blocPng(type: string, donnees: Uint8Array | number[] = []): Uint8Array {
  const d = donnees instanceof Uint8Array ? donnees : Uint8Array.from(donnees);
  const out = new Uint8Array(12 + d.length);
  new DataView(out.buffer).setUint32(0, d.length);
  out.set(ascii(type), 4);
  out.set(d, 8);
  return out; // CRC à zéro : jamais vérifié ici
}
function png(largeur: number, hauteur: number, extras: Uint8Array[] = []): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, largeur);
  dv.setUint32(4, hauteur);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return concat([SIGNATURE_PNG, blocPng("IHDR", ihdr), ...extras, blocPng("IDAT", [1, 2, 3, 4]), blocPng("IEND")]);
}
/** Les types des blocs d'un PNG, dans l'ordre. */
function blocsPng(o: Uint8Array): string[] {
  const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
  const types: string[] = [];
  for (let i = 8; i + 12 <= o.length; i += 12 + dv.getUint32(i)) types.push(lireAscii(o.subarray(i + 4, i + 8)));
  return types;
}

/* JPEG */
function segment(marqueur: number, donnees: number[] | Uint8Array): Uint8Array {
  const d = donnees instanceof Uint8Array ? donnees : Uint8Array.from(donnees);
  const n = d.length + 2;
  return concat([[0xff, marqueur, n >> 8, n & 0xff], d]);
}
const sof = (marqueur: number, largeur: number, hauteur: number) =>
  segment(marqueur, [8, hauteur >> 8, hauteur & 0xff, largeur >> 8, largeur & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
const APP0 = segment(0xe0, [...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const EXIF = segment(0xe1, [...ascii("Exif"), 0, 0, ...ascii("GPS 36.8065 N 10.1815 E, Samsung SM-A515F")]);
const IPTC = segment(0xed, [...ascii("Photoshop 3.0"), 0, 1, 2, 3]);
const COMMENTAIRE = segment(0xfe, ascii("Prise au souk de Sfax"));
const DQT = segment(0xdb, [0, ...new Array(64).fill(1)]);
const DHT = segment(0xc4, [0, ...new Array(16).fill(0)]);
const SOS = segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]);
const DONNEES = [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9];
function jpeg(largeur: number, hauteur: number, avant: Uint8Array[] = [APP0]): Uint8Array {
  return concat([[0xff, 0xd8], ...avant, DQT, sof(0xc0, largeur, hauteur), DHT, SOS, DONNEES]);
}

/* WebP */
function blocWebp(type: string, donnees: Uint8Array | number[]): Uint8Array {
  const d = donnees instanceof Uint8Array ? donnees : Uint8Array.from(donnees);
  const tete = new Uint8Array(8);
  tete.set(ascii(type), 0);
  new DataView(tete.buffer).setUint32(4, d.length, true);
  return concat([tete, d, d.length & 1 ? [0] : []]);
}
function riff(blocs: Uint8Array[]): Uint8Array {
  const corps = concat(blocs);
  const tete = new Uint8Array(12);
  tete.set(ascii("RIFF"), 0);
  new DataView(tete.buffer).setUint32(4, corps.length + 4, true);
  tete.set(ascii("WEBP"), 8);
  return concat([tete, corps]);
}
function vp8(largeur: number, hauteur: number): Uint8Array {
  return blocWebp("VP8 ", [0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, largeur & 0xff, (largeur >> 8) & 0x3f, hauteur & 0xff, (hauteur >> 8) & 0x3f, 0, 0]);
}
function vp8l(largeur: number, hauteur: number): Uint8Array {
  const bits = ((largeur - 1) & 0x3fff) | (((hauteur - 1) & 0x3fff) << 14);
  return blocWebp("VP8L", [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >>> 24) & 0xff, 0, 0, 0, 0, 0, 0, 0]);
}
function vp8x(largeur: number, hauteur: number, drapeaux: number): Uint8Array {
  const l = largeur - 1;
  const h = hauteur - 1;
  return blocWebp("VP8X", [drapeaux, 0, 0, 0, l & 0xff, (l >> 8) & 0xff, (l >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff]);
}
/** Les blocs d'un WebP : [type, taille annoncée]. */
function blocsWebp(o: Uint8Array): [string, number][] {
  const dv = new DataView(o.buffer, o.byteOffset, o.byteLength);
  const out: [string, number][] = [];
  for (let i = 12; i + 8 <= o.length;) {
    const n = dv.getUint32(i + 4, true);
    out.push([lireAscii(o.subarray(i, i + 4)), n]);
    i += 8 + n + (n & 1);
  }
  return out;
}

const tampon = (o: Uint8Array) => o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength) as ArrayBuffer;
const fichier = (o: Uint8Array, nom = "demi.bin") => new File([tampon(o)], nom);

/* ---- typeImage ------------------------------------------------------------------ */

describe("typeImage — le type d'une image d'après ses premiers octets", () => {
  test("FF D8 FF : un JPEG", () => {
    expect(typeImage(jpeg(800, 600))).toEqual({ type: "image/jpeg", extension: "jpg" });
  });

  test("la signature PNG : un PNG", () => {
    expect(typeImage(png(10, 10))).toEqual({ type: "image/png", extension: "png" });
  });

  test("RIFF…WEBP : un WebP", () => {
    expect(typeImage(riff([vp8(10, 10)]))).toEqual({ type: "image/webp", extension: "webp" });
  });

  test("un GIF, un PDF ou un RIFF qui n'est pas du WebP (WAV) ne sont pas acceptés", () => {
    expect(typeImage(ascii("GIF89a\x01\x00\x01\x00"))).toBeNull();
    expect(typeImage(ascii("%PDF-1.7\n"))).toBeNull();
    expect(typeImage(concat([ascii("RIFF"), [0, 0, 0, 0], ascii("WAVEfmt ")]))).toBeNull();
  });

  test("le nom ne compte pas : un texte nommé « photo.jpg » n'est pas une image", () => {
    expect(typeImage(ascii("<?php echo 'photo.jpg'; ?>"))).toBeNull();
  });

  test("un fichier vide ou trop court n'est pas une image", () => {
    expect(typeImage(new Uint8Array())).toBeNull();
    expect(typeImage(Uint8Array.from([0xff, 0xd8]))).toBeNull();
    expect(typeImage(Uint8Array.from([0x89, 0x50, 0x4e]))).toBeNull();
  });
});

/* ---- dimensionsImage ------------------------------------------------------------- */

describe("dimensionsImage — largeur et hauteur lues dans l'en-tête", () => {
  test("un PNG de 1200 × 800", () => {
    expect(dimensionsImage(png(1200, 800))).toEqual({ largeur: 1200, hauteur: 800 });
  });

  test("un PNG tronqué avant ses dimensions est illisible", () => {
    expect(dimensionsImage(png(1200, 800).subarray(0, 23))).toBeNull();
  });

  test("un JPEG de 1600 × 1067, après APP0, EXIF et la table de quantification", () => {
    expect(dimensionsImage(jpeg(1600, 1067, [APP0, EXIF, COMMENTAIRE]))).toEqual({ largeur: 1600, hauteur: 1067 });
  });

  test("un JPEG progressif (SOF2) se lit aussi", () => {
    const o = concat([[0xff, 0xd8], APP0, sof(0xc2, 640, 480), SOS, DONNEES]);
    expect(dimensionsImage(o)).toEqual({ largeur: 640, hauteur: 480 });
  });

  test("une table de Huffman (C4) avant la trame n'est pas prise pour une trame", () => {
    const o = concat([[0xff, 0xd8], DHT, sof(0xc1, 300, 200), SOS, DONNEES]);
    expect(dimensionsImage(o)).toEqual({ largeur: 300, hauteur: 200 });
  });

  test("les octets de remplissage FF et les marqueurs sans longueur (RST, TEM) sont sautés", () => {
    const o = concat([[0xff, 0xd8], [0xff], [0xff, 0xd0], [0xff, 0x01], [0xff, 0xd8], sof(0xc0, 50, 40), DONNEES]);
    expect(dimensionsImage(o)).toEqual({ largeur: 50, hauteur: 40 });
  });

  test("un JPEG dont l'image commence (SOS) ou finit (EOI) avant toute trame est illisible", () => {
    expect(dimensionsImage(concat([[0xff, 0xd8], APP0, SOS, DONNEES, new Array(10).fill(0)]))).toBeNull();
    expect(dimensionsImage(concat([[0xff, 0xd8], [0xff, 0xd9], new Array(12).fill(0)]))).toBeNull();
  });

  test("un JPEG dont un segment ne commence pas par FF est illisible", () => {
    expect(dimensionsImage(concat([[0xff, 0xd8], [0x00, 0x00], new Array(12).fill(0)]))).toBeNull();
  });

  test("un JPEG tronqué avant sa trame est illisible", () => {
    expect(dimensionsImage(concat([[0xff, 0xd8], APP0]))).toBeNull();
  });

  test("un WebP avec perte (VP8) de 1024 × 768", () => {
    expect(dimensionsImage(riff([vp8(1024, 768)]))).toEqual({ largeur: 1024, hauteur: 768 });
  });

  test("un WebP sans perte (VP8L) de 1200 × 900", () => {
    expect(dimensionsImage(riff([vp8l(1200, 900)]))).toEqual({ largeur: 1200, hauteur: 900 });
  });

  test("un WebP étendu (VP8X) de 4000 × 3000, au-delà de 16 bits de largeur possible", () => {
    expect(dimensionsImage(riff([vp8x(4000, 3000, 0x10), vp8(4000 & 0x3fff, 3000)]))).toEqual({ largeur: 4000, hauteur: 3000 });
    expect(dimensionsImage(riff([vp8x(70000, 2, 0)]))).toEqual({ largeur: 70000, hauteur: 2 });
  });

  test("un WebP au premier bloc inconnu, ou trop court, est illisible", () => {
    expect(dimensionsImage(riff([blocWebp("ALPH", new Array(20).fill(0))]))).toBeNull();
    expect(dimensionsImage(riff([vp8(10, 10)]).subarray(0, 29))).toBeNull();
  });

  test("ce qui n'est pas une image n'a pas de dimensions", () => {
    expect(dimensionsImage(ascii("GIF89a............................"))).toBeNull();
  });

  test("lit une vue au milieu d'un tampon plus grand (byteOffset non nul)", () => {
    const grand = concat([[1, 2, 3, 4, 5], png(321, 123), [9, 9]]);
    expect(dimensionsImage(grand.subarray(5, grand.length - 2))).toEqual({ largeur: 321, hauteur: 123 });
  });
});

/* ---- sansMetadonnees --------------------------------------------------------------- */

describe("sansMetadonnees — le lieu, l'appareil et la date retirés, sans réencoder", () => {
  test("JPEG : EXIF (APP1), IPTC (APP13) et commentaire disparaissent ; le reste est gardé octet pour octet", () => {
    const avec = jpeg(800, 600, [APP0, EXIF, IPTC, COMMENTAIRE]);
    const sans = sansMetadonnees(avec);
    expect(Array.from(sans)).toEqual(Array.from(jpeg(800, 600, [APP0])));
    expect(lireAscii(sans)).not.toContain("GPS");
    expect(lireAscii(sans)).not.toContain("Sfax");
    expect(dimensionsImage(sans)).toEqual({ largeur: 800, hauteur: 600 });
  });

  test("JPEG pris téléphone tourné : seul son sens reste, et ses dimensions sont celles qu'on voit", () => {
    // Un EXIF de téléphone (« II », octets de poids faible d'abord) : la marque, puis l'orientation 6, puis le lieu.
    const tourne = (sens: number, gros = false) => segment(0xe1, [...ascii("Exif"), 0, 0, ...(gros
      ? [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 2, 0x01, 0x0f, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, sens, 0, 0]
      : [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 2, 0, 0x0f, 0x01, 2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, sens, 0, 0, 0]),
      0, 0, 0, 0, ...ascii("GPS 36.8065 N, Samsung")]);
    for (const gros of [false, true]) {
      const sans = sansMetadonnees(jpeg(800, 600, [APP0, tourne(6, gros)]));
      expect(lireAscii(sans)).not.toContain("GPS");
      expect(dimensionsImage(sans)).toEqual({ largeur: 600, hauteur: 800 });
      // Repasser dessus ne change plus rien : le sens est gardé, et rien d'autre.
      expect(Array.from(sansMetadonnees(sans))).toEqual(Array.from(sans));
    }
    // Droite, à l'envers, ou un sens qui n'existe pas.
    expect(Array.from(sansMetadonnees(jpeg(800, 600, [APP0, tourne(1)])))).toEqual(Array.from(jpeg(800, 600, [APP0])));
    expect(dimensionsImage(sansMetadonnees(jpeg(800, 600, [tourne(3)])))).toEqual({ largeur: 800, hauteur: 600 });
    expect(Array.from(sansMetadonnees(jpeg(800, 600, [tourne(9)])))).toEqual(Array.from(jpeg(800, 600, [])));
    // Un EXIF coupé, ou sans orientation : retiré, sans erreur.
    for (const court of [[...ascii("Exif"), 0, 0], [...ascii("Exif"), 0, 0, 0x49, 0x49, 0x2a, 0, 200, 0, 0, 0, 0, 0], [...ascii("Exif"), 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 0, 0, 0]]) {
      expect(Array.from(sansMetadonnees(jpeg(800, 600, [segment(0xe1, court)])))).toEqual(Array.from(jpeg(800, 600, [])));
    }
  });

  test("JPEG sans métadonnées : identique", () => {
    const o = jpeg(800, 600);
    expect(Array.from(sansMetadonnees(o))).toEqual(Array.from(o));
  });

  test("JPEG : tout ce qui suit le début de l'image (SOS) est gardé tel quel, même un FF E1 dans les données", () => {
    const o = concat([[0xff, 0xd8], APP0, sof(0xc0, 20, 10), SOS, [0xff, 0xe1, 0x00, 0x04, 0xaa, 0xbb, 0xff, 0xd9]]);
    expect(Array.from(sansMetadonnees(o))).toEqual(Array.from(o));
  });

  test("PNG : eXIf, tEXt, iTXt, zTXt et tIME disparaissent ; IHDR, IDAT et IEND restent dans l'ordre", () => {
    const avec = png(640, 480, [
      blocPng("tEXt", ascii("Author\0Amel")), blocPng("eXIf", [1, 2, 3]), blocPng("iTXt", ascii("XML:com.adobe.xmp\0")),
      blocPng("zTXt", [0, 1]), blocPng("tIME", [7, 234, 9, 15, 12, 0, 0]), blocPng("pHYs", new Array(9).fill(0)),
    ]);
    const sans = sansMetadonnees(avec);
    expect(blocsPng(sans)).toEqual(["IHDR", "pHYs", "IDAT", "IEND"]);
    expect(Array.from(sans.subarray(0, 8))).toEqual(SIGNATURE_PNG);
    expect(dimensionsImage(sans)).toEqual({ largeur: 640, hauteur: 480 });
    expect(lireAscii(sans)).not.toContain("Amel");
  });

  test("PNG : des octets traînants après le dernier bloc (moins d'un bloc) sont laissés de côté", () => {
    const o = concat([png(2, 2), [0, 0, 0]]);
    expect(blocsPng(sansMetadonnees(o))).toEqual(["IHDR", "IDAT", "IEND"]);
    expect(sansMetadonnees(o).length).toBe(png(2, 2).length);
  });

  test("WebP : les blocs EXIF et XMP disparaissent, leurs drapeaux s'éteignent, la taille RIFF est recalculée", () => {
    const avec = riff([vp8x(1200, 800, 0x10 | 0x08 | 0x04), vp8(1200, 800), blocWebp("EXIF", ascii("Exif\0\0GPS")), blocWebp("XMP ", ascii("<x:xmpmeta/>"))]);
    const sans = sansMetadonnees(avec);
    expect(blocsWebp(sans).map(([t]) => t)).toEqual(["VP8X", "VP8 "]);
    expect(sans[20]).toBe(0x10); // l'alpha reste, EXIF (0x08) et XMP (0x04) s'éteignent
    expect(new DataView(sans.buffer, sans.byteOffset).getUint32(4, true)).toBe(sans.length - 8);
    expect(lireAscii(sans.subarray(0, 4))).toBe("RIFF");
    expect(lireAscii(sans.subarray(8, 12))).toBe("WEBP");
    expect(lireAscii(sans)).not.toContain("GPS");
    expect(dimensionsImage(sans)).toEqual({ largeur: 1200, hauteur: 800 });
  });

  test("WebP : l'original n'est pas modifié (le drapeau est éteint sur une copie)", () => {
    const avec = riff([vp8x(100, 100, 0x0c), blocWebp("EXIF", [1, 2, 3])]);
    const copie = Array.from(avec);
    sansMetadonnees(avec);
    expect(Array.from(avec)).toEqual(copie);
  });

  test("WebP : un bloc de longueur impaire garde son octet de bourrage", () => {
    const o = riff([vp8l(9, 9), blocWebp("ICCP", [1, 2, 3])]);
    const sans = sansMetadonnees(o);
    expect(Array.from(sans)).toEqual(Array.from(o));
    expect(blocsWebp(sans)).toEqual([["VP8L", 12], ["ICCP", 3]]);
  });

  test("WebP : un dernier bloc qui annonce plus qu'il n'a est coupé au bout du fichier", () => {
    const tronque = riff([vp8(10, 10)]).subarray(0, 25);
    const sans = sansMetadonnees(tronque);
    expect(sans.length).toBe(25);
    expect(new DataView(sans.buffer, sans.byteOffset).getUint32(4, true)).toBe(17);
  });

  test("ce qui n'est pas une image est rendu tel quel (le même objet)", () => {
    const o = ascii("GIF89a");
    expect(sansMetadonnees(o)).toBe(o);
  });

  test("une panne au milieu (ce que l'image seule ne provoque jamais) : la photo d'origine part telle quelle, l'envoi n'est jamais bloqué", () => {
    // Ce filet n'est atteint par aucune image, même abîmée (1,3 million d'essais au hasard, 06/12) ;
    // il garantit qu'une erreur future du découpage ne refuse pas la photo d'un commerçant.
    const avec = jpeg(800, 600, [APP0, EXIF]);
    avec.subarray = () => { throw new RangeError("panne simulée"); };
    expect(sansMetadonnees(avec)).toBe(avec);
  });
});

/* ---- Où partent les fichiers ------------------------------------------------------- */

describe("modeFichiers — le relais local, le bucket R2, ou rien", () => {
  test("une adresse de fichiers en 127.0.0.1 ou localhost : le relais local", async () => {
    enLocal("127.0.0.1");
    expect(await modeFichiers()).toBe("local");
    enLocal("localhost");
    expect(await modeFichiers()).toBe("local");
  });

  test("en ligne, avec la liaison FICHIERS : le bucket R2", async () => {
    enProduction();
    expect(await modeFichiers()).toBe("r2");
  });

  test("en ligne, sans la liaison : « manque » (l'état technique de la console le signale)", async () => {
    process.env.NEXT_PUBLIC_FICHIERS_URL = "https://fichiers.skanecom.tn";
    expect(await modeFichiers()).toBe("manque");
  });

  test("sans adresse de fichiers du tout, ce n'est pas le relais local", async () => {
    delete process.env.NEXT_PUBLIC_FICHIERS_URL;
    envCf.FICHIERS = bucket;
    expect(await modeFichiers()).toBe("r2");
  });

  test("un runtime illisible compte comme une liaison qui manque", async () => {
    process.env.NEXT_PUBLIC_FICHIERS_URL = "https://fichiers.skanecom.tn";
    runtimeIllisible = true;
    expect(await modeFichiers()).toBe("manque");
  });
});

describe("deposerFichier / retirerFichier — en local, le relais", () => {
  test("un dépôt est un PUT sur l'adresse publique du fichier, avec la clé de dépôt et le type", async () => {
    enLocal();
    const corps = tampon(png(2, 2));
    await deposerFichier("maymar/abc123.png", corps, "image/png");
    expect(appelsFetch).toHaveLength(1);
    const [{ url, init }] = appelsFetch;
    expect(url.endsWith("/maymar/abc123.png")).toBe(true);
    expect(init.method).toBe("PUT");
    expect(init.headers).toEqual({ "content-type": "image/png", "x-depot-cle": "cle-de-service-locale" });
    expect(init.body).toBe(corps);
    expect(puts).toEqual([]);
  });

  test("un dépôt refusé par le relais lève une erreur qui dit son statut", async () => {
    enLocal();
    reponseFetch = () => new Response("non", { status: 403 });
    await expect(deposerFichier("maymar/x.png", new ArrayBuffer(1), "image/png")).rejects.toThrow("Dépôt local refusé (403)");
  });

  test("sans clé de service, le dépôt local échoue en le disant, sans appeler le relais", async () => {
    enLocal();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await expect(deposerFichier("maymar/x.png", new ArrayBuffer(1), "image/png")).rejects.toThrow("SUPABASE_SERVICE_ROLE_KEY manque");
    expect(appelsFetch).toEqual([]);
  });

  test("un retrait est un DELETE avec la clé de dépôt", async () => {
    enLocal();
    await retirerFichier("maymar/abc123.png");
    expect(appelsFetch).toHaveLength(1);
    expect(appelsFetch[0].url.endsWith("/maymar/abc123.png")).toBe(true);
    expect(appelsFetch[0].init.method).toBe("DELETE");
    expect(appelsFetch[0].init.headers).toEqual({ "x-depot-cle": "cle-de-service-locale" });
  });

  test("retirer un fichier qui n'y est déjà plus (404) n'est pas une erreur", async () => {
    enLocal();
    reponseFetch = () => new Response(null, { status: 404 });
    await expect(retirerFichier("maymar/parti.png")).resolves.toBeUndefined();
  });

  test("un autre refus du relais au retrait lève une erreur", async () => {
    enLocal();
    reponseFetch = () => new Response(null, { status: 500 });
    await expect(retirerFichier("maymar/x.png")).rejects.toThrow("Retrait local refusé (500)");
  });
});

describe("deposerFichier / retirerFichier — en ligne, le bucket R2", () => {
  test("un fichier déposé est gardé un an en cache (son nom ne change jamais)", async () => {
    enProduction();
    const corps = new ArrayBuffer(4);
    await deposerFichier("maymar/abc.webp", corps, "image/webp");
    expect(puts).toEqual([{ cle: "maymar/abc.webp", corps, options: { httpMetadata: { contentType: "image/webp", cacheControl: "public, max-age=31536000, immutable" } } }]);
    expect(appelsFetch).toEqual([]);
  });

  test("un retrait passe par le bucket", async () => {
    enProduction();
    await retirerFichier("maymar/abc.webp");
    expect(deletes).toEqual(["maymar/abc.webp"]);
  });

  test("sans la liaison FICHIERS, déposer et retirer échouent en nommant ce qui manque", async () => {
    process.env.NEXT_PUBLIC_FICHIERS_URL = "https://fichiers.skanecom.tn";
    await expect(deposerFichier("maymar/a.png", new ArrayBuffer(1), "image/png")).rejects.toThrow("la liaison R2 FICHIERS manque au Worker");
    await expect(retirerFichier("maymar/a.png")).rejects.toThrow("la liaison R2 FICHIERS manque au Worker");
  });
});

/* ---- Les photos de produit --------------------------------------------------------- */

describe("nomAuHasard — le nom d'un fichier", () => {
  test("douze caractères hexadécimaux, sans tiret", () => {
    for (let i = 0; i < 50; i++) expect(nomAuHasard()).toMatch(/^[0-9a-f]{12}$/);
  });

  test("deux noms tirés ne se ressemblent pas", () => {
    expect(new Set(Array.from({ length: 200 }, nomAuHasard)).size).toBe(200);
  });
});

describe("POIDS_MAX — le poids maximal d'une photo reçue", () => {
  test("dix mégaoctets", () => {
    expect(POIDS_MAX).toBe(10 * 1024 * 1024);
  });
});

describe("deposerPhoto — une photo et sa sœur à mi-largeur", () => {
  test("ce qui n'est pas une image est refusé, rien n'est déposé", async () => {
    enProduction();
    await expect(deposerPhoto("maymar", tampon(ascii("pas une image")), null)).rejects.toThrow("deposerPhoto : ce n'est pas une image");
    expect(puts).toEqual([]);
  });

  test("sans sœur, la photo garde un nom sans largeur : dossier/hasard.extension", async () => {
    enProduction();
    const chemin = await deposerPhoto("maymar", tampon(jpeg(1200, 800)), null);
    expect(chemin).toMatch(/^maymar\/[0-9a-f]{12}\.jpg$/);
    expect(puts.map((p) => p.cle)).toEqual([chemin]);
    expect(puts[0].options.httpMetadata.contentType).toBe("image/jpeg");
  });

  test("envoyée deux fois sous le même jeton (réponse perdue, puis « Reprendre ») : le même chemin", async () => {
    enProduction();
    const nom = nomDuJeton("0a1b2c3d-4e5f-4711-8899-aabbccddeeff");
    expect(nom).toBe("0a1b2c3d4e5f");
    const deposer = () => deposerPhoto("maymar/produits/p1", tampon(png(1200, 800)), fichier(png(600, 400)), nom);
    expect([await deposer(), await deposer()]).toEqual(Array(2).fill("maymar/produits/p1/0a1b2c3d4e5f-1200.png"));
    for (const faux of ["", "../../autre", "0A1B2C3D-4E5F-4711-8899-AABBCCDDEEFF"]) expect(nomDuJeton(faux)).toMatch(/^[0-9a-f]{12}$/);
  });

  test("la photo déposée a perdu ses métadonnées (EXIF : le lieu de la prise de vue)", async () => {
    enProduction();
    await deposerPhoto("maymar", tampon(jpeg(1200, 800, [APP0, EXIF])), null);
    const depose = new Uint8Array(puts[0].corps);
    expect(lireAscii(depose)).not.toContain("GPS");
    expect(Array.from(depose)).toEqual(Array.from(jpeg(1200, 800, [APP0])));
  });

  test("avec une sœur valable (même type, moitié de la largeur), la photo est nommée par sa largeur et la sœur aussi", async () => {
    enProduction();
    const chemin = await deposerPhoto("maymar", tampon(png(1200, 800)), fichier(png(600, 400, [blocPng("tEXt", ascii("Auteur\0X"))])));
    expect(chemin).toMatch(/^maymar\/[0-9a-f]{12}-1200\.png$/);
    const base = chemin.replace(/-1200\.png$/, "");
    expect(puts.map((p) => p.cle)).toEqual([`${base}-600.png`, chemin]);
    expect(blocsPng(new Uint8Array(puts[0].corps))).toEqual(["IHDR", "IDAT", "IEND"]);
  });

  test("la sœur est acceptée à un pixel près (1201 px : sœur de 600 ou 601)", async () => {
    enProduction();
    expect(await deposerPhoto("b", tampon(png(1201, 800)), fichier(png(601, 400)))).toMatch(/-1201\.png$/);
    expect(puts.map((p) => p.cle)[0]).toMatch(/-600\.png$/);
  });

  test("une sœur à deux pixels de la moitié est ignorée : nom sans largeur, un seul dépôt", async () => {
    enProduction();
    const chemin = await deposerPhoto("b", tampon(png(1200, 800)), fichier(png(598, 400)));
    expect(chemin).toMatch(/^b\/[0-9a-f]{12}\.png$/);
    expect(puts).toHaveLength(1);
  });

  test("une sœur d'un autre type (JPEG pour un PNG) est ignorée", async () => {
    enProduction();
    const chemin = await deposerPhoto("b", tampon(png(1200, 800)), fichier(jpeg(600, 400)));
    expect(chemin).toMatch(/^b\/[0-9a-f]{12}\.png$/);
    expect(puts).toHaveLength(1);
  });

  test("une sœur illisible (pas une image) est ignorée", async () => {
    enProduction();
    expect(await deposerPhoto("b", tampon(png(1200, 800)), fichier(ascii("rien")))).toMatch(/^b\/[0-9a-f]{12}\.png$/);
    expect(puts).toHaveLength(1);
  });

  test("une photo de moins de 480 px n'a pas de sœur, même envoyée", async () => {
    enProduction();
    expect(await deposerPhoto("b", tampon(png(478, 300)), fichier(png(239, 150)))).toMatch(/^b\/[0-9a-f]{12}\.png$/);
    expect(puts).toHaveLength(1);
  });

  test("à 480 px pile, la sœur de 240 px est acceptée", async () => {
    enProduction();
    expect(await deposerPhoto("b", tampon(png(480, 300)), fichier(png(240, 150)))).toMatch(/-480\.png$/);
    expect(puts).toHaveLength(2);
  });

  test("une photo de plus de 9999 px de large n'a pas de sœur (le nom ne dit que quatre chiffres)", async () => {
    enProduction();
    expect(await deposerPhoto("b", tampon(png(10000, 300)), fichier(png(5000, 150)))).toMatch(/^b\/[0-9a-f]{12}\.png$/);
    expect(puts).toHaveLength(1);
  });

  test("une sœur vide ou plus lourde que dix mégaoctets est ignorée", async () => {
    enProduction();
    expect(await deposerPhoto("b", tampon(png(1200, 800)), new File([], "vide.png"))).toMatch(/^b\/[0-9a-f]{12}\.png$/);
    const lourde = new Uint8Array(POIDS_MAX + 1);
    lourde.set(png(600, 400));
    expect(await deposerPhoto("b", tampon(png(1200, 800)), fichier(lourde))).toMatch(/^b\/[0-9a-f]{12}\.png$/);
    expect(puts).toHaveLength(2);
  });

  test("une photo dont l'en-tête ne dit pas la largeur est déposée sans sœur", async () => {
    enProduction();
    const sansTrame = concat([[0xff, 0xd8], APP0, SOS, DONNEES]);
    expect(await deposerPhoto("b", tampon(sansTrame), fichier(jpeg(600, 400)))).toMatch(/^b\/[0-9a-f]{12}\.jpg$/);
    expect(puts).toHaveLength(1);
  });

  test("si la photo ne part pas, sa sœur déjà déposée est retirée, et l'erreur remonte", async () => {
    enProduction();
    putEchoue = (cle) => cle.endsWith("-1200.png");
    await expect(deposerPhoto("b", tampon(png(1200, 800)), fichier(png(600, 400)))).rejects.toThrow("R2 indisponible");
    expect(puts.map((p) => p.cle)).toHaveLength(1);
    expect(deletes).toEqual([puts[0].cle]);
    expect(puts[0].cle).toMatch(/-600\.png$/);
  });

  test("si la photo ne part pas et que le retrait de la sœur échoue aussi, c'est l'erreur de la photo qui remonte", async () => {
    enProduction();
    putEchoue = (cle) => cle.endsWith("-1200.png");
    deleteEchoue = true;
    await expect(deposerPhoto("b", tampon(png(1200, 800)), fichier(png(600, 400)))).rejects.toThrow("R2 indisponible");
  });

  test("sans sœur, un échec du dépôt ne retire rien", async () => {
    enProduction();
    putEchoue = () => true;
    await expect(deposerPhoto("b", tampon(png(1200, 800)), null)).rejects.toThrow("R2 indisponible");
    expect(deletes).toEqual([]);
  });
});

describe("retirerPhoto — la photo et sa sœur", () => {
  test("une photo nommée par sa largeur part avec sa sœur à mi-largeur", async () => {
    enProduction();
    await retirerPhoto("maymar/0a1b2c3d4e5f-1200.webp");
    expect(deletes.sort()).toEqual(["maymar/0a1b2c3d4e5f-1200.webp", "maymar/0a1b2c3d4e5f-600.webp"]);
  });

  test("une photo sans largeur dans son nom part seule", async () => {
    enProduction();
    await retirerPhoto("maymar/0a1b2c3d4e5f.jpg");
    expect(deletes).toEqual(["maymar/0a1b2c3d4e5f.jpg"]);
  });

  test("en local, deux DELETE au relais", async () => {
    enLocal();
    await retirerPhoto("maymar/0a1b2c3d4e5f-800.png");
    expect(appelsFetch.map((a) => a.init.method)).toEqual(["DELETE", "DELETE"]);
    expect(appelsFetch.map((a) => a.url.split("/").pop()).sort()).toEqual(["0a1b2c3d4e5f-400.png", "0a1b2c3d4e5f-800.png"]);
  });
});

describe("lire, lister, retirer en nombre (l'export des photos, l'effacement d'une boutique)", () => {
  test("R2 : un fichier entier, ou rien s'il n'est plus là", async () => {
    enProduction();
    expect(await lireFichier("maymar/a.webp")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await lireFichier("maymar/perdue.webp")).toBeNull();
  });

  test("une image du dépôt rendue par l'application ; ni un fichier perdu, ni ce qui n'est pas une image", async () => {
    enLocal();
    reponseFetch = (a) => (a.url.includes("logo") ? new Response(png(300, 80) as unknown as BodyInit) : new Response("du texte assez long"));
    const r = await reponseImage("maymar/marque/logo-0a1b.png");
    expect([r.status, r.headers.get("content-type"), r.headers.get("cache-control")]).toEqual([200, "image/png", "no-store"]);
    expect((await r.arrayBuffer()).byteLength).toBe(png(300, 80).byteLength);
    expect((await reponseImage("maymar/marque/notes.txt")).status).toBe(404);
    expect((await reponseImage(null)).status).toBe(404);
  });

  test("R2 : le dossier de la boutique finit par une barre, et se lit page à page", async () => {
    enProduction();
    expect(await listerFichiers("maymar")).toEqual({ chemins: ["maymar/a.webp"], suite: "suite" });
    expect(await listerFichiers("maymar", "suite")).toEqual({ chemins: ["maymar/b.webp"], suite: null });
    expect(listes.at(-1)).toEqual({ prefix: "maymar/", limit: 1000, cursor: "suite" } as never);
  });

  test("jamais tout le dépôt : un nom vide ou curieux est refusé", async () => {
    enProduction();
    for (const slug of ["", "/", "maymar/", "../maymar", "May mar"]) await expect(listerFichiers(slug)).rejects.toThrow("inattendu");
  });

  test("R2 : plusieurs fichiers partent d'un coup ; aucun : aucun appel", async () => {
    enProduction();
    await retirerFichiers([]);
    await retirerFichiers(["maymar/a.webp", "maymar/b.webp"]);
    expect(deletes).toEqual(["maymar/a.webp", "maymar/b.webp"]);
  });

  test("en local, par le relais", async () => {
    enLocal();
    reponseFetch = (a) => (a.url.includes("/fichiers-liste") ? Response.json({ chemins: ["maymar/a.webp"], suite: null }) : new Response(new Uint8Array([7]), { status: 200 }));
    expect(await listerFichiers("maymar", "maymar/0.webp")).toEqual({ chemins: ["maymar/a.webp"], suite: null });
    expect(appelsFetch[0].url).toContain("prefixe=maymar%2F&suite=maymar%2F0.webp");
    expect(await lireFichier("maymar/a.webp")).toEqual(new Uint8Array([7]));
    await retirerFichiers(["maymar/a.webp"]);
    expect(appelsFetch.at(-1)!.init.method).toBe("DELETE");
    reponseFetch = () => new Response(null, { status: 404 });
    expect(await lireFichier("maymar/a.webp")).toBeNull();
    reponseFetch = () => new Response(null, { status: 500 });
    await expect(lireFichier("maymar/a.webp")).rejects.toThrow("500");
    await expect(listerFichiers("maymar")).rejects.toThrow("500");
  });
});
