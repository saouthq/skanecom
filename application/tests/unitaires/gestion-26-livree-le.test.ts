import { describe, expect, test } from "bun:test";
import { JOUR_CORRIGE, ditDepart, ditMoisCorrige, ditMoisDeLivraison, ditMoisDuRefus, jourSeul, moisFini } from "@/lib/gestion/livree-le";

// « Livrée le » (…_livree_le ; alpha, Mourad N088).
describe("le jour de la livraison", () => {
  const LE = "2027-02-01";

  test("un mois fini se reconnaît ; le mois en cours et une date à moitié tapée, non", () => {
    expect(moisFini("2027-01-30", LE)).toBe("janvier 2027");
    expect(moisFini("2027-02-01", LE)).toBeNull();
    expect(moisFini("0002-01-30", LE)).toBeNull();
    expect(moisFini("", LE)).toBeNull();
  });

  test("livrée le 30 janvier, notée le 1er février : la phrase dit où la vente comptera", () => {
    expect(ditMoisDeLivraison("2027-01-30", LE)).toBe("Janvier 2027 est fini : cette vente y comptera, avec sa TVA et sa marge. Si votre comptable a déjà ce mois, prévenez-le.");
    expect(ditMoisDeLivraison("2027-01-30", LE, 3)).toContain("ces ventes y compteront, avec leur TVA et leur marge");
    expect(ditMoisDeLivraison(LE, LE)).toBeNull();
    // Hors des bornes : le navigateur ou la base refusera, l'écran ne promet rien.
    expect(ditMoisDeLivraison("2027-01-20", LE, 1, "2027-01-28")).toBeNull();
    expect(ditMoisDeLivraison("2027-01-28", LE, 1, "2027-01-28")).toStartWith("Janvier 2027 est fini");
  });

  // Livrée le samedi, « Expédiée » et « Livrée » cliquées le lundi : le départ aussi a été noté en retard.
  test("avant le départ noté : il recule aussi, et ça se dit avant de valider", () => {
    const bornes = { min: "2027-01-28", max: LE, partie: LE };
    expect(ditDepart("2027-01-30", bornes, false, LE)).toBe("Son départ est noté le 1er février : il passera aussi au 30 janvier.");
    expect(ditDepart("2027-01-30", bornes, true, LE)).toBe("Sa confirmation est notée le 1er février : elle passera aussi au 30 janvier.");
    expect(ditDepart(LE, bornes, false, LE)).toBeNull();
    expect(ditDepart("2027-01-27", bornes, false, LE)).toBeNull();
    expect(ditDepart("2027-01-30", { min: "2027-01-28", max: LE }, false, LE)).toBeNull();
    expect(ditDepart("", bornes, false, LE)).toBeNull();
  });
  // Console N128 : « recule sans le dire les dates Confirmée et Expédiée ».
  test("sa confirmation aussi, quand elle est notée après ; prête au magasin, c'est sa préparation", () => {
    const b = (expediee: string, confirmee: string, partie = expediee) => ({ min: "2027-01-28", max: LE, partie, expediee, confirmee });
    expect(ditDepart("2027-01-30", b(LE, "2027-01-29"), false, LE)).toBe("Son départ est noté le 1er février : il passera aussi au 30 janvier.");
    expect(ditDepart("2027-01-30", b(LE, "2027-01-31"), false, LE)).toBe("Son départ est noté le 1er février et sa confirmation le 31 janvier : ils passeront aussi au 30 janvier.");
    expect(ditDepart("2027-01-30", b(LE, LE), false, LE)).toBe("Son départ et sa confirmation sont notés le 1er février : ils passeront aussi au 30 janvier.");
    expect(ditDepart("2027-01-30", b(LE, "2027-01-29", "2027-01-29"), true, LE)).toBe("Sa préparation est notée le 1er février : elle passera aussi au 30 janvier.");
    expect(ditDepart("2027-01-30", b(LE, "2027-01-31", "2027-01-31"), true, LE)).toBe("Sa préparation est notée le 1er février et sa confirmation le 31 janvier : elles passeront aussi au 30 janvier.");
    expect(ditDepart("2027-01-30", b(LE, LE), true, LE)).toBe("Sa préparation et sa confirmation sont notées le 1er février : elles passeront aussi au 30 janvier.");
    expect(ditDepart("2027-01-31", b("2027-01-31", "2027-01-31"), false, LE)).toBeNull();
  });

  test("corrigée : la vente quitte un mois pour un autre, ou change seulement de jour", () => {
    const J = { min: "2026-12-30", max: LE };
    expect(ditMoisCorrige("2027-02-01", "2027-01-30", J, LE)).toBe("La vente passe de février 2027 à janvier 2027, avec sa TVA et sa marge. Janvier 2027 est fini, et ses chiffres changent. Si votre comptable a déjà ce mois, prévenez-le.");
    expect(ditMoisCorrige("2027-01-30", "2027-02-01", J, LE)).toContain("La vente passe de janvier 2027 à février 2027");
    expect(ditMoisCorrige("2027-01-30", "2027-01-28", J, LE)).toBeNull();
    expect(ditMoisCorrige("2026-12-31", "2027-01-02", J, LE)).toContain("Ces deux mois sont finis");
    expect(ditMoisCorrige("2027-01-30", "", J, LE)).toBeNull();
    // En tapant l'année : « La vente passe de février à avril. . est fini ».
    expect(ditMoisCorrige("2027-02-01", "2027-04-30", J, LE)).toBeNull();
    expect(ditMoisCorrige("2027-02-01", "2026-11-30", J, LE)).toBeNull();
    // Le livreur a rendu son argent le 3 février : la borne est là, mais on est en mars, et février aussi est fini.
    expect(ditMoisCorrige("2027-02-02", "2027-01-30", { min: "2027-01-28", max: "2027-02-03" }, "2027-03-02")).toContain("Ces deux mois sont finis");
  });

  test("notée après coup, l'heure n'est pas connue : le jour seul", () => {
    const maintenant = new Date("2027-02-01T09:00:00Z");
    expect(jourSeul("2027-01-30T11:00:00Z", "2027-01-29T08:00:00Z", maintenant)).toBe("le 30 janvier"); // midi à Tunis
    expect(jourSeul("2027-01-30T14:12:03Z", "2027-01-30T14:12:03Z", maintenant)).toBe("le 30 janvier"); // l'heure du départ
    expect(jourSeul("2027-02-01T08:15:00Z", "2027-01-29T08:00:00Z", maintenant)).toBeNull();
    expect(jourSeul("2027-02-01T08:15:00Z", null, maintenant)).toBeNull();
    expect(jourSeul("2027-01-30T14:12:03Z", "2027-01-30T14:12:03.000Z", maintenant)).toBe("le 30 janvier"); // un départ qui recule prend l'heure de la livraison
  });
});

