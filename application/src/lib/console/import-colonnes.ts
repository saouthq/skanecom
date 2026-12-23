import { chiffresLatins } from "@/lib/chiffres";
import { cleAxe, sansAccents, valeurCaracteristique, type AttributImport } from "./import";
import type { Lignes } from "./tableur";

/* ============================================================================
   VOS COLONNES — rapprocher les colonnes d'un fichier de caisse ou de
   fournisseur de celles du catalogue. « CODE ART », « PV TTC », « PA HT »,
   « QTE » se reconnaissent ; le commerçant corrige ce qui est mal compris.

   Une colonne qu'on ne reconnaît pas est IGNORÉE, jamais devinée : jusqu'au
   23/12 elle devenait une version, et l'acheteur lisait « prix d'achat HT
   14,200 » sur la fiche. « Taille », « Pointure » et « Couleur », elles, ne
   veulent dire qu'une chose : les ignorer faisait disparaître les tailles de qui
   ne lit pas (28/12). Les autres (« Dimensions », « Contenance »…) se proposent
   quand elles changent d'une ligne à l'autre d'un même article ; sinon elles se
   signalent. « Déclinaison : Taille » et « Caractéristique : Puissance (W) »
   s'écrivent aussi en toutes lettres (notre export).

   Un libraire a ses mots : titre, auteur, éditeur, ISBN. L'auteur est une
   caractéristique ; si la boutique ne l'a pas encore, l'import la crée.
   ========================================================================== */

/** Ce qu'une colonne peut devenir. `lieu:<id>` : le stock d'un lieu ; `car:<clé>` : une caractéristique ;
 *  `car+` : une caractéristique que la boutique n'a pas encore ; `axe` : une version (taille, couleur…), sous le
 *  nom de la colonne. */
export type Cible = string;

export type ChampImport = { cible: Cible; libelle: string; aide?: string };

/** Les choix, dans l'ordre et les groupes de la liste déroulante. */
export const GROUPES_CHAMPS: { titre: string; champs: ChampImport[] }[] = [
  { titre: "L'article", champs: [
    { cible: "reference", libelle: "Référence" }, { cible: "produit", libelle: "Nom de l'article" }, { cible: "code_barres", libelle: "Code-barres" },
    { cible: "axe", libelle: "Version (taille, couleur…)", aide: "L'acheteur la choisit sur la fiche." },
    { cible: "rayon", libelle: "Rayon" }, { cible: "sous_rayon", libelle: "Sous-rayon" }, { cible: "marque", libelle: "Marque" }, { cible: "description", libelle: "Description" },
  ] },
  { titre: "Les prix", champs: [
    { cible: "prix", libelle: "Prix de vente TTC" }, { cible: "prix_ht", libelle: "Prix de vente HT" }, { cible: "prix_barre", libelle: "Prix barré TTC" },
    { cible: "prix_pro", libelle: "Prix pro TTC" }, { cible: "prix_achat", libelle: "Prix d'achat HT" }, { cible: "tva", libelle: "TVA" },
  ] },
  { titre: "Le stock et l'envoi", champs: [
    { cible: "stock", libelle: "Stock" }, { cible: "seuil", libelle: "Alerte de stock sous" }, { cible: "poids_kg", libelle: "Poids en kg" }, { cible: "poids_g", libelle: "Poids en g" },
  ] },
  { titre: "La vitrine", champs: [
    { cible: "publie", libelle: "En vitrine (oui, non)" }, { cible: "en_vente", libelle: "En vente (oui, non)" },
  ] },
];

/* Les noms sous lesquels on reconnaît chaque colonne, du plus sûr au moins sûr : deux colonnes pour un même
   champ, la plus sûre le garde. Écrits comme `cleEntete` les rend (minuscules, sans accent ni ponctuation). */
