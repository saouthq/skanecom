import { describe, expect, test } from "bun:test";
import type { CadreBrut } from "@/lib/boutique";
import { autresHoraires, etatDe, fermeturesSansHoraires, horairesDuJour, ouSontLesHoraires, periodeDe, prochainRamadan, refusPeriode } from "@/lib/horaires";
import { refusDe } from "@/lib/gestion/reglages";
import { fr } from "@/lib/i18n/fr";

/* Les horaires d'une période (ramadan, été) : écrits une fois, montrés partout, repartis seuls. La page Contact de Mourad
   disait « 8 h à 15 h » et, dessous, « 7 h 30 à 18 h » (mourad N095, clients N078). */

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { cadreDe } = await import("@/lib/boutique");
const { contactDe } = await import("@/lib/contact");
const { modelesDePages } = await import("@/lib/gestion/pages");

const RAMADAN = { "contact.periode_du": "2027-02-08", "contact.periode_au": "2027-03-09", "contact.periode_horaires": "Ramadan : de 8 h à 15 h" };
const TOUJOURS = { "contact.telephone": "74 234 567", "contact.horaires": "Du lundi au samedi, de 8 h à 18 h", "retrait.adresse": "Route de Tunis", "retrait.ville": "Sfax", "retrait.horaires": "De 7 h 30 à 18 h" };
const cadre = (reglages: Record<string, unknown>, jour: string) => cadreDe({
  boutique: { id: "b1", slug: "k", nom: "Khelil", langue_defaut: "fr", langues_actives: ["fr"], devise: "TND", hote_principal: "k.tn", nb_produits: 12 },
  configuration: { reglages, modules: ["retrait_magasin"] }, theme: null, categories: [], zones: [], tranches_poids: null,
} as unknown as CadreBrut, false, jour);

describe("la période, un jour après l'autre", () => {
  test("pendant : le même texte partout, avec son dernier jour ; avant et après, ceux de tous les jours", () => {
    const lus = (jour: string) => { const c = contactDe(cadre({ ...TOUJOURS, ...RAMADAN }, jour)); return [c.horaires, c.lieux[0].horaires]; };
    const pendant = "Ramadan : de 8 h à 15 h, jusqu'au 9 mars";
    expect(lus("2027-02-07")).toEqual(["Du lundi au samedi, de 8 h à 18 h", "De 7 h 30 à 18 h"]);
    expect(lus("2027-02-08")).toEqual([pendant, pendant]);
    expect(lus("2027-03-09")).toEqual([pendant, pendant]);
    expect(lus("2027-03-10")).toEqual(["Du lundi au samedi, de 8 h à 18 h", "De 7 h 30 à 18 h"]);
  });

  test("sans période, ou à moitié écrite : rien ne change", () => {
    expect(periodeDe({})).toBeNull();
    for (const manque of Object.keys(RAMADAN)) expect(periodeDe({ ...RAMADAN, [manque]: "" })).toBeNull();
    expect(periodeDe({ ...RAMADAN, "contact.periode_au": "2027-02-01" })).toBeNull();
    expect(horairesDuJour({}, null)).toBeNull();
    expect(horairesDuJour({ ...RAMADAN, "contact.periode_au": "2027-03-01" }, null, "2027-02-20")).toEndWith("jusqu'au 1er mars");
    const p = periodeDe(RAMADAN)!;
    expect([etatDe(p, "2027-01-01"), etatDe(p, "2027-02-08"), etatDe(p, "2027-04-01")]).toEqual(["a-venir", "en-cours", "finie"]);
  });

  test("une page proposée au commerçant se garde : jamais les horaires d'une période", () => {
    const faq = modelesDePages(cadre({ ...TOUJOURS, ...RAMADAN }, "2027-02-20")).find((m) => m.cle === "questions")!.corps;
    expect(faq).toContain("Horaires : De 7 h 30 à 18 h.");
    expect(faq).not.toContain("Ramadan");
  });
});

