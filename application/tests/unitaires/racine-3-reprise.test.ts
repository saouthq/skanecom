import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { feuilleARouvrir, noteReprise, reprends } from "@/lib/reprise";

/* Un DOM réduit à ce que la reprise touche : des éléments (id, attributs,
   parent), contains/closest/querySelector, focus, <details>.open,
   document.activeElement et CSS.escape. Le temps est figé pour lire le
   délai de dix secondes. */

class FauxElement {
  id = "";
  type = "";
  value = "";
  open = false;
  parent: FauxElement | null = null;
  enfants: FauxElement[] = [];
  focus_: unknown[] = [];
  private attributs = new Map<string, string>();
  constructor(
    public tagName: string,
    attributs: Record<string, string> = {},
  ) {
    for (const [k, v] of Object.entries(attributs)) {
      if (k === "id") this.id = v;
      else if (k === "type") this.type = v;
      else if (k === "value") this.value = v;
      this.attributs.set(k, v);
    }
  }
  getAttribute(nom: string) {
    return this.attributs.get(nom) ?? null;
  }
  ajoute(...enfants: FauxElement[]) {
    for (const e of enfants) {
      e.parent = this;
      this.enfants.push(e);
    }
    return this;
  }
  contains(autre: unknown): boolean {
    for (let e = autre as FauxElement | null; e; e = e.parent) if (e === this) return true;
    return false;
  }
  private correspond(selecteur: string): boolean {
    const sansEchappement = (s: string) => s.replace(/\\(.)/g, "$1");
    if (selecteur.startsWith("#")) return this.id === sansEchappement(selecteur.slice(1));
    const m = /^([a-z]*)((?:\[[^\]]+\])*)$/.exec(selecteur);
    if (!m) throw new Error(`sélecteur non pris en charge : ${selecteur}`);
    if (m[1] && m[1] !== this.tagName.toLowerCase()) return false;
    for (const [, nom, valeur] of m[2].matchAll(/\[([\w-]+)(?:="((?:\\.|[^"])*)")?\]/g)) {
      const reel = nom === "type" ? this.type : nom === "value" ? this.value : this.getAttribute(nom);
      if (valeur === undefined ? reel === null : reel !== sansEchappement(valeur)) return false;
    }
    return true;
  }
  closest(selecteur: string): FauxElement | null {
    for (let e: FauxElement | null = this; e; e = e.parent) if (e.correspond(selecteur)) return e;
    return null;
  }
  querySelector<T>(selecteur: string): T | null {
    for (const e of this.enfants) {
      if (e.correspond(selecteur)) return e as T;
      const dedans = e.querySelector<T>(selecteur);
      if (dedans) return dedans;
    }
    return null;
  }
  focus(options?: unknown) {
    this.focus_.push(options);
  }
}
class FauxInput extends FauxElement {}
class FauxBouton extends FauxElement {}

const el = (tag: string, attributs: Record<string, string> = {}) =>
  tag === "INPUT" ? new FauxInput(tag, attributs) : tag === "BUTTON" ? new FauxBouton(tag, attributs) : new FauxElement(tag, attributs);

