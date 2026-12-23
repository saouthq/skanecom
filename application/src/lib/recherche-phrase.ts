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
   ========================================================================== */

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
 *  s'arrête à 200, et non à 2004. */
const MONTANT = String.raw`((?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d{1,3})?)\s*(?:dt|tnd|dinars?|d)?\b`;
const enDinars = (brut: string) => Math.round(Number(brut.replace(/\s/g, "").replace(",", ".")));

/** « <200 », « <= 200 », « ≥ 50 » : normalise efface ces signes, ils sont
 *  donc lus avant elle, en « max » et « min », quand un montant les suit. */
const signesEnMots = (phrase: string) =>
  phrase.replace(/[<≤]=?\s*(?=\d)/g, " max ").replace(/[>≥]=?\s*(?=\d)/g, " min ");

export function comprendre(phrase: string, contexte: ContexteRecherche): Comprise | null {
  let texte = ` ${normalise(signesEnMots(phrase))} `;
  const morceaux: Morceau[] = [];
  let prixMin: number | null = null;
  let prixMax: number | null = null;
  let enStock = false;

  // Le prix : une fourchette, un plafond, un plancher.
  const entre = texte.match(new RegExp(String.raw`\bentre\s+${MONTANT}\s+et\s+${MONTANT}`));
  if (entre) {
    [prixMin, prixMax] = [enDinars(entre[1]), enDinars(entre[2])].sort((a, b) => a - b);
    texte = texte.replace(entre[0], " ");
  }
  const plafond = texte.match(new RegExp(String.raw`(?:\bmoins\s+de|\bsous|\bmax(?:imum)?|\bpas\s+plus\s+de|\bjusqu'?\s?a|\binferieur\s+a)\s*${MONTANT}`));
  if (plafond && prixMax === null) {
    prixMax = enDinars(plafond[1]);
    texte = texte.replace(plafond[0], " ");
  }
  const plancher = texte.match(new RegExp(String.raw`(?:\bplus\s+de|\ba\s+partir\s+de|\bau\s+moins|\bmin(?:imum)?|\bsuperieur\s+a)\s*${MONTANT}`));
  if (plancher && prixMin === null) {
    prixMin = enDinars(plancher[1]);
    texte = texte.replace(plancher[0], " ");
  }
  if (prixMin !== null && prixMax !== null && prixMin > prixMax) [prixMin, prixMax] = [prixMax, prixMin];
  if (prixMin !== null || prixMax !== null) {
    morceaux.push({
      genre: "prix",
      libelle: prixMin !== null && prixMax !== null ? `${prixMin} à ${prixMax} TND` : prixMax !== null ? `${prixMax} TND au plus` : `${prixMin} TND au moins`,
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
