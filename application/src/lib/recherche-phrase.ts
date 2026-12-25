/* ============================================================================
   LA RECHERCHE EN PHRASE (réglage catalogue.recherche_phrase) — « valise
   cabine noire à moins de 200 dinars » devient : le rayon Valises, la taille
   Cabine 55 cm, la couleur Noir, au plus 200 TND. Ce qui reste est cherché en
   texte.

   Aucun modèle de langue : ne se comprend que ce que la boutique a — ses
   rayons, les valeurs de ses déclinaisons — et quelques tournures de prix et
   de stock. Une phrase dont rien n'est compris est cherchée mot pour mot,
   comme avant. Les accords se lisent par leurs formes : « noire », « noirs »
   et « Noir » se retrouvent, « grises » et « Gris », « blanche » et « Blanc ».

   Le prix, lui, se comprend toujours, réglage éteint compris (`parleDePrix`) :
   cherché mot pour mot, « moins de 50 » trouvait les nombres 50 et montrait
   des articles à 459 (alpha, clients N075). Ce n'est pas un goût, c'est faux.
   ========================================================================== */

import { dinarsVersMillimes, formateMontant } from "./prix";

export type ContexteRecherche = {
  rayons: { slug: string; nom: string }[];
  /** Les axes de déclinaison de la boutique : leur nom, leurs valeurs. */
  axes: { cle: string; nom: string; valeurs: string[] }[];
};

export type Morceau = { genre: "rayon" | "option" | "prix" | "stock" | "promo"; libelle: string };

export type Comprise = {
  rayon: string | null;
  options: Record<string, string[]>;
  prixMin: number | null;
  prixMax: number | null;
  enStock: boolean;
  /** « soldes », « promo » : seulement ce qui a un prix barré. */
  promo: boolean;
  /** Les mots que rien n'a compris, cherchés en texte (vide : aucun). */
  reste: string;
  morceaux: Morceau[];
};

/** Minuscules, sans accents, apostrophes droites, ponctuation en espaces. La
 *  virgule et le point ne restent qu'entre deux chiffres, dans un montant
 *  (« 199,5 ») : collés à un mot (« cabine, », « noire. »), ils ponctuent. */