const g = globalThis as unknown as Record<string, unknown>;
const NOMS = ["window", "document", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "CSS"] as const;
const avant = Object.fromEntries(NOMS.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const doc = { activeElement: null as FauxElement | null };
let maintenant = Date.parse("2026-11-02T10:00:00.000Z");
const avance = (ms: number) => setSystemTime(new Date((maintenant += ms)));

beforeAll(() => {
  g.window = {};
  g.document = doc;
  g.HTMLElement = FauxElement;
  g.HTMLInputElement = FauxInput;
  g.HTMLButtonElement = FauxBouton;
  g.CSS = { escape: (s: string) => s.replace(/[^a-zA-Z0-9_ -￿-]/g, "\\$&") };
});
afterAll(() => {
  for (const nom of NOMS) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
  setSystemTime();
});
beforeEach(() => {
  avance(60_000);
  // Ce qu'un test a noté ne passe pas au suivant : une reprise notée puis consommée.
  noteReprise("vider", el("FORM"));
  reprends("vider", el("FORM"));
  doc.activeElement = null;
});

/** Une liste de filtres : un formulaire avec ses cases, son tri, son bouton. */
function liste() {
  const racine = el("FORM");
  const taille = el("INPUT", { id: "taille-m", name: "taille", type: "checkbox", value: "M" });
  const couleur = el("INPUT", { name: "couleur", type: "checkbox", value: "Bleu marine" });
  const autreCouleur = el("INPUT", { name: "couleur", type: "checkbox", value: "Noir" });
  const recherche = el("INPUT", { name: "q", type: "search" });
  const tri = el("SELECT", { name: "tri" });
  const envoyer = el("BUTTON", { type: "submit" });
  const lien = el("A");
  racine.ajoute(taille, couleur, autreCouleur, recherche, tri, envoyer, lien);
  return { racine, taille, couleur, autreCouleur, recherche, tri, envoyer, lien };
}

describe("reprends — le focus rendu à l'élément retenu", () => {
  test("l'élément actif (par son id) retrouve le focus dans la nouvelle liste, sans faire défiler", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.taille;
    noteReprise("filtres", ancienne.racine);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toEqual([{ preventScroll: true }]);
  });

  test("une case cochée sans id se retrouve par son nom ET sa valeur", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.couleur;
    noteReprise("filtres", ancienne.racine);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.couleur.focus_).toHaveLength(1);
    expect(nouvelle.autreCouleur.focus_).toHaveLength(0);
  });

  test("un champ nommé (recherche, tri) se retrouve par son nom", () => {
    for (const cle of ["recherche", "tri"] as const) {
      const ancienne = liste();
      doc.activeElement = ancienne[cle];
      noteReprise("filtres", ancienne.racine);
      const nouvelle = liste();
      reprends("filtres", nouvelle.racine);
      expect(nouvelle[cle].focus_).toHaveLength(1);
    }
  });

  test("le bouton d'envoi, sans id ni nom, se retrouve comme bouton d'envoi", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.envoyer;
    noteReprise("filtres", ancienne.racine);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.envoyer.focus_).toHaveLength(1);
  });

  test("Safari ne donne pas le focus à une case cochée à la souris : l'élément déclencheur est retenu", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.recherche;
    noteReprise("filtres", ancienne.racine, ancienne.taille);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toHaveLength(1);
    expect(nouvelle.recherche.focus_).toHaveLength(0);
  });

  test("un déclencheur qui n'est pas un élément laisse l'élément actif décider", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.tri;
    noteReprise("filtres", ancienne.racine, { type: "change" } as unknown as EventTarget);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.tri.focus_).toHaveLength(1);
  });

  test("un élément actif hors de la liste n'est pas retenu", () => {
    const ancienne = liste();
    doc.activeElement = el("INPUT", { id: "taille-m" });
    noteReprise("filtres", ancienne.racine);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toHaveLength(0);
  });

  test("un élément sans moyen d'être retrouvé (un lien sans id) : aucun focus forcé", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.lien;
    noteReprise("filtres", ancienne.racine);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    for (const e of nouvelle.racine.enfants) expect(e.focus_).toHaveLength(0);
  });

  test("l'élément disparu de la nouvelle liste : rien ne lève", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.taille;
    noteReprise("filtres", ancienne.racine);
    expect(() => reprends("filtres", el("FORM"))).not.toThrow();
  });

  test("un id à caractères spéciaux est échappé et retrouvé", () => {
    const ancienne = el("FORM").ajoute(el("INPUT", { id: "prix:max" }));
    doc.activeElement = ancienne.enfants[0];
    noteReprise("filtres", ancienne);
    const cible = el("INPUT", { id: "prix:max" });
    reprends("filtres", el("FORM").ajoute(cible));
    expect(cible.focus_).toHaveLength(1);
  });
});

