import { describe, expect, test } from "bun:test";
import { adresseDuClient, etatVitrineFermee, fermeBientot, fermetureAvantDeCommander } from "@/lib/boutique-fermee";

/* La vitrine fermée, ce que ses clients gardent (alpha, clients N070, console N106). */

describe("adresseDuClient", () => {
  test("lire : le suivi, le compte, les papiers ; jamais ce qui mène à acheter", () => {
    for (const p of ["/suivi", "/suivi/", "/compte", "/compte/recu", "/facture/ab12", "/conditions-de-vente", "/garantie-et-sav", "/mentions-legales", "/confidentialite"]) {
      expect(adresseDuClient(p, "GET")).toBe(true);
      expect(adresseDuClient(p, "HEAD")).toBe(true);
    }
    for (const p of ["/", "/catalogue", "/panier", "/commande", "/commande/merci", "/produit/x", "/suivi/x", "/facture", "/contact"]) expect(adresseDuClient(p, "GET")).toBe(false);
  });
  test("la page de fin d'une commande passée juste avant : la vraie quand la boutique n'est qu'en pause", () => {
    expect([adresseDuClient("/commande/merci", "GET", true), adresseDuClient("/commande/merci", "GET"), adresseDuClient("/commande", "GET", true)]).toEqual([true, false, false]);
  });
  test("les gestes de ses commandes ; commander, jamais", () => {
    for (const p of ["/suivi/chercher", "/commande/annuler", "/commande/dire", "/commande/corriger", "/commande/oublier", "/commande/retrouver", "/compte/code-sms", "/compte/code-email", "/compte/prevenir", "/compte/sav/photos", "/erreur"]) expect(adresseDuClient(p, "POST")).toBe(true);
    for (const p of ["/commande/passer", "/panier", "/suivi", "/compte", "/paiement/konnect"]) expect(adresseDuClient(p, "POST")).toBe(false);
    expect(adresseDuClient("/suivi", "PUT")).toBe(false);
  });
});

describe("etatVitrineFermee", () => {
  const c = (statut: string, plus: object = {}) => ({ statut, mode_livraison: "livraison", ...plus });
  test("ouverte ou en pause, la phrase habituelle reste vraie", () => {
    expect(etatVitrineFermee(c("recue"), null)).toBeNull();
    expect(etatVitrineFermee(c("recue"), "pause")).toBeNull();
  });
  test("livrée ou annulée : rien à redire", () => {
    expect(etatVitrineFermee(c("livree"), "fermee")).toBeNull();
    expect(etatVitrineFermee(c("annulee"), "suspendue")).toBeNull();
  });
  test("ce qui l'attend, selon où elle en est", () => {
    expect(etatVitrineFermee(c("a_arbitrer"), "suspendue")).toBe(etatVitrineFermee(c("recue"), "suspendue"));
    expect(etatVitrineFermee(c("recue"), "fermee")).toContain("ne l'attendez plus");
    expect(etatVitrineFermee(c("expediee"), "fermee")).toContain("le colis est parti");
    expect(etatVitrineFermee(c("expediee", { mode_livraison: "retrait" }), "suspendue")).toContain("demandez-lui avant de venir");
  });
  test("déjà payée et pas partie : elle se rembourse, c'est dit", () => {
    expect(etatVitrineFermee(c("confirmee", { payee_en_ligne: true }), "fermee")).toContain("doit vous rembourser");
    expect(etatVitrineFermee(c("expediee", { payee_en_ligne: true }), "fermee")).not.toContain("rembourser");
  });
});

describe("elle ferme dans la semaine, et le dit (alpha, console N128)", () => {
  const le1er = new Date("2027-02-25T10:00:00Z");
  const clair = (s: string | null) => s?.replace(/[\u00a0\u202f]/g, " ") ?? null;
  test("la date, puis « ce soir » ; passée ou absente, rien", () => {
    expect(clair(fermeBientot("Chez Nadia", "2027-02-28", le1er))).toBe("Chez Nadia ferme le 28 février au soir.");
    expect(clair(fermeBientot("Chez Nadia", "2027-03-01", le1er))).toBe("Chez Nadia ferme le 1er mars au soir.");
    expect(clair(fermeBientot("Chez Nadia", "2027-02-25", le1er))).toBe("Chez Nadia ferme ce soir.");
    for (const le of ["2027-02-24", null, undefined]) expect(fermeBientot("Chez Nadia", le, le1er)).toBeNull();
  });
  test("avant de confirmer sa commande : ce qui reste après, et par où la joindre avant", () => {
    expect(clair(fermetureAvantDeCommander("Chez Nadia", "2027-02-28", "22 418 305", le1er)))
      .toBe("Chez Nadia ferme le 28 février au soir. Votre commande restera suivie ici après. Pour un échange ou une question, joignez-la avant : 22 418 305.");
    expect(clair(fermetureAvantDeCommander("Chez Nadia", "2027-02-28", null, le1er))).toEndWith("joignez-la avant.");
    expect(fermetureAvantDeCommander("Chez Nadia", null, "22 418 305", le1er)).toBeNull();
  });
});
