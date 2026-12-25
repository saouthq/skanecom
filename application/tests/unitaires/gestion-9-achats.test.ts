import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { achatsPourArrivage, boutiqueSansTva, ditCorrection, ditPrixCorriges, prixCorriges, ditPrixSurprenant, etatAchats, libelleTaux, margeArticle, messageAchats, montantAchat, origineCout, prixSurprenants, prixTapes, sansCompter, sansTva, sommeRecue, tauxMarge, ventesHt, type ChangementCout, type PrixCorriges } from "@/lib/gestion/achats";

/* Les achats (prix d'achat, marges, fournisseurs) : le taux de marge et son
   libellé, les messages des refus, et ce que l'écran d'un arrivage reçoit.
   La base est un faux client qui ne connaît que `rpc`. */

type Appel = { nom: string; args: Record<string, unknown> };
function fauxClient(reponses: Record<string, unknown>) {
  const appels: Appel[] = [];
  const sb = {
    rpc: async (nom: string, args: Record<string, unknown>) => {
      appels.push({ nom, args });
      return { data: nom in reponses ? reponses[nom] : null, error: null };
    },
  } as unknown as SupabaseClient;
  return { sb, appels };
}

describe("tauxMarge : la marge en % du prix de vente", () => {
  test("une valise vendue 189,000 TND achetée 128,520 TND laisse 32 % de marge", () => {
    expect(tauxMarge(189_000, 128_520)).toBe(32);
  });

  test("le taux est arrondi au dixième de point", () => {
    expect(tauxMarge(100_000, 66_666)).toBe(33.3);
    expect(tauxMarge(3_000, 1_000)).toBe(66.7);
    expect(tauxMarge(1_000, 999)).toBe(0.1);
  });

  test("un article donné (coût nul) a 100 % de marge ; vendu à prix coûtant, 0 %", () => {
    expect(tauxMarge(50_000, 0)).toBe(100);
    expect(tauxMarge(50_000, 50_000)).toBe(0);
  });

  test("vendu à perte, la marge est négative", () => {
    expect(tauxMarge(100_000, 120_000)).toBe(-20);
  });

  test("sans coût connu, ou sans prix de vente positif, on ne sait pas : null", () => {
    expect(tauxMarge(189_000, null)).toBeNull();
    expect(tauxMarge(189_000, undefined)).toBeNull();
    expect(tauxMarge(0, 1_000)).toBeNull();
    expect(tauxMarge(-5_000, 1_000)).toBeNull();
  });

  test("de très grands montants restent exacts", () => {
    expect(tauxMarge(9_999_999_000, 4_999_999_500)).toBe(50);
  });
});

describe("margeArticle : hors taxe quand la TVA est connue", () => {
  test("les disjoncteurs de Mourad : 20,2 % et non 25,4 %", () => {
    expect(margeArticle(412_750, 307_926, 7)).toEqual({ taux: 20.2, surTtc: false });
    expect(margeArticle(45_000, 27_448, 19)).toEqual({ taux: 27.4, surTtc: false });
  });
  test("taux inconnu : sur le prix TTC, et on le dit", () => {
    expect(margeArticle(412_750, 307_926, null)).toEqual({ taux: 25.4, surTtc: true });
    expect(margeArticle(412_750, null, undefined)).toEqual({ taux: null, surTtc: true });
  });
  test("exonéré (0 %) est un taux connu", () => {
    expect(margeArticle(100_000, 80_000, 0)).toEqual({ taux: 20, surTtc: false });
  });
});

