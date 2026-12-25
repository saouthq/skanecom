import { describe, expect, test } from "bun:test";
import { cherche, type BoutiqueCherchee, type Demande, type Options } from "@/lib/recherche";
import { fr } from "@/lib/i18n/fr";
import { normalise } from "@/lib/recherche-phrase";
import type { Liste } from "@/lib/catalogue";

/* Ce que la recherche répond, contre un petit catalogue en mémoire qui cherche comme la base : tous les mots, dans le
   nom, le rayon ou la description. « moins de 50 » montrait des articles à 129, 329 et 459, parce que leur fiche
   portait un 50 quelque part ; « cadeau » ne trouvait rien dans une boutique qui a un rayon Coffrets (clients N075). */

type P = { id: string; nom: string; rayon: string; prix: number; barre?: number; stock?: number; couleur?: string; description?: string; sku?: string; version?: Record<string, string> };
const CATALOGUE: P[] = [
  { id: "echarpe", nom: "Écharpe en laine", rayon: "accessoires", prix: 25500 },
  { id: "ceinture", nom: "Ceinture tressée", rayon: "accessoires", prix: 35000 },
  { id: "bonnet", nom: "Bonnet côtelé", rayon: "accessoires", prix: 50000, stock: 0 },
  { id: "robe50", nom: "Robe longue", rayon: "robes", prix: 129000, description: "Taille mannequin 50" },
  { id: "manteau", nom: "Manteau 50 % laine", rayon: "robes", prix: 459000 },
  { id: "robenoire", nom: "Robe courte", rayon: "robes", prix: 89000, couleur: "Noir" },
];
const RAYONS = [{ slug: "accessoires", nom_fr: "Accessoires", nom_ar: null }, { slug: "robes", nom_fr: "Robes", nom_ar: null }];

function boutique(plus: Partial<BoutiqueCherchee> & { catalogue?: P[] } = {}) {
  const catalogue = plus.catalogue ?? CATALOGUE;
  const demandes: Parameters<Demande>[] = [];
  const cadre: BoutiqueCherchee = { categories: RAYONS, recherchePhrase: false, prixBarres: true, prixMasques: false, ...plus };
  const demande: Demande = async (c, tri, parPage) => {
    demandes.push([c, tri, parPage]);
    const cherches = normalise(c.q ?? "").split(" ").filter(Boolean).map((m) => (m.length > 3 ? m.replace(/s$/, "") : m));
    const nomRayon = (slug: string) => cadre.categories.find((r) => r.slug === slug)?.nom_fr ?? "";
    const trouves = catalogue.filter((p) => {
      const texte = normalise(`${p.nom} ${nomRayon(p.rayon)} ${p.description ?? ""} ${p.couleur ?? ""} ${Object.values(p.version ?? {}).join(" ")} ${p.sku ?? ""}`);
      return (c.approche ? cherches.some((m) => normalise(p.nom).includes(m.slice(0, 4))) : cherches.every((m) => texte.includes(m)))
        && (!c.rayon || p.rayon === c.rayon) && (!c.en_stock || (p.stock ?? 3) > 0) && (!c.promo || (p.barre ?? 0) > p.prix)
        && (c.prix_min === undefined || p.prix >= c.prix_min) && (c.prix_max === undefined || p.prix <= c.prix_max)
        && (!c.options?.couleur || c.options.couleur.includes(p.couleur ?? ""));
    });
    if (tri === "prix-asc") trouves.sort((a, b) => a.prix - b.prix);
    if (tri === "prix-desc") trouves.sort((a, b) => b.prix - a.prix);
    return {
      total: trouves.length, page: 1, par_page: parPage,
      produits: trouves.slice(0, parPage).map((p) => ({ id: p.id, nom_fr: p.nom, nom_ar: null, marque: null, variantes: [{ sku: p.sku ?? p.id, options: p.version ?? {} }] })),
      facettes: { axes: [{ cle: "couleur", label_fr: "Couleur", label_ar: null }], options: { couleur: [{ valeur: "Noir", compte: 1 }] }, rayons: [], prix: null },
    } as unknown as Liste;
  };
  return { cadre, demande, demandes };
}

async function joue(phrase: string, plus: Parameters<typeof boutique>[0] = {}, options: Options = {}) {
  const b = boutique(plus);
  const r = await cherche(phrase, b.cadre, b.demande, options);
  return { ...r, ids: r.liste.produits.map((p) => p.id), demandes: b.demandes };
}