const SYNONYMES: Record<string, string[]> = {
  reference: ["reference", "ref", "code article", "code art", "codearticle", "codeart", "reference article", "ref article", "ref art", "reference produit", "code produit", "sku",
    "n article", "no article", "num article", "numero article", "id article", "code interne", "reference interne", "ref interne", "code"],
  produit: ["designation", "nom du produit", "nom de l article", "nom produit", "nom article", "designation article", "libelle article", "libelle", "produit", "nom", "intitule", "article", "articles", "designations",
    "titre", "titre du livre", "titre de l ouvrage", "titre ouvrage", "ouvrage", "livre"],
  prix: ["prix de vente ttc", "pv ttc", "pvttc", "prix vente ttc", "prix ttc", "p v ttc", "pu ttc", "puttc", "prix public ttc", "prix unitaire ttc", "tarif ttc", "prix de vente", "prix vente", "prix public",
    "prix de vente public", "pv", "pvp", "prix detail", "prix unitaire", "prix", "tarif", "pu"],
  prix_ht: ["prix de vente ht", "pv ht", "pvht", "prix vente ht", "prix ht", "pu ht", "puht", "prix unitaire ht", "tarif ht", "prix public ht"],
  prix_barre: ["prix barre", "prix barre ttc", "ancien prix", "prix avant remise", "prix avant solde", "prix avant soldes", "prix conseille"],
  prix_pro: ["prix pro", "prix pro ttc", "prix professionnel", "prix professionnels", "prix revendeur", "prix de gros", "prix gros", "prix grossiste", "pv gros"],
  prix_achat: ["prix d achat ht", "prix achat ht", "pa ht", "paht", "p a ht", "prix d achat", "prix achat", "pa", "p achat", "p achat ht", "cout d achat", "cout achat", "prix de revient", "prix revient", "cout de revient", "cout unitaire",
    "cout moyen", "cump", "pmp", "dernier prix d achat", "dernier prix achat", "dpa", "cout",
    "prix libraire", "prix libraire ht", "net libraire", "net libraire ht", "prix net ht", "prix remise ht", "prix net remise"],
  tva: ["tva", "taux de tva", "taux tva", "tva %", "% tva", "code tva"],
  stock: ["stock", "qte", "quantite", "qte stock", "qte en stock", "quantite en stock", "quantite stock", "stock actuel", "stock reel", "stock physique", "stock disponible", "stock theorique", "stock final", "en stock", "disponible", "qt", "qtt", "quantites", "stock magasin"],
  stock_a_vendre: ["stock a vendre"],
  code_barres: ["code barres", "code barre", "code a barres", "code a barre", "codes barres", "codebarre", "codebarres", "ean", "ean13", "ean 13", "ean8", "gtin", "upc", "barcode", "gencod", "gencode", "code ean", "cab", "c barre",
    "isbn", "isbn 13", "isbn13", "isbn ean", "ean isbn", "n isbn", "numero isbn", "code isbn", "isbn 10", "isbn10"],
  rayon: ["rayon", "famille", "categorie", "rayon > sous rayon", "rayon sous rayon", "famille article", "famille d articles", "famille articles", "categories", "groupe", "departement"],
  sous_rayon: ["sous famille", "sous rayon", "sous categorie", "ss famille", "s famille", "sousfamille", "sous groupe"],
  marque: ["marque", "marques", "fabricant", "brand", "editeur", "editeurs", "edition", "editions", "maison d edition", "maison d editions"],
  description: ["description", "descriptif", "description longue", "description du produit"],
  poids: ["poids", "poids net", "poids brut", "poids unitaire", "poids article", "masse"],
  poids_kg: ["poids kg", "poids en kg", "poids net kg", "poids brut kg", "poids kilo", "poids en kilos"],
  poids_g: ["poids g", "poids en g", "poids gr", "poids en grammes", "poids grammes", "poids net g"],
  publie: ["en vitrine", "publie", "en ligne", "visible", "publier"],
  en_vente: ["en vente"],
  seuil: ["alerte sous", "alerte de stock sous", "seuil", "seuil d alerte", "seuil alerte", "stock mini", "stock minimum", "stock min", "stock d alerte", "alerte stock"],
  adresse: ["adresse de la fiche"],
};

