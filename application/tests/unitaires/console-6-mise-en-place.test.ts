import { describe, expect, test } from "bun:test";
import { ETAPES_MISE_EN_PLACE, conseilsAvantOuverture, detailEtape, injoignable, jourDe, type CleEtape, type EtapeBrute } from "@/lib/console/mise-en-place";

/* La mise en place d'une boutique (lib/console/mise-en-place.ts) : ce qu'on
   sait de chaque étape, en une ligne, avec les bons pluriels. */

const etape = (cle: CleEtape, detail: Record<string, unknown> = {}, fait = false, par: string | null = null): EtapeBrute => ({
  cle, manuelle: false, fait, le: null, par, detail,
});

describe("ETAPES_MISE_EN_PLACE", () => {
  test("onze étapes, chacune un titre et une aide", () => {
    const cles = Object.keys(ETAPES_MISE_EN_PLACE);
    expect(cles).toHaveLength(11);
    expect(cles[0]).toBe("recueil");
    expect(cles[10]).toBe("mise_en_ligne");
    for (const e of Object.values(ETAPES_MISE_EN_PLACE)) {
      expect(e.titre.length).toBeGreaterThan(0);
      expect(e.aide).toMatch(/\.$/);
    }
  });
});

describe("detailEtape — marque", () => {
  test("faite : le gabarit en minuscules, avec ou sans logo", () => {
    expect(detailEtape(etape("marque", { gabarit: "technique", logo: true }, true))).toBe("Gabarit technique, avec son logo.");
    expect(detailEtape(etape("marque", { gabarit: "immersif", logo: false }, true))).toBe("Gabarit immersif, sans logo.");
  });
  test("un gabarit inconnu se dit éditorial (le gabarit par défaut)", () => {
    expect(detailEtape(etape("marque", {}, true))).toBe("Gabarit éditorial, sans logo.");
  });
  test("pas encore faite : rien à dire", () => {
    expect(detailEtape(etape("marque", { gabarit: "technique" }, false))).toBeNull();
  });
});

describe("detailEtape — catalogue", () => {
  test("aucun produit", () => {
    expect(detailEtape(etape("catalogue", { produits: 0 }))).toBe("Aucun produit pour l'instant.");
    expect(detailEtape(etape("catalogue"))).toBe("Aucun produit pour l'instant.");
  });
  test("« 1 produit en vitrine », « 12 produits en vitrine, dont 3 sans photo »", () => {
    expect(detailEtape(etape("catalogue", { produits: 4, publies: 1, sans_photo: 0 }))).toBe("1 produit en vitrine.");
    expect(detailEtape(etape("catalogue", { produits: 20, publies: 12, sans_photo: 3 }))).toBe("12 produits en vitrine, dont 3 sans photo.");
    expect(detailEtape(etape("catalogue", { produits: 2, publies: 0 }))).toBe("0 produit en vitrine.");
  });
});

describe("conseilsAvantOuverture — ce que verront les premiers visiteurs", () => {
  test("photos, descriptions, commande d'essai : ce qui manque, compté", () => {
    expect(conseilsAvantOuverture([etape("catalogue", { produits: 60, publies: 55, sans_photo: 55, sans_description: 1 }), { ...etape("commande_test", {}), fait: false }])).toEqual([
      "55 articles en vitrine sans photo", "1 article en vitrine sans description", "la commande d'essai, de bout en bout",
    ]);
  });
  test("rien ne manque, ou rien n'est su : aucun conseil", () => {
    expect(conseilsAvantOuverture([etape("catalogue", { produits: 2, publies: 2, sans_photo: 0 }), { ...etape("commande_test", {}), fait: true }])).toEqual([]);
    expect(conseilsAvantOuverture([])).toEqual([]);
  });
  test("le détail du catalogue compte aussi les articles sans description", () => {
    expect(detailEtape(etape("catalogue", { produits: 9, publies: 9, sans_photo: 2, sans_description: 4 }))).toBe("9 produits en vitrine, dont 2 sans photo et 4 sans description.");
  });
});

describe("detailEtape — domaine", () => {
  test("le domaine du client et l'état de son certificat", () => {
    expect(detailEtape(etape("domaine", { hote: "maymar.tn", certificat: "actif" }))).toBe("maymar.tn · certificat actif");
    expect(detailEtape(etape("domaine", { hote: "maymar.tn", certificat: "en_attente" }))).toBe("maymar.tn · certificat en attente");
  });
  test("sans domaine, l'adresse de la plateforme seulement", () => {
    expect(detailEtape(etape("domaine", { hote: null }))).toBe("Seulement l'adresse de la plateforme.");
  });
});

describe("detailEtape — branchements", () => {
  test("rien de branché : il manque le transporteur et le WhatsApp", () => {
    expect(detailEtape(etape("branchements", {}))).toBe("Manque le transporteur et le WhatsApp.");
  });
  test("il ne manque qu'une chose", () => {
    expect(detailEtape(etape("branchements", { transporteur: "Aramex", whatsapp: false }))).toBe("Manque le WhatsApp.");
    expect(detailEtape(etape("branchements", { whatsapp: true }))).toBe("Manque le transporteur.");
  });
  test("tout branché : le livreur, puis l'état réel du paiement en ligne", () => {
    const d = { transporteur: "Aramex", whatsapp: true };
    expect(detailEtape(etape("branchements", d))).toBe("Livreur : Aramex.");
    expect(detailEtape(etape("branchements", { ...d, konnect: "a_brancher" }))).toBe("Livreur : Aramex. Paiement en ligne : compte Konnect à brancher.");
    expect(detailEtape(etape("branchements", { ...d, konnect: "eteint" }))).toBe("Livreur : Aramex. Paiement en ligne : compte branché, pas encore allumé par la boutique.");
    expect(detailEtape(etape("branchements", { ...d, konnect: "actif_essai" }))).toBe("Livreur : Aramex. Paiement en ligne actif, en mode essai (aucun argent réel).");
    expect(detailEtape(etape("branchements", { ...d, konnect: "actif" }))).toBe("Livreur : Aramex. Paiement en ligne actif.");
    expect(detailEtape(etape("branchements", { ...d, konnect: "inconnu" }))).toBe("Livreur : Aramex.");
  });
});