export function normalise(texte: string): string {
  return texte
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/([a-z])'/g, "$1' ")
    .replace(/[^a-z0-9'.,\s-]/g, " ")
    .replace(/\d[.,](?=\d)|[.,]/g, (signe) => (signe.length > 1 ? signe : " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** Ajoute le masculin de chaque forme : « blanche » → blanc, « grande » → grand. */
function auMasculin(f: Set<string>): Set<string> {
  for (const m of [...f]) {
    if (m.length > 3 && /che$/.test(m)) f.add(`${m.slice(0, -3)}c`);
    if (m.length > 2 && /e$/.test(m)) f.add(m.slice(0, -1));
  }
  return f;
}

/** Les formes d'où un mot lu peut venir selon l'accord : « grises » → grise,
 *  gris ; « blanche » → blanc ; « noire » → noir. Sans dictionnaire, elles ne
 *  savent pas qu'un mot est déjà au singulier : « gris » donne aussi « gri ».
 *  Seul le mot lu se réduit donc de toutes ces façons ; ce que la boutique
 *  écrit ne se réduit que de l'accord qu'il porte (`baseRayon`, `baseValeur`). */
function formes(mot: string): Set<string> {
  const f = new Set([mot]);
  if (mot.length > 3 && /es$/.test(mot)) f.add(mot.slice(0, -2));
  if (mot.length > 2 && /[sx]$/.test(mot)) f.add(mot.slice(0, -1));
  return auMasculin(f);
}

/** Deux mots s'accordent s'ils ont une forme en commun. Sert à comparer les
 *  rayons entre eux : « Sacs à dos » et « Sac de voyage » commencent pareil. */
const accorde = (a: string, b: string) => {
  const fb = formes(b);
  return [...formes(a)].some((x) => fb.has(x));
};

/* Un mot de la boutique ne se réduit que de l'accord qu'il porte, et le mot
   lu doit y ramener. Un mot lu amputé de sa fin ne trouve donc plus ce qu'il
   abrège : « gri » ne coche pas Gris, « noi » pas Noix, « valis » ne donne
   pas Valises. */

/** Le nom d'un rayon est souvent au pluriel : « Valises » se lit aussi
 *  valise, « Bijoux » bijou. */
const baseRayon = (m: string) => new Set(m.length > 2 && /[sx]$/.test(m) ? [m, m.slice(0, -1)] : [m]);

/** Une valeur de déclinaison est au singulier, parfois au féminin : « Grande »
 *  se lit aussi grand, « Huilée » huilé, « Blanche » blanc. Une valeur écrite
 *  au pluriel (« 4 roues ») ne se trouve que par son pluriel. */
const baseValeur = (m: string) => auMasculin(new Set([m]));

const mots = (texte: string) => normalise(texte).split(" ").filter(Boolean);

/** Les mots qui ne disent rien de ce qu'on cherche. */
const VIDES = new Set([
  "je", "j'", "cherche", "recherche", "veux", "voudrais", "voudrai", "aimerais", "besoin", "il", "me", "faut", "un", "une",
  "des", "de", "du", "d'", "le", "la", "les", "l'", "pour", "avec", "en", "et", "ou", "a", "au", "aux", "mon", "ma", "mes",
  "qui", "que", "pas", "trop", "cher", "chere", "chers", "cheres", "prix", "taille", "couleur", "dt", "dinar", "dinars", "tnd",
  "environ", "autour", "budget", "pourcent",
]);

/** Les mots d'une question (« comment choisir une valise cabine ») : dans une boutique, ils ne nomment aucune pièce. */
const DE_QUESTION = new Set([
  "comment", "quel", "quelle", "quels", "quelles", "quoi", "pourquoi", "combien", "est", "ce", "vous", "avez", "auriez", "trouver",
  "acheter", "choisir", "bien", "bon", "bonne", "meilleur", "meilleure", "svp", "bonjour", "sa", "son", "ses", "votre", "vos", "dans", "sur", "plus",
]);

/** Les mots des soldes (alpha, clients N061 : « soldes » ne trouvait rien). */
const DE_PROMO = new Set(["solde", "soldes", "solder", "promo", "promos", "promotion", "promotions", "remise", "remises", "reduction", "reductions", "rabais"]);

/** Rien que les soldes (« soldes d'hiver », « vos promos ») : sans promotion en cours, la page le dit ainsi. */
export function neDitQueLesSoldes(phrase: string): boolean {
  const bouts = normalise(phrase).split(/[ -]+/).filter(Boolean);
  return bouts.some((b) => DE_PROMO.has(b)) && bouts.every((b) => DE_PROMO.has(b) || VIDES.has(b) || DE_QUESTION.has(b) || ["hiver", "ete"].includes(b));
}

/** Une marque qui commence par sa matière (« Pvc Tunisie ») ne se devine pas à ce seul mot : « tube pvc 32 »
 *  cherche un tube, pas cette marque (alpha, clients N060). */
const MATIERES = new Set(["pvc", "inox", "acier", "cuivre", "laiton", "bois", "verre", "alu", "aluminium", "plastique", "cuir", "lin", "coton", "laine", "soie", "or", "argent", "marbre", "ceramique"]);

/** Rien que des mots vides ou de question (« la », « comment la choisir ») : il n'y a rien à chercher de plus.
 *  Essayer « la » tout seul montrait la moitié de la boutique (« 54 pièces pour la »). */
export function neNommeRien(phrase: string): boolean {
  const bouts = normalise(phrase).split(/[ -]+/).filter(Boolean); // vide en arabe : on ne juge pas
  return bouts.length > 0 && bouts.every((b) => VIDES.has(b) || DE_QUESTION.has(b));
}

/** Ce qu'une phrase nomme, sans ses mots vides ni ses mots de question, tel que tapé : « comment choisir
 *  une valise cabine » → « valise cabine ». Rien à retirer, ou rien qui reste : `null`. */
export function motsUtiles(phrase: string): string | null {
  const tous = phrase.split(/[\s,;:!?.()«»"]+/).filter(Boolean);
  const utiles = tous.map((m) => m.replace(/^(?:[ldjmtsnc]|qu)['’]/i, "")).filter((m) => {
    const bouts = normalise(m).split(/[ -]+/).filter(Boolean); // « avez-vous » : deux mots
    return bouts.join("").length > 1 && !bouts.every((b) => VIDES.has(b) || DE_QUESTION.has(b));
  });
  const reste = utiles.join(" ");
  return reste.length >= 2 && reste !== tous.join(" ") ? reste : null;
}

/** Ce nom porte-t-il tous les mots de la recherche (« valise cabine » → « Valise cabine business »),
 *  au singulier comme au pluriel, accents ignorés ? */
export function nomme(nom: string, recherche: string): boolean {
  const duNom = mots(nom);
  const cherches = mots(recherche);
  return cherches.length > 0 && cherches.every((m) => duNom.some((n) => accorde(n, m)));
}

/** Les montants : « 200 », « 200dt », « 1 200 », « 199,5 ». Une espace ne
 *  sépare les milliers que devant trois chiffres : « moins de 200, 4 roues »
 *  s'arrête à 200, et non à 2004. Un nombre suivi d'une unité n'est pas un
 *  prix : « moins de 10 kg », « plus de 500 W », « moins de 3 ans ». */
const NOMBRE = String.raw`((?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d{1,3})?)`;
const DEVISE = String.raw`(?:dt|tnd|dinars?|d)\b`;
const PAS_UNE_MESURE = String.raw`(?![.,]?\d)(?! \d{3}\b)(?!\s*(?:[ckmd]?m|m[23]|[mk]?g|gr|[mc]?l|litres?|k?wh?|watts?|m?ah|k?v|volts?|a(?=\s*$)|amperes?|ans?|mois|jours?|semaines?|heures?|h|pouces?|go|gb|to|pieces?|places?|personnes?|roues|tours|bars?|pourcent|kilos?|grammes?|metres?)\b)`;
const MONTANT = String.raw`${NOMBRE}(?:\s*${DEVISE})?${PAS_UNE_MESURE}`;
const enDinars = (brut: string) => Number(brut.replace(/\s/g, "").replace(",", "."));

/** « <200 », « <= 200 », « ≥ 50 », « dès 100 », « 20 % » : normalise efface ces
 *  signes, ils sont donc lus avant elle, quand un nombre est là. */
const signesEnMots = (phrase: string) =>
  phrase.replace(/[<≤]=?\s*(?=\d)/g, " moins de ").replace(/[>≥]=?\s*(?=\d)/g, " plus de ")
    .replace(/(^|\s)dès\s+(?=\d)/gi, "$1plus de ").replace(/(\d)\s*%/g, "$1 pourcent ")
    // « moins de 200, 125 mm » : la virgule sépare, elle ne fait pas 200 125.
    .replace(/(\d),\s+(?=\d)/g, "$1 et ");

const DEVANT_PLAFOND = String.raw`(?:\bmoins\s+(?:de|que)|\b(?:en|au)[ -]dessous\s+de|(?<=\s)-\s?de|\bsous|\bmaxi?(?:mum)?|\bpas\s+plus\s+de|\bjusqu'?\s?a|\binferieure?s?\s+a|\bbudget(?:\s+(?:de|max))?)\s*`;
const DEVANT_PLANCHER = String.raw`(?:\bplus\s+de|\ba\s+partir\s+de|\bau[ -]dessus\s+de|\bau\s+moins|\bmini?(?:mum)?|\bsuperieure?s?\s+a)\s*`;

/** « Air Max 90 », « iPhone 17 Pro Max 256 », « iPad mini 7 » : au milieu d'une phrase, et sans devise, « max » et « mini »
 *  sont aussi des noms. « 38-40 » tout court est aussi une taille, « 1234-56 » une référence. */
const PEUT_ETRE_UN_NOM = new RegExp(String.raw`^(?:maxi?|mini?)\s*[\d., ]+$|^${NOMBRE}\s+(?:maxi?|mini?)$`);

/** Le prix que dit la phrase, et la phrase sans lui ; `null` : elle n'en dit aucun. En dinars, au millime.
 *  `doute` : ces mots sont peut-être un nom ou une taille (lib/recherche.ts regarde d'abord si la boutique les porte). */
function lisLePrix(texte: string): { min: number | null; max: number | null; texte: string; doute: boolean } | null {
  let min: number | null = null;
  let max: number | null = null;
  let suite = texte;
  let doute = false;
  const prends = (motif: string): number[] | null => {
    const m = suite.match(new RegExp(motif));
    if (m) {
      // « max 90 » tout seul est un prix : il n'y a rien d'autre dans la phrase.
      if (PEUT_ETRE_UN_NOM.test(m[0].trim()) && suite.trim() !== m[0].trim()) doute = true;
      suite = suite.replace(m[0], " ");
    }
    return m && m.slice(1).map(enDinars);
  };
  // Une fourchette : « entre 50 et 100 », « de 50 à 100 dinars », « 50-100 dt » ; sans devise, seulement si la phrase
  // ne dit rien d'autre (« vis de 4 à 5 » parle d'une vis).
  let fourchette = prends(String.raw`\bentre\s+${MONTANT}\s+et\s+${MONTANT}`)
    ?? prends(String.raw`(?:\bde\s+)?\b${NOMBRE}(?:\s*${DEVISE})?\s*(?:a|-)\s*${NOMBRE}\s*${DEVISE}`);
  if (!fourchette) {
    fourchette = prends(String.raw`^\s*(?:de\s+)?${NOMBRE}\s*(?:a|-)\s*${NOMBRE}\s*$`);
    doute = fourchette !== null;
  }
  if (fourchette) [min, max] = fourchette.sort((a, b) => a - b);
  else {
    max = (prends(DEVANT_PLAFOND + MONTANT) ?? prends(String.raw`\b${NOMBRE}(?:\s*${DEVISE})?\s+(?:maxi?(?:mum)?|(?:ou|et)\s+moins|au\s+plus)\b`))?.[0] ?? null;
    min = (prends(DEVANT_PLANCHER + MONTANT) ?? prends(String.raw`\b${NOMBRE}(?:\s*${DEVISE})?\s+(?:mini(?:mum)?|(?:ou|et)\s+plus)\b`))?.[0] ?? null;
    // « une robe à 50 dinars » : c'est ce qu'on veut y mettre.
    if (min === null && max === null) max = prends(String.raw`\b${NOMBRE}\s*(?:dt|tnd|dinars?)\b`)?.[0] ?? null;
  }
  if (min === null && max === null) return null;
  return min !== null && max !== null && min > max ? { min: max, max: min, texte: suite, doute } : { min, max, texte: suite, doute };
}

/** « moins de cinquante », « entre trente et soixante », « cent vingt dinars » : un montant écrit en lettres (alpha, clients
 *  N082). Seulement là où un prix se dit, jamais dans un nom : « Mille fleurs », « quatre roues ». */
const UNITES: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9 };
const PETITS: Record<string, number> = { dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };
const MOT_NOMBRE = `(?:${[...Object.keys(UNITES), ...Object.keys(PETITS), "cents?", "mille"].join("|")})`;
const EN_LETTRES = String.raw`\b(${MOT_NOMBRE}(?:[ -]${MOT_NOMBRE}|[ -]et[ -](?:une?|onze)\b)*)\b`;
const enChiffres = (lettres: string): string => {
  let total = 0;
  let centaine = 0;
  for (const m of lettres.split(/[ -]/)) { // « et » ne compte pas
    if (m === "mille") { total += (centaine || 1) * 1000; centaine = 0; }
    else if (/^cents?$/.test(m)) centaine = (centaine || 1) * 100;
    // « quatre-vingts » : quatre fois vingt, seul cas où l'on multiplie.
    else if (/^vingts?$/.test(m) && centaine % 100 === 4) centaine += 76;
    else centaine += UNITES[m] ?? PETITS[m] ?? 0;
  }
  return String(total + centaine);
};
const APRES_MONTANT = String.raw`(?: ${DEVISE})? (?:maxi?(?:mum)?|mini(?:mum)?|(?:ou|et) (?:moins|plus)|au plus)\b`;
/** Sans devise, à partir de dix : « un tee-shirt à porter sous une veste » ne cherche pas un article à un dinar. */
const montantsEnChiffres = (texte: string): string => ([
  [String.raw`()${EN_LETTRES}(?= ${DEVISE})`, 0],
  [`(${DEVANT_PLAFOND}|${DEVANT_PLANCHER}|\\bentre )${EN_LETTRES}`, 10],
  [String.raw`(\bentre [\d.,]+(?: ${DEVISE})? et )${EN_LETTRES}`, 10],
  [String.raw`()${EN_LETTRES}(?=${APRES_MONTANT})`, 10],
  // « de trente à cinquante dinars » : le second est déjà en chiffres.
  [String.raw`(\bde |^ *)${EN_LETTRES}(?= (?:a|-) [\d.,]+ ${DEVISE})`, 0],
] as const).reduce((t, [motif, des]) => t.replace(new RegExp(motif, "g"), (tout, avant: string, n: string) => (Number(enChiffres(n)) < des ? tout : avant + enChiffres(n))), texte);

const aLire = (phrase: string) => montantsEnChiffres(` ${normalise(signesEnMots(phrase))} `);

/** « 50 », « cinquante » tout court : ce qu'on veut y mettre, quand la boutique n'a rien de ce nom (alpha, clients N082).
 *  La phrase de prix qu'il faut lire à la place, ou `null` : ce n'est pas qu'un nombre, ou il est trop petit pour un prix. */
export function budgetSeul(phrase: string): string | null {
  const lu = normalise(phrase);
  const n = /^\d{1,5}$/.test(lu) ? lu : new RegExp(`^${EN_LETTRES}$`).test(lu) ? enChiffres(lu) : null;
  return n !== null && Number(n) >= 10 ? `moins de ${Number(n)}` : null;
}

/** La phrase dit-elle un prix ? Elle se comprend alors toujours, réglage éteint compris. */
export const parleDePrix = (phrase: string): boolean => lisLePrix(aLire(phrase)) !== null;
/** Ce prix-là est peut-être un nom de modèle, une taille ou une référence. */
export const prixIncertain = (phrase: string): boolean => lisLePrix(aLire(phrase))?.doute === true;

/** « 200 TND », « 1 200 TND », « 49,900 TND » : comme les prix de la boutique, sans millimes pour rien. */
const montant = (dinars: number) => (Number.isInteger(dinars) ? new Intl.NumberFormat("fr-FR").format(dinars) : formateMontant(dinarsVersMillimes(dinars)));

/** Un cadeau, une fête : des mots qu'aucune fiche ne porte, et que l'on tape la veille (alpha, clients N075). */
const CADEAU = new Set(["cadeau", "cadeaux", "offrir"]);
const FETES = new Set(["ramadan", "ramadhan", "ramdan", "romdhane", "romdhan", "aid", "eid", "mouled", "mawlid", "noel", "valentin", "anniversaire", "fete", "fetes", "naissance"]);
/** Les mots qui les entourent (« idée cadeau pour elle », « aïd el kebir ») : cherchés seuls, « elle » trouverait des semelles. */
const AUTOUR = new Set(["idee", "idees", "petit", "petits", "elle", "lui", "maman", "papa", "mere", "meres", "pere", "peres", "el", "al", "fitr", "kebir", "kbir", "adha", "idha", "saint", "st", "jour", "special", "speciale"]);
const ACCENTS: Record<string, string> = { aid: "aïd", noel: "Noël", fete: "fête", fetes: "fêtes", valentin: "Saint-Valentin" };
/** Le rayon qui y répond. « Coffrets » tout court, oui ; « Coffrets électriques », non. */
const RAYON_CADEAU = /\b(cadeaux?|offrir)\b|^coffrets?$|\bcoffrets? (beaute|decouvertes?|parfums?|gourmands?|savons?|bien-etre)\b/;
const RAYON_FETE = /\b(fetes?|soirees?|ceremonies?|occasions?|ramadan|aid)\b/;

export type Occasion = {
  /** Les mots de l'occasion, sans accents : « cadeau », « aid » ; et tels qu'on les écrit. */
  mots: string[];
  nom: string;
  /** Ce que la phrase dit d'autre (« cadeau femme » : femme). */
  reste: string;
  /** Les rayons de la boutique qui y répondent, le plus juste d'abord. */
  rayons: (rayons: ContexteRecherche["rayons"]) => ContexteRecherche["rayons"];
};

export function occasionDe(phrase: string): Occasion | null {
  const lus = normalise(phrase).split(/[ -]+/).filter(Boolean);
  const dits = lus.filter((m) => CADEAU.has(m) || FETES.has(m));
  if (dits.length === 0) return null;
  const fete = dits.some((m) => FETES.has(m));
  return {
    mots: [...new Set(dits)],
    nom: [...new Set(dits)].map((m) => ACCENTS[m] ?? m).join(" "),
    reste: lus.filter((m) => !dits.includes(m) && ![AUTOUR, VIDES, DE_QUESTION].some((s) => s.has(m))).join(" "),
    rayons: (rayons) => {
      const lesFetes = fete ? rayons.filter((r) => RAYON_FETE.test(normalise(r.nom))) : [];
      const lesCadeaux = rayons.filter((r) => !lesFetes.includes(r) && RAYON_CADEAU.test(normalise(r.nom)));
      return dits.some((m) => CADEAU.has(m)) ? [...lesCadeaux, ...lesFetes] : [...lesFetes, ...lesCadeaux];
    },
  };
}

/** Un coffret à offrir ; pas un coffret d'embouts. */
export const coffretAOffrir = (nom: string): boolean => {
  const plat = normalise(nom);
  return /^coffrets?\b/.test(plat) && !/\b(embouts?|forets?|douilles?|cles?|outils?|outillage|accessoires?|vissage|meches?|electriques?|modules?|disjoncteurs?|encastres?|saillie|chantier)\b/.test(plat);
};

/** « aïd » est aussi dans « plaid » et dans « aide » : un mot si court ne se croit qu'entier, dans le nom. */
export const porteLeMot = (nom: string, cherches: string[]): boolean => {
  const duNom = normalise(nom).split(/[ -]+/);
  return cherches.some((m) => duNom.includes(m));
};

export function comprendre(phrase: string, contexte: ContexteRecherche): Comprise | null {
  const lu = aLire(phrase);
  const prix = lisLePrix(lu);
  let texte = prix?.texte ?? lu;
  const morceaux: Morceau[] = [];
  const prixMin = prix?.min ?? null;
  const prixMax = prix?.max ?? null;
  let enStock = false;

  if (prix) {
    morceaux.push({
      genre: "prix",
      libelle: prixMin !== null && prixMax !== null ? `${montant(prixMin)} à ${montant(prixMax)} TND` : prixMax !== null ? `${montant(prixMax)} TND au plus` : `${montant(prixMin!)} TND au moins`,
    });
  }

  // Le stock.
  const stock = texte.match(/\b(en stock|disponibles?|dispo)\b/);
  if (stock) {
    enStock = true;
    texte = texte.replace(stock[0], " ");
    morceaux.push({ genre: "stock", libelle: "En stock" });
  }

  // Les mots qui restent, comparés par leurs formes ; un mot compris est retiré.
  const lus = texte.split(" ").filter(Boolean);
  const formesLues = lus.map(formes);
  const pris = new Set<number>();
  const trouve = (cible: string[], base: (m: string) => Set<string>): number[] | null => {
    // Tous les mots de la cible, à la suite dans la phrase.
    const bases = cible.map(base);
    for (let i = 0; i + cible.length <= lus.length; i++) {
      if (bases.every((b, j) => !pris.has(i + j) && [...formesLues[i + j]].some((x) => b.has(x)))) return cible.map((_, j) => i + j);
    }
    return null;
  };

  // Le rayon : le nom entier (« linge de maison »), sinon son premier mot s'il ne désigne que lui.
  let rayon: string | null = null;
  const premierMot = (nom: string) => mots(nom).find((m) => !VIDES.has(m)) ?? "";
  for (const r of [...contexte.rayons].sort((a, b) => b.nom.length - a.nom.length)) {
    const entier = mots(r.nom);
    const premier = premierMot(r.nom);
    const seul = premier && contexte.rayons.filter((x) => accorde(premierMot(x.nom), premier)).length === 1;
    const places = (entier.length ? trouve(entier, baseRayon) : null) ?? (entier.length > 1 && seul ? trouve([premier], baseRayon) : null);
    if (places) {
      rayon = r.slug;
      places.forEach((p) => pris.add(p));
      morceaux.unshift({ genre: "rayon", libelle: r.nom });
      break;
    }
  }

  // Les valeurs des déclinaisons : la valeur entière (« bleu marine »), sinon
  // son premier mot (« cabine » pour « Cabine 55 cm ») s'il n'en désigne qu'une.
  const options: Record<string, string[]> = {};
  const premiers = new Map<string, number>();
  for (const axe of contexte.axes) for (const v of axe.valeurs) {
    const p = mots(v)[0];
    if (p) premiers.set(p, (premiers.get(p) ?? 0) + 1);
  }
  for (const axe of contexte.axes) {
    for (const v of [...axe.valeurs].sort((a, b) => b.length - a.length)) {
      const entiere = mots(v);
      let places = entiere.length ? trouve(entiere, baseValeur) : null;
      if (!places && entiere.length > 1 && premiers.get(entiere[0]) === 1 && !/^\d/.test(entiere[0])
          && !(axe.cle === "marque" && MATIERES.has(entiere[0]))) places = trouve([entiere[0]], baseValeur);
      if (places) {
        places.forEach((p) => pris.add(p));
        (options[axe.cle] ??= []).push(v);
        morceaux.push({ genre: "option", libelle: `${axe.nom} ${v}` });
      }
    }
  }

  // Les soldes, en dernier : un rayon « Soldes » ou « Promotions » de la boutique passe avant.
  let promo = false;
  lus.forEach((m, i) => {
    if (pris.has(i) || !DE_PROMO.has(m)) return;
    pris.add(i);
    // « soldes d'hiver » : la saison n'est pas un mot du catalogue.
    for (const j of [i + 1, i + 2]) if (["hiver", "ete"].includes(lus[j] ?? "") && !pris.has(j)) pris.add(j);
    promo = true;
  });
  if (promo) morceaux.push({ genre: "promo", libelle: "En promotion" });

  if (morceaux.length === 0) return null;
  // Un chiffre seul ne cherche rien ; « 32 », « 125 » disent un diamètre, un calibre (« tube pvc 32 », clients N060).
  const reste = lus.filter((m, i) => !pris.has(i) && !VIDES.has(m) && !/^\d$/.test(m)).join(" ");
  return { rayon, options, prixMin, prixMax, enStock, promo, reste, morceaux };
}