describe("un prix demandé (clients N075)", () => {
  test("« moins de 50 » : les prix jusqu'à 50, sans le réglage « Recherche en phrase », et jamais un article à 459", async () => {
    for (const p of ["moins de 50", "Moins de 50 dinars", "50 dt max"]) expect((await joue(p)).ids).toEqual(["echarpe", "ceinture", "bonnet"]);
    expect((await joue("à partir de 100")).ids).toEqual(["robe50", "manteau"]);
    expect((await joue("entre 50 et 100")).ids).toEqual(["bonnet", "robenoire"]);
  });

  test("trier et ne garder que l'en-stock gardent le prix", async () => {
    expect((await joue("moins de 90", {}, { tri: "prix-desc" })).ids).toEqual(["robenoire", "bonnet", "ceinture", "echarpe"]);
    expect((await joue("moins de 90", {}, { enStock: true, tri: "prix-asc" })).ids).toEqual(["echarpe", "ceinture", "robenoire"]);
  });

  test("le reste de la phrase est cherché dans ce prix ; ce qui ne se trouve pas est dit, jamais remplacé par un autre prix", async () => {
    expect((await joue("robe moins de 100")).ids).toEqual(["robenoire"]);
    const rien = await joue("robe moins de 50");
    expect([rien.ids, rien.ignores]).toEqual([["echarpe", "ceinture", "bonnet"], "robe"]);
    const mots = await joue("robe turquoise moins de 100");
    expect([mots.ids, mots.comprise!.reste, mots.ignores]).toEqual([["robenoire"], "robe", "turquoise"]);
    const faute = await joue("ceintre moins de 100");
    expect([faute.ids, faute.proche]).toEqual([["ceinture"], true]);
  });

  test("un nom de modèle n'est pas un prix : « Air Max 90 », « iPhone 17 Pro Max 256 », « 38-40 », une référence", async () => {
    const catalogue: P[] = [
      { id: "airmax", nom: "Air Max 90", rayon: "accessoires", prix: 420000 },
      { id: "iphone", nom: "iPhone 17 Pro Max", rayon: "accessoires", prix: 3805000, version: { stockage: "256 Go" } },
      { id: "verre", nom: "Verre trempé iPhone 17 Pro", rayon: "accessoires", prix: 35000 },
      { id: "jean", nom: "Jean droit", rayon: "robes", prix: 120000, version: { taille: "38-40" } },
      { id: "joint", nom: "Joint torique", rayon: "accessoires", prix: 39000, sku: "1234-56" },
    ];
    for (const recherchePhrase of [false, true]) {
      const vu = async (phrase: string) => (await joue(phrase, { catalogue, recherchePhrase })).ids;
      // Compris « 90 TND au plus », « 256 TND au plus », « 38 à 40 TND » : l'article cherché était caché.
      expect([await vu("air max 90"), await vu("iphone 17 pro max 256"), await vu("38-40"), await vu("1234-56")]).toEqual([["airmax"], ["iphone"], ["jean"], ["joint"]]);
      // La boutique n'a pas d'iPad : « 7 TND au moins » montrait tout le reste.
      expect((await joue("ipad mini 7", { catalogue, recherchePhrase })).comprise).toBeNull();
      // Une vraie demande de prix le reste, dite courte ou longue.
      expect(await vu("verre max 40")).toEqual(["verre"]);
      expect(await vu("max 40")).toEqual(["verre", "joint"]);
      expect(await vu("30-40")).toEqual(["verre", "joint"]);
      expect((await joue("jean max 50", { catalogue, recherchePhrase })).ignores).toBe("jean");
    }
  });

  test("« 50 » tout court : d'abord ce qui porte ce nombre ; rien : un budget, dit comme tel (clients N082)", async () => {
    // Ici deux fiches portent un 50 : c'est elles qu'il a peut-être tapées.
    expect((await joue("50")).ids).toEqual(["robe50", "manteau"]);
    const sans = { catalogue: CATALOGUE.filter((p) => !["robe50", "manteau"].includes(p.id)) };
    for (const p of ["50", "cinquante"]) {
      const r = await joue(p, sans);
      expect([r.ids, r.comprise?.morceaux]).toEqual([["echarpe", "ceinture", "bonnet"], [{ genre: "prix", libelle: "50 TND au plus" }]]);
    }
    expect((await joue("20", sans)).ids).toEqual([]); // rien à ce prix : pas de budget inventé
    expect((await joue("50", { ...sans, prixMasques: true })).comprise).toBeNull();
    expect((await joue("50", sans, { mot: true })).comprise).toBeNull();
    expect((await joue("moins de cinquante")).ids).toEqual(["echarpe", "ceinture", "bonnet"]);
  });

  test("rien à ce prix est la réponse", async () => {
    const r = await joue("moins de 10");
    expect([r.ids, r.comprise!.prixMax, r.elargie]).toEqual([[], 10, null]);
  });

  test("« mot pour mot » ne ramène pas les 50 d'autres prix ; prix masqués, un prix ne se cherche pas", async () => {
    expect((await joue("moins de 50", {}, { mot: true })).ids).toEqual([]);
    expect((await joue("moins de 50", { prixMasques: true, recherchePhrase: true })).comprise).toBeNull();
  });
});