describe("libelleTaux : le taux à la française", () => {
  test("32 s'écrit « 32 % », 33,3 avec une virgule", () => {
    expect(libelleTaux(32)).toBe("32 %");
    expect(libelleTaux(33.3)).toBe("33,3 %");
    expect(libelleTaux(0)).toBe("0 %");
    expect(libelleTaux(-12.5)).toBe("-12,5 %");
  });

  test("un taux inconnu s'écrit d'un tiret long", () => {
    expect(libelleTaux(null)).toBe("—");
  });

  test("le libellé d'un taux calculé : 128,520 sur 189,000 → « 32 % »", () => {
    expect(libelleTaux(tauxMarge(189_000, 128_520))).toBe("32 %");
    expect(libelleTaux(tauxMarge(100_000, 66_666))).toBe("33,3 %");
    expect(libelleTaux(tauxMarge(0, 1))).toBe("—");
  });
});

describe("messageAchats : les mots des refus de la base", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageAchats("role", "x")).toBe("Seuls le propriétaire et l'administrateur voient et changent les prix d'achat.");
    expect(messageAchats("coupe", "x")).toBe("Le suivi des achats est coupé : allumez-le dans Réglages → Stock et achats.");
    expect(messageAchats("prix_achat", "x")).toBe("Prix d'achat illisible : écrivez par exemple 120,500.");
    expect(messageAchats("nom", "x")).toBe("Le nom du fournisseur : de 2 à 80 caractères.");
    expect(messageAchats("double", "x")).toBe("Un fournisseur porte déjà ce nom.");
    expect(messageAchats("etat", "x")).toBe("Cet arrivage est déjà reçu ou annulé.");
  });

  test("« introuvable » et « fournisseur » disent la même chose : le fournisseur n'existe plus", () => {
    expect(messageAchats("introuvable", "x")).toBe("Ce fournisseur n'existe plus.");
    expect(messageAchats("fournisseur", "x")).toBe(messageAchats("introuvable", "y"));
  });

  test("un indice inconnu, absent ou vide rend le message brut", () => {
    expect(messageAchats(undefined, "Brut")).toBe("Brut");
    expect(messageAchats("autre", "Brut")).toBe("Brut");
    expect(messageAchats("", "Brut")).toBe("Brut");
  });
});

describe("etatAchats : le réglage achats.suivi et le droit de lire", () => {
  test("rend ce que dit la base, pour la boutique demandée", async () => {
    const { sb, appels } = fauxClient({ gestion_achats_etat: { actif: true, lisible: true } });
    expect(await etatAchats(sb, "b-1")).toEqual({ actif: true, lisible: true });
    expect(appels).toEqual([{ nom: "gestion_achats_etat", args: { p_boutique_id: "b-1" } }]);
  });

  test("une réponse vide ou partielle : coupé et illisible par défaut", async () => {
    expect(await etatAchats(fauxClient({}).sb, "b")).toEqual({ actif: false, lisible: false });
    expect(await etatAchats(fauxClient({ gestion_achats_etat: { actif: true } }).sb, "b")).toEqual({ actif: true, lisible: false });
  });
});

