import { describe, expect, test } from "bun:test";
import { etapesPremiersPas } from "@/components/console/PremiersPas";
import { GROUPES, lienReglages } from "@/lib/gestion/reglages-ecrans";
import { refusDe, valeursDe } from "@/lib/gestion/reglages";
import { sansTvaDit } from "@/lib/gestion/factures";
import { detailEtape } from "@/lib/console/mise-en-place";
import { TVA_A_DIRE, etatTva } from "@/lib/tva";

/* « Facturez-vous la TVA ? » (console N100) : rien ne prévenait avant la première facture, partie sans TVA. La
   question est dans les premiers pas et à côté des factures ; « non » est une réponse, « à choisir » n'en est pas une. */

const lit = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

/** Un client de base qui ne connaît que ce que les premiers pas demandent. */
function base(reglages: { cle: string; valeur: unknown }[], articlesAvecTaux = 0) {
  const suite = (table: string) => {
    let taux = false;
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: null }),
      not: (colonne: string) => { taux = colonne === "tva"; return q; },
      then: (ok: (x: unknown) => unknown) => Promise.resolve({ data: table === "reglages" ? reglages : null, count: taux ? articlesAvecTaux : 0 }).then(ok),
    };
    return q;
  };
  return { from: suite, rpc: () => Promise.resolve({ data: null }) } as unknown as Parameters<typeof etapesPremiersPas>[0];
}
const etape = async (reglages: { cle: string; valeur: unknown }[], articles = 0) => {
  const toutes = await etapesPremiersPas(base(reglages, articles), "b", "ocre", false);
  return { toutes: toutes.map((e) => e.cle), tva: toutes.find((e) => e.cle === "tva") };
};

describe("dans les premiers pas", () => {
  test("la question est posée avant de demander l'ouverture, avec son lien", async () => {
    const { toutes, tva } = await etape([]);
    expect(toutes.indexOf("tva")).toBe(toutes.indexOf("legal") + 1);
    expect(toutes.indexOf("ouvrir")).toBe(toutes.length - 1);
    expect(tva?.titre).toBe("Facturez-vous la TVA ?");
    expect(tva?.fait).toBe(false);
    expect(tva?.href).toBe("/gestion/ocre/reglages/legal#t-tva");
  });
  test("« non » y répond, comme un taux, ou des articles qui portent le leur", async () => {
    expect((await etape([{ cle: "catalogue.tva_defaut", valeur: "" }])).tva).toMatchObject({ fait: true, detail: "Sans TVA." });
    expect(lit((await etape([{ cle: "catalogue.tva_defaut", valeur: "19" }])).tva!.detail)).toBe("TVA à 19 %.");
    expect((await etape([], 3)).tva).toMatchObject({ fait: true, detail: "TVA au taux posé sur vos articles." });
  });
});

describe("dans les réglages", () => {
  test("elle est à côté des factures, plus sous « Stock et achats »", () => {
    expect(lienReglages("ocre", "tva")).toBe("/gestion/ocre/reglages/legal#t-tva");
    expect(GROUPES.find((g) => g.cle === "stock")?.description).not.toContain("TVA");
    expect(GROUPES.find((g) => g.cle === "legal")?.description).toContain("TVA");
  });
  test("« à choisir » n'est pas pris pour « non »", () => {
    const f = new FormData();
    f.set("catalogue.tva_defaut", TVA_A_DIRE);
    expect(refusDe("tva", f, () => true)).toEqual([{ cle: "catalogue.tva_defaut", refus: "Choisissez votre réponse : oui, à quel taux, ou non." }]);
    f.set("catalogue.tva_defaut", "");
    expect(valeursDe("tva", f, () => true)).toEqual({ "catalogue.tva_defaut": "" });
  });
  test("où en est la réponse", () => {
    expect([etatTva(null, 0), etatTva("", 0), lit(etatTva("0", 0)), etatTva("", 2)]).toEqual(["TVA à dire", "Sans TVA", "TVA à 0 % (exonéré)", "TVA au taux posé sur vos articles"]);
    // Un article sur quatre : les autres partent sans TVA, on ne dit pas « chaque article ».
    expect([etatTva(null, 1, 4), etatTva("", 3, 4), etatTva(null, 4, 4), lit(etatTva("19", 1, 4))]).toEqual(["TVA sur 1 article sur 4", "TVA sur 3 articles sur 4", "TVA au taux posé sur vos articles", "TVA à 19 %"]);
  });
});

describe("sur la carte Facture d'une commande", () => {
  const dit = (tva_dite: boolean, tva_ailleurs: boolean, sans_tva = true) => sansTvaDit({ sans_tva, tva_dite, tva_ailleurs });
  test("la question attend : à répondre avant de faire celle-ci, la première ou la centième", () => {
    expect(dit(false, false)).toMatchObject({ attention: true, geste: "Répondre" });
    expect(dit(false, false)?.phrase).toBe("Facturez-vous la TVA ? Répondez avant de faire cette facture : pour l'instant, elle part sans TVA.");
  });
  test("d'autres articles portent un taux : on ne dit pas que la boutique n'en facture pas", () => {
    expect(dit(true, true)).toMatchObject({ attention: true, geste: "Vérifier" });
    expect(dit(true, true)?.phrase).not.toContain("votre boutique n'en facture pas");
  });
  test("« non » partout : dit, sans alerter ; avec un taux, rien à dire", () => {
    expect(dit(true, false)).toEqual({ attention: false, phrase: "Sans TVA : votre boutique n'en facture pas.", geste: "Changer" });
    expect(dit(true, true, false)).toBeNull();
  });
});

describe("à la mise en place (console)", () => {
  const legal = (detail: Record<string, unknown>) => detailEtape({ cle: "legal", manuelle: false, fait: true, detail } as unknown as Parameters<typeof detailEtape>[0]);
  test("SkanEcom voit qu'elle n'a pas répondu, avant d'ouvrir", () => {
    expect(legal({ manquants: [], tva_dite: false })).toBe("Complètes : les pages légales de la vitrine les reprennent. Reste à savoir si elle facture la TVA.");
    expect(legal({ manquants: [], tva_dite: true })).not.toContain("TVA");
  });
});