/* Des colonnes qu'on connaît, et qu'on laisse de côté en disant pourquoi. */
const LAISSEES: [RegExp, string][] = [
  [/^(photos?|images?)( adresses?)?$/, "Les photos ne s'importent pas par un fichier : déposez-les sur les fiches."],
  [/^motif du refus$/, "Le motif d'un import d'avant : il ne sert plus."],
  [/^(declinaison|version)$/, "Le nom complet de la version : ses colonnes (taille, couleur…) suffisent."],
  [/^(pa|prix d achat|prix achat|p a) ttc$/, "Le backoffice garde les prix d'achat hors taxe : choisissez une colonne HT."],
];
/* Une remise n'est ni un prix ni un pourcentage sûr (« Remise libraire HT » : 14,300, ou 35 %) : on demande. */
const REMISE = /^(remise|remises|taux de remise|tx remise|% remise|remise %)\b/;
/* Ce qui est toujours un choix de l'acheteur. */
const AXE_SUR = /^(tailles?|pointures?|couleurs?|coloris|teintes?)$/;
/* Ce qui décrit l'article : une caractéristique, créée avec l'import si la boutique ne l'a pas. */
const TECHNIQUE_SURE = /^(auteurs?|auteur s|traducteurs?|traduction|illustrateurs?|collection|serie|tome|langues?|(?:nb |nombre (?:de )?)?pages|reliure|date de (?:parution|publication)|annee de parution|parution|niveau scolaire|matieres?|composition|entretien)$/;
/* Ce qui ressemble à une version : proposé s'il change d'une ligne à l'autre d'un même article, signalé sinon. */
const RESSEMBLE_AXE = /^(couleurs?|coloris|tailles?|pointures?|dimensions?|longueur|largeur|diametre|contenance|conditionnement|tension|capacite|modele|variante|version|matiere|finition)\b/;

/* « QTE SFAX », « Stock dépôt » : une quantité, et un mot de plus qui dit où. Sauf quand il dit autre chose
   (la quantité vendue, le stock minimum…). */
const QUANTITE_DE = /^(?:stock a vendre|stocks?|stk|qtes?|qt|qtt|quantites?|dispo|disponible)(?: en stock)?(?: au| a la| a| du| de la| de)? (.+)$/;
const PAS_UN_LIEU = /\b(vendue?s?|ventes?|sorties?|entrees?|achetee?s?|achats?|commandee?s?|commandes?|recue?s?|mini|min|minimum|maxi|max|maximum|alerte|securite|initiale?|reservee?s?|valeur|unite|unites|par|carton|colis|lot|date|inventaire|prix)\b/;

/** Le lieu dont parle un en-tête de quantité : « sfax » pour « Magasin Sfax », s'il n'y en a qu'un. */
function lieuDe(reste: string, lieux: { id: string; nom: string }[]): { id: string; nom: string } | undefined {
  const mots = (x: string) => cleEntete(x).split(" ").filter((m) => m.length > 1);
  const dits = mots(reste);
  const exact = lieux.find((l) => cleEntete(l.nom) === reste);
  if (exact || !dits.length) return exact;
  const possibles = lieux.filter((l) => dits.every((m) => mots(l.nom).includes(m)) || mots(l.nom).every((m) => dits.includes(m)));
  return possibles.length === 1 ? possibles[0] : undefined;
}

/** « P.V. T.T.C (TND) » → « pv ttc » : minuscules, sans accent, point ni devise. */
export function cleEntete(texte: string): string {
  return sansAccents(texte).toLowerCase()
    .replace(/[.°]/g, "")
    .replace(/[^\p{L}\p{N}%>]+/gu, " ")
    .replace(/\b(tnd|dt|dinars?)\b/g, "")
    .replace(/\s+/g, " ").trim();
}

export type ContexteImport = {
  attributs: AttributImport[];
  /** Les lieux de stock (réglage stock.lieux) : une colonne par lieu se reconnaît à son nom. */
  lieux: { id: string; nom: string }[];
};

/** Une colonne du fichier, et ce qu'on en fait. */
export type Colonne = {
  index: number;
  /** Son nom dans le fichier (« Colonne 3 » si le fichier n'en donne pas). */
  nom: string;
  cible: Cible;
  /** Le nom de la version qu'elle devient (« Taille »), quand c'en est une. */
  axe?: string;
  /** La caractéristique à créer, quand la colonne en devient une nouvelle (`car+`). */
  nouvelle?: AttributImport;
  /** Trois cellules, telles qu'elles sont écrites. */
  exemples: string[];
  /** Reconnue toute seule. */
  reconnue: boolean;
  /** Une phrase à lire avant de valider. */
  note?: string;
};

const vide = (ligne: readonly string[] | undefined) => !ligne || !ligne.some((c) => (c ?? "").trim() !== "");
/** Un nombre, un code, un prix : ce qu'un en-tête n'est jamais. */
const nombre = (c: string) => /^[-−]?[\d\s\u00a0\u202f.,%]+$/.test(chiffresLatins(c.trim())) && /\d/.test(c);

