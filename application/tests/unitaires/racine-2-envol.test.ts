import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { envole, photoVisible } from "@/lib/envol";

/* ----------------------------------------------------------------------------
   Un DOM réduit à ce que l'envol touche : des rectangles, des classes, des
   enfants, une copie profonde, et animate() qui note ses images clés. Les
   globales du navigateur sont posées le temps du fichier, puis remises.
   -------------------------------------------------------------------------- */
type Rect = { left: number; top: number; width: number; height: number; right: number; bottom: number };
const rect = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height, right: left + width, bottom: top + height });

type Animation = { images: Keyframe[]; options: KeyframeAnimationOptions; finished: Promise<unknown> };
let finAnimations: () => Promise<unknown> = () => Promise.resolve();

class Noeud {
  className = "";
  classes = new Set<string>();
  classList = { add: (c: string) => void this.classes.add(c) };
  style: Record<string, string> = {};
  attrs: Record<string, string> = {};
  enfants: Noeud[] = [];
  parent: Noeud | null = null;
  textContent = "";
  src = "";
  alt = "";
  decoding = "";
  rectangle: Rect = rect(0, 0, 0, 0);
  animations: Animation[] = [];
  constructor(public tag: string) {}
  aLaClasse(c: string) {
    return this.classes.has(c) || this.className.split(/\s+/).includes(c);
  }
  getBoundingClientRect() {
    return this.rectangle;
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  removeAttribute(k: string) {
    delete this.attrs[k];
  }
  append(...noeuds: Noeud[]) {
    for (const n of noeuds) {
      n.parent = this;
      this.enfants.push(n);
    }
  }
  remove() {
    if (this.parent) this.parent.enfants = this.parent.enfants.filter((e) => e !== this);
    this.parent = null;
  }
  matches(selecteur: string) {
    return selecteur.startsWith(".") && this.aLaClasse(selecteur.slice(1));
  }
  descendants(): Noeud[] {
    return this.enfants.flatMap((e) => [e, ...e.descendants()]);
  }
  querySelectorAll(selecteur: string) {
    if (selecteur === "[id]") return this.descendants().filter((e) => "id" in e.attrs);
    return this.descendants().filter((e) => e.matches(selecteur));
  }
  cloneNode(): Noeud {
    const copie = new Noeud(this.tag);
    copie.className = this.className;
    copie.classes = new Set(this.classes);
    copie.attrs = { ...this.attrs };
    copie.append(...this.enfants.map((e) => e.cloneNode()));
    return copie;
  }
  animate(images: Keyframe[], options: KeyframeAnimationOptions) {
    const a = { images, options, finished: finAnimations() };
    this.animations.push(a);
    return a;
  }
}
class NoeudSansAnimation {}
class FauxDOMRect {
  constructor(public left: number, public top: number, public width: number, public height: number) {}
}

let corps = new Noeud("body");
let reduit = false;
const fenetre = { innerWidth: 1280, innerHeight: 800 };
const NOMS = ["window", "document", "matchMedia", "Element", "DOMRect"] as const;
const G = globalThis as unknown as Record<(typeof NOMS)[number], unknown>;
const avant = Object.fromEntries(NOMS.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));

function pose() {
  corps = new Noeud("body");
  reduit = false;
  finAnimations = () => Promise.resolve();
  fenetre.innerWidth = 1280;
  fenetre.innerHeight = 800;
  G.window = fenetre;
  G.document = { createElement: (tag: string) => new Noeud(tag), body: corps };
  G.matchMedia = (requete: string) => ({ matches: reduit && requete === "(prefers-reduced-motion: reduce)" });
  G.Element = Noeud;
  G.DOMRect = FauxDOMRect;
}
function retire() {
  for (const n of NOMS) {
    if (avant[n]) Object.defineProperty(globalThis, n, avant[n]!);
    else delete G[n];
  }
}
beforeEach(pose);
afterAll(retire);

const element = (r: Rect, classe = "") => {
  const e = new Noeud("div");
  e.className = classe;
  e.rectangle = r;
  return e;
};
const racineAvec = (...enfants: Noeud[]) => {
  const r = new Noeud("section");
  r.append(...enfants);
  return r as unknown as ParentNode;
};
/** Ce que l'envol a posé dans la page : le volant, son étage vertical, le corps. */
function vol(envolPromesse: Promise<void>) {
  const volant = corps.enfants[0];
  const vertical = volant?.enfants[0];
  const contenu = vertical?.enfants[0];
  return { volant, vertical, contenu, envolPromesse };
}
const transformFinale = (a: Animation) => String(a.images[a.images.length - 1].transform);