describe("reprends — une seule fois, pour la bonne zone, dans les dix secondes", () => {
  test("la reprise est consommée : un second montage ne reprend rien", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.taille;
    noteReprise("filtres", ancienne.racine);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toHaveLength(1);
  });

  test("une autre zone ne prend pas la reprise, et ne la consomme pas", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.taille;
    noteReprise("filtres", ancienne.racine);
    const autre = liste();
    reprends("tri-mobile", autre.racine);
    expect(autre.taille.focus_).toHaveLength(0);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toHaveLength(1);
  });

  test("sans racine au montage, rien n'est repris ni consommé", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.taille;
    noteReprise("filtres", ancienne.racine);
    reprends("filtres", null);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toHaveLength(1);
  });

  test("au-delà de dix secondes, la reprise est périmée (et consommée)", () => {
    const ancienne = liste();
    doc.activeElement = ancienne.taille;
    noteReprise("filtres", ancienne.racine);
    avance(10_001);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toHaveLength(0);
  });

  test("sans racine à la note, rien n'est retenu", () => {
    noteReprise("filtres", null);
    const nouvelle = liste();
    reprends("filtres", nouvelle.racine);
    expect(nouvelle.taille.focus_).toHaveLength(0);
  });
});

describe("les feuilles qui se rouvrent", () => {
  test("un tiroir marqué data-feuille doit se rouvrir après un filtre coché dedans", () => {
    const tiroir = el("DIV", { "data-feuille": "filtres-mobile" });
    const { racine, taille } = liste();
    tiroir.ajoute(racine);
    noteReprise("filtres", racine, taille);
    expect(feuilleARouvrir("filtres-mobile")).toBe(true);
    expect(feuilleARouvrir("filtres-mobile")).toBe(true); // ne consomme rien
    expect(feuilleARouvrir("tri-mobile")).toBe(false);
  });

  test("hors d'un tiroir, aucune feuille à rouvrir", () => {
    const { racine, taille } = liste();
    noteReprise("filtres", racine, taille);
    expect(feuilleARouvrir("filtres-mobile")).toBe(false);
  });

  test("le tiroir ne se rouvre plus après dix secondes", () => {
    const tiroir = el("DIV", { "data-feuille": "filtres-mobile" });
    const { racine, taille } = liste();
    tiroir.ajoute(racine);
    noteReprise("filtres", racine, taille);
    avance(9_999);
    expect(feuilleARouvrir("filtres-mobile")).toBe(true);
    avance(2);
    expect(feuilleARouvrir("filtres-mobile")).toBe(false);
  });

  test("rien de noté : aucune feuille à rouvrir", () => {
    expect(feuilleARouvrir("filtres-mobile")).toBe(false);
  });

  test("au rendu serveur (sans window), aucune feuille à rouvrir", () => {
    const tiroir = el("DIV", { "data-feuille": "filtres-mobile" });
    const { racine, taille } = liste();
    tiroir.ajoute(racine);
    noteReprise("filtres", racine, taille);
    const w = g.window;
    delete g.window;
    try {
      expect(feuilleARouvrir("filtres-mobile")).toBe(false);
    } finally {
      g.window = w;
    }
  });

  test("une liste dans un <details> : le <details> de la nouvelle liste est rouvert", () => {
    const ancienneFeuille = el("DETAILS");
    const ancienne = liste();
    ancienneFeuille.ajoute(ancienne.racine);
    noteReprise("filtres", ancienne.racine, ancienne.taille);
    const nouvelleFeuille = el("DETAILS");
    const nouvelle = liste();
    nouvelleFeuille.ajoute(nouvelle.racine);
    reprends("filtres", nouvelle.racine);
    expect(nouvelleFeuille.open).toBe(true);
    expect(nouvelle.taille.focus_).toHaveLength(1);
  });

  test("hors d'un <details> à la note, le <details> de la nouvelle liste reste fermé", () => {
    const ancienne = liste();
    noteReprise("filtres", ancienne.racine, ancienne.taille);
    const nouvelleFeuille = el("DETAILS");
    const nouvelle = liste();
    nouvelleFeuille.ajoute(nouvelle.racine);
    reprends("filtres", nouvelle.racine);
    expect(nouvelleFeuille.open).toBe(false);
  });

  test("noté dans un <details>, monté hors de tout <details> : rien ne lève", () => {
    const feuille = el("DETAILS");
    const ancienne = liste();
    feuille.ajoute(ancienne.racine);
    noteReprise("filtres", ancienne.racine, ancienne.taille);
    const nouvelle = liste();
    expect(() => reprends("filtres", nouvelle.racine)).not.toThrow();
    expect(nouvelle.taille.focus_).toHaveLength(1);
  });
});
