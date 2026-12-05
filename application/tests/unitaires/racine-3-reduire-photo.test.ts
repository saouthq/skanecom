import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { nomPour, reduire, reduireEnDeux } from "@/lib/reduire-photo";

/* Le navigateur, réduit à ce que la réduction touche : createImageBitmap
   (la photo décodée, ses dimensions), <canvas> (getContext, drawImage,
   toBlob). Le faux canvas rend un fichier du type demandé — ou du PNG
   quand il ne sait pas l'écrire, comme un vrai navigateur. */

type Toile = { width: number; height: number; contexte: { imageSmoothingQuality?: string; dessins: unknown[][] } | null; demandes: [string, number][] };
let toiles: Toile[];
let bitmap: { width: number; height: number; fermee: boolean };
let options: unknown[];
let illisible: boolean;
let sansContexte: boolean;
let typesSus: Set<string>;
let toBlobEchoue: boolean;
let pngALaSoeur: boolean;
let poids: (t: Toile) => number;

const g = globalThis as unknown as Record<string, unknown>;
const NOMS = ["document", "createImageBitmap"] as const;
const avant = Object.fromEntries(NOMS.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));

beforeAll(() => {
  g.createImageBitmap = async (_f: Blob, o: unknown) => {
    options.push(o);
    if (illisible) throw new DOMException("The source image could not be decoded.", "InvalidStateError");
    return bitmap;
  };
  g.document = {
    createElement: (nom: string) => {
      expect(nom).toBe("canvas");
      const toile: Toile = { width: 0, height: 0, contexte: null, demandes: [] };
      toiles.push(toile);
      return {
        set width(v: number) { toile.width = v; },
        set height(v: number) { toile.height = v; },
        getContext: (genre: string) => {
          expect(genre).toBe("2d");
          if (sansContexte) return null;
          toile.contexte = { dessins: [] };
          return Object.assign(toile.contexte, { drawImage: (...a: unknown[]) => void toile.contexte!.dessins.push(a) });
        },
        toBlob: (rappel: (b: Blob | null) => void, type: string, qualite: number) => {
          toile.demandes.push([type, qualite]);
          if (toBlobEchoue) return rappel(null);
          const soeur = toiles.indexOf(toile) === 1;
          const rendu = typesSus.has(type) && !(pngALaSoeur && soeur) ? type : "image/png";
          rappel(new Blob([new Uint8Array(poids(toile))], { type: rendu }));
        },
      };
    },
  };
});
afterAll(() => {
  for (const nom of NOMS) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
});
beforeEach(() => {
  toiles = [];
  options = [];
  illisible = false;
  sansContexte = false;
  toBlobEchoue = false;
  pngALaSoeur = false;
  typesSus = new Set(["image/webp", "image/jpeg", "image/png"]);
  poids = (t) => Math.max(1, Math.round((t.width * t.height) / 100));
  photo(4000, 3000);
});

function photo(width: number, height: number) {
  bitmap = { width, height, fermee: false, close() { this.fermee = true; } } as typeof bitmap;
}
const fichier = (type: string, octets = 5_000_000, nom = "IMG_2041.jpg") => new File([new Uint8Array(octets)], nom, { type });

