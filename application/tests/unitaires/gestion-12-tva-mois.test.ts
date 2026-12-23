import { describe, expect, test } from "bun:test";
import { duMois, moisDeTva } from "@/lib/gestion/tva-mois";

/* La TVA du mois (alpha, Mourad N053) : le mois demandé, ses bornes, ses voisins. */

describe("moisDeTva", () => {
  test("le mois en cours par défaut : il n'est pas fini, il n'a pas de suivant", () => {
    expect(moisDeTva(undefined, "2026-12-23")).toEqual({ cle: "2026-12", nom: "décembre 2026", du: "2026-12-01", au: "2026-12-31", avant: "2026-11", apres: null, enCours: true });
  });
  test("un mois passé, février bissextile, les années voisines", () => {
    expect(moisDeTva("2026-11", "2026-12-23")).toMatchObject({ du: "2026-11-01", au: "2026-11-30", avant: "2026-10", apres: "2026-12", enCours: false });
    expect(moisDeTva("2028-02", "2028-05-01")).toMatchObject({ au: "2028-02-29" });
    expect(moisDeTva("2026-01", "2026-12-23")).toMatchObject({ avant: "2025-12", apres: "2026-02" });
    expect(moisDeTva("2025-12", "2026-12-23")).toMatchObject({ avant: "2025-11", apres: "2026-01" });
  });
  test("illisible ou dans l'avenir : le mois en cours", () => {
    for (const m of ["", "2026-13", "2026-1", "décembre", "2027-01", "1999-05"]) expect(moisDeTva(m, "2026-12-23").cle).toBe("2026-12");
  });
});

describe("duMois : « TVA de décembre 2026 », « TVA d'octobre 2026 »", () => {
  test("l'élision devant une voyelle", () => {
    expect(["décembre 2026", "octobre 2026", "avril 2026", "août 2026"].map(duMois)).toEqual(["de décembre 2026", "d'octobre 2026", "d'avril 2026", "d'août 2026"]);
  });
});
