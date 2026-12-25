import type { CriteresSql, Liste, Produit, TriSql } from "./catalogue";
import { champ } from "./i18n";
import { motsDIci } from "./mots-dici";
import { dinarsVersMillimes } from "./prix";
import {
  budgetSeul, coffretAOffrir, comprendre, motsUtiles, neDitQueLesSoldes, neNommeRien, nomme, occasionDe, parleDePrix, porteLeMot, prixIncertain, type Comprise, type Occasion,
} from "./recherche-phrase";

/* ============================================================================
   CE QUE LA RECHERCHE RÉPOND — la page des résultats et les suggestions
   pendant la frappe posent les mêmes questions, dans le même ordre :

   1. une phrase comprise (lib/recherche-phrase.ts) : le prix toujours, le
      rayon et les déclinaisons avec le réglage catalogue.recherche_phrase ;
   2. sinon, mot pour mot (public.liste_produits) ;
   3. une occasion (« cadeau », « ramadan ») qu'aucune fiche ne nomme : le
      rayon ou les coffrets de la boutique, ses promotions, ses petits prix ;
   4. rien : les mots d'ici, moins de mots, puis le nom le plus proche.

   Deux promesses. Ce qui est montré est toujours dit (`Trouvee`). Et un prix
   demandé n'est jamais oublié : « moins de 50 » ne montre rien au-dessus de
   50, même quand il faut élargir, même trié (alpha, clients N075). Mais « Air
   Max 90 », « iPhone 17 Pro Max 256 » ou « 38-40 » ne sont un prix que si la
   boutique n'a rien qui porte ces mots.
   ========================================================================== */

export type Demande = (criteres: CriteresSql, tri: TriSql, parPage: number) => Promise<Liste>;

export type BoutiqueCherchee = {
  categories: { slug: string; nom_fr: string | null; nom_ar: string | null }[];
  recherchePhrase: boolean;
  prixBarres: boolean;
  prixMasques: boolean;
};

export type Options = {
  /** « Chercher mot pour mot » : la phrase telle quelle. */
  mot?: boolean;
  tri?: TriSql;
  enStock?: boolean;
  parPage?: number;
};

export type Trouvee = {
  liste: Liste;
  comprise: Comprise | null;
  /** Les mots de la phrase comprise qui n'ont rien donné. */
  ignores: string | null;
  /** Rien pour tous les mots : ceux qui ont répondu. */
  elargie: string | null;
  /** Rien ne porte ces mots : les noms les plus proches. */
  proche: boolean;
  /** Ce que la boutique a pour cette occasion : un rayon (son nom), ses promotions, ses petits prix. */
  occasion: ({ genre: "rayon"; nom: string } | { genre: "promo" | "petits-prix" }) & { pour: string } | null;
};

const RIEN: Omit<Trouvee, "liste"> = { comprise: null, ignores: null, elargie: null, proche: false, occasion: null };
/** Assez de petits prix pour choisir, pas assez pour remonter jusqu'aux plus chers. */
const PETITS_PRIX = 12;

/** Cette pièce porte tous ces mots : dans son nom, sa marque et une de ses versions, ou c'est sa référence. */
const porteTout = (p: Produit, phrase: string): boolean => {
  const nom = `${champ(p, "nom")} ${p.marque ?? ""}`;
  return p.variantes.some((v) => nomme(`${nom} ${Object.values(v.options).join(" ")}`, phrase) || v.sku.toLowerCase() === phrase.toLowerCase());
};

const garde = (liste: Liste, produits: Liste["produits"]): Liste => ({ ...liste, total: produits.length, produits });