describe("achatsPourArrivage : ce que le formulaire d'un arrivage reçoit", () => {
  const achats = {
    fournisseurs: [{ id: "f1", nom: "Delsey Tunisie" }, { id: "f2", nom: "Import Sfax" }],
    arrivages: {
      a1: { fournisseur_id: "f1", fournisseur: "Delsey Tunisie", reliquat_de: null, reliquat_de_nom: null, reliquat: null, prix: { v1: 120_500 } },
    },
  };

  test("illisible pour ce rôle (ou coupé) : rien, et aucune autre lecture", async () => {
    const { sb, appels } = fauxClient({ gestion_achats_etat: { actif: true, lisible: false } });
    expect(await achatsPourArrivage(sb, "b-1", "a1")).toBeUndefined();
    expect(appels.map((a) => a.nom)).toEqual(["gestion_achats_etat"]);
  });

  test("un arrivage connu : ses fournisseurs, le sien, ses prix et les coûts de la boutique", async () => {
    const { sb, appels } = fauxClient({
      gestion_achats_etat: { actif: true, lisible: true },
      gestion_arrivages_achats: achats,
      gestion_couts: { v1: 118_000, v2: null },
    });
    expect(await achatsPourArrivage(sb, "b-1", "a1")).toEqual({
      fournisseurs: achats.fournisseurs,
      fournisseur_id: "f1",
      prix: { v1: 120_500 },
      couts: { v1: 118_000, v2: null },
      sans_tva: false,
    });
    expect(appels.map((a) => a.nom).sort()).toEqual(["gestion_achats_etat", "gestion_arrivages_achats", "gestion_couts", "gestion_tva_etat"]);
    expect(appels.every((a) => a.args.p_boutique_id === "b-1")).toBe(true);
  });

  test("un nouvel arrivage (sans identifiant) : les fournisseurs, aucun choisi, aucun prix", async () => {
    const { sb } = fauxClient({ gestion_achats_etat: { lisible: true }, gestion_arrivages_achats: achats, gestion_couts: {}, sans_tva: false });
    expect(await achatsPourArrivage(sb, "b-1")).toEqual({ fournisseurs: achats.fournisseurs, fournisseur_id: null, prix: {}, couts: {}, sans_tva: false });
  });

  test("un arrivage inconnu, ou une base muette : des valeurs vides, jamais une erreur", async () => {
    const { sb } = fauxClient({ gestion_achats_etat: { lisible: true }, gestion_arrivages_achats: achats });
    expect(await achatsPourArrivage(sb, "b-1", "inconnu")).toEqual({ fournisseurs: achats.fournisseurs, fournisseur_id: null, prix: {}, couts: {}, sans_tva: false });
    const muette = fauxClient({ gestion_achats_etat: { lisible: true } });
    expect(await achatsPourArrivage(muette.sb, "b-1", "a1")).toEqual({ fournisseurs: [], fournisseur_id: null, prix: {}, couts: {}, sans_tva: false });
  });
});

describe("sansTva : une boutique qui ne s'occupe pas de TVA (bêta, Slim S007)", () => {
  test("ni taux habituel, ni taux sur un seul article : pas de HT à l'écran", () => {
    expect(sansTva({ defaut: null, articles: 16, avec_taux: 0 })).toBe(true);
    expect(sansTva({ defaut: 19, articles: 16, avec_taux: 0 })).toBe(false);
    expect(sansTva({ defaut: 0, articles: 16, avec_taux: 0 })).toBe(false);
    expect(sansTva({ defaut: null, articles: 16, avec_taux: 1 })).toBe(false);
  });
  test("état illisible : on garde les mots HT et TTC", async () => {
    expect(sansTva(null)).toBe(false);
    expect(await boutiqueSansTva(fauxClient({}).sb, "b-1")).toBe(false);
  });
});

describe("origineCout : d'où vient un prix d'achat (alpha, Mourad N085)", () => {
  const c = (x: Partial<ChangementCout>): ChangementCout => ({ variante_id: "v", avant: null, apres: 41_527, le: "2026-12-28T08:28:08Z", provenance: "arrivage", arrivage: "Décembre", prix_arrivage: 41_200, ...x });
  test("la moyenne après un arrivage dit lequel, et à quel prix", () => {
    expect(origineCout(c({}))).toBe("moyenne après l'arrivage «\u202fDécembre\u202f», à 41,200 la pièce");
  });
  test("rien en stock avant lui : c'est son prix, pas une moyenne", () => {
    expect(origineCout(c({ apres: 41_200 }))).toBe("prix de l'arrivage «\u202fDécembre\u202f»");
  });
  test("un arrivage effacé depuis, et le reste", () => {
    expect(origineCout(c({ arrivage: null, prix_arrivage: null }))).toBe("à la réception d'un arrivage");
    expect(origineCout(c({ provenance: "saisie", arrivage: null }))).toBe("saisi sur la fiche");
    expect(origineCout(c({ provenance: "fichier", arrivage: null }))).toBe("venu d'un fichier importé");
  });
});