describe("reduireEnDeux — la photo réduite et sa sœur à mi-largeur", () => {
  test("une photo de téléphone 4000 × 3000 devient une WebP de 2000 × 1500 et sa sœur de 1000 × 750", async () => {
    const { photo: p, demi } = await reduireEnDeux(fichier("image/jpeg"));
    expect(p.type).toBe("image/webp");
    expect(demi!.type).toBe("image/webp");
    expect(toiles.map((t) => [t.width, t.height])).toEqual([[2000, 1500], [1000, 750]]);
    expect(p.size).toBeLessThan(5_000_000);
  });

  test("la photo est lue dans le sens de la prise de vue, dessinée en haute qualité, puis libérée", async () => {
    await reduireEnDeux(fichier("image/jpeg"));
    expect(options).toEqual([{ imageOrientation: "from-image" }]);
    expect(toiles[0].contexte!.imageSmoothingQuality).toBe("high");
    expect(toiles[0].contexte!.dessins).toEqual([[bitmap, 0, 0, 2000, 1500]]);
    expect(bitmap.fermee).toBe(true);
  });

  test("les qualités : 0,86 pour la photo WebP, 0,84 pour sa sœur", async () => {
    await reduireEnDeux(fichier("image/jpeg"));
    expect(toiles[0].demandes).toEqual([["image/webp", 0.86]]);
    expect(toiles[1].demandes).toEqual([["image/webp", 0.84]]);
  });

  test("une photo en hauteur : c'est le plus grand côté qui est ramené à 2000", async () => {
    photo(3000, 4000);
    await reduireEnDeux(fichier("image/jpeg"));
    expect([toiles[0].width, toiles[0].height]).toEqual([1500, 2000]);
  });

  test("le plus grand côté se règle (coteMax)", async () => {
    await reduireEnDeux(fichier("image/jpeg"), 1000);
    expect([toiles[0].width, toiles[0].height]).toEqual([1000, 750]);
  });

  test("une photo plus petite que coteMax n'est jamais agrandie", async () => {
    photo(800, 600);
    await reduireEnDeux(fichier("image/jpeg"));
    expect([toiles[0].width, toiles[0].height]).toEqual([800, 600]);
  });

  test("les dimensions s'arrondissent au pixel ; la sœur prend la moitié de la largeur arrondie en dessous", async () => {
    photo(2999, 1001);
    await reduireEnDeux(fichier("image/jpeg"));
    expect([toiles[0].width, toiles[0].height]).toEqual([2000, 668]);
    photo(999, 501);
    toiles = [];
    await reduireEnDeux(fichier("image/jpeg"));
    expect([toiles[1].width, toiles[1].height]).toEqual([499, 251]);
  });

  test("un navigateur qui ne sait pas écrire le WebP : JPEG à 0,88, sa sœur en JPEG à 0,86", async () => {
    typesSus.delete("image/webp");
    const { photo: p, demi } = await reduireEnDeux(fichier("image/jpeg"));
    expect(p.type).toBe("image/jpeg");
    expect(demi!.type).toBe("image/jpeg");
    expect(toiles[0].demandes).toEqual([["image/webp", 0.86], ["image/jpeg", 0.88]]);
    expect(toiles[1].demandes).toEqual([["image/jpeg", 0.86]]);
  });

  test("une photo trop étroite pour valoir une sœur (moins de 480 px) n'en a pas", async () => {
    photo(479, 600);
    const { demi } = await reduireEnDeux(fichier("image/jpeg"));
    expect(demi).toBeNull();
    expect(toiles).toHaveLength(1);
  });

  test("480 px de large : la sœur fait 240 px", async () => {
    photo(480, 320);
    const { demi } = await reduireEnDeux(fichier("image/jpeg"));
    expect(demi).not.toBeNull();
    expect([toiles[1].width, toiles[1].height]).toEqual([240, 160]);
  });

  test("une sœur que le navigateur rend d'un autre type que la photo est écartée", async () => {
    pngALaSoeur = true; // à la deuxième toile (la sœur), le navigateur rend du PNG
    const { photo: p, demi } = await reduireEnDeux(fichier("image/jpeg"));
    expect(p.type).toBe("image/webp");
    expect(demi).toBeNull();
  });

  test("déjà petite et déjà en WebP plus légère : l'originale est gardée", async () => {
    photo(1200, 900);
    const originale = fichier("image/webp", 1000, "kilim.webp");
    const { photo: p } = await reduireEnDeux(originale);
    expect(p).toBe(originale);
  });

  test("une WebP réduite (plus grande que coteMax) n'est jamais gardée telle quelle", async () => {
    const originale = fichier("image/webp", 10, "kilim.webp");
    const { photo: p } = await reduireEnDeux(originale);
    expect(p).not.toBe(originale);
  });

  test("un JPEG n'est jamais gardé tel quel, même plus léger : redessiné, il est droit", async () => {
    photo(1200, 900);
    const originale = fichier("image/jpeg", 1000);
    const { photo: p } = await reduireEnDeux(originale);
    expect(p).not.toBe(originale);
    expect(p.type).toBe("image/webp");
  });

  test("le navigateur ne sait pas lire la photo : l'originale part, sans sœur (le serveur dira ce qui ne va pas)", async () => {
    illisible = true;
    const originale = fichier("image/heic", 3_000_000, "IMG.HEIC");
    expect(await reduireEnDeux(originale)).toEqual({ photo: originale, demi: null });
    expect(toiles).toHaveLength(0);
  });

  test("pas de contexte de dessin : l'originale part, sans sœur, la photo décodée est libérée", async () => {
    sansContexte = true;
    const originale = fichier("image/jpeg");
    expect(await reduireEnDeux(originale)).toEqual({ photo: originale, demi: null });
    expect(bitmap.fermee).toBe(true);
  });

  test("le navigateur n'arrive à rien écrire : l'originale part, et sa sœur n'est pas faite", async () => {
    toBlobEchoue = true;
    const originale = fichier("image/jpeg");
    const { photo: p, demi } = await reduireEnDeux(originale);
    expect(p).toBe(originale);
    expect(demi).toBeNull();
  });

  test("une originale PNG gardée (rien d'écrit) n'a pas de sœur : seuls WebP et JPEG en ont", async () => {
    toBlobEchoue = true;
    const originale = fichier("image/png", 100, "logo.png");
    const { photo: p, demi } = await reduireEnDeux(originale);
    expect(p).toBe(originale);
    expect(demi).toBeNull();
    expect(toiles).toHaveLength(1);
  });

  test("sans sœur demandée (avecDemi faux) : une seule toile", async () => {
    const { demi } = await reduireEnDeux(fichier("image/jpeg"), 2000, false);
    expect(demi).toBeNull();
    expect(toiles).toHaveLength(1);
  });
});