describe("une phrase comprise (réglage allumé)", () => {
  test("le rayon, la couleur, et devant les pièces qui portent ce nom ; triée, l'ordre du tri", async () => {
    const catalogue = [...CATALOGUE, { id: "nom", nom: "Robe noire de fête", rayon: "accessoires", prix: 99000 }];
    const r = await joue("robe noire", { recherchePhrase: true, catalogue });
    expect([r.ids, r.liste.total]).toEqual([["nom", "robenoire"], 2]);
    expect((await joue("robe noire", { recherchePhrase: true, catalogue }, { tri: "prix-asc" })).ids).toEqual(["robenoire"]);
  });

  test("rien de trouvé pour la phrase : mot pour mot, comme avant ; « soldes » sans promotion : rien, et pas les fiches qui en parlent", async () => {
    expect((await joue("accessoires noirs en promo", { recherchePhrase: true })).comprise).toBeNull();
    const soldes = await joue("soldes", { catalogue: [{ id: "x", nom: "Fin de soldes", rayon: "robes", prix: 1000 }] });
    expect(soldes.ids).toEqual([]);
    expect((await joue("soldes", { catalogue: [{ ...CATALOGUE[0], barre: 40000 }, CATALOGUE[1]] })).ids).toEqual(["echarpe"]);
    expect((await joue("en promo", { recherchePhrase: true, prixBarres: false })).comprise).toBeNull();
    // Un mot de trop dans un rayon compris : il est dit, le rayon reste.
    expect(await joue("accessoires turquoise en stock", { recherchePhrase: true })).toMatchObject({ ids: ["echarpe", "ceinture"], ignores: "turquoise" });
  });
});

describe("une occasion : « cadeau », « ramadan », « aïd » (clients N075)", () => {
  const coffrets = { categories: [...RAYONS, { slug: "coffrets", nom_fr: "Coffrets", nom_ar: null }], catalogue: [...CATALOGUE, { id: "savons", nom: "Six savons du hammam", rayon: "coffrets", prix: 59000 }] };

  test("le rayon de la boutique d'abord, dans le prix demandé", async () => {
    const r = await joue("cadeau", coffrets);
    expect([r.ids, r.occasion]).toEqual([["savons"], { genre: "rayon", nom: "Coffrets", pour: "cadeau" }]);
    expect((await joue("cadeau aïd", coffrets)).ids).toEqual(["savons"]);
    const cher = await joue("cadeau moins de 40", coffrets);
    expect([cher.ids, cher.occasion]).toEqual([["echarpe", "ceinture"], { genre: "petits-prix", pour: "cadeau" }]);
  });

  test("une fiche qui porte le mot passe avant ; « aïd » n'est ni dans « plaid » ni dans « aide »", async () => {
    const catalogue = [{ id: "iftar", nom: "Coffret ramadan Iftar", rayon: "robes", prix: 80000 }, { id: "plaid", nom: "Plaid en laine", rayon: "robes", prix: 70000 }];
    expect(await joue("ramadan", { catalogue })).toMatchObject({ ids: ["iftar"], occasion: null });
    expect((await joue("cadeau ramadan", { catalogue })).elargie).toBe("ramadan");
    expect((await joue("aïd", { catalogue: [catalogue[1]] })).occasion).toEqual({ genre: "petits-prix", pour: "aïd" });
    expect((await joue("cadeau aïd", { catalogue: [catalogue[1], { id: "nappe", nom: "Nappe de l'aïd", rayon: "robes", prix: 1 }] })).ids).toEqual(["nappe"]);
  });

  test("un coffret à offrir, sans rayon ; pas un coffret d'embouts", async () => {
    const catalogue = [{ id: "parfums", nom: "Coffret trois parfums", rayon: "robes", prix: 99000 }, { id: "embouts", nom: "Coffret d'embouts", rayon: "robes", prix: 30000 }];
    const r = await joue("cadeau", { catalogue });
    expect([r.ids, r.liste.total, r.elargie]).toEqual([["parfums"], 1, "coffret"]);
  });

  test("sinon les promotions en cours, sinon les petits prix, dits comme tels, du moins cher au plus cher", async () => {
    const promo = await joue("ramadan", { catalogue: [CATALOGUE[0], { ...CATALOGUE[1], barre: 40000 }] });
    expect([promo.ids, promo.occasion]).toEqual([["ceinture"], { genre: "promo", pour: "ramadan" }]);
    const petits = await joue("idée cadeau pour elle", { catalogue: [...CATALOGUE, { id: "devis", nom: "Sur demande", rayon: "robes", prix: 0 }] });
    expect(petits.ids).toEqual(["echarpe", "ceinture", "robenoire", "robe50", "manteau"]);
    expect(petits.demandes.at(-1)![2]).toBe(12);
    expect((await joue("cadeau", { prixMasques: true })).occasion).toBeNull();
    expect((await joue("cadeau", { catalogue: [] })).ids).toEqual([]);
  });

  test("ce que la phrase dit d'autre est gardé : « cadeau robe »", async () => {
    expect(await joue("cadeau robe", coffrets)).toMatchObject({ ids: ["savons"] });
    expect(await joue("cadeau robe")).toMatchObject({ ids: ["robe50", "manteau", "robenoire"], elargie: "robe" });
    // Un rayon déjà compris : on y reste.
    expect(await joue("robes cadeau", { ...coffrets, recherchePhrase: true })).toMatchObject({ occasion: { genre: "petits-prix" }, ids: ["robenoire", "robe50", "manteau"] });
  });
});

