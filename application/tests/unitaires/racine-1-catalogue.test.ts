import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Produit, Variante } from "@/lib/catalogue";
import { t } from "@/lib/i18n";

/* Le client Supabase est le vrai (créé sans réseau) ; ses deux portes,
   `rpc` et `from`, sont remplacées le temps de ce fichier par un double qui
   note chaque appel et rend la réponse préparée par le test. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { supabase } = await import("@/lib/supabase");
const cat = await import("@/lib/catalogue");
const { AxesDeclinaison } = await import("@/components/AxesDeclinaison");

type Reponse = { data: unknown; error: { message: string } | null };
type Chaine = [string, unknown[]][];
const rpcs: { nom: string; args: Record<string, unknown> }[] = [];
const lectures: { table: string; chaine: Chaine; seule: boolean }[] = [];
let repondRpc: (nom: string, args: Record<string, unknown>) => Reponse = () => ({ data: null, error: null });
let repondTable: (table: string, chaine: Chaine, seule: boolean) => Reponse = () => ({ data: [], error: null });

function requete(table: string) {
  const chaine: Chaine = [];
  const fin = (seule: boolean) => {
    lectures.push({ table, chaine, seule });
    return Promise.resolve(repondTable(table, chaine, seule));
  };
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not", "limit", "order", "in"]) b[m] = (...a: unknown[]) => { chaine.push([m, a]); return b; };
  b.maybeSingle = () => fin(true);
  b.then = (ok: (r: Reponse) => unknown, ko: (e: unknown) => unknown) => fin(false).then(ok, ko);
  return b;
}

const portes = { rpc: supabase.rpc, from: supabase.from };
let erreurs: ReturnType<typeof spyOn>;
beforeAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = (nom: string, args: Record<string, unknown>) => {
    rpcs.push({ nom, args });
    return Promise.resolve(repondRpc(nom, args));
  };
  (supabase as unknown as Record<string, unknown>).from = requete;
  erreurs = spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = portes.rpc;
  (supabase as unknown as Record<string, unknown>).from = portes.from;
  erreurs.mockRestore();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  rpcs.length = 0;
  lectures.length = 0;
  repondRpc = () => ({ data: null, error: null });
  repondTable = () => ({ data: [], error: null });
});

/* ---- Des produits de démonstration ------------------------------------------- */

let n = 0;
function variante(v: Partial<Variante> = {}): Variante {
  n += 1;
  return { id: `v${n}`, sku: `SKU-${n}`, options: {}, prix_millimes: 189_000, prix_barre_millimes: null, stock: 5, faible: false, poids_grammes: null, image_chemin: null, ...v };
}
function produit(p: Partial<Produit> = {}): Produit {
  return {
    id: "p1", slug: "valise-cabine", nom_fr: "Valise cabine", nom_ar: null, description_fr: null, description_ar: null, marque: null,
    mis_en_avant: false, position: 0, created_at: "2026-10-01T00:00:00Z", meta_titre_fr: null, meta_description_fr: null,
    categorie: null, options: [], variantes: [], images: [], caracteristiques: [], ...p,
  };
}
const axe = (cle: string) => ({ cle, label_fr: cle, label_ar: null });

/* ---- Ce qui se déduit d'une variante, d'un produit ---------------------------- */

describe("etatVariante — en stock, bientôt épuisée, épuisée", () => {
  test("un stock nul ou négatif est une rupture, même marqué « faible »", () => {
    expect(cat.etatVariante(variante({ stock: 0 }))).toBe("rupture");
    expect(cat.etatVariante(variante({ stock: -2, faible: true }))).toBe("rupture");
  });

  test("une variante au seuil d'alerte est « faible »", () => {
    expect(cat.etatVariante(variante({ stock: 2, faible: true }))).toBe("faible");
  });

  test("une variante au-dessus de son seuil est en stock", () => {
    expect(cat.etatVariante(variante({ stock: 50 }))).toBe("en-stock");
  });
});

describe("stockTotal — les pièces disponibles, toutes déclinaisons", () => {
  test("la somme des stocks des variantes", () => {
    expect(cat.stockTotal(produit({ variantes: [variante({ stock: 3 }), variante({ stock: 4 })] }))).toBe(7);
  });

  test("un stock négatif (survente) ne retranche rien aux autres", () => {
    expect(cat.stockTotal(produit({ variantes: [variante({ stock: -3 }), variante({ stock: 4 })] }))).toBe(4);
  });

  test("un produit sans variante a un stock nul", () => {
    expect(cat.stockTotal(produit())).toBe(0);
  });
});

