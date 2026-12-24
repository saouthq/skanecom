import { describe, expect, test } from "bun:test";
import type { Role } from "@/lib/console/session";
import { fonctionsTrouvees, rayonsTrouves } from "@/lib/gestion/palette";

/* La loupe du backoffice trouve une fonction par ses mots (lib/gestion/palette.ts). */

const BASE = "/gestion/chez-nadia";
const cherche = (q: string, fermes: Record<string, { nom: string } | null> = {}) => fonctionsTrouvees(q, BASE, fermes);

describe("fonctionsTrouvees", () => {
  test("« avoir » mène aux commandes, d'où l'on rend en avoir", () => {
    expect(cherche("avoir").some((f) => f.titre.startsWith("Rendre en avoir"))).toBe(true);
  });
  test("« promotion », ouverte : ses écrans", () => {
    expect(cherche("promotion").map((f) => [f.titre, f.href, f.detail])).toEqual([
      ["Codes promo", `${BASE}/promotions`, undefined], ["Prix barrés d'un rayon", `${BASE}/promotions/prix-barres`, undefined], ["Packs", `${BASE}/promotions/packs`, undefined],
    ]);
  });
  test("hors de la formule : avec laquelle elle vient, et le chemin de l'abonnement", () => {
    const [f] = cherche("Promotions", { "module.promotions": { nom: "Pro" } });
    expect(f).toEqual({ groupe: "Fonctions", icone: "cle", titre: "Codes promo", href: `${BASE}/abonnement#droit-module.promotions`, detail: "Vient avec la formule Pro" });
    expect(cherche("devis", { "module.devis": null })[0].detail).toBe("SkanEcom l'ouvre sur demande");
  });
  test("les accents, le pluriel, plusieurs mots ; un début suffit", () => {
    expect(cherche("soldes")[0].titre).toBe("Prix barrés d'un rayon");
    expect(cherche("prix barrés")[0].titre).toBe("Prix barrés d'un rayon");
    expect(cherche("mot de passe").map((f) => f.titre)).toEqual(["Inviter quelqu'un dans l'équipe"]);
    expect(cherche("livrai").map((f) => f.titre)).toEqual(["Tarifs et zones de livraison"]);
    expect(cherche("RNE")[0].href).toBe(`${BASE}/reglages/legal`);
  });
  test("le registre des factures, le mois en argent, SkanFact : seulement à qui l'ouvre", () => {
    const titres = (q: string, role: Role) => fonctionsTrouvees(q, BASE, {}, role).map((f) => f.titre);
    const ouvre = ["proprietaire", "admin", "lecture", "comptable"] as const, renvoie = ["confirmateur", "preparateur", "vendeur"] as const;
    for (const [q, titre] of [["facture", "Vos factures et avoirs"], ["benefice", "Le mois en argent (ce qu'il reste)"], ["skanfact", "Factures automatiques (SkanFact)"]]) {
      for (const r of ouvre) expect(titres(q, r)).toContain(titre);
      for (const r of renvoie) expect(titres(q, r)).not.toContain(titre);
    }
    // Les réglages, eux, s'ouvrent grisés : rien à cacher.
    expect(titres("facture", "confirmateur")).toContain("Timbre et mention des factures");
  });
  test("cinq au plus ; un nom de client ne trouve rien", () => {
    expect(cherche("pr").length).toBeLessThanOrEqual(5);
    expect(cherche("Yosra")).toEqual([]);
    expect(cherche("a")).toEqual([]);
  });
});

describe("rayonsTrouves — « bijoux » : rien (alpha, Nadia N083)", () => {
  const rayons = [
    { id: "f", nom: "Femme", parent_id: null, actif: true, produits: 0 },
    { id: "r", nom: "Robes d'été", parent_id: "f", actif: true, produits: 6 },
    { id: "b", nom: "Bijoux", parent_id: null, actif: false, produits: 1 },
  ];
  const cherche = (q: string) => rayonsTrouves(q, "/gestion/selma/produits/rayons", rayons);
  test("le rayon, sous son parent, avec ce qu'il contient", () => {
    expect(cherche("bijou")).toEqual([{ groupe: "Rayons", icone: "boutique", href: "/gestion/selma/produits/rayons#rayon-b", titre: "Bijoux", detail: "1 produit · masqué" }]);
    expect(cherche("robe ete")[0]).toMatchObject({ titre: "Femme › Robes d'été", detail: "6 produits" });
  });
  test("un mot qui n'y est pas, ou une lettre : rien", () => {
    expect(cherche("robe hiver")).toEqual([]);
    expect(cherche("b")).toEqual([]);
  });
});
