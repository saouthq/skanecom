import { describe, expect, test } from "bun:test";
import { colonnesDeCaisse, detailDuJour, ventesEtRetraits } from "@/lib/gestion/caisse-mois";
import { versCsv } from "@/lib/gestion/export";

/* La caisse du mois (migration …_caisse_du_mois) : les colonnes utiles, et ce qui fait les espèces d'un jour. */
const clair = (x: string | null) => (x ?? "").replace(/[\u00a0\u202f]/g, " ");
const jour = (o: object = {}) => ({ especes: 0, reglements: 0, rendu: 0, carte: 0, carte_rendue: 0, cheque: 0, virement: 0, ...o });

describe("la caisse du mois", () => {
  test("les espèces toujours, le reste quand le magasin s'en sert", () => {
    expect(colonnesDeCaisse({ dans_la_caisse: 0, carte: 0, cheque: 0, virement: 0 }).map((c) => c.titre)).toEqual(["Espèces"]);
    expect(colonnesDeCaisse({ dans_la_caisse: 48_500, carte: 297_900, cheque: 0, virement: 5_000 }).map((c) => c.titre)).toEqual(["Espèces", "Carte", "Virement"]);
  });
  test("ce qui a été rendu se lit sous le jour ; un jour de ventes seulement ne dit rien de plus", () => {
    expect(detailDuJour(jour({ especes: 20_800 }))).toBeNull();
    expect(clair(detailDuJour(jour({ especes: 320_400, rendu: 290_900 })))).toBe("320,400 reçus et 290,900 rendus en espèces");
    expect(clair(detailDuJour(jour({ especes: 10_000, reglements: 20_000 })))).toBe("30,000 reçus en espèces, dont 20,000 payés avant ou après la remise");
    expect(clair(detailDuJour(jour({ especes: 10_000, reglements: 20_000, rendu: 4_000, carte_rendue: 1_000 })))).toBe("30,000 reçus en espèces, dont 20,000 payés avant ou après la remise ; 4,000 rendus ; 1,000 rendus sur des cartes");
    expect(clair(detailDuJour(jour({ especes: 10_000, carte_rendue: 5_000 })))).toBe("5,000 rendus sur des cartes");
    // Une commande remise à un professionnel qui règle à trente jours : 0,000, sans un mot, se lisait comme un oubli.
    expect(clair(detailDuJour(jour()))).toBe("remis sans rien encaisser : déjà payé, ou à régler plus tard");
    expect(detailDuJour(jour({ carte: 5_000 }))).toBeNull();
  });
  test("les ventes et les retraits, au singulier, au pluriel, ou rien", () => {
    expect(ventesEtRetraits({ ventes: 1, retraits: 0 })).toBe("1 vente");
    expect(ventesEtRetraits({ ventes: 5, retraits: 2 })).toBe("5 ventes et 2 retraits");
    expect(ventesEtRetraits({ ventes: 0, retraits: 0 })).toBeNull();
  });
  test("le tableur : une ligne par jour et par magasin, sans colonne pour un moyen jamais employé", () => {
    const l = { jour: "2027-01-18", lieu: "Gabès", especes: 320_400, reglements: null, rendu: 290_900, dans_la_caisse: 29_500, carte: 297_900, carte_rendue: null, cheque: null, virement: null };
    expect(clair(versCsv("caisse", [l])).split("\r\n").slice(0, 2)).toEqual([
      "\uFEFFJour;Magasin;Espèces reçues;Rendu en espèces à des clients;Espèces dans la caisse;Par carte", "18/01/2027;Gabès;320,400;290,900;29,500;297,900"]);
    expect(versCsv("caisse", [{ ...l, lieu: undefined }])).not.toContain("Magasin");
  });
});