describe("etatProduit — l'état d'un produit d'après ses déclinaisons", () => {
  test("rien en stock : rupture", () => {
    expect(cat.etatProduit(produit({ variantes: [variante({ stock: 0 }), variante({ stock: -1 })] }))).toBe("rupture");
    expect(cat.etatProduit(produit())).toBe("rupture");
  });

  test("chaque déclinaison qui reste est bientôt épuisée : le produit est « faible »", () => {
    expect(cat.etatProduit(produit({ variantes: [variante({ stock: 2, faible: true }), variante({ stock: 0 }), variante({ stock: 1, faible: true })] }))).toBe("faible");
  });

  test("une seule déclinaison au-dessus de son seuil, et le produit est « en stock »", () => {
    expect(cat.etatProduit(produit({ variantes: [variante({ stock: 2, faible: true }), variante({ stock: 30 })] }))).toBe("en-stock");
  });
});

describe("remiseCarte — la remise dite à côté du prix affiché, le plus bas", () => {
  const v = (prix: number, barre: number | null = null) => ({ prix_millimes: prix, prix_barre_millimes: barre });
  test("aucun prix barré, ou un prix barré plus bas que le prix : aucune remise", () => {
    expect(cat.remiseCarte({ variantes: [] })).toBeNull();
    expect(cat.remiseCarte({ variantes: [v(329_000), v(419_000, 400_000)] })).toBeNull();
  });
  test("elle baisse le prix affiché : dite telle quelle", () => {
    expect(cat.remiseCarte({ variantes: [v(90_000, 100_000)] })).toEqual({ pourcent: 10, partout: true });
    expect(cat.remiseCarte({ variantes: [v(90_000, 100_000), v(190_000, 200_000)] })).toEqual({ pourcent: 10, partout: true });
  });
  test("elle ne vaut que pour une autre version : « jusqu'à »", () => {
    expect(cat.remiseCarte({ variantes: [v(329_000), v(419_000, 459_000)] })).toEqual({ pourcent: 9, partout: false });
    expect(cat.remiseCarte({ variantes: [v(95_000, 100_000), v(140_000, 200_000)] })).toEqual({ pourcent: 30, partout: false });
    expect(t.catalogue.remise(9, true)).toBe("−9 %");
    expect(t.catalogue.remise(9, false)).toBe("Jusqu'à −9 %");
  });
});

describe("prixDepuis et prixJusqua — la fourchette de prix d'après les variantes", () => {
  const p = produit({ variantes: [variante({ prix_millimes: 249_000 }), variante({ prix_millimes: 189_000 }), variante({ prix_millimes: 319_500 })] });

  test("le prix affiché « à partir de » est le plus bas des variantes", () => {
    expect(cat.prixDepuis(p)).toBe(189_000);
  });

  test("le prix « jusqu'à » est le plus haut des variantes", () => {
    expect(cat.prixJusqua(p)).toBe(319_500);
  });

  test("un produit sans variante n'a pas de prix (null, jamais 0 ni l'infini)", () => {
    expect(cat.prixDepuis(produit())).toBeNull();
    expect(cat.prixJusqua(produit())).toBeNull();
  });

  test("une seule variante : le même prix aux deux bornes", () => {
    const seul = produit({ variantes: [variante({ prix_millimes: 99_000 })] });
    expect(cat.prixDepuis(seul)).toBe(cat.prixJusqua(seul));
  });

  test("une variante épuisée compte encore dans la fourchette de prix", () => {
    const q = produit({ variantes: [variante({ prix_millimes: 150_000, stock: 0 }), variante({ prix_millimes: 200_000 })] });
    expect(cat.prixDepuis(q)).toBe(150_000);
  });
});

