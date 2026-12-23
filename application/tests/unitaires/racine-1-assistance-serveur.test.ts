import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";

/* Le dépôt passe par le relais local (lib/gestion/fichiers.ts) : un PUT vers
   NEXT_PUBLIC_FICHIERS_URL, simulé ici par un faux fetch. Les variables sont
   posées AVANT d'importer le module (lib/photos.ts lit la base à l'import). */

const ENV = ["NEXT_PUBLIC_FICHIERS_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const avant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_FICHIERS_URL = "http://127.0.0.1:54399/fichiers";
process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";

const { deposeCapture } = await import("@/lib/assistance-serveur");
const { POIDS_MAX } = await import("@/lib/gestion/fichiers");

type Envoi = { url: string; methode: string; entetes: Record<string, string>; corps: Uint8Array };
const envois: Envoi[] = [];
let statut = 200;
const fetchOriginal = globalThis.fetch;
let erreurs: ReturnType<typeof spyOn>;

beforeAll(() => {
  process.env.NEXT_PUBLIC_FICHIERS_URL = "http://127.0.0.1:54399/fichiers";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    envois.push({
      url: String(url),
      methode: init?.method ?? "GET",
      entetes: init?.headers as Record<string, string>,
      corps: new Uint8Array(init?.body as ArrayBuffer),
    });
    return new Response(null, { status: statut });
  }) as typeof fetch;
  erreurs = spyOn(console, "error").mockImplementation(() => {});
});

afterAll(() => {
  globalThis.fetch = fetchOriginal;
  erreurs.mockRestore();
  for (const k of ENV) {
    if (avant[k] === undefined) delete process.env[k];
    else process.env[k] = avant[k];
  }
});

beforeEach(() => {
  envois.length = 0;
  statut = 200;
});

/* ---- Des images minimales, octet par octet ---------------------------------- */

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

function png(largeur: number, hauteur: number, avecTexte = false): Uint8Array {
  const bloc = (type: string, donnees: number[]) => [...u32(donnees.length), ...ascii(type), ...donnees, 0, 0, 0, 0];
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...bloc("IHDR", [...u32(largeur), ...u32(hauteur), 8, 2, 0, 0, 0]),
    ...(avecTexte ? bloc("tEXt", ascii("Author\0Sami, Sfax")) : []),
    ...bloc("IEND", []),
  ]);
}

function jpeg(largeur: number, hauteur: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    // APP1 « Exif » : les métadonnées, à retirer.
    0xff, 0xe1, 0x00, 0x0a, ...ascii("Exif"), 0, 0, 0x47, 0x50,
    // SOF0 : longueur 17, précision 8, hauteur, largeur, 3 composantes.
    0xff, 0xc0, 0x00, 0x11, 0x08, hauteur >> 8, hauteur & 255, largeur >> 8, largeur & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
    0xff, 0xda, 0x00, 0x02, 0x12, 0x34,
    0xff, 0xd9,
  ]);
}

