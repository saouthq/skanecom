import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { rafraichiALInstant, rafraichissementAnnonce } from "@/lib/apercu-cadre";

/* L'instant du rafraîchissement vit dans le module. Chaque test pose sa
   propre annonce ; celui qui lit l'état de départ charge une instance neuve
   du module (l'adresse du fichier suivie d'une question) : l'ordre des tests
   (--randomize) et les fichiers passés avant n'y changent rien. */

const CHEMIN = new URL("../../src/lib/apercu-cadre.ts", import.meta.url).pathname;

describe("l'aperçu de l'éditeur rendu de nouveau sur place", () => {
  let horloge: ReturnType<typeof spyOn> | null = null;
  const regler = (ms: number) => {
    horloge?.mockRestore();
    horloge = spyOn(performance, "now").mockReturnValue(ms);
  };
  afterEach(() => {
    horloge?.mockRestore();
    horloge = null;
  });

  test("tant qu'aucun rafraîchissement n'a été annoncé, la page n'est pas « rafraîchie à l'instant »", async () => {
    const neuf = (await import(`${CHEMIN}?depart`)) as typeof import("@/lib/apercu-cadre");
    regler(0);
    expect(neuf.rafraichiALInstant()).toBe(false);
    regler(10_000_000);
    expect(neuf.rafraichiALInstant()).toBe(false);
  });

  test("juste après l'annonce, la page est rafraîchie à l'instant (pas de fondu des photos)", () => {
    regler(50_000);
    rafraichissementAnnonce();
    expect(rafraichiALInstant()).toBe(true);
  });

  test("trois secondes et demie après l'annonce, c'est encore le même rafraîchissement", () => {
    regler(50_000);
    rafraichissementAnnonce();
    regler(53_500);
    expect(rafraichiALInstant()).toBe(true);
  });

  test("à quatre secondes pile, le rafraîchissement est passé : les apparitions reviennent", () => {
    regler(50_000);
    rafraichissementAnnonce();
    regler(54_000);
    expect(rafraichiALInstant()).toBe(false);
    regler(54_001);
    expect(rafraichiALInstant()).toBe(false);
  });

  test("une nouvelle annonce repart de zéro", () => {
    regler(1_000);
    rafraichissementAnnonce();
    regler(9_000);
    expect(rafraichiALInstant()).toBe(false);
    rafraichissementAnnonce();
    regler(12_999);
    expect(rafraichiALInstant()).toBe(true);
  });

  test("sans horloge de performance (rendu serveur), la page n'est jamais « rafraîchie à l'instant »", () => {
    const descripteur = Object.getOwnPropertyDescriptor(globalThis, "performance");
    regler(1_000);
    rafraichissementAnnonce();
    horloge?.mockRestore();
    horloge = null;
    Object.defineProperty(globalThis, "performance", { value: undefined, configurable: true, writable: true });
    try {
      expect(rafraichiALInstant()).toBe(false);
    } finally {
      if (descripteur) Object.defineProperty(globalThis, "performance", descripteur);
    }
    expect(typeof performance.now).toBe("function");
  });
});