describe("valeursAxe — les valeurs d'un axe, dans l'ordre du backoffice", () => {
  const p = produit({
    variantes: [
      variante({ options: { taille: "Cabine", couleur: "Noir" } }),
      variante({ options: { taille: "Moyenne", couleur: "Noir" } }),
      variante({ options: { taille: "Cabine", couleur: "Bordeaux" } }),
      variante({ options: { taille: "Grande", couleur: "Écru" } }),
    ],
  });

  test("l'ordre des variantes, jamais l'alphabet : Cabine, Moyenne, Grande", () => {
    expect(cat.valeursAxe(p, "taille")).toEqual(["Cabine", "Moyenne", "Grande"]);
  });

  test("chaque valeur une seule fois, accents gardés", () => {
    expect(cat.valeursAxe(p, "couleur")).toEqual(["Noir", "Bordeaux", "Écru"]);
  });

  test("un axe absent ne donne aucune valeur", () => {
    expect(cat.valeursAxe(p, "matiere")).toEqual([]);
  });

  test("une variante sans options, ou une valeur vide, est ignorée", () => {
    const q = produit({ variantes: [variante({ options: undefined as unknown as Record<string, string> }), variante({ options: { couleur: "" } }), variante({ options: { couleur: "Rouge" } })] });
    expect(cat.valeursAxe(q, "couleur")).toEqual(["Rouge"]);
  });

  test("coloris : les valeurs de l'axe couleur", () => {
    expect(cat.coloris(p)).toEqual(["Noir", "Bordeaux", "Écru"]);
  });
});

describe("stockPourValeur — le stock cumulé d'une valeur d'axe", () => {
  const p = produit({
    variantes: [
      variante({ options: { taille: "Cabine", couleur: "Noir" }, stock: 3 }),
      variante({ options: { taille: "Cabine", couleur: "Bordeaux" }, stock: -1 }),
      variante({ options: { taille: "Grande", couleur: "Noir" }, stock: 0 }),
    ],
  });

  test("la somme des variantes qui portent la valeur", () => {
    expect(cat.stockPourValeur(p, "couleur", "Noir")).toBe(3);
  });

  test("une valeur entièrement épuisée vaut 0 (elle se barre, elle ne se cache pas)", () => {
    expect(cat.stockPourValeur(p, "taille", "Grande")).toBe(0);
    expect(cat.stockPourValeur(p, "couleur", "Bordeaux")).toBe(0);
  });

  test("une valeur inconnue vaut 0", () => {
    expect(cat.stockPourValeur(p, "taille", "XXL")).toBe(0);
  });
});

describe("choixAvec — ce qu'on aura en touchant une valeur (clients N065)", () => {
  /* Escale Bagages : la Cabine existe en Marron (1 289,000) et en Angora (1 589,000), à 55 cm ; la Soute, en 66 et 82 cm. */
  const v = (id: string, format: string, taille: string, couleur: string, prix_millimes: number, stock = 3) =>
    variante({ id, prix_millimes, stock, options: { format, taille, couleur } });
  const p = produit({
    options: [{ cle: "format", label: "Format" }, { cle: "taille", label: "Taille" }, { cle: "couleur", label: "Couleur" }],
    variantes: [v("cm", "Cabine", "55 cm", "Marron", 1289000), v("ca", "Cabine", "55 cm", "Angora", 1589000), v("s66", "Soute M", "66 cm", "Marron", 1489000), v("s82", "Soute L", "82 cm", "Angora", 1889000)],
  });
  test("une combinaison qui existe : la valeur touchée, rien d'autre ne bouge", () => {
    expect(cat.choixAvec(p, { format: "Cabine", taille: "55 cm", couleur: "Marron" }, "couleur", "Angora")).toEqual({ format: "Cabine", taille: "55 cm", couleur: "Angora" });
  });
  test("sinon la plus proche : depuis Angora 82 cm, « Cabine » mène à Angora 55 cm, 1 589,000", () => {
    const choix = cat.choixAvec(p, { format: "Soute L", taille: "82 cm", couleur: "Angora" }, "format", "Cabine");
    expect(choix).toEqual({ format: "Cabine", taille: "55 cm", couleur: "Angora" });
    expect(cat.trouveVariante(p, choix)!.prix_millimes).toBe(1589000);
  });
  test("à égalité, celle en stock ; une valeur qui n'existe pas laisse le choix tel quel", () => {
    const q = { ...p, variantes: [v("cm", "Cabine", "55 cm", "Marron", 1289000, 0), v("cn", "Cabine", "50 cm", "Noir", 1300000), v("s82", "Soute L", "82 cm", "Angora", 1889000)] };
    expect(cat.choixAvec(q, { format: "Soute L", taille: "82 cm", couleur: "Angora" }, "format", "Cabine")).toEqual({ format: "Cabine", taille: "50 cm", couleur: "Noir" });
    expect(cat.choixAvec(p, { format: "Cabine", taille: "55 cm", couleur: "Marron" }, "format", "Malle")).toEqual({ format: "Malle", taille: "55 cm", couleur: "Marron" });
  });
  test("sous chaque valeur, le prix de cette version-là, pas le plus bas des autres couleurs", () => {
    const html = renderToStaticMarkup(createElement(AxesDeclinaison, { produit: p, choix: { format: "Soute L", taille: "82 cm", couleur: "Angora" }, setChoix: () => {}, prixPros: {}, prevenirRetour: false }));
    const bouton = html.match(/<span>Cabine<\/span><span class="prix-option">([^<]+)</)?.[1];
    expect(bouton?.replace(/\s/g, " ")).toBe("1 589,000 TND");
    // Un axe encore à choisir : le plus bas de ce qui reste possible.
    const seul = renderToStaticMarkup(createElement(AxesDeclinaison, { produit: p, choix: {}, setChoix: () => {}, prixPros: {}, prevenirRetour: false }));
    expect(seul.match(/<span>Cabine<\/span><span class="prix-option">([^<]+)</)?.[1].replace(/\s/g, " ")).toBe("1 289,000 TND");
  });
});