function webp(largeur: number, hauteur: number): Uint8Array {
  const l = largeur - 1;
  const h = hauteur - 1;
  const vp8x = [...ascii("VP8X"), 10, 0, 0, 0, 0, 0, 0, 0, l & 255, (l >> 8) & 255, (l >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255];
  return new Uint8Array([...ascii("RIFF"), 4 + vp8x.length, 0, 0, 0, ...ascii("WEBP"), ...vp8x]);
}

const fichier = (octets: Uint8Array, nom = "capture.png", type = "image/png") => new File([octets], nom, { type });

/* ---- Les tests ---------------------------------------------------------------- */

describe("deposeCapture — la capture d'écran jointe à un message de ticket", () => {
  test("pas de fichier : rien à déposer, aucun envoi", async () => {
    expect(await deposeCapture("maymar", null)).toEqual({ chemin: null });
    expect(envois).toHaveLength(0);
  });

  test("un champ texte (formulaire sans fichier) : rien à déposer", async () => {
    expect(await deposeCapture("maymar", "capture.png")).toEqual({ chemin: null });
    expect(envois).toHaveLength(0);
  });

  test("un fichier vide (champ laissé tel quel) : rien à déposer", async () => {
    expect(await deposeCapture("maymar", fichier(new Uint8Array(0)))).toEqual({ chemin: null });
    expect(envois).toHaveLength(0);
  });

  test("une capture de plus de 10 Mo est refusée avant même d'être lue", async () => {
    const lourde = new File([new Uint8Array(POIDS_MAX + 1)], "lourde.png", { type: "image/png" });
    expect(await deposeCapture("maymar", lourde)).toEqual({ erreur: "Ce fichier pèse plus de 10 Mo." });
    expect(envois).toHaveLength(0);
  });

  test("une capture de 10 Mo pile n'est pas refusée pour son poids", async () => {
    const pile = new Uint8Array(POIDS_MAX);
    pile.set(png(1080, 2400));
    const r = await deposeCapture("maymar", fichier(pile));
    expect(r).not.toEqual({ erreur: "Ce fichier pèse plus de 10 Mo." });
  });

  test("un fichier qui n'est pas une image est refusé, quel que soit son nom ou son type annoncé", async () => {
    const pdf = fichier(new Uint8Array(ascii("%PDF-1.7 une facture")), "capture.png", "image/png");
    // (reconnu pour ce qu'il est, un PDF ; sans le secret du serveur, rien ne se dépose en clair)
    expect(await deposeCapture("maymar", pdf)).toEqual({ erreur: "Les documents ne sont pas encore protégés sur ce serveur : joignez une image, ou prévenez SkanEcom." });
    expect(await deposeCapture("maymar", fichier(new Uint8Array(ascii("MZ un programme")), "capture.png")))
      .toEqual({ erreur: "On joint une image (JPEG, PNG, WebP), un tableur (CSV, Excel .xlsx) ou un PDF." });
    expect(envois).toHaveLength(0);
  });

  test("un GIF est refusé : seuls JPEG, PNG et WebP sont acceptés", async () => {
    const gif = fichier(new Uint8Array([...ascii("GIF89a"), 1, 0, 1, 0, 0, 0, 0]), "anim.gif", "image/gif");
    expect("erreur" in (await deposeCapture("maymar", gif))).toBe(true);
  });

  test("un PNG à l'en-tête tronqué est dit illisible, et n'est pas déposé", async () => {
    const tronque = fichier(png(10, 10).slice(0, 20));
    expect(await deposeCapture("maymar", tronque)).toEqual({ erreur: "Cette image est illisible." });
    expect(envois).toHaveLength(0);
  });

  test("une capture PNG est déposée dans le dossier assistance de la boutique, sous un nom imprévisible", async () => {
    const r = await deposeCapture("maymar", fichier(png(1080, 2400)));
    expect("chemin" in r && r.chemin).toMatch(/^maymar\/assistance\/c-[0-9a-f]{32}\.png$/);
    expect(envois).toHaveLength(1);
    const [envoi] = envois;
    expect(envoi.methode).toBe("PUT");
    expect(envoi.url.endsWith(`/${(r as { chemin: string }).chemin}`)).toBe(true);
    expect(envoi.entetes["content-type"]).toBe("image/png");
    expect(envoi.entetes["x-depot-cle"]).toBe("cle-service-de-test");
  });

  test("l'extension vient des octets, pas du nom : un JPEG nommé .png est déposé en .jpg", async () => {
    const r = await deposeCapture("dar-alia", fichier(jpeg(800, 600), "capture.png", "image/png"));
    expect((r as { chemin: string }).chemin).toMatch(/^dar-alia\/assistance\/c-[0-9a-f]{32}\.jpg$/);
    expect(envois[0].entetes["content-type"]).toBe("image/jpeg");
  });

  test("une capture WebP est déposée en .webp", async () => {
    const r = await deposeCapture("maymar", fichier(webp(1280, 720), "c.webp", "image/webp"));
    expect((r as { chemin: string }).chemin.endsWith(".webp")).toBe(true);
    expect(envois[0].entetes["content-type"]).toBe("image/webp");
  });

  test("les métadonnées d'un PNG (auteur, lieu) sont ôtées avant le dépôt", async () => {
    const avecTexte = png(1080, 2400, true);
    expect(new TextDecoder().decode(avecTexte)).toContain("Sami, Sfax");
    await deposeCapture("maymar", fichier(avecTexte));
    const depose = new TextDecoder().decode(envois[0].corps);
    expect(depose).not.toContain("tEXt");
    expect(depose).not.toContain("Sami, Sfax");
    expect(depose).toContain("IHDR");
  });

  test("le segment EXIF d'un JPEG est ôté avant le dépôt", async () => {
    await deposeCapture("maymar", fichier(jpeg(800, 600), "photo.jpg", "image/jpeg"));
    expect(new TextDecoder().decode(envois[0].corps)).not.toContain("Exif");
    expect(envois[0].corps[0]).toBe(0xff);
    expect(envois[0].corps[1]).toBe(0xd8);
  });

  test("deux dépôts de la même image n'ont jamais le même chemin", async () => {
    const a = await deposeCapture("maymar", fichier(png(10, 10)));
    const b = await deposeCapture("maymar", fichier(png(10, 10)));
    expect((a as { chemin: string }).chemin).not.toBe((b as { chemin: string }).chemin);
  });

  test("un dépôt refusé par le relais rend une erreur qui propose d'envoyer sans la capture, et la trace", async () => {
    statut = 500;
    erreurs.mockClear();
    const r = await deposeCapture("maymar", fichier(png(1080, 2400)));
    expect(r).toEqual({ erreur: "Le dépôt du fichier a échoué : recommencez dans un instant, ou envoyez le message sans lui." });
    expect(erreurs).toHaveBeenCalledTimes(1);
    expect(String(erreurs.mock.calls[0][0])).toContain("dépôt de la capture en échec");
  });
});
