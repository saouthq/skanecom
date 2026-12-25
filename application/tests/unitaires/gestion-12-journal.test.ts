import { describe, expect, test } from "bun:test";
import { journalDuGroupe, phrasesDuJournal, signatureDuJournal, vueJournal, type LigneDuJournal } from "@/lib/gestion/journal";
import { groupeDe, GROUPES } from "@/lib/gestion/reglages-ecrans";
import { SECTIONS } from "@/lib/gestion/reglages";

/* Le journal de la boutique (lib/gestion/journal.ts) : ce que chaque page y lit, ses phrases, ses signatures. */

const ligne = (l: Partial<LigneDuJournal>): LigneDuJournal => ({ id: 1, le: "2026-12-28T08:00:00Z", action: "reglages.modifier", cible: null, avant: null, apres: null, qui: "membre", auteur: null, ...l });
const NOMS = { zones: new Map<string, string>(), gouvernorats: new Map([["11", "Tunis"]]) };
const lit = (l: Partial<LigneDuJournal>) => phrasesDuJournal(ligne(l), NOMS).map((x) => x.replace(/[\u00a0\u202f]/g, " "));

describe("ce qu'une page demande", () => {
  test("ses clés, et les gestes qui vont avec", () => {
    expect(journalDuGroupe("legal").p_cles).toContain("legal.raison_sociale");
    expect(journalDuGroupe("legal").p_genres).toEqual([]);
    expect(journalDuGroupe("livraison").p_genres).toContain("reglages.zone");
    // Les zones, les tranches et le retrait vivent sur la page Livraison.
    // La TVA se dit à côté des factures (console N100).
    expect(journalDuGroupe("stock").p_cles).toContain("stock.lieux");
    expect(journalDuGroupe("legal").p_cles).toEqual(expect.arrayContaining(["catalogue.tva_defaut", "facture.timbre_millimes"]));
  });
  test("chaque réglage se retrouve sur une page, une seule fois", () => {
    const toutes = GROUPES.flatMap((g) => journalDuGroupe(g.cle).p_cles);
    const attendues = Object.entries(SECTIONS).flatMap(([s, champs]) => (groupeDe(s) ? champs.map((c) => c.cle) : []));
    expect(toutes.length).toBe(attendues.length);
  });
});

describe("la vue", () => {
  test("tout par défaut ; les autres rôles n'ont que les réglages", () => {
    expect(vueJournal(undefined, true)).toBe("tout");
    expect(vueJournal("skanecom", true)).toBe("skanecom");
    expect(vueJournal("autre", true)).toBe("tout");
    expect(vueJournal("skanecom", false)).toBe("reglages");
  });
});

describe("les phrases", () => {
  test("un réglage, un geste de SkanEcom, une promotion", () => {
    expect(lit({ apres: { "stock.seuil_alerte": 4 }, avant: { "stock.seuil_alerte": 3 } })).toEqual(["Alerte de stock bas : à 3 pièces → à 4 pièces"]);
    expect(lit({ action: "module.activer", cible: "promotions" })).toEqual(["Module activé : Promotions"]);
    expect(lit({ action: "soldes.lancer", cible: "x", apres: { nom: "Réveillon", pourcentage: 15 } })).toEqual(["Prix barrés lancés : « Réveillon », −15 %"]);
    expect(lit({ action: "soldes.terminer", cible: "x", apres: { nom: "Réveillon" } })).toEqual(["Prix barrés terminés : « Réveillon »"]);
    expect(lit({ action: "domaine.retirer", cible: null })).toHaveLength(1);
  });
  test("ce que l'assistance a touché pendant son accès", () => {
    const article = (avant: LigneDuJournal["avant"], apres: LigneDuJournal["apres"], cible: string | null = "Pull") => lit({ action: "support.article", cible, avant, apres })[0];
    expect(article({ prix_millimes: 180_000, publie: true, prix_barre_millimes: null, description_fr: "a", inconnue: 1 }, { geste: "modifie", prix_millimes: 175_000, publie: false, prix_barre_millimes: 190_000, stock: 1200, description_fr: "b", inconnue: 2 }))
      .toBe("Article changé par l'assistance : Pull : prix 180,000 → 175,000, en vitrine oui → non, prix barré vide → 190,000, stock vide → 1 200, description");
    expect(article(null, { geste: "cree" })).toBe("Article changé par l'assistance : Pull : ajouté");
    expect(article(null, { geste: "retire" })).toBe("Article changé par l'assistance : Pull : retiré");
    expect(article(null, { geste: "modifie", nombre: 12 }, null)).toBe("Article changé par l'assistance : 12 d'un coup");
    expect(lit({ action: "support.ouvert", cible: "admin" })).toEqual(["Accès support ouvert : Agir comme un administrateur"]);
  });
});

describe("la signature", () => {
  const nomDe = (qui: string | null) => (qui === "nadia@chez.test" ? "Nadia" : qui);
  test("le membre par son nom, SkanEcom sans l'adresse de son employé, une tâche de fond par personne", () => {
    expect(signatureDuJournal(ligne({ auteur: "nadia@chez.test" }), nomDe)).toBe("Nadia");
    expect(signatureDuJournal(ligne({ auteur: null }), nomDe)).toBe("Un membre de l'équipe");
    expect(signatureDuJournal(ligne({ qui: "skanecom", auteur: null }), nomDe)).toBe("SkanEcom");
    expect(signatureDuJournal(ligne({ qui: "systeme", apres: { d_office: true } }), nomDe)).toBe("À l'heure prévue, tout seul");
    expect(signatureDuJournal(ligne({ qui: "systeme" }), nomDe)).toBe("Automatique");
  });
});