describe("photoVisible : la photo qui occupe le plus d'écran dans un bloc", () => {
  test("sans bloc : aucune", () => {
    expect(photoVisible(null)).toBeNull();
    expect(photoVisible(undefined)).toBeNull();
  });
  test("hors navigateur (rendu serveur) : aucune", () => {
    delete G.window;
    expect(photoVisible(racineAvec(element(rect(0, 0, 100, 100), "cadre-image")))).toBeNull();
  });
  test("la plus grande partie visible l'emporte, même si elle déborde de l'écran", () => {
    const vignette = element(rect(10, 10, 100, 100), "cadre-image");
    const grande = element(rect(200, 600, 400, 400), "cadre-image"); // 400 × 200 visibles
    expect(photoVisible(racineAvec(vignette, grande))).toBe(grande as unknown as Element);
  });
  test("une photo visible à moins d'un quart est écartée, même plus grande", () => {
    const vignette = element(rect(10, 10, 100, 100), "cadre-image");
    const presqueCachee = element(rect(0, 700, 1000, 1000), "cadre-image"); // 10 % visible
    expect(photoVisible(racineAvec(vignette, presqueCachee))).toBe(vignette as unknown as Element);
  });
  test("visible au quart exactement : retenue", () => {
    const quart = element(rect(0, 600, 100, 800), "cadre-image"); // 200 / 800
    expect(photoVisible(racineAvec(quart))).toBe(quart as unknown as Element);
  });
  test("une photo de taille nulle (masquée) ou hors de l'écran est ignorée", () => {
    const masquee = element(rect(0, 0, 0, 0), "cadre-image");
    const dessous = element(rect(0, 900, 300, 300), "cadre-image");
    const aGauche = element(rect(-500, 0, 300, 300), "cadre-image");
    expect(photoVisible(racineAvec(masquee, dessous, aGauche))).toBeNull();
  });
  test("seuls les cadres .cadre-image comptent", () => {
    expect(photoVisible(racineAvec(element(rect(0, 0, 500, 500), "autre")))).toBeNull();
  });
  test("à surface égale, la première trouvée est gardée", () => {
    const a = element(rect(0, 0, 100, 100), "cadre-image");
    const b = element(rect(200, 0, 100, 100), "cadre-image");
    expect(photoVisible(racineAvec(a, b))).toBe(a as unknown as Element);
  });
});

describe("envole : rien ne s'envole quand il ne faut pas", () => {
  const panier = () => element(rect(1200, 20, 40, 40));
  test("hors navigateur, ou sans panier : la promesse est tenue tout de suite", async () => {
    await expect(envole(null, null)).resolves.toBeUndefined();
    delete G.window;
    await expect(envole(null, panier() as unknown as Element)).resolves.toBeUndefined();
  });
  test("« réduire les animations » : rien ne vole", async () => {
    reduit = true;
    await envole(element(rect(0, 0, 100, 100), "cadre-image") as unknown as Element, panier() as unknown as Element);
    expect(corps.enfants).toHaveLength(0);
  });
  test("sans Web Animations : rien ne vole", async () => {
    G.Element = NoeudSansAnimation;
    await envole(null, panier() as unknown as Element);
    expect(corps.enfants).toHaveLength(0);
  });
  test("un panier caché (largeur nulle) ou hors de l'écran : rien ne vole", async () => {
    for (const r of [rect(0, 0, 0, 40), rect(1200, -100, 40, 40), rect(1200, 900, 40, 40)]) {
      await envole(null, element(r) as unknown as Element);
    }
    expect(corps.enfants).toHaveLength(0);
  });
});