describe("rien ne porte ces mots", () => {
  test("moins de mots, le mot d'ici, le nom le plus proche ; triés aussi", async () => {
    expect(await joue("robe bretelles terracotta")).toMatchObject({ elargie: "robe" });
    expect(await joue("blouson", { catalogue: [{ id: "v", nom: "Veste en lin", rayon: "robes", prix: 1000 }] })).toMatchObject({ ids: ["v"], elargie: "veste" });
    expect(await joue("robe bretelles terracotta", {}, { tri: "prix-asc" })).toMatchObject({ elargie: "robe", ids: ["robenoire", "robe50", "manteau"] });
    expect(await joue("bonnnet")).toMatchObject({ proche: true, ids: ["bonnet"] });
    expect((await joue("la")).ids).toEqual(expect.any(Array));
    expect((await joue("comment choisir")).proche).toBe(false);
    expect((await joue("zzz")).ids).toEqual([]);
  });

  test("« en stock seulement » : la pièce existe, elle est épuisée ; on ne montre pas autre chose à sa place", async () => {
    expect(await joue("bonnet", {}, { enStock: true })).toMatchObject({ ids: [], elargie: null, proche: false });
  });
});

test("le mot des boutiques, avec un prix : « trolley moins de 200 » trouve la valise, pas la plus chère", async () => {
  const r = await joue("trolley moins de 200", { catalogue: [
    { id: "cabine", nom: "Valise cabine", rayon: "accessoires", prix: 159000 }, { id: "soute", nom: "Valise de soute", rayon: "accessoires", prix: 389000 }] });
  expect(r.ids).toEqual(["cabine"]);
});

test("ce que la page dit d'une occasion ou d'un prix : le nombre juste, au singulier aussi", () => {
  const v = fr.recherche;
  expect(v.occasionRayon(12, "cadeau", "Coffrets")).toBe("Pour « cadeau », voyez le rayon « Coffrets » : 12 pièces");
  expect(v.occasionRayon(1, "cadeau", "Coffrets")).toBe("Pour « cadeau », voyez le rayon « Coffrets » : une pièce");
  expect(v.occasionPromo(3, "aïd")).toBe("Rien ne porte le nom « aïd ». Les 3 pièces en promotion en ce moment :");
  expect(v.occasionPromo(1, "aïd")).toBe("Rien ne porte le nom « aïd ». La pièce en promotion en ce moment :");
  expect(v.occasionPetitsPrix("ramadan")).toBe("Rien ne porte le nom « ramadan ». Nos petits prix, du moins cher au plus cher :");
  expect(v.ignoresPrix("bijou")).toBe("Rien pour « bijou » à ce prix : voici ce que la boutique a dans ces prix.");
});