const champDe = (e: string) => Object.keys(SYNONYMES).find((c) => SYNONYMES[c].includes(e));

/** La ligne des noms de colonnes (comptée à partir de 0), sous d'éventuelles lignes de titre : celle dont on
 *  reconnaît le plus de noms ; à défaut la plus remplie, si elle est faite de mots. -1 : le fichier n'en a pas. */
export function trouveEntete(tableau: Lignes): number {
  let meilleure = { i: -1, connus: 0 };
  const debut = tableau.slice(0, 25);
  debut.forEach((l, i) => {
    const connus = l.filter((c) => champDe(cleEntete(c ?? "")) !== undefined).length;
    if (connus > meilleure.connus) meilleure = { i, connus };
  });
  if (meilleure.connus >= 2 || (meilleure.connus === 1 && tableau[meilleure.i].filter((c) => c?.trim()).length <= 2)) return meilleure.i;
  const largeur = Math.max(0, ...debut.map((l) => l.filter((c) => c?.trim()).length));
  const pleine = debut.findIndex((l) => l.filter((c) => c?.trim()).length === largeur);
  return pleine === -1 || largeur === 0 || tableau[pleine].some((c) => nombre(c ?? "")) ? (largeur === 0 ? 0 : -1) : pleine;
}

/** « 0,5 ; 25 ; 1,2 » est en kilos, « 500 ; 1200 » en grammes. */
function poidsEnKilos(exemples: string[]): boolean {
  const valeurs = exemples.map((x) => Number(chiffresLatins(x).replace(/[^\d.,]/g, "").replace(",", "."))).filter((n) => Number.isFinite(n) && n > 0);
  return valeurs.length > 0 && Math.max(...valeurs) <= 100;
}

/** La caractéristique que cette colonne ferait : « Puissance (W) » → Puissance, en W, un nombre. */
export function caracteristiqueDe(nom: string, exemples: readonly string[]): AttributImport {
  const brut = nom.replace(/^caract[ée]ristique\s*:\s*/i, "").trim();
  const m = /^(.*\S)\s*[(\[]\s*([^()[\]]{1,12}?)\s*[)\]]$/.exec(brut);
  const label = (m?.[1] ?? brut).slice(0, 60).trim();
  const unite = m?.[2] ?? null;
  const pages = /pages$/.test(cleEntete(label));
  const nombres = exemples.length > 0 && exemples.every((x) => valeurCaracteristique(x, { cle: "x", label, unite, type: "nombre" }) !== undefined);
  return { cle: cleAxe(label), label, unite, type: nombres && (unite || pages) ? "nombre" : "texte" };
}

/** Les caractéristiques que ces colonnes ajoutent à la boutique. */
export function nouvellesCaracteristiques(colonnes: readonly Colonne[]): AttributImport[] {
  return colonnes.flatMap((c) => (c.cible === "car+" && c.nouvelle ? [c.nouvelle] : []));
}