describe("envole : la photo regardée file vers le panier", () => {
  const photo = () => {
    const p = element(rect(100, 200, 300, 300), "cadre-image");
    const img = new Noeud("img");
    img.attrs.id = "photo-principale";
    p.append(img);
    return p;
  };
  const panier = element(rect(900, 20, 40, 40));

  test("une copie de la photo, posée exactement sur elle, sans ses identifiants", async () => {
    let fin!: () => void;
    const arrivee = new Promise<void>((r) => (fin = r));
    finAnimations = () => arrivee;
    const { volant, contenu, envolPromesse } = vol(envole(photo() as unknown as Element, panier as unknown as Element));
    expect(volant.className).toBe("envol");
    expect(volant.attrs["aria-hidden"]).toBe("true");
    expect(volant.style).toEqual({ left: "100px", top: "200px", width: "300px", height: "300px" });
    expect(contenu.className).toBe("envol-corps");
    const copie = contenu.enfants[0];
    expect(copie.aLaClasse("envol-copie")).toBe(true);
    expect(copie.aLaClasse("cadre-image")).toBe(true);
    // Aucun identifiant en double dans la page pendant le vol.
    expect(copie.querySelectorAll("[id]")).toHaveLength(0);
    expect(copie.enfants[0].tag).toBe("img");
    fin();
    await envolPromesse;
  });
  test("le déplacement va du centre de la photo au centre du panier", async () => {
    const { volant, vertical, envolPromesse } = vol(envole(photo() as unknown as Element, panier as unknown as Element));
    // Centre de la photo (250, 350), du panier (920, 40).
    expect(transformFinale(volant.animations[0])).toBe("translate3d(670px, 0, 0)");
    expect(transformFinale(vertical.animations[0])).toBe("translate3d(0, -310px, 0)");
    await envolPromesse;
  });
  test("à l'arrivée, l'article a la taille de l'icône (26 px) puis se fond", async () => {
    const { contenu, envolPromesse } = vol(envole(photo() as unknown as Element, panier as unknown as Element));
    const images = contenu.animations[0].images;
    const echelle = 26 / 300;
    expect(images[2].transform).toBe(`scale(${echelle})`);
    expect(images[2].borderRadius).toBe("50%");
    expect(images[3]).toEqual({ transform: `scale(${echelle * 0.55})`, borderRadius: "50%", opacity: 0 });
    expect(images[1].transform).toBe("scale(1.035)");
    await envolPromesse;
  });
  test("trois mouvements de 720 ms, chacun sa courbe, qui restent à l'arrivée", async () => {
    const { volant, vertical, contenu, envolPromesse } = vol(envole(photo() as unknown as Element, panier as unknown as Element));
    const options = [volant, vertical, contenu].map((n) => n.animations[0].options);
    for (const o of options) expect(o).toMatchObject({ duration: 720, fill: "forwards" });
    expect(options[0].easing).not.toBe(options[1].easing);
    await envolPromesse;
  });
  test("une fois arrivé, l'article disparaît de la page", async () => {
    const { envolPromesse } = vol(envole(photo() as unknown as Element, panier as unknown as Element));
    expect(corps.enfants).toHaveLength(1);
    await envolPromesse;
    expect(corps.enfants).toHaveLength(0);
  });
  test("une animation interrompue tient quand même la promesse, et nettoie la page", async () => {
    finAnimations = () => Promise.reject(new Error("AbortError"));
    await expect(envole(photo() as unknown as Element, panier as unknown as Element)).resolves.toBeUndefined();
    expect(corps.enfants).toHaveLength(0);
  });
  test("une photo immense ne rétrécit pas sous 3 % ; une toute petite ne grossit pas", async () => {
    const immense = element(rect(0, 0, 2000, 1000), "cadre-image");
    const r1 = vol(envole(immense as unknown as Element, panier as unknown as Element));
    expect(r1.contenu.animations[0].images[2].transform).toBe("scale(0.03)");
    await r1.envolPromesse;
    const minuscule = element(rect(0, 0, 10, 10), "cadre-image");
    const r2 = vol(envole(minuscule as unknown as Element, panier as unknown as Element));
    expect(r2.contenu.animations[0].images[2].transform).toBe("scale(1)");
    await r2.envolPromesse;
  });
});

describe("envole : sans photo à l'écran, une pastille part du bouton", () => {
  const panier = element(rect(900, 20, 40, 40));
  const bouton = () => element(rect(500, 600, 100, 40));

  test("une pastille de 52 px centrée sur le bouton pressé, avec la vignette", async () => {
    const { volant, contenu, envolPromesse } = vol(envole(bouton() as unknown as Element, panier as unknown as Element, { image: "/maison/valise.jpg", initiale: "V" }));
    expect(volant.style).toEqual({ left: "524px", top: "594px", width: "52px", height: "52px" });
    expect(contenu.aLaClasse("envol-pastille")).toBe(true);
    const img = contenu.enfants[0];
    expect(img.tag).toBe("img");
    expect(img.src).toBe("/maison/valise.jpg");
    expect(img.alt).toBe("");
    expect(contenu.textContent).toBe("");
    // 26 / 52 : la pastille arrive à moitié de sa taille.
    expect(contenu.animations[0].images[2].transform).toBe("scale(0.5)");
    await envolPromesse;
  });
  test("sans vignette, l'initiale de l'article", async () => {
    const { contenu, envolPromesse } = vol(envole(bouton() as unknown as Element, panier as unknown as Element, { initiale: "V" }));
    expect(contenu.enfants).toHaveLength(0);
    expect(contenu.textContent).toBe("V");
    await envolPromesse;
  });
  test("ni vignette ni initiale : une pastille vide", async () => {
    const { contenu, envolPromesse } = vol(envole(bouton() as unknown as Element, panier as unknown as Element));
    expect(contenu.enfants).toHaveLength(0);
    expect(contenu.textContent).toBe("");
    await envolPromesse;
  });
  test("sans bouton (ou un bouton masqué), elle part du bas de l'écran, au milieu", async () => {
    const r1 = vol(envole(null, panier as unknown as Element));
    // Centre (640, 800 - 96 = 704).
    expect(r1.volant.style).toEqual({ left: "614px", top: "678px", width: "52px", height: "52px" });
    await r1.envolPromesse;
    const r2 = vol(envole(element(rect(0, 0, 0, 0)) as unknown as Element, panier as unknown as Element));
    expect(r2.volant.style.left).toBe("614px");
    await r2.envolPromesse;
  });
  test("une photo masquée (largeur nulle) cède la place à la pastille", async () => {
    const cachee = element(rect(0, 0, 0, 0), "cadre-image");
    const { contenu, envolPromesse } = vol(envole(cachee as unknown as Element, panier as unknown as Element, { initiale: "S" }));
    expect(contenu.aLaClasse("envol-pastille")).toBe(true);
    expect(contenu.textContent).toBe("S");
    await envolPromesse;
  });
});