export async function cherche(requete: string, boutique: BoutiqueCherchee, demande: Demande, options: Options = {}): Promise<Trouvee> {
  const { mot = false, tri = "pertinence", enStock = false, parPage = 48 } = options;
  const stock: CriteresSql = enStock ? { en_stock: true } : {};
  const pose = (criteres: CriteresSql) => demande({ ...criteres, ...stock }, tri, parPage);
  const prixDit = parleDePrix(requete) && !boutique.prixMasques;
  const soldes = boutique.prixBarres && neDitQueLesSoldes(requete);
  const doute = prixDit && !mot && prixIncertain(requete);
  if (doute) {
    const l = await pose({ q: requete });
    if (l.produits.some((p) => porteTout(p, requete))) return { ...RIEN, liste: l };
  }
  /** Lue comme un prix, une phrase douteuse ne mène à rien : aucun de ses autres mots n'existe ici (« iPad mini 7 »), ou
   *  elle n'a que ses nombres (« 38-40 »). Elle est alors cherchée comme elle est écrite. */
  const vaine = async (c: Trouvee): Promise<boolean> =>
    c.ignores ? (await demande({ q: c.ignores }, "pertinence", 1)).total === 0 : c.liste.total === 0 && c.comprise?.morceaux.length === 1;

  /** Une occasion qu'aucune fiche ne nomme : ce que la boutique a vraiment, dans les prix demandés. */
  const pourLOccasion = async (o: Occasion, base: CriteresSql): Promise<Trouvee | null> => {
    const texte = o.reste ? { q: o.reste } : {};
    if (o.reste || o.mots.length > 1) {
      // « cadeau aïd » : un seul des deux mots est peut-être écrit quelque part.
      for (const m of o.mots) {
        const l = await pose({ ...base, q: m });
        const siens = l.produits.filter((p) => m.length > 3 || porteLeMot(champ(p, "nom"), [m]));
        if (siens.length > 0) return { ...RIEN, liste: m.length > 3 ? l : garde(l, siens), elargie: m };
      }
    }
    // La phrase nomme déjà un rayon (« cadeau femme ») : on y reste.
    const rayons = base.rayon ? [] : o.rayons(boutique.categories.map((c) => ({ slug: c.slug, nom: champ(c, "nom") })));
    for (const criteres of o.reste ? [texte, {}] : [{}]) for (const r of rayons.slice(0, 3)) {
      const l = await pose({ ...base, ...criteres, rayon: r.slug });
      if (l.total > 0) return { ...RIEN, liste: l, occasion: { genre: "rayon", nom: r.nom, pour: o.nom } };
    }
    if (o.reste) {
      const l = await pose({ ...base, ...texte });
      if (l.total > 0) return { ...RIEN, liste: l, elargie: o.reste };
    }
    const coffrets = await pose({ ...base, q: "coffret" });
    const aOffrir = coffrets.produits.filter((p) => coffretAOffrir(champ(p, "nom")));
    if (aOffrir.length > 0) return { ...RIEN, liste: garde(coffrets, aOffrir), elargie: "coffret" };
    if (boutique.prixMasques) return null;
    if (boutique.prixBarres) {
      const l = await pose({ ...base, promo: true });
      if (l.total > 0) return { ...RIEN, liste: l, occasion: { genre: "promo", pour: o.nom } };
    }
    // Un prix à zéro n'est pas un petit prix, c'est un prix à demander.
    const l = await demande({ prix_min: 1, ...base, en_stock: true }, "prix-asc", PETITS_PRIX);
    return l.total > 0 ? { ...RIEN, liste: garde(l, l.produits), occasion: { genre: "petits-prix", pour: o.nom } } : null;
  };

  /** La phrase comprise : avec ses mots restants, puis avec moins de mots, puis sans eux (`ignores`, dits à l'écran). */
  const chercheComprise = async (): Promise<Trouvee | null> => {
    // Le réglage éteint, seul le prix (et « en stock ») se comprend : le reste est cherché comme il est écrit.
    const tout = boutique.recherchePhrase || soldes ? await demande({}, "nouveautes", 1) : null;
    const comprise = comprendre(requete, {
      rayons: tout ? boutique.categories.map((c) => ({ slug: c.slug, nom: champ(c, "nom") })) : [],
      axes: (tout?.facettes.axes ?? []).map((a) => ({
        cle: a.cle, nom: champ(a, "label"), valeurs: (tout!.facettes.options[a.cle] ?? []).map((o) => o.valeur),
      })),
    });
    // Prix barrés masqués (réglage) : la boutique ne montre pas ses promotions, la page non plus. Prix masqués : pas de prix.
    if (!comprise || (comprise.promo && !boutique.prixBarres) || (boutique.prixMasques && (comprise.prixMin !== null || comprise.prixMax !== null))) return null;
    const prix: CriteresSql = {
      ...(comprise.prixMin !== null ? { prix_min: dinarsVersMillimes(comprise.prixMin) } : {}),
      ...(comprise.prixMax !== null ? { prix_max: dinarsVersMillimes(comprise.prixMax) } : {}),
    };
    const criteres: CriteresSql = {
      ...(comprise.rayon ? { rayon: comprise.rayon } : {}),
      ...(Object.keys(comprise.options).length ? { options: comprise.options } : {}),
      ...(comprise.enStock ? { en_stock: true } : {}),
      ...(comprise.promo ? { promo: true } : {}),
      ...prix,
    };

    /** Précédé des pièces qui portent ce nom : « valise cabine » est un rayon et une taille, mais aussi la « Valise
     *  cabine business » — les suggestions la montraient, la page la cachait (alpha, 23/12). */
    const avecCellesDeCeNom = async (liste: Liste): Promise<Liste> => {
      // Sans rayon ni version comprise, le texte cherche déjà ces noms ; triée, la liste garde son ordre.
      if (tri !== "pertinence" || (!comprise.rayon && Object.keys(comprise.options).length === 0)) return liste;
      const nom = motsUtiles(requete) ?? requete;
      const exactes = (await demande({ ...prix, ...stock, q: nom }, "pertinence", 12)).produits.filter((p) => nomme(champ(p, "nom"), nom));
      const dejaLa = new Set(liste.produits.map((p) => p.id));
      const devant = new Set(exactes.map((p) => p.id));
      return {
        ...liste, total: liste.total + exactes.filter((p) => !dejaLa.has(p.id)).length,
        produits: [...exactes, ...liste.produits.filter((p) => !devant.has(p.id))],
      };
    };

    // Les mots restants ; sans leurs nombres (« tube pvc 32 », et aucun de 32) ; le mot des boutiques ; moins de mots.
    const sansNombres = comprise.reste.split(" ").filter((m) => !/^\d+$/.test(m)).join(" ");
    const mots = sansNombres.split(" ").filter((m) => m.length > 1);
    const essais: [q: string, oublies: string | null][] = [
      [comprise.reste, null], [sansNombres, null], ...motsDIci(sansNombres).map((m): [string, null] => [m, null]),
      ...(mots.length > 1 ? [mots.slice(0, -1), ...mots.map((m) => [m])].map((g): [string, string] => [g.join(" "), mots.filter((m) => !g.includes(m)).join(" ")]) : []),
    ];
    const vus = new Set([""]);
    for (const [reste, oublies] of essais) {
      if (vus.has(reste) || vus.size > 6) continue;
      vus.add(reste);
      const l = await pose({ ...criteres, q: reste });
      if (l.total > 0) return { ...RIEN, comprise: { ...comprise, reste }, liste: await avecCellesDeCeNom(l), ignores: oublies };
    }
    const occasion = comprise.reste ? occasionDe(comprise.reste) : null;
    const pour = occasion ? await pourLOccasion(occasion, criteres) : null;
    if (pour) return { ...pour, comprise: { ...comprise, reste: "" } };
    if (prixDit && comprise.reste.length >= 5) {
      const l = await pose({ ...criteres, q: comprise.reste, approche: true });
      if (l.total > 0) return { ...RIEN, comprise: { ...comprise, reste: "" }, liste: l, proche: true };
    }
    const sansTexte = await pose(criteres);
    // Un prix a été demandé : rien à ce prix est la réponse. Le chercher en toutes lettres montrerait d'autres prix.
    if (sansTexte.total === 0 && !prixDit) return null;
    return { ...RIEN, comprise: { ...comprise, reste: "" }, liste: await avecCellesDeCeNom(sansTexte), ignores: comprise.reste || null };
  };

  if (!mot && (boutique.recherchePhrase || soldes || prixDit)) {
    const comprise = await chercheComprise();
    if (comprise && !(doute && await vaine(comprise))) return comprise;
  }

  // Mot pour mot. « soldes » sans phrase comprise : les promotions, pas le mot.
  const exacte = await pose(soldes && !mot ? { promo: true } : { q: requete });
  const occasion = mot ? null : occasionDe(requete);
  const courts = occasion !== null && !occasion.reste && occasion.mots.every((m) => m.length <= 3);
  const liste = courts ? garde(exacte, exacte.produits.filter((p) => porteLeMot(champ(p, "nom"), occasion.mots))) : exacte;
  // « Chercher mot pour mot » une phrase de prix : ses nombres seuls ramèneraient n'importe quel prix.
  if (liste.total > 0 || (mot && prixDit) || (soldes && !mot)) return { ...RIEN, liste };
  // Elle existe, mais plus en stock : c'est la réponse, pas une raison de montrer autre chose.
  if (enStock && !courts && (await demande({ q: requete }, tri, 1)).total > 0) return { ...RIEN, liste };

  const pour = occasion ? await pourLOccasion(occasion, {}) : null;
  if (pour) return pour;

  // « 50 » tout court, et rien ne porte ce nombre : c'est un budget, dit comme tel (« 50 TND au plus »).
  const budget = mot || boutique.prixMasques ? null : budgetSeul(requete);
  if (budget) {
    const comprise = comprendre(budget, { rayons: [], axes: [] })!;
    const l = await pose({ prix_max: dinarsVersMillimes(comprise.prixMax!) });
    if (l.total > 0) return { ...RIEN, comprise, liste: l };
  }

  // Plusieurs mots, rien trouvé (« robe bretelles terracotta », une pièce retirée depuis le partage du lien) : ce que
  // la question nomme (« comment choisir une valise cabine » : « valise cabine »), puis moins de mots — les derniers
  // d'abord, puis chacun seul —, quatre essais au plus. « trolley », « شنطة » : le mot des boutiques d'abord.
  const utile = motsUtiles(requete);
  const mots = (utile ?? requete).split(" ").filter((m) => m.length > 1 && !neNommeRien(m));
  const dIci = motsDIci(utile ?? requete);
  const essais = [...dIci, ...(utile ? [utile] : []), ...mots.slice(0, -1).map((_, i) => mots.slice(0, mots.length - 1 - i).join(" ")), ...mots.slice(1)]
    .filter((e, i, tous) => e.length >= 2 && e !== requete && tous.indexOf(e) === i).slice(0, 4 + dIci.length);
  for (const e of essais) {
    const l = await pose({ q: e });
    if (l.total > 0) return { ...RIEN, liste: l, elargie: e };
  }
  // Toujours rien : le nom le plus proche de ce qu'on a tapé (« valize »), dit comme tel.
  if (!neNommeRien(requete)) {
    const l = await pose({ q: utile ?? requete, approche: true });
    if (l.total > 0) return { ...RIEN, liste: l, proche: true };
  }
  return { ...RIEN, liste };
}