/** Chaque colonne du fichier, rapprochée des nôtres. `entete` : la ligne des noms (-1 : aucune). */
export function rapproche(tableau: Lignes, entete: number, contexte: ContexteImport): Colonne[] {
  const noms = entete >= 0 ? (tableau[entete] ?? []) : [];
  const suite = tableau.slice(entete + 1).filter((l) => !vide(l));
  const largeur = Math.max(noms.length, ...suite.slice(0, 80).map((l) => l.length), 0);
  const colonnes: (Colonne & { rang: number })[] = [];
  for (let index = 0; index < largeur; index++) {
    const brut = (noms[index] ?? "").replace(/\s+/g, " ").trim();
    const exemples: string[] = [];
    for (const l of suite) {
      const v = (l[index] ?? "").trim();
      if (v && !exemples.includes(v)) exemples.push(v);
      if (exemples.length === 3) break;
    }
    if (!brut && exemples.length === 0) continue;
    const c: Colonne & { rang: number } = { index, nom: brut || `Colonne ${index + 1}`, cible: "ignorer", exemples: exemples.map((x) => x.slice(0, 80)), reconnue: false, rang: 0 };
    colonnes.push(c);
    const e = cleEntete(brut);
    if (!e) continue;
    const declinaison = /^(?:d[ée]clinaison|version)\s*:\s*(.+)$/i.exec(brut)?.[1]?.trim();
    const champ = champDe(e);
    const ou = champ ? undefined : QUANTITE_DE.exec(e)?.[1];
    const lieu = ou ? lieuDe(ou, contexte.lieux) : undefined;
    const technique = /^caract[ée]ristique\s*:\s*(.+)$/i.exec(brut)?.[1];
    const nomme = technique ? cleEntete(technique) : e;
    const attribut = contexte.attributs.find((a) => [a.label, a.cle.replace(/_/g, " "), ...(a.unite ? [`${a.label} ${a.unite}`, `${a.label} en ${a.unite}`] : [])].some((n) => cleEntete(n) === nomme));
    const laissee = LAISSEES.find(([motif]) => motif.test(e));
    if (declinaison) Object.assign(c, { cible: "axe", axe: declinaison.slice(0, 40), reconnue: true });
    else if (lieu) Object.assign(c, { cible: `lieu:${lieu.id}`, reconnue: true });
    else if (ou && !PAS_UN_LIEU.test(ou)) {
      // Une boutique à un seul stock : les quantités de chaque magasin s'additionnent. À plusieurs lieux, lequel ? On demande.
      if (contexte.lieux.length) c.note = "Ressemble au stock d'un lieu, mais lequel ? Choisissez-le dans « Le stock d'un lieu ».";
      else Object.assign(c, { cible: "stock", reconnue: true, rang: 50 });
    }
    else if (champ) {
      c.rang = SYNONYMES[champ].indexOf(e);
      c.reconnue = true;
      c.cible = champ === "poids" ? (/\bkgs?\b/i.test(exemples.join(" ")) || poidsEnKilos(exemples) ? "poids_kg" : "poids_g") : champ;
      if (champ === "marque" && /^(editeur|edition|maison)/.test(e)) c.note = "Se range dans « Marque » : vos clients filtrent par éditeur comme par marque.";
      if (champ === "poids") c.note = `Compris en ${c.cible === "poids_kg" ? "kilos" : "grammes"} : corrigez si ce n'est pas ça.`;
    } else if (laissee) Object.assign(c, { reconnue: true, note: laissee[1] });
    else if (attribut) Object.assign(c, { cible: `car:${attribut.cle}`, reconnue: true });
    else if (AXE_SUR.test(e)) Object.assign(c, { cible: "axe", axe: brut.slice(0, 40), reconnue: true, note: "L'acheteur la choisira sur la fiche." });
    else if (technique || TECHNIQUE_SURE.test(e)) {
      const nouvelle = caracteristiqueDe(brut, exemples);
      if (nouvelle.cle) Object.assign(c, { cible: "car+", nouvelle, reconnue: true, note: "Vos fiches n'ont pas encore cette caractéristique : l'import l'ajoute, et elle paraît sur chaque fiche." });
    } else if (REMISE.test(e)) c.note = "Une remise ne s'importe pas. Si c'est le prix que vous payez, une fois la remise faite, choisissez « Prix d'achat HT ».";
    else if (RESSEMBLE_AXE.test(e)) c.note = "L'acheteur doit-il la choisir ? Dites « Version ». Décrit-elle l'article ? Dites « Nouvelle caractéristique ». Sinon, elle reste ignorée.";
  }
  // Une colonne « ARTICLE » à côté de « DÉSIGNATION » : c'est le code, quand rien d'autre ne l'est.
  const reference = colonnes.find((c) => c.cible === "reference");
  const produits = colonnes.filter((c) => c.cible === "produit").sort((a, b) => a.rang - b.rang);
  if (!reference && produits.length > 1 && /^articles?$/.test(cleEntete(produits[produits.length - 1].nom))) {
    Object.assign(produits[produits.length - 1], { cible: "reference", rang: 99 });
  }
  // Deux colonnes pour le même champ : la plus sûre le garde, l'autre est laissée de côté et le dit.
  const repetable = (c: Cible) => c === "ignorer" || c === "axe" || c === "car+";
  const stocks = colonnes.filter((c) => c.cible === "stock");
  const additionnes = stocks.length > 1 && stocks.every((c) => c.rang === 50);
  if (additionnes) for (const c of stocks) c.note = "La boutique n'a qu'un stock : vos colonnes de quantité s'additionnent.";
  for (const cible of new Set(colonnes.map((c) => c.cible))) {
    if (repetable(cible) || (cible === "stock" && additionnes)) continue;
    const memes = colonnes.filter((c) => c.cible === cible).sort((a, b) => a.rang - b.rang || a.index - b.index);
    for (const c of memes.slice(1)) Object.assign(c, { cible: "ignorer", note: `« ${memes[0].nom} » donne déjà cette information.` });
  }
  const seule = (garde: Cible, cede: Cible, note: string) => {
    const g = colonnes.find((c) => c.cible === garde);
    const x = colonnes.find((c) => c.cible === cede);
    if (g && x) Object.assign(x, { cible: "ignorer", note });
  };
  seule("prix", "prix_ht", "Le prix TTC du fichier suffit : c'est celui que la vitrine affiche.");
  seule("poids_kg", "poids_g", "Le poids en kg du fichier suffit.");
  // Une caractéristique qui change d'une ligne à l'autre d'un même article (« iPhone 15 » en 128 et en 256 Go) en
  // fait des versions : la laisser à la fiche technique ferait deux fois le même article. De même ce qui ressemble
  // à une version (« Dimensions », « Contenance »).
  const nom = colonnes.find((c) => c.cible === "produit");
  for (const c of nom ? colonnes : []) {
    const attribut = c.nouvelle ?? contexte.attributs.find((a) => c.cible === `car:${a.cle}`);
    if (!attribut && !(c.cible === "ignorer" && !c.reconnue && RESSEMBLE_AXE.test(cleEntete(c.nom)))) continue;
    const vues = new Map<string, string>();
    const varie = suite.some((l) => {
      const produit = (l[nom!.index] ?? "").trim().toLowerCase();
      const brute = (l[c.index] ?? "").trim();
      if (!produit || !brute) return false;
      const valeur = (attribut && valeurCaracteristique(brute, attribut)) ?? brute;
      if (!vues.has(produit)) vues.set(produit, valeur);
      return vues.get(produit) !== valeur;
    });
    if (varie) Object.assign(c, { cible: "axe", axe: (attribut?.label ?? c.nom).slice(0, 40), nouvelle: undefined, reconnue: true, note: "Change d'une ligne à l'autre d'un même article : proposée comme version, l'acheteur la choisira." });
  }
  const code = colonnes.find((c) => c.cible === "code_barres");
  if (code && !colonnes.some((c) => c.cible === "reference")) code.note = "Sert aussi de référence : ce fichier n'en a pas d'autre.";
  if (colonnes.some((c) => c.cible.startsWith("lieu:"))) {
    for (const c of colonnes) if (c.cible === "stock" || c.cible === "stock_a_vendre") Object.assign(c, { cible: "ignorer", note: "Le total : le fichier donne déjà le stock de chaque lieu." });
  }
  return colonnes.map(({ index, nom, cible, axe, nouvelle, exemples, reconnue, note }) => ({ index, nom, cible, ...(axe ? { axe } : {}), ...(nouvelle ? { nouvelle } : {}), exemples, reconnue, ...(note ? { note } : {}) }));
}

