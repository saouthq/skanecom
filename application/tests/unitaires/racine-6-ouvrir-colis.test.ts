import { describe, expect, test } from "bun:test";
import type { CadreBrut } from "@/lib/boutique";
import { t } from "@/lib/i18n";
import { avecLeColis, phraseColis, refusDe, reponseColis } from "@/lib/colis";

/* « Puis-je ouvrir le colis avant de payer ? » (clients N077) : la vitrine disait quatre fois « refusez-le », jamais si
   l'on peut ouvrir. La boutique répond une fois ; tant qu'elle n'a rien dit, rien ne change. */

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { cadreDe } = await import("@/lib/boutique");
const { modelesDePages } = await import("@/lib/gestion/pages");

const cadre = (reglages: Record<string, unknown> = {}) => cadreDe({
  boutique: { id: "b1", slug: "maymar", nom: "Maymar", langue_defaut: "fr", langues_actives: ["fr"], devise: "TND", hote_principal: "maymar.tn", nb_produits: 12 },
  configuration: { reglages, modules: [] }, theme: null, categories: [], zones: [], tranches_poids: null,
} as unknown as CadreBrut);
const oui = cadre({ "livraison.ouvrir_colis": "oui" });
const non = cadre({ "livraison.ouvrir_colis": "non" });
const FAQ = { genre: "questions", slug: "questions-frequentes" };
const LIVRAISON = { genre: "texte", slug: "livraison-et-retours" };

describe("livraison.ouvrir_colis (clients N077)", () => {
  test("non précisé : la vitrine dit exactement ce qu'elle disait", () => {
    for (const c of [cadre(), cadre({ "livraison.ouvrir_colis": "non_precise" })]) {
      expect(refusDe(c)).toEqual({ titre: t.produit.refusPossible, texte: t.produit.refusPossibleTexte });
      expect([phraseColis(c), reponseColis(c)]).toEqual([null, null]);
      expect(avecLeColis("### Autre\nTexte", FAQ, c)).toBe("### Autre\nTexte");
      expect(modelesDePages(c).some((m) => /ouvrir le colis/i.test(m.corps))).toBe(false);
    }
  });

  test("oui : devant le livreur, avant de payer", () => {
    expect(refusDe(oui).titre).toBe("Ouvrez le colis avant de payer");
    expect(phraseColis(oui)).toBe("Vous pouvez ouvrir le colis devant le livreur avant de payer.");
    expect(modelesDePages(oui).find((m) => m.cle === "questions")!.corps).toContain("### Puis-je ouvrir le colis avant de payer ?\nOui.");
    expect(modelesDePages(oui).find((m) => m.cle === "livraison")!.corps).toContain("Puis-je ouvrir le colis avant de payer ? Oui.");
  });

  test("non : on ne dit plus « si l'article ne convient pas, refusez-le », qu'on ne peut pas savoir ; le délai légal est dit", () => {
    expect(refusDe(non)).toEqual({ titre: t.produit.refusPossible, texte: "Vous pouvez refuser le colis sans l'ouvrir\u202f: rien n'est dû. Il s'ouvre une fois payé." });
    expect(phraseColis(non)).toBe("Le colis s'ouvre une fois payé.");
    expect(reponseColis(non)).toContain("10 jours ouvrables pour changer d'avis");
  });

  test("sans paiement à la livraison, la question ne se pose pas", () => {
    expect(cadre({ "livraison.ouvrir_colis": "oui", "paiement.cod_actif": false }).livraison.ouvrirColis).toBeNull();
  });

  test("les pages déjà écrites : la réponse s'ajoute, la phrase d'origine suit ; avec ses mots à elle, on n'y touche pas", () => {
    const page = `### Puis-je refuser le colis ?\n${t.produit.refusPossibleTexte}`;
    const faq = avecLeColis(page, FAQ, non);
    expect(faq).toContain(refusDe(non).texte);
    expect(faq).toContain("### Puis-je ouvrir le colis avant de payer ?\nNon,");
    expect(faq).not.toContain(t.produit.refusPossibleTexte);
    expect(avecLeColis("## Livraison\nPartout.", LIVRAISON, oui)).toEndWith(`## Ouvrir le colis\n${t.colis.ouvrirReponse}`);
    expect(avecLeColis("Notre histoire", { genre: "texte", slug: "a-propos" }, oui)).toBe("Notre histoire");
    const siens = "### Livraison\nVous pouvez ouvrir votre colis au dépôt.";
    expect(avecLeColis(siens, FAQ, oui)).toBe(siens);
  });

  test("la réponse a changé dans les réglages : la page ne dit plus l'ancienne", () => {
    const page = modelesDePages(oui).find((m) => m.cle === "questions")!.corps;
    const faq = avecLeColis(page, FAQ, non);
    expect(faq).toContain("Non, le colis s'ouvre une fois payé.");
    expect(faq).not.toContain("Oui. Ouvrez-le");
  });
});
