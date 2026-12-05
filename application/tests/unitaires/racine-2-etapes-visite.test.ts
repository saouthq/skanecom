import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ETAPE_VISITE, signaleEtape, type EtapeVisite } from "@/lib/etapes-visite";

const g = globalThis as unknown as { window?: unknown };
const avant = Object.getOwnPropertyDescriptor(globalThis, "window");
const fenetre = new EventTarget();
beforeAll(() => {
  g.window = fenetre;
});
afterAll(() => {
  if (avant) Object.defineProperty(globalThis, "window", avant);
  else delete g.window;
});

describe("signaleEtape : la page signale elle-même son étape de l'entonnoir", () => {
  test("le nom de l'événement est skanecom:etape", () => {
    expect(ETAPE_VISITE).toBe("skanecom:etape");
  });
  test("« fiche » puis « commande » partent dans l'ordre, l'étape en détail", () => {
    const recues: EtapeVisite[] = [];
    const ecoute = (e: Event) => recues.push((e as CustomEvent<EtapeVisite>).detail);
    fenetre.addEventListener(ETAPE_VISITE, ecoute);
    signaleEtape("fiche");
    signaleEtape("commande");
    fenetre.removeEventListener(ETAPE_VISITE, ecoute);
    expect(recues).toEqual(["fiche", "commande"]);
  });
  test("l'événement est un CustomEvent, émis sur window", () => {
    let recu: Event | null = null;
    fenetre.addEventListener(ETAPE_VISITE, (e) => (recu = e), { once: true });
    signaleEtape("fiche");
    expect(recu).toBeInstanceOf(CustomEvent);
    expect((recu as unknown as CustomEvent).type).toBe("skanecom:etape");
  });
  test("sans écouteur, signaler ne casse rien", () => {
    expect(() => signaleEtape("commande")).not.toThrow();
  });
});