/** Les colonnes telles que le formulaire les renvoie : `c.<index>` = la cible choisie. Rend une phrase si le choix ne tient pas. */
export function colonnesChoisies(proposees: Colonne[], choix: (index: number) => string | null, contexte: ContexteImport): Colonne[] | string {
  const permises = new Set<string>(["ignorer", "stock_a_vendre", "adresse", "car+", ...GROUPES_CHAMPS.flatMap((g) => g.champs.map((c) => c.cible)),
    ...contexte.lieux.map((l) => `lieu:${l.id}`), ...contexte.attributs.map((a) => `car:${a.cle}`)]);
  const colonnes: Colonne[] = proposees.map((c) => {
    const voulue = choix(c.index);
    let cible = voulue !== null && permises.has(voulue) ? voulue : c.cible;
    let nouvelle: AttributImport | undefined;
    if (cible === "car+") {
      // (une caractéristique que la boutique a déjà sous ce nom : c'est elle)
      nouvelle = caracteristiqueDe(c.nom, c.exemples);
      if (contexte.attributs.some((a) => a.cle === nouvelle!.cle)) { cible = `car:${nouvelle.cle}`; nouvelle = undefined; }
    }
    return { ...c, cible, nouvelle, ...(cible === "axe" ? { axe: c.axe ?? c.nom.slice(0, 40) } : { axe: undefined }) };
  });
  const vues = new Map<string, string>();
  for (const c of colonnes) {
    if (c.cible === "ignorer" || c.cible === "axe") continue;
    if (c.nouvelle && !c.nouvelle.cle) return `« ${c.nom} » : donnez à cette colonne un nom en lettres latines pour en faire une caractéristique.`;
    const cle = c.nouvelle ? `car+${c.nouvelle.cle}` : c.cible;
    const deja = vues.get(cle);
    // (plusieurs colonnes de stock s'additionnent)
    if (deja && c.cible !== "stock") return `« ${deja} » et « ${c.nom} » sont toutes les deux « ${c.nouvelle?.label ?? libelleCible(c.cible, contexte)} » : gardez-en une, ignorez l'autre.`;
    vues.set(cle, c.nom);
  }
  const nommes = ["reference", "code_barres", "produit"].filter((x) => vues.has(x));
  if (!nommes.length) return "Il manque ce qui désigne chaque article : choisissez la colonne de son nom, ou celle de sa référence.";
  if (vues.size === 1 && !colonnes.some((c) => c.cible === "axe")) {
    return nommes[0] === "produit" ? "Seul le nom est choisi : il manque au moins le prix de vente."
      : `${nommes[0] === "reference" ? "Seule la référence est choisie" : "Seul le code-barres est choisi"} : il n'y a rien à importer. Choisissez au moins une autre colonne.`;
  }
  if (vues.has("poids_kg") && vues.has("poids_g")) return "Le poids est choisi deux fois, en kg et en g : gardez une seule colonne.";
  if (nouvellesCaracteristiques(colonnes).length > 12) return "Douze nouvelles caractéristiques au plus par fichier : gardez celles que l'acheteur regarde, ignorez les autres.";
  return colonnes;
}

