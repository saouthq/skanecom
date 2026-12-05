import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Le studio photo : une photo déjà déposée passe par Cloudflare Images (la
   liaison IMAGES du Worker) — détourée, posée au format des cartes (4:5) sur
   le fond des cartes, en WebP. Le module « cloudflare:workers » n'existe que
   dans un Worker : il est remplacé par un double dont `env.IMAGES` est une
   fausse chaîne qui note les transformations ; la photo d'origine vient d'un
   faux `fetch`. */

const envCf: Record<string, unknown> = {};
mock.module("cloudflare:workers", () => ({ env: envCf }));

const { STUDIO, poserEnStudio } = await import("@/lib/gestion/studio");

const fetchAvant = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = fetchAvant;
});

// Les premiers octets d'un WebP (« RIFF » … « WEBP »), puis un peu de corps.
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

type Etat = { entree: ReadableStream<Uint8Array> | null; transformations: Record<string, unknown>[]; sortie: { format: string; quality?: number } | null };
let etat: Etat;
let octetsRendus: Uint8Array;
let appelsFetch: string[];
let reponseSource: () => Response;

function fausseChaine() {
  const chaine = {
    transform(t: Record<string, unknown>) {
      etat.transformations.push(t);
      return chaine;
    },
    async output(o: { format: string; quality?: number }) {
      etat.sortie = o;
      return { response: () => new Response(octetsRendus) };
    },
  };
  return chaine;
}

beforeEach(() => {
  etat = { entree: null, transformations: [], sortie: null };
  octetsRendus = WEBP;
  appelsFetch = [];
  reponseSource = () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { status: 200 });
  envCf.IMAGES = {
    input(flux: ReadableStream<Uint8Array>) {
      etat.entree = flux;
      return fausseChaine();
    },
  };
  globalThis.fetch = (async (url: string | URL | Request) => {
    appelsFetch.push(String(url));
    return reponseSource();
  }) as typeof fetch;
});

describe("STUDIO : le format des cartes", () => {
  test("1 200 × 1 500 : le 4:5 des cartes de la vitrine", () => {
    expect(STUDIO).toEqual({ largeur: 1200, hauteur: 1500 });
    expect(STUDIO.largeur / STUDIO.hauteur).toBe(4 / 5);
  });
});

describe("poserEnStudio", () => {
  test("détourée, puis posée entière au format sur la couleur du thème, en WebP qualité 88", async () => {
    const sortie = await poserEnStudio("https://fichiers.essai.invalid/dar-alia/valise.jpg", "#1A2B3C");
    expect(appelsFetch).toEqual(["https://fichiers.essai.invalid/dar-alia/valise.jpg"]);
    expect(etat.entree).not.toBeNull();
    expect(etat.transformations).toEqual([
      { segment: "foreground" },
      { width: 1200, height: 1500, fit: "pad", background: "#1A2B3C" },
    ]);
    expect(etat.sortie).toEqual({ format: "image/webp", quality: 88 });
    expect(new Uint8Array(sortie)).toEqual(WEBP);
  });

  test("le chemin d'un fichier déposé est lu à l'adresse des fichiers de la boutique", async () => {
    await poserEnStudio("dar-alia/produits/valise.jpg", null);
    expect(appelsFetch).toHaveLength(1);
    expect(appelsFetch[0].endsWith("/dar-alia/produits/valise.jpg")).toBe(true);
  });

  test("une couleur en minuscules est acceptée", async () => {
    await poserEnStudio("https://f.invalid/a.jpg", "#f2eee8");
    expect(etat.transformations[1].background).toBe("#f2eee8");
  });

  test("sans couleur, ou une couleur qui n'est pas #RRGGBB : le fond par défaut des cartes (#F2EEE8)", async () => {
    for (const c of [null, undefined, "", "#fff", "red", "#GGGGGG", "F2EEE8", "#F2EEE8 ", "#1A2B3C4D"]) {
      etat.transformations = [];
      await poserEnStudio("https://f.invalid/a.jpg", c);
      expect(etat.transformations[1].background).toBe("#F2EEE8");
    }
  });

  test("sans la liaison IMAGES : une erreur qui dit quoi faire (cloudflare.config.ts)", async () => {
    delete envCf.IMAGES;
    await expect(poserEnStudio("https://f.invalid/a.jpg", null)).rejects.toThrow(
      "Studio photo : la liaison IMAGES manque au Worker (cloudflare.config.ts)",
    );
    expect(appelsFetch).toEqual([]);
  });

  test("la photo d'origine introuvable : une erreur avec le statut", async () => {
    reponseSource = () => new Response("absent", { status: 404 });
    await expect(poserEnStudio("https://f.invalid/a.jpg", null)).rejects.toThrow("Studio photo : la photo d'origine est introuvable (404)");
    expect(etat.entree).toBeNull();
  });

  test("une réponse sans corps : introuvable aussi", async () => {
    reponseSource = () => new Response(null, { status: 200 });
    await expect(poserEnStudio("https://f.invalid/a.jpg", null)).rejects.toThrow("Studio photo : la photo d'origine est introuvable (200)");
  });

  test("Cloudflare Images rend autre chose qu'un WebP (un PNG, rien) : refusé", async () => {
    octetsRendus = PNG;
    await expect(poserEnStudio("https://f.invalid/a.jpg", null)).rejects.toThrow("Studio photo : Cloudflare Images n'a pas rendu de WebP");
    octetsRendus = new Uint8Array(0);
    await expect(poserEnStudio("https://f.invalid/a.jpg", null)).rejects.toThrow("Studio photo : Cloudflare Images n'a pas rendu de WebP");
  });
});
