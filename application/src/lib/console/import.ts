import { chiffresLatins } from "@/lib/chiffres";
import { CODE_BARRES } from "@/lib/gestion/codes";
import { nouvellesCaracteristiques, type Colonne } from "./import-colonnes";
import type { Lignes } from "./tableur";

/* ============================================================================
   L'IMPORT DE CATALOGUE — du fichier du commerçant aux lignes que la base sait
   vérifier puis appliquer (migration 134220 : private.import_preparer).

   Le même moteur sert le backoffice (Catalogue → « Importer un fichier ») et la
   console. Les colonnes sont choisies avant (lib/console/import-colonnes.ts) ;
   ici chaque ligne se lit d'après ce choix.

   FORMAT : une ligne par ARTICLE vendu (une référence). Un produit à plusieurs
   versions (tailles, couleurs) répète son nom sur chacune de ses lignes.

   · Rayon : « Outillage > Perceuses » crée ou retrouve le rayon et son parent
     (trois niveaux au plus, comme au backoffice).
   · Prix en dinars : 189 · 189,000 · 189.5 · « 1 234,500 TND ». TTC, sauf si
     la colonne est choisie « Prix de vente HT ».
   · Une cellule vide ne remplace rien : un fichier « référence + poids » suffit.
   · Ce qui empêche de vendre l'article (pas de référence, prix illisible) est
     une ERREUR : la ligne est refusée. Le reste (code-barres tronqué, stock
     négatif, poids illisible) est une ALERTE : la cellule est laissée de côté,
     l'article passe.
   · Un fichier SANS colonne de référence (un cahier recopié, la liste d'un
     libraire) passe aussi : chaque ligne en reçoit une, son code-barres ou
     « ROBE-LONGUE-S-NOI », comme un article créé à la main. La base retrouve
     d'abord l'article par son code-barres, puis par son nom et ses versions :
     le même fichier redéposé met à jour, il ne double rien (migration 134900).
   ========================================================================== */

export type LigneImport = {
  ligne: number;
  produit: string;
  produit_slug: string;
  /** L'adresse de la fiche (un export de la boutique repris) : elle désigne le produit, son nom peut changer. */
  adresse: string;
  reference: string;
  /** Le fichier n'a pas de référence : celle qu'on donnera à l'article s'il est nouveau. */
  reference_proposee: string | null;
  /** Le code-barres du fabricant (EAN, UPC…), s'il est dans le fichier. */
  code_barres: string | null;
  prix_millimes: number | null;
  /** Un prix de vente donné hors taxe : la base en fait le TTC, au taux de l'article. */
  prix_ht_millimes: number | null;
  prix_barre_millimes: number | null;
  prix_pro_millimes: number | null;
  /** Hors taxe, comme partout au backoffice. */
  prix_achat_millimes: number | null;
  tva: number | null;
  stock: number | null;
  /** Le stock dit déjà ce qui reste à vendre (notre export) : les pièces promises n'en sont pas à retirer. */
  stock_a_vendre: boolean;
  /** Le stock de chaque lieu, par identifiant. */
  stock_lieux: Record<string, number>;
  seuil: number | null;
  rayon: { slug: string; nom: string }[];
  marque: string | null;
  description: string | null;
  poids_grammes: number | null;
  publie: boolean | null;
  en_vente: boolean | null;
  options: Record<string, string>;
  /** La fiche technique (B9), par clé de caractéristique. */
  caracteristiques: Record<string, string>;
  erreurs: string[];
  alertes: string[];
};

export type Axe = { cle: string; label: string; position: number };

/** Une caractéristique de la boutique (public.attributs), telle que l'import la reconnaît. */
export type AttributImport = { cle: string; label: string; unite: string | null; type: "texte" | "nombre" };

export type Lecture = { lignes: LigneImport[]; axes: Axe[]; erreurs: string[] };

export const LIMITE_LIGNES = 5000;

export function sansAccents(texte: string): string {
  // Les ligatures ne se décomposent pas : « Œuf » donnait « uf ».
  return texte.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/œ/g, "oe").replace(/Œ/g, "Oe").replace(/æ/g, "ae").replace(/Æ/g, "Ae").replace(/ß/g, "ss");
}

export function slug(texte: string, max = 80): string {
  return sansAccents(texte).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");
}

/** La clé d'un axe (couleur, taille, tension…) : [a-z0-9_], comme l'attend
 *  l'adresse des filtres de la vitrine. */
