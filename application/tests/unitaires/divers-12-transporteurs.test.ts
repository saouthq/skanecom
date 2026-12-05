import { describe, expect, test } from "bun:test";
import { TRANSPORTEURS, contexteTransporteur, estTransporteur, type ColisACreer, type CodeTransporteur } from "@/lib/transporteurs";

/* Les transporteurs connectés (migration 125700) : la simulation crée un colis
   fictif SIM-…, stable pour une commande ; les autres répondent « pas encore
   relié » plutôt que d'inventer un appel. La clé se chiffre dans le contexte
   de la boutique. */

const colis = (p: Partial<ColisACreer> = {}): ColisACreer => ({
  numero: "CMD-2026-00042",
  nom: "Amel Ben Salah",
  telephone: "+21620123456",
  adresse: "12 rue de Marseille",
  ville: "Tunis",
  gouvernorat: "Tunis",
  a_encaisser_millimes: 189000,
  articles: 1,
  poids_grammes: null,
  ...p,
});

const CODES: CodeTransporteur[] = ["simulation", "first_delivery", "intigo", "aramex"];

describe("TRANSPORTEURS — la liste des adaptateurs", () => {
  test("quatre transporteurs, dans l'ordre : simulation, First Delivery, Intigo, Aramex", () => {
    expect(Object.keys(TRANSPORTEURS)).toEqual(CODES);
  });

  test("la simulation est reliée et ne demande aucune clé", () => {
    expect(TRANSPORTEURS.simulation).toMatchObject({ nom: "Simulation (essai, sans transporteur)", cle: false, relie: true });
  });

  test("les vrais transporteurs demandent une clé et ne sont pas encore reliés", () => {
    for (const code of ["first_delivery", "intigo", "aramex"] as const) {
      expect(TRANSPORTEURS[code].cle).toBe(true);
      expect(TRANSPORTEURS[code].relie).toBe(false);
    }
    expect(TRANSPORTEURS.first_delivery.nom).toBe("First Delivery");
    expect(TRANSPORTEURS.intigo.nom).toBe("Intigo");
    expect(TRANSPORTEURS.aramex.nom).toBe("Aramex");
  });
});

describe("simulation.creerColis — un colis fictif SIM-…", () => {
  test("le numéro de suivi s'écrit SIM- suivi de huit chiffres, la référence est le même numéro, sans étiquette", async () => {
    const r = await TRANSPORTEURS.simulation.creerColis(colis(), null, "essai");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.colis.suivi).toMatch(/^SIM-\d{8}$/);
    expect(r.colis.reference).toBe(r.colis.suivi);
    expect(r.colis.etiquette).toBeNull();
  });

  test("recréer le colis d'une même commande rend le même numéro (idempotent)", async () => {
    const a = await TRANSPORTEURS.simulation.creerColis(colis(), null, "essai");
    const b = await TRANSPORTEURS.simulation.creerColis(colis({ nom: "Autre nom", a_encaisser_millimes: 0 }), "cle", "reel");
    expect(a).toEqual(b);
  });

  test("le numéro ne dépend que du numéro de commande : deux commandes voisines ont deux suivis différents", async () => {
    const suivis = new Set<string>();
    for (let i = 1; i <= 50; i++) {
      const r = await TRANSPORTEURS.simulation.creerColis(colis({ numero: `CMD-2026-${String(i).padStart(5, "0")}` }), null, "essai");
      if (r.ok) suivis.add(r.colis.suivi);
    }
    expect(suivis.size).toBe(50);
  });

  test("un numéro vide donne SIM-00000000 : les huit chiffres sont complétés par des zéros", async () => {
    const r = await TRANSPORTEURS.simulation.creerColis(colis({ numero: "" }), null, "essai");
    expect(r).toEqual({ ok: true, colis: { reference: "SIM-00000000", suivi: "SIM-00000000", etiquette: null } });
  });

  test("un numéro très long ou accentué reste sur huit chiffres (le calcul ne déborde pas)", async () => {
    for (const numero of ["X".repeat(5000), "Commande n° 42 — Médina", "طلب-١٢٣"]) {
      const r = await TRANSPORTEURS.simulation.creerColis(colis({ numero }), null, "essai");
      expect(r.ok && r.colis.suivi).toMatch(/^SIM-\d{8}$/);
    }
  });
});

describe("les transporteurs pas encore reliés — ils le disent au lieu d'inventer", () => {
  test.each([
    ["first_delivery", "First Delivery"],
    ["intigo", "Intigo"],
    ["aramex", "Aramex"],
  ] as const)("%s répond « pas encore relié à SkanEcom » en se nommant", async (code, nom) => {
    const r = await TRANSPORTEURS[code].creerColis(colis(), "cle-de-test", "essai");
    expect(r).toEqual({
      ok: false,
      raison: `${nom} n'est pas encore relié à SkanEcom : il faut leur documentation d'API et une clé de test. Écrivez le colis à la main en attendant.`,
    });
  });

  test("même en mode réel et sans clé, aucun colis n'est créé", async () => {
    const r = await TRANSPORTEURS.aramex.creerColis(colis(), null, "reel");
    expect(r.ok).toBe(false);
  });
});

describe("estTransporteur — le code reçu d'un formulaire", () => {
  test("les quatre codes connus sont acceptés", () => {
    for (const code of CODES) expect(estTransporteur(code)).toBe(true);
  });

  test("un code inconnu, vide, ou d'une autre casse est refusé", () => {
    for (const x of ["", "dhl", "Simulation", "ARAMEX", " intigo", "first-delivery"]) expect(estTransporteur(x)).toBe(false);
  });

  test("un nom hérité du prototype (« constructor », « toString », « __proto__ ») n'est pas un transporteur", () => {
    expect(estTransporteur("constructor")).toBe(false);
    expect(estTransporteur("toString")).toBe(false);
    expect(estTransporteur("__proto__")).toBe(false);
  });
});

describe("contexteTransporteur — le chiffrement lié à la boutique", () => {
  test("le contexte d'une boutique est « transporteur:<id> »", () => {
    expect(contexteTransporteur("2b1c-boutique")).toBe("transporteur:2b1c-boutique");
  });
  test("deux boutiques ont deux contextes différents", () => {
    expect(contexteTransporteur("a")).not.toBe(contexteTransporteur("b"));
  });
});