describe("un arrivage : ce qu'il coûte, et ce qu'on ne sait pas (alpha, Nadia N111, Mourad N092)", () => {
  test("« Commande de 90,000 HT » dit les 33 articles sans prix", () => {
    const r = montantAchat([{ quantite: 3, prix: 30_000 }, ...Array.from({ length: 32 }, () => ({ quantite: 2, prix: undefined })), { quantite: 1, prix: null }]);
    expect(r).toEqual({ montant: 90_000, sans_prix: 33 });
    expect(sansCompter(r.sans_prix)).toBe("sans compter 33 articles dont le prix d'achat n'est pas écrit");
    expect(sansCompter(1)).toBe("sans compter un article dont le prix d'achat n'est pas écrit");
    expect(sansCompter(0)).toBe("");
    // Donné par le fournisseur : zéro est un prix.
    expect(montantAchat([{ quantite: 5, prix: 0 }])).toEqual({ montant: 0, sans_prix: 0 });
  });
  test("le bon pointé : reçu, manquant, valeur au prix du bon ou, à défaut, au prix connu", () => {
    expect(sommeRecue([
      { annoncee: 40, recue: 30, prix: 12_000, connu: 10_000 },
      { annoncee: 5, recue: 6, prix: null, connu: 4_500 },
      { annoncee: 2, recue: 1, prix: null, connu: null },
      { annoncee: 7, recue: 0, prix: null, connu: null },
    ])).toEqual({ pieces: 37, manque: 18, montant: 387_000, sans_prix: 1 });
  });
  test("les prix tapés : au millime, un champ vide dit « sans prix », un prix illisible arrête tout", () => {
    const f = new FormData();
    f.set("q:a", "3"); f.set("p:a", "12,5"); f.set("p:b", ""); f.set("p:c", "1 249,000");
    expect(prixTapes(f)).toEqual([{ variante_id: "a", prix_achat: 12_500 }, { variante_id: "b", prix_achat: null }, { variante_id: "c", prix_achat: 1_249_000 }]);
    f.set("p:b", "douze");
    expect(prixTapes(f)).toBeNull();
    // Reçu sans annonce : le prix commencé en face d'un article pas reçu n'arrête pas la réception (l'écran ne le signale pas).
    expect(prixTapes(f, ["a"])).toEqual([{ variante_id: "a", prix_achat: 12_500 }]);
  });
  test("les prix à corriger d'un bon : seulement ceux qu'on a touchés, avec le prix que l'écran montrait", () => {
    const f = new FormData();
    f.set("p:a", "17,5"); f.set("a:a", "175,000"); f.set("p:b", "12,000"); f.set("a:b", "12,000");
    f.set("p:c", "3"); f.set("a:c", ""); f.set("p:d", ""); f.set("a:d", "8,000"); f.set("p:e", "9");
    expect(prixCorriges(f)).toEqual([{ variante_id: "a", prix_achat: 17_500, avant: 175_000 }, { variante_id: "c", prix_achat: 3_000, avant: null }, { variante_id: "e", prix_achat: 9_000 }]);
    f.set("p:b", "douze");
    expect(prixCorriges(f)).toBeNull();
  });
});