export function cleAxe(texte: string): string {
  return slug(texte, 40).replace(/-/g, "_");
}

/** Une référence proposée pour un article : la base (son nom), puis trois lettres
 *  par valeur (« VALISE-CABINE-GRA-NOI »). La même à la main et par un fichier. */
export function referenceProposee(base: string, valeurs: string[]): string {
  const tete = slug(base, 24).toUpperCase() || "REF";
  const queue = valeurs.map((v) => slug(v, 12).replace(/-/g, "").slice(0, 3).toUpperCase()).filter(Boolean);
  return [tete, ...queue].join("-").slice(0, 60);
}

/** Un code long passé par Excel en nombre : « 9,78997E+12 », ou ses derniers chiffres mis à zéro
 *  (« 9789970000000 », dont la clé de contrôle ne tombe plus juste). Il ne désigne plus aucun article. */
export function codeAbime(texte: string): boolean {
  const code = texte.replace(/\s+/g, "");
  if (/^\d+([.,]\d+)?E\+?\d+$/i.test(code)) return true;
  if (!/^\d{8}0{5}$/.test(code)) return false;
  const somme = [...code].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0);
  return somme % 10 !== 0;
}
const REPARER = "dans Excel, passez la colonne en « Texte » (clic droit, Format de cellule), recopiez les codes, puis redéposez le fichier";

/** « 1 234,500 TND » → 1234500 millimes. `null` si vide, NaN si illisible. */
export function millimes(texte: string): number | null {
  let t = chiffresLatins(texte).toLowerCase().replace(/tnd|dt|d\.t\.?|د\.ت|dinars?/g, "").replace(/[\s  ]/g, "")
    // « 25, » laissé en route se lit 25.
    .replace(/[.,]$/, "");
  if (t === "") return null;
  const virgule = t.lastIndexOf(",");
  const point = t.lastIndexOf(".");
  if (virgule !== -1 && point !== -1) {
    const decimal = virgule > point ? "," : ".";
    t = t.replace(decimal === "," ? /\./g : /,/g, "").replace(",", ".");
  } else {
    t = t.replace(",", ".");
  }
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  return Math.round(Number(t) * 1000);
}

/** Un nombre de pièces, négatif compris (une caisse en a) ; `undefined` s'il ne l'est pas. */
function quantite(texte: string): number | undefined {
  const t = chiffresLatins(texte).replace(/[\s\u00a0\u202f]/g, "").replace("−", "-").replace(",", ".");
  return /^-?\d{1,7}(\.0+)?$/.test(t) ? Number.parseInt(t, 10) : undefined;
}

function booleen(texte: string): boolean | null {
  const t = sansAccents(texte).toLowerCase().trim();
  if (t === "") return null;
  if (["oui", "o", "1", "x", "vrai", "true", "yes"].includes(t)) return true;
  if (["non", "n", "0", "faux", "false", "no"].includes(t)) return false;
  return null;
}

/** Un taux de TVA : « 19 », « 19 % », « 0,19 », « exonéré » ; vide → null, inconnu → NaN. */
function taux(texte: string): number | null {
  const t = sansAccents(chiffresLatins(texte)).toLowerCase().replace(/tva|%|\s/g, "").replace(",", ".");
  if (t === "") return null;
  if (/^exo/.test(t)) return 0;
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
  const pourcent = n > 0 && n < 1 ? Math.round(n * 100) : n;
  return ([19, 13, 7, 0] as number[]).includes(pourcent) ? pourcent : Number.NaN;
}

/** La valeur d'une cellule pour une caractéristique : un nombre s'écrit
 *  avec un point, sans unité ni espace ; `undefined` s'il est illisible. */
export function valeurCaracteristique(v: string, a: AttributImport): string | undefined {
  let t = v.replace(/[\s\u00a0\u202f]+/g, " ").trim();
  if (a.unite) t = t.replace(new RegExp(`\\s*${a.unite.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`, "i"), "").trim();
  if (a.type === "texte") return t.slice(0, 80);
  t = t.replace(/ /g, "").replace(",", ".");
  return /^-?\d{1,9}(\.\d{1,4})?$/.test(t) ? t : undefined;
}