describe("detailEtape — informations légales", () => {
  test("ce qui manque, dans l'ordre du formulaire (pas celui de la base)", () => {
    const manquants = ["legal.email", "legal.raison_sociale", "legal.matricule_fiscal"];
    expect(detailEtape(etape("legal", { manquants }))).toBe("Manque : raison sociale, matricule fiscal, courriel.");
    expect(detailEtape(etape("legal", { manquants: ["legal.identifiant_rne", "legal.adresse"] }))).toBe("Manque : siège, RNE.");
  });
  test("une clé inconnue est ignorée ; rien ne manque : complètes", () => {
    expect(detailEtape(etape("legal", { manquants: ["legal.inconnu"] }))).toBe("Complètes : les pages légales de la vitrine les reprennent.");
    expect(detailEtape(etape("legal", {}))).toBe("Complètes : les pages légales de la vitrine les reprennent.");
  });
});

describe("detailEtape — conditions de service", () => {
  test("aucune version publiée", () => {
    expect(detailEtape(etape("conditions", {}))).toBe("Aucune version publiée pour l'instant (console, Conditions de service).");
  });
  test("acceptée, par qui si on le sait", () => {
    expect(detailEtape(etape("conditions", { en_vigueur: 3 }, true, "Karim"))).toBe("Version 3 acceptée par Karim.");
    expect(detailEtape(etape("conditions", { en_vigueur: 3 }, true))).toBe("Version 3 acceptée.");
  });
  test("une ancienne version acceptée, la nouvelle attend ; ou rien d'accepté", () => {
    expect(detailEtape(etape("conditions", { en_vigueur: 3, acceptee: 2 }))).toBe("Version 2 acceptée ; la version 3 attend le propriétaire.");
    expect(detailEtape(etape("conditions", { en_vigueur: 1 }))).toBe("La version 1 attend l'accord du propriétaire.");
  });
});

describe("detailEtape — équipe et commande test", () => {
  test("« 1 membre actif », « 3 membres actifs », personne", () => {
    expect(detailEtape(etape("equipe", { membres: 1 }))).toBe("1 membre actif.");
    expect(detailEtape(etape("equipe", { membres: 3 }))).toBe("3 membres actifs.");
    expect(detailEtape(etape("equipe", { membres: 0 }))).toBe("Personne pour l'instant.");
    expect(detailEtape(etape("equipe"))).toBe("Personne pour l'instant.");
  });
  test("aucune commande", () => {
    expect(detailEtape(etape("commande_test", { commandes: 0 }))).toBe("Aucune commande pour l'instant.");
  });
  test("des commandes, aucune encore livrée", () => {
    expect(detailEtape(etape("commande_test", { commandes: 1 }))).toBe("1 commande en base, aucune encore livrée.");
  });
  test("livrées et refusées, avec les bons pluriels", () => {
    expect(detailEtape(etape("commande_test", { commandes: 5, livrees: 2, refusees: 1 }))).toBe("5 commandes en base, dont 2 livrées et 1 refusée.");
    expect(detailEtape(etape("commande_test", { commandes: 3, livrees: 1 }))).toBe("3 commandes en base, dont 1 livrée.");
    expect(detailEtape(etape("commande_test", { commandes: 3, refusees: 2 }))).toBe("3 commandes en base, dont 2 refusées.");
  });
  test("le recueil, la formation et la mise en ligne n'ont rien à dire", () => {
    for (const cle of ["recueil", "formation", "mise_en_ligne"] as CleEtape[]) expect(detailEtape(etape(cle, { x: 1 }, true))).toBeNull();
  });
});

describe("injoignable : ni téléphone, ni WhatsApp, ni e-mail (bêta, Hajer H001)", () => {
  const avec = (detail: Record<string, unknown>) => ({ creee_le: "", etapes: [etape("legal"), etape("branchements", detail)] });
  test("seulement quand la base le dit", () => {
    expect(injoignable(avec({ joignable: false }))).toBe(true);
    expect(injoignable(avec({ joignable: true }))).toBe(false);
    expect(injoignable(avec({}))).toBe(false);
    expect(injoignable(null)).toBe(false);
  });
});

describe("jourDe", () => {
  test("le jour de la mise en place où l'étape a été faite : J+0 le jour même", () => {
    expect(jourDe("2026-10-05T18:00:00Z", "2026-10-05T09:00:00Z")).toBe("J+0");
  });
  test("J+3 trois jours (et quelques heures) plus tard", () => {
    expect(jourDe("2026-10-08T21:00:00Z", "2026-10-05T09:00:00Z")).toBe("J+3");
  });
  test("une étape datée avant la création ne donne jamais un jour négatif", () => {
    expect(jourDe("2026-10-01T00:00:00Z", "2026-10-05T09:00:00Z")).toBe("J+0");
  });
});