export function libelleCible(cible: Cible, contexte: ContexteImport): string {
  if (cible === "ignorer") return "Ignorer cette colonne";
  if (cible === "stock_a_vendre") return "Stock à vendre";
  if (cible === "adresse") return "Adresse de la fiche";
  if (cible === "car+") return "Nouvelle caractéristique";
  if (cible.startsWith("lieu:")) return `Stock : ${contexte.lieux.find((l) => `lieu:${l.id}` === cible)?.nom ?? "un lieu"}`;
  if (cible.startsWith("car:")) return contexte.attributs.find((a) => `car:${a.cle}` === cible)?.label ?? "Caractéristique";
  return GROUPES_CHAMPS.flatMap((g) => g.champs).find((c) => c.cible === cible)?.libelle ?? cible;
}

/** Ce que le fichier ne porte pas, en une phrase chacun : ce que ça change pour l'import. */
export function manques(colonnes: Colonne[]): string[] {
  const a = (...cibles: string[]) => colonnes.some((c) => cibles.includes(c.cible) || (cibles.includes("stock") && c.cible.startsWith("lieu:")));
  const phrases: string[] = [];
  const absents = [a("produit") ? null : "le nom", a("prix", "prix_ht") ? null : "le prix de vente"].filter(Boolean);
  const code = a("code_barres");
  if (!a("reference") && (code || a("produit"))) {
    phrases.push(code
      ? "Pas de référence dans ce fichier : le code-barres en tient lieu. Une ligne sans code-barres en reçoit une d'après son nom."
      : "Pas de référence dans ce fichier : nous en donnons une à chaque article, comme quand vous le créez à la main. Redéposez le même fichier corrigé : les articles de même nom se mettent à jour, rien n'est créé deux fois.");
  }
  if (absents.length) phrases.push(`Sans ${absents.join(" ni ")}, seuls les articles déjà au catalogue se mettent à jour : une référence nouvelle sera refusée.`);
  const complements = [
    a("stock", "stock_a_vendre") ? null : "le stock", a("rayon") ? null : "le rayon", a("prix_achat") ? null : "le prix d'achat", a("tva") ? null : "la TVA",
    a("code_barres") ? null : "le code-barres", a("poids_kg", "poids_g") ? null : "le poids", a("description") ? null : "la description",
  ].filter(Boolean) as string[];
  if (complements.length) phrases.push(`Pas dans ce fichier : ${complements.join(", ")}. Rien ne se perd au catalogue ; vous compléterez sur les fiches, ou par un second fichier${a("reference") ? " avec la référence" : ""}.`);
  return phrases;
}