describe("un prix d'achat qui surprend (alpha, Mourad N100)", () => {
  const l = (prix: number | null, connu: number | null, vente?: number) => ({ nom: "K7403", prix, connu, vente });
  test("la virgule oubliée se voit : dix fois le prix habituel, ou un dixième, ou zéro", () => {
    expect(prixSurprenants([l(175_000, 17_012, 22_521), l(1_750, 17_012), l(0, 17_012)])).toHaveLength(3);
  });
  test("au-dessus du prix de vente, même sans prix habituel", () => {
    expect(prixSurprenants([l(23_000, null, 22_521), l(23_000, 21_000, 22_521)])).toHaveLength(2);
  });
  test("une hausse ou une remise ordinaires ne posent pas de question, un prix vide non plus", () => {
    expect(prixSurprenants([l(19_500, 17_012, 22_521), l(12_000, 17_012, 22_521), l(17_500, null), l(null, 17_012, 22_521), l(22_521, 17_012, 22_521)])).toEqual([]);
  });
  test("la question dit ce qu'on a tapé, et à quoi on le compare", () => {
    expect(ditPrixSurprenant(l(175_000, 17_012, 22_521), " HT")).toBe("tapé 175,000, d'habitude 17,012, vendu 22,521 HT");
    expect(ditPrixSurprenant(l(1_750, 17_012, 22_521), " HT")).toBe("tapé 1,750, d'habitude 17,012");
    expect(ditPrixSurprenant(l(23_000, null, 22_521))).toBe("tapé 23,000, vendu 22,521");
    expect(ditPrixSurprenant(l(null, 17_012))).toBe("tapé 0,000, d'habitude 17,012");
  });
  test("le prix de vente hors taxe vient de la base ; une base d'avant ne le donne pas, et rien ne casse", async () => {
    expect(await ventesHt(fauxClient({ gestion_prix_de_vente_ht: { v1: 22_521 } }).sb, "b-1")).toEqual({ v1: 22_521 });
    expect(await ventesHt(fauxClient({}).sb, "b-1")).toEqual({});
  });
});

describe("le prix d'un bon corrigé (alpha, Mourad N100)", () => {
  // Sans les espaces insécables de la typographie, vérifiées ailleurs.
  const nue = (texte: string) => texte.replace(/\s/g, " ");
  const dit = (x: PrixCorriges) => nue(ditPrixCorriges(x));
  const r = (x: Partial<PrixCorriges>): PrixCorriges => ({ nom: "Legrand mars", corriges: 1, moyens: 1, repris: 0, ventes: 0, reliquat: 0, ...x });
  test("ce qui a changé, et ce qui ne bouge pas", () => {
    expect(dit(r({ ventes: 2, reliquat: 1 }))).toBe("« Legrand mars » : prix corrigé. Le prix d'achat moyen et la marge suivent. 2 ventes faites depuis prennent le bon coût ; les mois passés ne bougent pas. Le reliquat attendu prend le même prix.");
    expect(dit(r({ corriges: 3, moyens: 2, repris: 1, ventes: 1 }))).toBe("« Legrand mars » : 3 prix corrigés. Le prix d'achat moyen et la marge suivent. Un article a un prix d'achat écrit à la main depuis : il ne change pas. Une vente faite depuis prend le bon coût ; les mois passés ne bougent pas.");
  });
  test("le prix d'achat écrit à la main depuis : il reste", () => {
    expect(dit(r({ moyens: 0, repris: 1 }))).toBe("« Legrand mars » : prix corrigé. Le prix d'achat de l'article a été écrit à la main depuis : il ne change pas.");
    expect(dit(r({ corriges: 2, moyens: 0, repris: 2 }))).toContain("Le prix d'achat de ces articles a été écrit à la main depuis");
    expect(dit(r({ corriges: 3, moyens: 1, repris: 2 }))).toContain("2 articles ont un prix d'achat écrit à la main depuis");
  });
  test("l'historique du prix d'achat garde l'ancien et le nouveau", () => {
    expect(ditCorrection(null, 17_500)).toBe("17,500, il n'avait pas de prix");
    const c: ChangementCout = { variante_id: "v", avant: 24_911, apres: 17_036, le: "2027-03-01T08:26:00Z", provenance: "correction", arrivage: "Legrand mars", prix_arrivage: 17_500, prix_arrivage_avant: 175_000 };
    expect(nue(origineCout(c))).toBe("arrivage « Legrand mars » corrigé : 17,500 au lieu de 175,000");
    expect(nue(origineCout({ ...c, prix_arrivage_avant: undefined }))).toContain("17,500, il n'avait pas de prix");
    expect(origineCout({ ...c, arrivage: null })).toBe("prix d'un arrivage corrigé");
  });
});
