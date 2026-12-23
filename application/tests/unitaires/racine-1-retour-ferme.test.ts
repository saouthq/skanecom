import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

/* « Retour » ferme le panneau (N029). L'historique d'un onglet, factice : des entrées, une position ; reculer
   annonce l'état d'arrivée aux écouteurs, le nôtre d'abord (capture), le routeur ensuite s'il n'est pas arrêté. */

type Module = typeof import("@/lib/retour-ferme");
const CHEMIN = new URL("../../src/lib/retour-ferme.ts", import.meta.url).pathname;
let page = 0;
let mod: Module;
const g = globalThis as unknown as { window?: unknown; document?: unknown };
const avant = Object.getOwnPropertyDescriptor(globalThis, "window");
const documentAvant = Object.getOwnPropertyDescriptor(globalThis, "document");
const corps = {};
let doc: { body: unknown; activeElement: unknown };

let entrees: { etat: unknown; url: string }[];
let ici: number;
let routeur: string[];
let ecouteurs: Record<string, ((e: unknown) => void)[]>;

const location = { get href() { return entrees[ici].url; } };
const history = {
  get state() { return entrees[ici].etat; },
  pushState(etat: unknown, _: string, url: string) { entrees = [...entrees.slice(0, ici + 1), { etat, url }]; ici += 1; },
  back() { retour(); },
};
function retour() {
  if (ici === 0) return;
  ici -= 1;
  let arrete = false;
  const e = { state: entrees[ici].etat, stopImmediatePropagation: () => { arrete = true; } };
  for (const f of ecouteurs.popstate ?? []) f(e);
  if (!arrete) routeur.push(location.href);
}
const suit = (url: string) => history.pushState({ routeur: true }, "", url);

beforeAll(() => { g.window = { location, history, addEventListener: (n: string, f: (e: unknown) => void) => { (ecouteurs[n] ??= []).push(f); } }; });
afterAll(() => {
  if (avant) Object.defineProperty(globalThis, "window", avant); else delete g.window;
  if (documentAvant) Object.defineProperty(globalThis, "document", documentAvant); else delete g.document;
});
beforeEach(async () => {
  doc = { body: corps, activeElement: corps };
  Object.defineProperty(globalThis, "document", { value: doc, configurable: true, writable: true });
  entrees = [{ etat: null, url: "/catalogue" }, { etat: { routeur: true }, url: "/produit/valise" }];
  ici = 1;
  routeur = [];
  ecouteurs = {};
  mod = (await import(`${CHEMIN}?page=${++page}`)) as Module;
});

describe("fermeAuRetour", () => {
  test("« retour » ferme le panneau et laisse la fiche : le routeur n'en sait rien", () => {
    let fermes = 0;
    const oublie = mod.fermeAuRetour(() => { fermes += 1; });
    expect(location.href).toBe("/produit/valise");
    retour();
    expect([fermes, location.href, routeur]).toEqual([1, "/produit/valise", []]);
    oublie(false); // le panneau se démonte : plus rien à faire
    expect(ici).toBe(1);
    retour();
    expect([location.href, routeur]).toEqual(["/catalogue", ["/catalogue"]]);
  });

  test("refermé par la croix : son entrée s'en va, « retour » revient au catalogue du premier coup", () => {
    let fermes = 0;
    const oublie = mod.fermeAuRetour(() => { fermes += 1; });
    oublie(false);
    expect([ici, fermes, routeur]).toEqual([1, 0, []]);
    retour();
    expect(routeur).toEqual(["/catalogue"]);
  });

  test("un lien suivi depuis le menu : « retour » ramène à la fiche en une fois, sans repasser par le menu", () => {
    const oublie = mod.fermeAuRetour(() => {});
    oublie(true);
    suit("/categorie/valises");
    retour();
    expect([ici, location.href, routeur]).toEqual([1, "/produit/valise", ["/produit/valise"]]);
  });

  /* Une adresse à ancre (« #avis ») : le navigateur donne le focus à l'ancre après l'événement, donc à la page. */
  const vignette = (reste = true) => ({ isConnected: reste, focus: (o: unknown) => { doc.activeElement = o; } });
  const plusTard = () => new Promise((r) => setTimeout(r, 1));

  test("refermé à la croix : le focus que l'ancre emporte revient d'où l'on était parti, sans défiler", async () => {
    const oublie = mod.fermeAuRetour(() => {});
    doc.activeElement = vignette();
    oublie(false);
    doc.activeElement = corps;
    await plusTard();
    expect(doc.activeElement).toEqual({ preventScroll: true });
  });

  test("« retour » : le focus que le panneau vient de rendre est gardé aussi", async () => {
    mod.fermeAuRetour(() => { doc.activeElement = vignette(); });
    retour();
    doc.activeElement = corps;
    await plusTard();
    expect(doc.activeElement).toEqual({ preventScroll: true });
  });

  test("le focus est ailleurs, ou son élément a disparu : on n'y touche pas", async () => {
    const ailleurs = {};
    const premier = mod.fermeAuRetour(() => {});
    doc.activeElement = vignette();
    premier(false);
    doc.activeElement = ailleurs;
    await plusTard();
    expect(doc.activeElement).toBe(ailleurs);
    const second = mod.fermeAuRetour(() => {});
    doc.activeElement = vignette(false);
    second(false);
    doc.activeElement = corps;
    await plusTard();
    expect(doc.activeElement).toBe(corps);
  });

  test("un filtre coché : le panneau rouvert sur la nouvelle liste se ferme, puis l'ancienne revient", () => {
    const premier = mod.fermeAuRetour(() => {});
    suit("/catalogue/noir");
    premier(false); // démonté : l'entrée du moment n'est plus la sienne, il n'y touche pas
    expect(location.href).toBe("/catalogue/noir");
    let fermes = 0;
    mod.fermeAuRetour(() => { fermes += 1; });
    retour();
    expect([fermes, location.href]).toEqual([1, "/catalogue/noir"]);
    retour();
    expect([location.href, routeur]).toEqual(["/produit/valise", ["/produit/valise"]]);
  });

  test("un retour de deux pages d'un coup : le panneau se ferme, le routeur mène à la page", () => {
    let fermes = 0;
    mod.fermeAuRetour(() => { fermes += 1; });
    ici = 1; // le navigateur saute l'entrée du panneau
    retour();
    expect([fermes, routeur]).toEqual([1, ["/catalogue"]]);
  });

  test("deux panneaux l'un sur l'autre : chacun son retour, et deux entrées laissées se sautent d'un coup", () => {
    const fermes: string[] = [];
    mod.fermeAuRetour(() => fermes.push("menu"));
    const panier = mod.fermeAuRetour(() => fermes.push("panier"));
    panier(false);
    expect([ici, fermes]).toEqual([2, []]);
    retour();
    expect(fermes).toEqual(["menu"]);
    mod.fermeAuRetour(() => {})(true);
    mod.fermeAuRetour(() => {})(false);
    expect([ici, location.href]).toEqual([1, "/produit/valise"]);
  });

  test("la page revient de la mémoire du navigateur sur l'entrée d'un panneau refermé : sautée", () => {
    mod.fermeAuRetour(() => {})(true);
    for (const f of ecouteurs.pageshow) f({ persisted: false });
    expect(ici).toBe(2);
    for (const f of ecouteurs.pageshow) f({ persisted: true });
    expect(ici).toBe(1);
    for (const f of ecouteurs.pageshow) f({ persisted: true });
    expect(ici).toBe(1);
  });
});
