import { describe, expect, test } from "bun:test";
import { etapesPremiersPas } from "@/components/console/PremiersPas";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { SECTIONS, lignesJournal, valeursDe } from "@/lib/gestion/reglages";
import { journalDuGroupe } from "@/lib/gestion/journal";

/* « Puis-je ouvrir le colis avant de payer ? » (clients N077) : le réglage attendait au bas du formulaire des tarifs,
   personne ne le remplissait. La question est dans les premiers pas et dans sa propre carte ; rien ne se répond d'office. */

type Ligne = { cle: string; valeur: unknown };
/** Un client de base qui ne connaît que les réglages de la boutique. */
function base(reglages: Ligne[]) {
  const suite = (table: string) => {
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q, not: () => q, maybeSingle: () => Promise.resolve({ data: null }),
      then: (ok: (x: unknown) => unknown) => Promise.resolve({ data: table === "reglages" ? reglages : null, count: 0 }).then(ok),
    };
    return q;
  };
  return { from: suite, rpc: () => Promise.resolve({ data: null }) } as unknown as Parameters<typeof etapesPremiersPas>[0];
}
const pas = async (reglages: Ligne[]) => {
  const toutes = await etapesPremiersPas(base(reglages), "b", "ocre", false);
  return { cles: toutes.map((e) => e.cle), de: (cle: string) => toutes.find((e) => e.cle === cle) };
};

describe("dans les premiers pas", () => {
  test("posée juste après les frais de livraison, avec le lien de sa carte", async () => {
    const { cles, de } = await pas([]);
    expect(cles.indexOf("colis")).toBe(cles.indexOf("livraison") + 1);
    expect(de("colis")).toMatchObject({ fait: false, geste: "Répondre", href: "/gestion/ocre/reglages/livraison#t-colis" });
    expect(de("colis")?.detail).toContain("dites oui, non, ou rien");
  });

  test("oui, non, ou « ne pas en parler » : trois réponses, et la question ne revient pas", async () => {
    const dit = async (valeur: string) => (await pas([{ cle: "livraison.ouvrir_colis", valeur }])).de("colis");
    expect(await dit("oui")).toMatchObject({ fait: true, detail: "Oui, devant le livreur : votre vitrine le dit." });
    expect(await dit("non")).toMatchObject({ fait: true, detail: "Non, une fois payé : votre vitrine le dit." });
    expect(await dit("non_precise")).toMatchObject({ fait: true, detail: "Vous n'en parlez pas sur la vitrine." });
  });

  test("y répondre ne règle pas les frais de livraison", async () => {
    expect((await pas([{ cle: "livraison.ouvrir_colis", valeur: "oui" }])).de("livraison")?.fait).toBe(false);
    expect((await pas([{ cle: "livraison.frais_fixes_millimes", valeur: 7000 }])).de("livraison")?.fait).toBe(true);
  });

  test("sans paiement au livreur, ou sans commande en ligne, elle ne se pose pas", async () => {
    expect((await pas([{ cle: "paiement.cod_actif", valeur: false }])).cles).not.toContain("colis");
    expect((await pas([{ cle: "vitrine.site_vitrine", valeur: true }])).cles).not.toContain("colis");
  });
});

describe("dans l'écran Livraison", () => {
  test("sa carte à elle : le formulaire des tarifs ne l'emporte plus sans qu'on l'ait vue", () => {
    expect(SECTIONS.livraison.map((c) => c.cle)).not.toContain("livraison.ouvrir_colis");
    expect(lienReglages("ocre", "colis")).toBe("/gestion/ocre/reglages/livraison#t-colis");
    const f = new FormData();
    f.set("livraison.ouvrir_colis", "non");
    expect(valeursDe("colis", f, () => true)).toEqual({ "livraison.ouvrir_colis": "non" });
    // Rien de coché : rien ne s'enregistre à sa place.
    expect(valeursDe("colis", new FormData(), () => true)).toEqual({});
  });

  test("le journal de la page la suit, et dit d'où l'on part", () => {
    expect(journalDuGroupe("livraison").p_cles).toContain("livraison.ouvrir_colis");
    const ligne = (avant: unknown, apres: unknown) => lignesJournal(
      { action: "reglages.modifier", cible: null, avant: { "livraison.ouvrir_colis": avant }, apres: { "livraison.ouvrir_colis": apres } } as unknown as Parameters<typeof lignesJournal>[0], new Map(), new Map());
    expect(ligne(null, "oui")).toEqual(["Ouvrir le colis avant de payer : pas encore dit → oui, devant le livreur"]);
    expect(ligne("oui", "non_precise")).toEqual(["Ouvrir le colis avant de payer : oui, devant le livreur → ne pas en parler"]);
    expect(ligne("non_precise", "non")).toEqual(["Ouvrir le colis avant de payer : ne pas en parler → non, une fois payé"]);
  });
});