describe("« Refusée le » (alpha, Mourad N103)", () => {
  test("un refus de février noté le 1er mars : le bilan de février change, et ça se dit", () => {
    expect(ditMoisDuRefus("2027-02-27", "2027-03-01")).toBe("Février 2027 est fini : ce refus y comptera, avec la course du livreur. Le bilan de ce mois change.");
  });
  test("annulée en route : pareil, avec son mot", () => {
    expect(ditMoisDuRefus("2027-02-27", "2027-03-01", "2027-02-20", "annulation")).toBe("Février 2027 est fini : cette annulation y comptera, avec la course du livreur. Le bilan de ce mois change.");
  });
  test("ce mois-ci, dans l'avenir ou avant la commande : rien à dire", () => {
    expect(ditMoisDuRefus("2027-03-01", "2027-03-01")).toBeNull();
    expect(ditMoisDuRefus("2027-04-02", "2027-03-01")).toBeNull();
    expect(ditMoisDuRefus("2027-02-01", "2027-03-01", "2027-02-08")).toBeNull();
  });
});

// Le contrôle en ligne du 25/12 : la phrase avait reçu une suite, et l'historique ne disait plus « Jour de la livraison corrigé ».
describe("l'historique d'un jour corrigé", () => {
  const BASE = "Livrée le 20/01/2027, et non le 22/01/2027 : jour corrigé";
  test.each([
    [BASE, "Livrée le 20/01/2027, et non le 22/01/2027"],
    [`${BASE}. Son départ passe du 21/01/2027 au 20/01/2027`, "Livrée le 20/01/2027, et non le 22/01/2027. Son départ passe du 21/01/2027 au 20/01/2027"],
    [`${BASE}. Son départ passe du 21/01/2027 au 20/01/2027. L'échéance passe du 21/02/2027 au 19/02/2027`, "Livrée le 20/01/2027, et non le 22/01/2027. Son départ passe du 21/01/2027 au 20/01/2027. L'échéance passe du 21/02/2027 au 19/02/2027"],
  ])("reconnu, et sa suite gardée : %s", (commentaire, dit) => {
    expect(JOUR_CORRIGE.test(commentaire)).toBe(true);
    expect(commentaire.replace(JOUR_CORRIGE, "")).toBe(dit);
  });
  test("une livraison notée en retard n'est pas un jour corrigé", () => {
    expect(JOUR_CORRIGE.test("Livrée le 20/01/2027, notée le 22/01/2027")).toBe(false);
  });
});
