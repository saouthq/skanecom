import { describe, expect, test } from "bun:test";
import { raisonDe, type Raison } from "@/lib/commande";

/* Les refus ajoutés par l'audit du 07/12 (…_audit_abus) : la base les
   signale par son indice (HINT), la page les traduit. */

describe("raisonDe : les refus contre les commandes de robots", () => {
  test("trop de commandes d'un même visiteur, le passage manquant, une quantité au-delà des plafonds", () => {
    for (const r of ["essais", "passage", "quantite"] as const) expect(raisonDe(r)).toBe(r);
  });
  test("« robot » vient du serveur de la vitrine (Turnstile), jamais d'un indice de la base", () => {
    expect(raisonDe("robot")).toBe("inconnue");
    const r: Raison = "robot";
    expect(r).toBe("robot");
  });
  test("la casse compte toujours", () => {
    expect(raisonDe("ESSAIS")).toBe("inconnue");
    expect(raisonDe("Quantite")).toBe("inconnue");
  });
});
