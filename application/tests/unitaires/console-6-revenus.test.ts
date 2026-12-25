import { describe, expect, test } from "bun:test";
import { bilanRevenus, retardDit, slugsPourEquipe, type BoutiqueRevenus, type DonneesRevenus } from "@/lib/console/revenus";
import { MOT_OUVERTURE } from "@/lib/maintenance";

/* Les revenus : ce que comptent les boutiques ouvertes au public, ce qui
   viendra à l'ouverture, ce qui est en pause. */

const boutique = (slug: string, statut: string, formule: string | null, prix: number | null): BoutiqueRevenus =>
  ({ slug, nom: slug, statut, formule, formule_nom: formule, prix, skanfact: null });
const donnees = (boutiques: BoutiqueRevenus[], prix: (number | null)[] = [49000, 199000]): DonneesRevenus => ({
  formules: [
    { code: "essentiel", nom: "Essentiel", prix: prix[0], actives: 9, en_preparation: 9, suspendues: 9 },
    { code: "complete", nom: "Complète", prix: prix[1], actives: 9, en_preparation: 9, suspendues: 9 },
  ],
  boutiques, skanfact: { reliees: 0, lues: 0, reste: "0", echu: "0", en_retard: 0, lue_le: null },
});

describe("bilanRevenus", () => {
  test("une boutique ouverte pour l'équipe seulement compte à l'ouverture, pas au revenu du mois", () => {
    const v = bilanRevenus(donnees([
      boutique("maymar", "active", "complete", 199000), boutique("chez-nadia", "active", "essentiel", 49000),
      boutique("khelil", "active", "complete", 199000), boutique("menuiserie", "suspendue", "essentiel", 42500),
    ]), new Set(["khelil", "menuiserie"]));
    expect(v).toMatchObject({ ouvertes: 2, payantes: 2, mensuel: 248000, aVenir: 199000, aOuvrir: 1, enPause: 42500, aFixer: 0, sansFormule: 0, aucunPrix: false,
      totaux: { actives: 2, en_preparation: 1, suspendues: 1 } });
    expect(v.formules.map((f) => [f.code, f.actives, f.en_preparation, f.suspendues, f.revenu])).toEqual([["essentiel", 1, 0, 1, 49000], ["complete", 1, 1, 0, 199000]]);
    expect(v.boutiques.filter((b) => b.pour_equipe).map((b) => b.slug)).toEqual(["khelil"]);
  });
  test("des prix à fixer, une boutique sans formule : dits, pas comptés", () => {
    const v = bilanRevenus(donnees([boutique("a", "active", "essentiel", null), boutique("b", "active", null, null), boutique("c", "en_preparation", null, null)], [null, null]), new Set());
    expect(v).toMatchObject({ ouvertes: 2, payantes: 0, mensuel: 0, aVenir: 0, aOuvrir: 1, aFixer: 1, sansFormule: 1, aucunPrix: true });
  });
  test("aucune formule n'a de prix, mais une boutique a le sien : son montant, pas « Prix à fixer »", () => {
    const v = bilanRevenus(donnees([boutique("maymar", "active", "essentiel", 99000)], [null, null]), new Set());
    expect(v).toMatchObject({ payantes: 1, mensuel: 99000, aucunPrix: false });
  });
});

describe("slugsPourEquipe", () => {
  test("seules les pages « Ouverture prochaine » ; une maintenance n'en est pas une", () => {
    expect([...slugsPourEquipe([{ slug: "a", message: MOT_OUVERTURE }, { slug: "b", message: "Inventaire" }, { slug: "c", message: null }])]).toEqual(["a"]);
    expect(slugsPourEquipe(null).size).toBe(0);
  });
});

test("quand un retard se signale, en mots (alpha, console N095)", () => {
  expect(retardDit(15)).toBe("dans « À surveiller » après 15 jours de retard");
  expect(retardDit(1)).toBe("dans « À surveiller » après 1 jour de retard");
  expect(retardDit(0)).toBe("dans « À surveiller » dès le premier jour de retard");
});
