import { describe, expect, test } from "bun:test";
import { FILTRES_ETAT, MOTIFS, lieuDesReglages, lieuxActifs, lieuxDe, type Lieu } from "@/lib/gestion/stock";

/* La gestion du stock : les lieux d'une boutique (réglage stock.lieux) lus
   par public.gestion_lieux — un faux client de la base note ses appels —,
   les filtres de l'état du stock et les motifs des mouvements. */

const LIEUX: Lieu[] = [
  { id: "l-1", nom: "Dépôt de Sfax", sert_les_commandes: true, recoit_les_arrivages: true, pieces: 120, references: 34 },
  { id: "l-2", nom: "Boutique Lac 2", sert_les_commandes: false, recoit_les_arrivages: false, pieces: 18, references: 9 },
];

function base(data: unknown) {
  const appels: { f: string; a: Record<string, unknown> }[] = [];
  return {
    appels,
    sb: { rpc: async (f: string, a: Record<string, unknown>) => { appels.push({ f, a }); return { data }; } },
  };
}

describe("lieuxDe : les lieux de stock d'une boutique", () => {
  test("le réglage allumé : les lieux, dans l'ordre de la base", async () => {
    const { sb, appels } = base({ actif: true, lieux: LIEUX });
    expect(await lieuxDe(sb, "b-1")).toEqual(LIEUX);
    expect(appels).toEqual([{ f: "gestion_lieux", a: { p_boutique_id: "b-1" } }]);
  });

  test("le réglage éteint : aucun lieu (un seul stock), même si la base en garde", async () => {
    expect(await lieuxDe(base({ actif: false, lieux: LIEUX }).sb, "b-1")).toEqual([]);
  });

  test("une réponse vide de la base : aucun lieu, pas d'erreur", async () => {
    expect(await lieuxDe(base(null).sb, "b-1")).toEqual([]);
  });

  test("allumé sans lieu encore : une liste vide", async () => {
    expect(await lieuxDe(base({ actif: true, lieux: [] }).sb, "b-1")).toEqual([]);
  });
});

describe("lieuxActifs : l'onglet « Lieux » du stock paraît-il", () => {
  test("allumé, même sans lieu encore : oui", async () => {
    const { sb, appels } = base({ actif: true, lieux: [] });
    expect(await lieuxActifs(sb, "b-2")).toBe(true);
    expect(appels).toEqual([{ f: "gestion_lieux", a: { p_boutique_id: "b-2" } }]);
  });

  test("éteint ou illisible : non", async () => {
    expect(await lieuxActifs(base({ actif: false, lieux: LIEUX }).sb, "b-2")).toBe(false);
    expect(await lieuxActifs(base(null).sb, "b-2")).toBe(false);
  });
});

describe("FILTRES_ETAT : les filtres de l'état du stock", () => {
  test("« Tout » d'abord, puis rupture, stock bas, pièces promises, hors vente", () => {
    expect(FILTRES_ETAT.map((f) => f.cle)).toEqual(["tout", "rupture", "bas", "promis", "hors_vente"]);
    expect(FILTRES_ETAT.map((f) => f.libelle)).toEqual(["Tout", "En rupture", "Stock bas", "Pièces promises", "Hors vente"]);
  });
});

describe("MOTIFS : pourquoi le stock a bougé, en mots", () => {
  test("la correction d'inventaire se dit « Inventaire »", () => {
    expect(MOTIFS.correction).toBe("Inventaire");
  });

  test("les retours : le refus à la livraison, le client après livraison, le fournisseur", () => {
    expect(MOTIFS.retour_refus).toBe("Retour (refus)");
    expect(MOTIFS.retour_client).toBe("Retour d'un client");
    expect(MOTIFS.retour_fournisseur).toBe("Retour au fournisseur");
  });

  test("les douze motifs ont chacun un libellé distinct, qui commence par une majuscule", () => {
    const libelles = Object.values(MOTIFS);
    expect(libelles).toHaveLength(12);
    expect(new Set(libelles).size).toBe(12);
    for (const l of libelles) expect(l.charAt(0)).toBe(l.charAt(0).toLocaleUpperCase("fr"));
  });

  test("le transfert entre lieux et les pertes ont leur motif", () => {
    expect(MOTIFS.transfert).toBe("Transfert entre lieux");
    expect(MOTIFS.perte).toBe("Perte ou vol");
    expect(MOTIFS.casse).toBe("Casse");
  });
});

describe("lieuDesReglages : l'adresse de retrait des réglages, c'est quel lieu ?", () => {
  const SFAX = { id: "s", nom: "Magasin Sfax", ville: null };
  const GABES = { id: "g", nom: "Magasin Gabès", ville: null };
  test("sa ville se lit dans le nom du lieu, accents et casse compris (alpha, Mourad N045)", () => {
    expect(lieuDesReglages([SFAX, GABES], "Sfax")).toBe("s");
    expect(lieuDesReglages([SFAX, GABES], " gabes ")).toBe("g");
    expect(lieuDesReglages([SFAX, { id: "sb", nom: "Dépôt Sidi-Bouzid", ville: null }], "Sidi Bouzid")).toBe("sb");
  });
  test("la ville déjà écrite d'un lieu passe avant son nom", () => {
    expect(lieuDesReglages([{ ...SFAX, ville: "Sakiet Ezzit" }, { id: "d", nom: "Dépôt", ville: "Sfax" }], "Sfax")).toBe("d");
  });
  test("un seul lieu : c'est lui ; deux possibles, aucun, ou pas d'adresse : l'écran le demande", () => {
    expect(lieuDesReglages([GABES], "Sfax")).toBe("g");
    expect(lieuDesReglages([SFAX, { id: "s2", nom: "Dépôt Sfax", ville: null }], "Sfax")).toBeNull();
    expect(lieuDesReglages([SFAX, GABES], "Tunis")).toBeNull();
    expect(lieuDesReglages([SFAX, GABES], null)).toBeNull();
  });
});