describe("trouveVariante — la déclinaison qui répond au choix du client", () => {
  const noireCabine = variante({ options: { taille: "Cabine", couleur: "Noir" } });
  const rougeCabine = variante({ options: { taille: "Cabine", couleur: "Rouge" } });
  const p = produit({ options: [axe("taille"), axe("couleur")], variantes: [noireCabine, rougeCabine] });

  test("le choix complet désigne une seule variante", () => {
    expect(cat.trouveVariante(p, { taille: "Cabine", couleur: "Rouge" })).toBe(rougeCabine);
  });

  test("un choix incomplet ne désigne rien", () => {
    expect(cat.trouveVariante(p, { taille: "Cabine" })).toBeNull();
  });

  test("une combinaison qui n'existe pas ne désigne rien", () => {
    expect(cat.trouveVariante(p, { taille: "Grande", couleur: "Noir" })).toBeNull();
  });

  test("une clé de choix hors des axes du produit est ignorée", () => {
    expect(cat.trouveVariante(p, { taille: "Cabine", couleur: "Noir", gravure: "AB" })).toBe(noireCabine);
  });

  test("un produit sans axe : sa variante unique répond à un choix vide", () => {
    const unique = variante();
    expect(cat.trouveVariante(produit({ variantes: [unique] }), {})).toBe(unique);
  });

  test("la casse compte : « noir » n'est pas « Noir »", () => {
    expect(cat.trouveVariante(p, { taille: "Cabine", couleur: "noir" })).toBeNull();
  });
});

describe("minimumVariante — la plus petite quantité commandable", () => {
  test("sans minimum, à l'unité", () => {
    expect(cat.minimumVariante(undefined)).toBe(1);
    expect(cat.minimumVariante(null)).toBe(1);
    expect(cat.minimumVariante({})).toBe(1);
  });

  test("un minimum de 6 vaut 6", () => {
    expect(cat.minimumVariante({ quantite_min: 6 })).toBe(6);
  });

  test("un minimum de 1, 0, négatif ou décimal retombe à l'unité", () => {
    for (const q of [1, 0, -3, 2.5, Number.NaN]) expect(cat.minimumVariante({ quantite_min: q })).toBe(1);
  });
});

