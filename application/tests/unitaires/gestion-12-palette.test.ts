import { describe, expect, test } from "bun:test";
import { fonctionsTrouvees } from "@/lib/gestion/palette";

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
  test("cinq au plus ; un nom de client ne trouve rien", () => {
    expect(cherche("pr").length).toBeLessThanOrEqual(5);
    expect(cherche("Yosra")).toEqual([]);
    expect(cherche("a")).toEqual([]);
  });
});
