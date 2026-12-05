import { describe, expect, test } from "bun:test";
import { NIVEAUX_ANNONCE, type AnnonceBoutique, type NiveauAnnonce } from "@/lib/console/annonces";

/* Les annonces de SkanEcom aux équipes des boutiques : trois niveaux, chacun
   son titre et son aide (le formulaire de la console les propose). */

describe("NIVEAUX_ANNONCE — les trois niveaux d'une annonce", () => {
  test("il y a exactement trois niveaux : information, nouveauté, maintenance", () => {
    expect(Object.keys(NIVEAUX_ANNONCE)).toEqual(["info", "nouveaute", "maintenance"]);
  });

  test("chaque niveau a son titre accentué, tel que l'équipe le lit", () => {
    expect(NIVEAUX_ANNONCE.info.titre).toBe("Information");
    expect(NIVEAUX_ANNONCE.nouveaute.titre).toBe("Nouveauté");
    expect(NIVEAUX_ANNONCE.maintenance.titre).toBe("Maintenance");
  });

  test("chaque aide est une phrase finie (point final), non vide", () => {
    for (const n of Object.keys(NIVEAUX_ANNONCE) as NiveauAnnonce[]) {
      expect(NIVEAUX_ANNONCE[n].aide.length).toBeGreaterThan(10);
      expect(NIVEAUX_ANNONCE[n].aide.endsWith(".")).toBe(true);
    }
  });

  test("une annonce reçue par une boutique trouve toujours le titre de son niveau", () => {
    const a: AnnonceBoutique = { id: 1, titre: "Coupure dimanche", texte: "De 2 h à 3 h.", niveau: "maintenance", lien: null };
    expect(NIVEAUX_ANNONCE[a.niveau].titre).toBe("Maintenance");
  });
});
