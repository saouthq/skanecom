import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { SUJET_OUVERTURE, aFaireMaintenant } from "@/lib/console/ouverture";
import type { EtapeBrute } from "@/lib/console/mise-en-place";
import type { Vigilance } from "@/lib/console/pilotage";

/* « À faire maintenant », en tête de la fiche d'une boutique (alpha, console N097 et N098). */

const signal = (genre: string, v: Partial<Vigilance> = {}): Vigilance => ({
  cle: `b1:${genre}`, type: genre, niveau: "attention", boutique: null, href: `/vers/${genre}`, texte: `le signal ${genre}`, ...v,
});
const etape = (cle: EtapeBrute["cle"], fait: boolean): EtapeBrute => ({ cle, fait, manuelle: false, le: null });
const FINI = [etape("catalogue", true), etape("legal", true)];
const faire = (x: Partial<Parameters<typeof aFaireMaintenant>[0]> = {}) =>
  aFaireMaintenant({ slug: "dar-rim", statut: "active", signaux: [], etapes: FINI, enCours: [], pourEquipe: false, ...x });

describe("elle n'est pas encore ouverte au public", () => {
  const demande = signal("ouverture", { texte: "demande l'ouverture au public depuis 2 h", href: "/assistance/14" });
  test("elle le demande : c'est la première chose dite, quoi qu'il y ait d'autre", () => {
    expect(faire({ pourEquipe: true, signaux: [demande] })).toEqual({
      niveau: "attention", href: "/assistance/14", geste: "Voir sa demande",
      texte: "elle demande l'ouverture au public depuis 2 h. Regardez sa boutique, puis « Ouvrir au public », en haut de cette page.",
    });
    const deux = faire({ statut: "en_preparation", signaux: [signal("panne", { niveau: "urgent" }), demande, signal("conditions"), signal("preparation", { niveau: "info" })] });
    expect(deux.texte).toContain("elle demande l'ouverture");
    expect(deux.texte).toContain("« Ouvrir la boutique », en haut de cette page (et 2 autres signaux plus bas).");
  });
  test("elle ne demande rien : on ne dit pas qu'elle « tourne »", () => {
    expect(faire({ pourEquipe: true })).toEqual({ niveau: "info",
      texte: "elle n'est pas encore ouverte au public, son équipe seule la voit. Tout est prêt : « Ouvrir au public », en haut de cette page." });
    expect(faire({ pourEquipe: true, etapes: [etape("catalogue", false)] })).toEqual({ niveau: "info", href: "#t-mise-en-place", geste: "La mise en place",
      texte: "elle n'est pas encore ouverte au public, son équipe seule la voit. L'étape suivante : catalogue." });
  });
  test("en préparation : l'étape suivante", () => {
    expect(faire({ statut: "en_preparation", etapes: [etape("catalogue", true), etape("legal", false)] }).texte)
      .toBe("informations légales, l'étape suivante de sa mise en place.");
  });
});

describe("le reste", () => {
  test("le signal le plus pressant, et combien d'autres : « signal », « signaux » (alpha, console N103)", () => {
    expect(faire({ signaux: [signal("a")] })).toEqual({ niveau: "attention", texte: "le signal a", href: "/vers/a", geste: "Voir", appeler: false });
    expect(faire({ signaux: [signal("a"), signal("b")] }).texte).toBe("le signal a (et 1 autre signal plus bas)");
    expect(faire({ signaux: [signal("a"), signal("b"), signal("c")] }).texte).toBe("le signal a (et 2 autres signaux plus bas)");
  });
  test("des commandes en attente : appeler le commerçant, ou entrer l'aider", () => {
    expect(faire({ signaux: [signal("attente")] })).toMatchObject({ geste: "Entrer l'aider", appeler: true, href: "/vers/attente" });
    expect(faire({ signaux: [signal("arret")] }).href).toStartWith("/boutiques/dar-rim/support?motif=");
  });
  test("ouverte sans un produit à vendre ; fermée ou suspendue avec des commandes à finir", () => {
    expect(faire({ etapes: [etape("catalogue", false)] })).toMatchObject({ niveau: "attention", href: "/boutiques/dar-rim/import" });
    const fermee = faire({ statut: "fermee", signaux: [signal("reste")], enCours: ["2 commandes à confirmer", "3 colis en route"] });
    expect(fermee).toMatchObject({ niveau: "attention", appeler: true, texte: "fermée, avec 2 commandes à confirmer et 3 colis en route : son équipe doit les finir." });
    expect(faire({ statut: "suspendue", enCours: ["1 commande à préparer"] }).texte).toStartWith("suspendue, avec 1 commande à préparer");
  });
  test("rien à faire", () => {
    expect(faire()).toEqual({ niveau: "calme", texte: "rien ne presse, la boutique tourne." });
    expect(faire({ statut: "suspendue" }).texte).toContain("rien d'autre n'attend");
    expect(faire({ statut: "fermee" }).texte).toContain("plus aucune commande");
  });
});

test("la base cherche le même sujet de ticket que celui que le bouton propose", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20260929135854_ouverture_demandee_et_matricule.sql", import.meta.url), "utf8");
  expect(sql).toContain(`t.sujet = '${SUJET_OUVERTURE}'`);
});