describe("precommandeDe — la précommande ouverte d'une déclinaison épuisée", () => {
  const arrivage = { date_prevue: "2026-12-20", reste: 10 };

  test("épuisée, un arrivage annoncé avec du reste : la précommande est ouverte", () => {
    expect(cat.precommandeDe({ stock: 0, precommande: arrivage })).toEqual(arrivage);
  });

  test("en stock : pas de précommande", () => {
    expect(cat.precommandeDe({ stock: 3, precommande: arrivage })).toBeNull();
  });

  test("rien d'annoncé ou pas de variante : pas de précommande", () => {
    expect(cat.precommandeDe({ stock: 0, precommande: null })).toBeNull();
    expect(cat.precommandeDe(null)).toBeNull();
    expect(cat.precommandeDe(undefined)).toBeNull();
  });

  test("un arrivage tout précommandé (reste 0) ferme la précommande", () => {
    expect(cat.precommandeDe({ stock: 0, precommande: { date_prevue: "2026-12-20", reste: 0 } })).toBeNull();
  });

  test("le reste doit couvrir le minimum de commande : 5 restants pour un minimum de 6, fermé", () => {
    expect(cat.precommandeDe({ stock: 0, quantite_min: 6, precommande: { date_prevue: "2026-12-20", reste: 5 } })).toBeNull();
    expect(cat.precommandeDe({ stock: 0, quantite_min: 6, precommande: { date_prevue: "2026-12-20", reste: 6 } })).not.toBeNull();
  });

  test("un stock sous le minimum compte comme épuisé : 4 en stock pour un minimum de 6", () => {
    expect(cat.precommandeDe({ stock: 4, quantite_min: 6, precommande: { date_prevue: "2026-12-20", reste: 12 } })).not.toBeNull();
  });

  test("une date illisible ou un reste non entier ferment la précommande", () => {
    for (const p of [
      { date_prevue: "20/12/2026", reste: 10 }, { date_prevue: "", reste: 10 }, { date_prevue: 20261220 as unknown as string, reste: 10 },
      { date_prevue: "2026-12-20", reste: 2.5 }, { date_prevue: "2026-12-20", reste: "10" as unknown as number },
    ]) {
      expect(cat.precommandeDe({ stock: 0, precommande: p })).toBeNull();
    }
  });
});

describe("sePrecommande — la carte dit « En précommande » au lieu de « Épuisé »", () => {
  test("une déclinaison au moins se précommande", () => {
    expect(cat.sePrecommande({ variantes: [variante({ stock: 0 }), variante({ stock: 0, precommande: { date_prevue: "2026-12-20", reste: 4 } })] })).toBe(true);
  });

  test("aucune déclinaison ne se précommande", () => {
    expect(cat.sePrecommande({ variantes: [variante({ stock: 0 }), variante({ stock: 3, precommande: { date_prevue: "2026-12-20", reste: 4 } })] })).toBe(false);
    expect(cat.sePrecommande({ variantes: [] })).toBe(false);
  });
});