describe("au backoffice", () => {
  test("ce qui manque est dit, au bon champ ; tout vide : pas de période", () => {
    expect(refusPeriode("", "", "")).toBeNull();
    expect(refusPeriode("2027-02-08", "2027-03-09", "x")).toBeNull();
    expect(refusPeriode("2027-02-08", "2027-03-09", "")!.cle).toBe("contact.periode_horaires");
    expect(refusPeriode("", "2027-03-09", "De 8 h à 15 h")!.cle).toBe("contact.periode_du");
    expect(refusPeriode("2027-02-08", "", "De 8 h à 15 h")).toEqual({ cle: "contact.periode_au", refus: "Choisissez le dernier jour : le lendemain, vos horaires habituels reviennent." });
    expect(refusPeriode("2027-02-08", "2027-02-01", "De 8 h à 15 h")!.refus).toBe("Le dernier jour vient après le premier.");
    const f = new FormData();
    for (const [k, v] of Object.entries({ ...RAMADAN, "contact.periode_au": "" })) f.set(k, v);
    expect(refusDe("contact", f, () => true).map((r) => r.cle)).toEqual(["contact.periode_au"]);
  });

  test("un jour sans livraison dont les horaires ne parlent pas : la page Contact y dirait ouvert (mourad N106)", () => {
    const aid = { du: "2027-03-09", au: "2027-03-10", nom: "Aïd el-Fitr" };
    const ramadan = { du: "2027-02-08", au: "2027-03-08", texte: "De 8 h à 15 h" };
    expect(fermeturesSansHoraires([aid], ramadan, "2027-03-01")).toEqual([aid]);
    expect(fermeturesSansHoraires([aid], null, "2027-03-01")).toEqual([aid]);
    // La période allongée jusqu'au 10 : il n'y a plus rien à dire ; à moitié couverte, si.
    expect(fermeturesSansHoraires([aid], { ...ramadan, au: "2027-03-10" }, "2027-03-01")).toEqual([]);
    expect(fermeturesSansHoraires([aid], { ...ramadan, au: "2027-03-09" }, "2027-03-01")).toEqual([aid]);
    // Passée, ou dans plus de deux mois : on n'en parle pas ; commencée, encore.
    expect(fermeturesSansHoraires([aid], ramadan, "2027-03-11")).toEqual([]);
    expect(fermeturesSansHoraires([aid], ramadan, "2027-01-01")).toEqual([]);
    expect(fermeturesSansHoraires([aid], ramadan, "2027-03-10")).toEqual([aid]);
    expect(Array.isArray(fermeturesSansHoraires([], null))).toBeTrue();
  });

  test("le prochain ramadan est proposé, à un jour près ; pendant, celui qui court", () => {
    const r = prochainRamadan("2027-01-10")!;
    expect(r.du.slice(0, 7)).toBe("2027-02");
    expect(r.au.slice(0, 7)).toBe("2027-03");
    expect(prochainRamadan(r.au)).toEqual(r);
    expect(prochainRamadan("2027-01-10", () => null)).toBeNull();
  });

  test("où les autres horaires sont écrits, et le lien qui y mène", () => {
    const lieu = (nom: string, retrait: boolean, horaires: string | null) => ({ id: nom, nom, retrait, horaires });
    expect(autresHoraires("/gestion/k", TOUJOURS, true, [])).toEqual([{ nom: "Retrait en magasin", horaires: "De 7 h 30 à 18 h", lien: "/gestion/k/reglages/livraison#t-retrait" }]);
    expect(autresHoraires("/gestion/k", { "retrait.adresse": "Rue" }, true, [])[0].horaires).toBeNull();
    expect(autresHoraires("/gestion/k", TOUJOURS, true, [lieu("Sfax", true, "De 8 h à 18 h"), lieu("Dépôt", false, null)])).toEqual([{ nom: "Sfax", horaires: "De 8 h à 18 h", lien: "/gestion/k/stock/lieux" }]);
    expect(autresHoraires("/gestion/k", TOUJOURS, false, [])).toEqual([]);
    expect(autresHoraires("/gestion/k", {}, true, [])).toEqual([]);
    // Le pied des pages ne donne les horaires que sur un site sans commande en ligne : on ne l'annonce qu'à lui.
    expect(Object.values(ouSontLesHoraires(false)).join()).not.toContain("pied des pages");
    expect(Object.values(ouSontLesHoraires(true)).every((o) => o.includes("pied des pages"))).toBeTrue();
  });
});

test("les horaires du service client, à la suite de leur étiquette : la phrase continue, un nom garde sa majuscule", () => {
  expect(fr.contact.serviceClient("Du lundi au samedi, 9 h à 18 h")).toBe("Service client : du lundi au samedi, 9 h à 18 h");
  expect(fr.contact.serviceClient("WhatsApp tous les jours")).toBe("Service client : WhatsApp tous les jours");
});