const LIGNE_VIDE = (ligne: number): LigneImport => ({
  ligne, produit: "", produit_slug: "", adresse: "", reference: "", reference_proposee: null, code_barres: null, prix_millimes: null, prix_ht_millimes: null, prix_barre_millimes: null,
  prix_pro_millimes: null, prix_achat_millimes: null, tva: null, stock: null, stock_a_vendre: false, stock_lieux: {}, seuil: null, rayon: [], marque: null,
  description: null, poids_grammes: null, publie: null, en_vente: null, options: {}, caracteristiques: {}, erreurs: [], alertes: [],
});

const TOTAL = /^(sous[- ]?total|total|totaux|total g[ée]n[ée]ral)\s*:?$/i;

/** Les lignes du fichier, lues d'après les colonnes choisies. `entete` : la ligne des noms (-1 : aucune). */
export function lisLignes(tableau: Lignes, entete: number, colonnes: Colonne[], attributs: AttributImport[] = []): Lecture {
  const erreurs: string[] = [];
  const axes: Axe[] = [];
  const cleDeColonne = new Map<number, string>();
  for (const c of colonnes) {
    if (c.cible !== "axe") continue;
    const label = (c.axe ?? c.nom).trim().slice(0, 40);
    const cle = cleAxe(label);
    if (!cle || axes.some((a) => a.cle === cle)) { erreurs.push(`La colonne de versions « ${label} » est illisible, ou choisie deux fois.`); continue; }
    axes.push({ cle, label, position: axes.length });
    cleDeColonne.set(c.index, cle);
  }
  // (six par article, vérifiées ligne à ligne ; un catalogue entier en a davantage, d'un rayon à l'autre)
  if (axes.length > 30) erreurs.push(`Trente colonnes de versions au plus dans un fichier ; vous en avez choisi ${axes.length}.`);
  if (erreurs.length > 0) return { lignes: [], axes, erreurs };
  // Une caractéristique choisie « nouvelle » se lit comme celles de la boutique ; la base la crée en important.
  const attributDe = new Map([...attributs, ...nouvellesCaracteristiques(colonnes)].map((a) => [`car:${a.cle}`, a]));
  const sansReference = !colonnes.some((c) => c.cible === "reference");

  const lignes: LigneImport[] = [];
  // Une adresse par nom de produit : deux noms différents n'en partagent jamais une (coupés à 80 lettres, deux
  // longs noms se ressemblent), et un nom sans lettre latine prend celle de sa première référence.
  const adresseDe = new Map<string, string>();
  const prises = new Set<string>();
  for (let r = entete + 1; r < tableau.length; r++) {
    const cellules = tableau[r];
    if (!cellules.some((c) => (c ?? "").trim() !== "")) continue;
    if (lignes.length >= LIMITE_LIGNES) {
      erreurs.push(`Plus de ${LIMITE_LIGNES.toLocaleString("fr-FR")} lignes : découpez le fichier en plusieurs.`);
      break;
    }
    const l = LIGNE_VIDE(r + 1);
    let sousRayon = "";
    let pieces: number | null = null;
    const montant = (v: string, quoi: string): number | null => {
      const p = millimes(v);
      if (p !== null && Number.isNaN(p)) { l.alertes.push(`${quoi} illisible : « ${v} », laissé de côté`); return null; }
      return p;
    };
    for (const col of colonnes) {
      // (notre export pose une apostrophe devant « = », « + » ou « - » : Excel n'y lit pas une formule)
      const v = (cellules[col.index] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
      if (!v) continue;
      if (col.cible.startsWith("lieu:")) {
        const s = quantite(v);
        if (s === undefined) l.alertes.push(`Stock illisible (${col.nom}) : « ${v} », laissé de côté`);
        else {
          l.stock_lieux[col.cible.slice(5)] = Math.max(s, 0);
          l.stock_a_vendre = /^stock à vendre/i.test(col.nom);
          if (s < 0) l.alertes.push(`Stock négatif (${col.nom}) : ${v}, compté zéro`);
        }
        continue;
      }
      const attribut = attributDe.get(col.cible === "car+" ? `car:${col.nouvelle?.cle}` : col.cible);
      if (attribut) {
        const valeur = valeurCaracteristique(v, attribut);
        if (valeur === undefined) l.alertes.push(`« ${attribut.label} » : un nombre est attendu, pas « ${v} »`);
        else if (valeur) l.caracteristiques[attribut.cle] = valeur;
        continue;
      }
      switch (col.cible) {
        case "axe": l.options[cleDeColonne.get(col.index)!] = v.slice(0, 80); break;
        case "produit": l.produit = v.replace(/\s+/g, " ").slice(0, 200); break;
        case "reference":
          if (codeAbime(v)) l.erreurs.push(`Référence « ${v} » abîmée par Excel : ${REPARER}`);
          l.reference = v.replace(/\.0+$/, "").slice(0, 64);
          break;
        case "adresse": l.adresse = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) ? v : ""; break;
        case "code_barres": {
          // Un tableur garde parfois un EAN en nombre : « 3,22061E+12 » ou « 3220610012345.0 ». Un ISBN s'écrit
          // avec des tirets (« 978-9973-19-001-1 ») : la douchette, elle, le lit sans.
          let code = v.replace(/\s+/g, "").replace(/\.0+$/, "");
          const nu = code.replace(/-/g, "");
          if (/^(\d{13}|\d{9}[\dX])$/i.test(nu)) code = nu.toUpperCase();
          // Sans référence, c'est lui qui désigne l'article : abîmé, la ligne ne peut pas passer.
          if (codeAbime(code)) (sansReference ? l.erreurs : l.alertes).push(`Code-barres « ${v} » abîmé par Excel${sansReference ? "" : ", laissé de côté"} : ${REPARER}`);
          else if (!CODE_BARRES.test(code)) l.alertes.push(`Code-barres illisible : « ${v} » (4 à 40 chiffres ou lettres), laissé de côté`);
          else l.code_barres = code;
          break;
        }
        case "prix": case "prix_ht": {
          const p = millimes(v);
          // « -4 » n'est pas illisible : il est négatif, et le dire aide à corriger (revue de Luna, C8).
          if (/^\s*[-−]/.test(v)) l.erreurs.push(`Prix négatif : « ${v} », le prix doit être positif`);
          else if (Number.isNaN(p)) l.erreurs.push(`Prix illisible : « ${v} » (écrivez par exemple 189,000)`);
          else if (col.cible === "prix") l.prix_millimes = p;
          else l.prix_ht_millimes = p;
          break;
        }
        case "prix_barre": l.prix_barre_millimes = montant(v, "Prix barré"); break;
        case "prix_pro": l.prix_pro_millimes = montant(v, "Prix pro"); break;
        case "prix_achat": l.prix_achat_millimes = montant(v, "Prix d'achat"); break;
        case "tva": {
          const t = taux(v);
          if (t !== null && Number.isNaN(t)) l.alertes.push(`TVA « ${v} » : les taux sont 19, 13, 7 et 0, laissée de côté`);
          else l.tva = t;
          break;
        }
        case "stock": case "stock_a_vendre": {
          const s = quantite(v);
          l.stock_a_vendre = col.cible === "stock_a_vendre";
          if (s === undefined) l.alertes.push(`Stock illisible : « ${v} », un nombre entier de pièces est attendu`);
          else pieces = (pieces ?? 0) + s;
          break;
        }
        case "seuil": {
          const s = quantite(v);
          if (s === undefined || s < 0 || s > 10000) l.alertes.push(`Alerte de stock illisible : « ${v} »`);
          else l.seuil = s;
          break;
        }
        case "rayon": {
          const noms = v.split(/\s*[>›]\s*/).map((n) => n.trim()).filter(Boolean);
          if (noms.length > 3) l.alertes.push(`Rayon : trois niveaux au plus (Bagages > Valises > Cabine), pas « ${v} »`);
          l.rayon = noms.slice(0, 3).map((nom) => ({ nom: nom.slice(0, 80), slug: slug(nom, 60) }));
          break;
        }
        case "sous_rayon": sousRayon = v.slice(0, 80); break;
        case "marque": l.marque = v.slice(0, 80); break;
        case "description": l.description = v.slice(0, 5000); break;
        case "poids_kg": case "poids_g": {
          // L'unité écrite dans la cellule l'emporte (« 800 g » dans une colonne en kg).
          const enKg = /kg/i.test(v) || (col.cible === "poids_kg" && !/g/i.test(v));
          const n = millimes(v.replace(/kg|gr?|kilos?/gi, ""));
          if (n === null || Number.isNaN(n)) l.alertes.push(`Poids illisible : « ${v} », laissé de côté`);
          else l.poids_grammes = Math.round(enKg ? n : n / 1000);
          break;
        }
        case "publie": case "en_vente": {
          const b = booleen(v);
          if (b === null) l.alertes.push(`${col.nom} : « oui » ou « non », pas « ${v} »`);
          else l[col.cible] = b;
          break;
        }
      }
    }
    // Une caisse vend parfois avant d'avoir reçu : -3 veut dire qu'il n'y en a plus. Plusieurs colonnes s'additionnent.
    if (pieces !== null) {
      l.stock = Math.max(pieces, 0);
      if (pieces < 0) l.alertes.push(`Stock négatif (${pieces}) : compté zéro, à recompter`);
    }
    if (sousRayon && l.rayon.length < 3 && slug(sousRayon, 60) !== l.rayon.at(-1)?.slug) l.rayon.push({ nom: sousRayon, slug: slug(sousRayon, 60) });
    if (l.rayon.some((x) => !x.slug)) {
      l.alertes.push(`Rayon illisible : « ${l.rayon.map((x) => x.nom).join(" > ")} »`);
      l.rayon = [];
    }
    // La ligne « TOTAL » au bas d'un état de caisse n'est pas un article.
    if (TOTAL.test(l.reference || l.produit) && l.prix_millimes === null && l.prix_ht_millimes === null) continue;
    if (sansReference && (l.code_barres || l.produit)) {
      l.reference_proposee = l.code_barres ?? referenceProposee(l.produit, axes.map((a) => l.options[a.cle] ?? ""));
    } else if (!l.reference) l.erreurs.push(sansReference ? "Ni nom ni code-barres : on ne sait pas de quel article il s'agit" : "Référence manquante");
    if (Object.keys(l.options).length > 6) l.erreurs.push("Six colonnes de versions au plus pour un article (taille, couleur…)");
    const cle = l.produit.toLowerCase();
    if (cle && !adresseDe.has(cle)) {
      const base = slug(l.produit) || slug(l.reference || l.code_barres || "") || `article-${l.ligne}`;
      let adresse = base;
      for (let n = 2; prises.has(adresse); n++) adresse = `${slug(base, 74)}-${n}`;
      adresseDe.set(cle, adresse);
      prises.add(adresse);
    }
    l.produit_slug = adresseDe.get(cle) ?? "";
    lignes.push(l);
  }
  // Le même nom de sous-rayon sous deux parents — « Femme > Mocassins », « Homme > Mocassins », l'ordinaire
  // d'une boutique de mode : le premier garde son adresse (« mocassins »), les suivants y ajoutent l'adresse
  // de leur parent (« mocassins-homme »). Sans cela les deux rayons n'en faisaient qu'un, et l'import refusait.
  // L'adresse du parent, pas son nom : à trois niveaux, « Homme > Chaussures » et « Enfant > Chaussures » sont
  // déjà devenus « chaussures-homme » et « chaussures-enfant », et leurs « Mocassins » doivent rester deux
  // rayons (« mocassins-chaussures-homme », « mocassins-chaussures-enfant »). Une adresse déjà prise sous un
  // autre parent (un nom très long coupé à 60 caractères, un rayon qui s'appelle déjà ainsi) reçoit un numéro.
  const parentVu = new Map<string, string>();
  for (const l of lignes) {
    l.rayon.forEach((r, i) => {
      if (i === 0) return;
      const parent = l.rayon[i - 1];
      const base = `${r.nom} ${parent.slug}`;
      let adresse = r.slug;
      for (let n = 1; ; n++) {
        const vu = parentVu.get(adresse);
        if (vu === undefined) { parentVu.set(adresse, parent.slug); break; }
        if (vu === parent.slug) break;
        adresse = n === 1 ? slug(base, 60) : `${slug(base, 60 - 1 - String(n).length)}-${n}`;
      }
      r.slug = adresse;
    });
  }
  if (lignes.length === 0 && erreurs.length === 0) erreurs.push("Aucun article sous la ligne des noms de colonnes.");
  return { lignes, axes, erreurs };
}

/** Le modèle à télécharger : les en-têtes et trois exemples (un article simple, un produit en deux tailles). */
export function modeleCsv(): string {
  return [
    "Référence;Désignation;Rayon;Marque;PV TTC;PA HT;TVA;Quantité;Code-barres;Poids (kg);Description;Taille",
    "PER-750;Perceuse à percussion 750 W;Outillage > Perceuses;Bosch;189,000;128,500;19;12;6191234500016;2,6;Mandrin 13 mm, coffret;",
    "GANT-9;Gants de protection;Sécurité;;7,900;4,570;19;40;6191234500023;0,08;;9",
    "GANT-10;Gants de protection;Sécurité;;7,900;4,570;19;35;6191234500030;0,08;;10",
  ].join("\r\n") + "\r\n";
}