describe("reduire — la photo réduite seule", () => {
  test("rend la photo réduite, sans fabriquer de sœur", async () => {
    const p = await reduire(fichier("image/jpeg"));
    expect(p.type).toBe("image/webp");
    expect(toiles).toHaveLength(1);
  });

  test("le plus grand côté se règle aussi", async () => {
    await reduire(fichier("image/jpeg"), 1600);
    expect([toiles[0].width, toiles[0].height]).toEqual([1600, 1200]);
  });

  test("une photo illisible revient telle quelle", async () => {
    illisible = true;
    const originale = fichier("image/heic");
    expect(await reduire(originale)).toBe(originale);
  });
});

describe("nomPour — le nom du fichier envoyé", () => {
  const webp = new Blob([], { type: "image/webp" });
  const jpeg = new Blob([], { type: "image/jpeg" });

  test("une photo réduite en WebP prend l'extension .webp", () => {
    expect(nomPour(fichier("image/jpeg", 1, "IMG_2041.HEIC"), webp)).toBe("IMG_2041.webp");
  });

  test("une photo réduite en JPEG prend l'extension .jpg", () => {
    expect(nomPour(fichier("image/jpeg", 1, "IMG_2041.jpeg"), jpeg)).toBe("IMG_2041.jpg");
  });

  test("l'originale gardée garde son nom", () => {
    const f = fichier("image/webp", 1, "kilim.webp");
    expect(nomPour(f, f)).toBe("kilim.webp");
  });

  test("seule la dernière extension tombe : « vacances.ete.jpeg » → « vacances.ete.webp »", () => {
    expect(nomPour(fichier("image/jpeg", 1, "vacances.ete.jpeg"), webp)).toBe("vacances.ete.webp");
  });

  test("un nom sans extension garde tout son nom", () => {
    expect(nomPour(fichier("image/jpeg", 1, "kilim"), webp)).toBe("kilim.webp");
  });

  test("un nom réduit à son extension, ou vide, devient « photo »", () => {
    expect(nomPour(fichier("image/jpeg", 1, ".jpg"), webp)).toBe("photo.webp");
    expect(nomPour(fichier("image/jpeg", 1, ""), jpeg)).toBe("photo.jpg");
  });
});
