import { describe, expect, test } from "bun:test";
import { adresseDuClient, etatVitrineFermee } from "@/lib/boutique-fermee";

/* La vitrine fermée, ce que ses clients gardent (alpha, clients N070, console N106). */

describe("adresseDuClient", () => {
  test("lire : le suivi, le compte, les papiers ; jamais ce qui mène à acheter", () => {
    for (const p of ["/suivi", "/suivi/", "/compte", "/compte/recu", "/facture/ab12", "/conditions-de-vente", "/garantie-et-sav", "/mentions-legales", "/confidentialite"]) {
      expect(adresseDuClient(p, "GET")).toBe(true);
      expect(adresseDuClient(p, "HEAD")).toBe(true);
    }
    for (const p of ["/", "/catalogue", "/panier", "/commande", "/commande/merci", "/produit/x", "/suivi/x", "/facture", "/contact"]) expect(adresseDuClient(p, "GET")).toBe(false);
  });
  test("les gestes de ses commandes ; commander, jamais", () => {
    for (const p of ["/suivi/chercher", "/commande/annuler", "/commande/dire", "/commande/corriger", "/commande/oublier", "/compte/code-sms", "/compte/code-email", "/compte/prevenir", "/compte/sav/photos", "/erreur"]) expect(adresseDuClient(p, "POST")).toBe(true);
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