describe("jourPrevu — le jour prévu d'un arrivage, « 17 octobre »", () => {
  test("une date sans heure s'écrit jour et mois, en toutes lettres", () => {
    expect(cat.jourPrevu("2026-10-17")).toBe("17 octobre");
    expect(cat.jourPrevu("2026-12-25")).toBe("25 décembre");
    expect(cat.jourPrevu("2027-02-28")).toBe("28 février");
  });

  test("seule la date compte dans un horodatage : 23 h 30 UTC le 31 décembre reste le 31 décembre", () => {
    expect(cat.jourPrevu("2026-12-31T23:30:00Z")).toBe("31 décembre");
  });

  test("le 29 février d'une année bissextile existe", () => {
    expect(cat.jourPrevu("2028-02-29")).toBe("29 février");
  });

  test("le jour est le même quel que soit le fuseau du serveur ou du navigateur (Tunis, UTC, Paris, New York, Tokyo)", () => {
    const tz = process.env.TZ;
    try {
      for (const fuseau of ["Africa/Tunis", "UTC", "Europe/Paris", "America/New_York", "Asia/Tokyo"]) {
        process.env.TZ = fuseau;
        expect(cat.jourPrevu("2026-03-29")).toBe("29 mars");
        expect(cat.jourPrevu("2026-10-17")).toBe("17 octobre");
      }
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });

  test("le premier du mois s'écrit « 1er novembre »", () => {
    expect(cat.jourPrevu("2026-11-01")).toBe("1er novembre");
  });
});

describe("varianteParDefaut — la déclinaison proposée d'emblée", () => {
  test("la première en stock, même si elle n'est pas la première de la liste", () => {
    const enStock = variante({ stock: 2 });
    expect(cat.varianteParDefaut(produit({ variantes: [variante({ stock: 0 }), enStock, variante({ stock: 9 })] }))).toBe(enStock);
  });

  test("tout épuisé : la première", () => {
    const premiere = variante({ stock: 0 });
    expect(cat.varianteParDefaut(produit({ variantes: [premiere, variante({ stock: -1 })] }))).toBe(premiere);
  });

  test("aucune variante : null", () => {
    expect(cat.varianteParDefaut(produit())).toBeNull();
  });
});

/* ---- Les lectures en base -------------------------------------------------- */

describe("rayonDeplace — l'adresse d'aujourd'hui d'un rayon renommé", () => {
  test("demande l'ancienne adresse à la base, pour la boutique", async () => {
    repondRpc = () => ({ data: "bagages-cabine", error: null });
    expect(await cat.rayonDeplace("b1", "valises-cabine")).toBe("bagages-cabine");
    expect(rpcs).toEqual([{ nom: "rayon_par_ancienne_adresse", args: { p_boutique_id: "b1", p_slug: "valises-cabine" } }]);
  });

  test("une adresse jamais portée, une réponse vide ou d'un autre type : null", async () => {
    for (const data of [null, "", 42, { slug: "x" }]) {
      repondRpc = () => ({ data, error: null });
      expect(await cat.rayonDeplace("b1", "x")).toBeNull();
    }
  });

  test("une erreur de la base : null, et la trace", async () => {
    erreurs.mockClear();
    repondRpc = () => ({ data: null, error: { message: "délai dépassé" } });
    expect(await cat.rayonDeplace("b1", "x")).toBeNull();
    expect(erreurs).toHaveBeenCalledWith("rayon_par_ancienne_adresse", "délai dépassé");
  });
});

describe("listeProduits — le catalogue filtré, trié, paginé en base", () => {
  test("les valeurs par défaut : nouveautés, page 1, 24 par page, sans filtre", async () => {
    const liste = { total: 0, page: 1, par_page: 24, produits: [], facettes: { axes: [], options: {}, rayons: [], prix: null } };
    repondRpc = () => ({ data: liste, error: null });
    expect(await cat.listeProduits("b1")).toBe(liste as never);
    expect(rpcs[0]).toEqual({ nom: "liste_produits", args: { p_boutique_id: "b1", p_filtres: {}, p_tri: "nouveautes", p_page: 1, p_par_page: 24 } });
  });

  test("les critères, le tri et la page demandés partent tels quels (prix en millimes)", async () => {
    repondRpc = () => ({ data: { produits: [] }, error: null });
    const criteres = { rayon: "valises", prix_min: 100_000, prix_max: 400_000, en_stock: true, options: { couleur: ["Noir"] } };
    await cat.listeProduits("b1", criteres, "prix-asc", 3, 12);
    expect(rpcs[0].args).toEqual({ p_boutique_id: "b1", p_filtres: criteres, p_tri: "prix-asc", p_page: 3, p_par_page: 12 });
  });

  test("une erreur de la base fait tomber la liste avec un message clair", async () => {
    repondRpc = () => ({ data: null, error: { message: "AbortError" } });
    await expect(cat.listeProduits("b1")).rejects.toThrow("Catalogue illisible : AbortError");
  });
});

describe("chargeProduit — un produit publié, par son adresse", () => {
  test("lit la vue de la vitrine, filtrée par boutique et par adresse", async () => {
    const p = produit();
    repondTable = () => ({ data: p, error: null });
    expect(await cat.chargeProduit("b1", "valise-cabine")).toBe(p);
    expect(lectures[0]).toEqual({ table: "vitrine_produits", seule: true, chaine: [["select", ["*"]], ["eq", ["boutique_id", "b1"]], ["eq", ["slug", "valise-cabine"]]] });
  });

  test("un produit introuvable : null", async () => {
    repondTable = () => ({ data: null, error: null });
    expect(await cat.chargeProduit("b1", "inconnu")).toBeNull();
  });

  test("une erreur de la base : une exception explicite", async () => {
    repondTable = () => ({ data: null, error: { message: "permission refusée" } });
    await expect(cat.chargeProduit("b1", "x")).rejects.toThrow("Produit illisible : permission refusée");
  });
});

describe("achetesEnsemble — « Souvent achetés ensemble »", () => {
  test("les pièces dans l'ordre de la base (les plus souvent d'abord), pas dans celui de la lecture", async () => {
    repondRpc = () => ({ data: [{ slug: "trousse" }, { slug: "cadenas" }, { slug: "housse" }], error: null });
    repondTable = () => ({ data: [produit({ slug: "housse" }), produit({ slug: "trousse" }), produit({ slug: "cadenas" })], error: null });
    const r = await cat.achetesEnsemble("b1", ["valise-cabine"]);
    expect(r.map((p) => p.slug)).toEqual(["trousse", "cadenas", "housse"]);
    expect(rpcs[0]).toEqual({ nom: "achetes_ensemble", args: { p_boutique_id: "b1", p_slugs: ["valise-cabine"], p_limite: 4 } });
    expect(lectures[0].chaine).toContainEqual(["in", ["slug", ["trousse", "cadenas", "housse"]]]);
  });

  test("une pièce retirée entre-temps est simplement absente", async () => {
    repondRpc = () => ({ data: [{ slug: "trousse" }, { slug: "retiree" }], error: null });
    repondTable = () => ({ data: [produit({ slug: "trousse" })], error: null });
    expect((await cat.achetesEnsemble("b1", ["x"], 2)).map((p) => p.slug)).toEqual(["trousse"]);
    expect(rpcs[0].args.p_limite).toBe(2);
  });

  test("rien de réuni, ou une erreur : aucune suggestion, et aucune seconde lecture", async () => {
    for (const r of [{ data: [], error: null }, { data: null, error: null }, { data: [{ slug: "a" }], error: { message: "x" } }]) {
      lectures.length = 0;
      repondRpc = () => r;
      expect(await cat.achetesEnsemble("b1", ["x"])).toEqual([]);
      expect(lectures).toHaveLength(0);
    }
  });

  test("une lecture des produits vide ne casse rien", async () => {
    repondRpc = () => ({ data: [{ slug: "trousse" }], error: null });
    repondTable = () => ({ data: null, error: null });
    expect(await cat.achetesEnsemble("b1", ["x"])).toEqual([]);
  });
});

describe("les lectures qui ne coûtent que leur section en cas d'erreur", () => {
  test("lotsDesProduits : les lots de la base, rien sur erreur ou réponse vide", async () => {
    repondRpc = () => ({ data: [{ id: "lot1" }], error: null });
    expect(await cat.lotsDesProduits("b1", ["a", "b"])).toEqual([{ id: "lot1" }] as never);
    expect(rpcs[0]).toEqual({ nom: "vitrine_lots", args: { p_boutique_id: "b1", p_slugs: ["a", "b"] } });
    repondRpc = () => ({ data: null, error: null });
    expect(await cat.lotsDesProduits("b1", [])).toEqual([]);
    repondRpc = () => ({ data: [{ id: "x" }], error: { message: "x" } });
    expect(await cat.lotsDesProduits("b1", [])).toEqual([]);
  });

  test("produitRetire : son rayon, null pour le catalogue, undefined si l'adresse n'a jamais servi", async () => {
    repondRpc = () => ({ data: { rayon: "valises" }, error: null });
    expect(await cat.produitRetire("b1", "ancienne")).toEqual({ rayon: "valises" });
    expect(rpcs[0]).toEqual({ nom: "produit_retire", args: { p_boutique_id: "b1", p_slug: "ancienne" } });
    repondRpc = () => ({ data: { rayon: null }, error: null });
    expect(await cat.produitRetire("b1", "ancienne")).toEqual({ rayon: null });
    repondRpc = () => ({ data: null, error: null });
    expect(await cat.produitRetire("b1", "jamais")).toBeUndefined();
    repondRpc = () => ({ data: { rayon: "x" }, error: { message: "x" } });
    expect(await cat.produitRetire("b1", "x")).toBeUndefined();
  });

  test("planMarques : les marques au seuil demandé, rien sur erreur", async () => {
    const lignes = [{ rayon: null, marque: "DeWalt", produits: 12 }];
    repondRpc = () => ({ data: lignes, error: null });
    expect(await cat.planMarques("b1", 3)).toEqual(lignes);
    expect(rpcs[0]).toEqual({ nom: "vitrine_plan_marques", args: { p_boutique_id: "b1", p_seuil: 3 } });
    repondRpc = () => ({ data: null, error: null });
    expect(await cat.planMarques("b1", 3)).toEqual([]);
    repondRpc = () => ({ data: lignes, error: { message: "x" } });
    expect(await cat.planMarques("b1", 3)).toEqual([]);
  });
});

describe("planDuSite — chaque produit publié", () => {
  test("les lignes de la base", async () => {
    const lignes = [{ slug: "valise-cabine", nom: "Valise cabine", maj: "2026-11-02", image: null }];
    repondRpc = () => ({ data: lignes, error: null });
    expect(await cat.planDuSite("b1")).toEqual(lignes);
    expect(rpcs[0]).toEqual({ nom: "vitrine_plan", args: { p_boutique_id: "b1" } });
  });

  test("une réponse vide : un plan vide", async () => {
    repondRpc = () => ({ data: null, error: null });
    expect(await cat.planDuSite("b1")).toEqual([]);
  });

  test("une erreur : une exception (un plan du site faux vaut moins qu'une erreur)", async () => {
    repondRpc = () => ({ data: null, error: { message: "boom" } });
    await expect(cat.planDuSite("b1")).rejects.toThrow("Plan du site illisible : boom");
  });
});

describe("fluxProduits — le flux Merchant, mille produits par page", () => {
  const page = (taille: number, debut: number) => Array.from({ length: taille }, (_, i) => ({ slug: `p${debut + i}` }));

  test("une page incomplète arrête la lecture", async () => {
    repondRpc = () => ({ data: page(3, 0), error: null });
    expect(await cat.fluxProduits("b1")).toHaveLength(3);
    expect(rpcs).toEqual([{ nom: "vitrine_flux", args: { p_boutique_id: "b1", p_limite: 1000, p_decalage: 0 } }]);
  });

  test("les pages pleines s'enchaînent, décalées de mille, jusqu'à la première incomplète", async () => {
    repondRpc = (_, args) => ({ data: page((args.p_decalage as number) < 2000 ? 1000 : 500, args.p_decalage as number), error: null });
    const tout = await cat.fluxProduits("b1");
    expect(tout).toHaveLength(2500);
    expect(rpcs.map((r) => r.args.p_decalage)).toEqual([0, 1000, 2000]);
    expect((tout[2499] as { slug: string }).slug).toBe("p2499");
  });

  test("le plafond est tenu : 5000 produits au plus par défaut", async () => {
    repondRpc = (_, args) => ({ data: page(1000, args.p_decalage as number), error: null });
    expect(await cat.fluxProduits("b1")).toHaveLength(5000);
    expect(rpcs).toHaveLength(5);
  });

  test("un plafond plus bas s'arrête plus tôt", async () => {
    repondRpc = (_, args) => ({ data: page(1000, args.p_decalage as number), error: null });
    expect(await cat.fluxProduits("b1", 2000)).toHaveLength(2000);
  });

  test("une réponse vide : un flux vide", async () => {
    repondRpc = () => ({ data: null, error: null });
    expect(await cat.fluxProduits("b1")).toEqual([]);
  });

  test("une erreur à n'importe quelle page fait tomber le flux", async () => {
    repondRpc = (_, args) => (args.p_decalage === 0 ? { data: page(1000, 0), error: null } : { data: null, error: { message: "délai" } });
    await expect(cat.fluxProduits("b1")).rejects.toThrow("Flux produits illisible : délai");
  });
});

describe("promoJusquAu : le dernier jour d'un prix barré", () => {
  const p = (barre: number | null) => ({ id: "p1", variantes: [{ prix_millimes: 70_000, prix_barre_millimes: barre }] }) as unknown as Produit;
  test("demandé pour un prix barré seulement", async () => {
    rpcs.length = 0;
    expect(await cat.promoJusquAu("b1", p(null))).toBeNull();
    expect(await cat.promoJusquAu("b1", p(70_000))).toBeNull();
    expect(rpcs).toEqual([]);
    repondRpc = () => ({ data: "2027-01-31", error: null });
    expect(await cat.promoJusquAu("b1", p(100_000))).toBe("2027-01-31");
    expect(rpcs).toEqual([{ nom: "promo_jusqu_au", args: { p_boutique_id: "b1", p_produit_id: "p1" } }]);
  });
  test("sans fin prévue, ou illisible : la fiche se passe de la date", async () => {
    repondRpc = () => ({ data: null, error: null });
    expect(await cat.promoJusquAu("b1", p(100_000))).toBeNull();
    repondRpc = () => ({ data: null, error: { message: "coupée" } });
    expect(await cat.promoJusquAu("b1", p(100_000))).toBeNull();
  });
});
