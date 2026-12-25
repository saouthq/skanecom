/* ============================================================================
   LES PHOTOS À L'IMPORT (C5) — rapprocher un dossier de photos du catalogue.

   Un fournisseur nomme ses photos d'après ses références : DCD791-KIT.jpg,
   DCD791-KIT-2.jpg, DCD791-KIT (3).jpg, ou un dossier par référence. Chaque
   fichier est rapproché, dans cet ordre :
     1. de la RÉFÉRENCE d'une déclinaison (la photo lui est attitrée si le
        produit en a plusieurs : la couleur Noir) ;
     2. de l'identifiant d'adresse du produit (perceuse-percussion-18-v) ;
     3. de son NOM (« Perceuse à percussion 18 V »), s'il est unique ;
   d'abord le nom du fichier tel quel, puis sans son numéro d'ordre (« -2 »,
   « (3) »), puis le nom du dossier qui le contient. Majuscules, accents,
   espaces et ponctuation ne comptent pas.

   Une photo prise au téléphone s'appelle IMG_2041.jpg : aucun nom n'y mène.
   La personne dit alors elle-même pour quel article (`choix`, constat N104).

   Pur : ni navigateur ni serveur, pour pouvoir le relire et l'essayer.
   ========================================================================== */

import { enNombre } from "@/lib/gestion/mots";

export type ProduitReference = {
  id: string;
  nom: string;
  slug: string;
  publie: boolean;
  photos: number;
  variantes: { id: string; sku: string; libelle: string | null }[];
};

export type FichierPhoto = { chemin: string; taille: number };

export type Cible = { produit: ProduitReference; varianteId: string | null; libelle: string | null };

export type Groupe = {
  produit: ProduitReference;
  /** Les photos à envoyer, dans l'ordre (la première devient la photo des listes si le produit n'en a pas). */
  envoyer: { index: number; varianteId: string | null; libelle: string | null }[];
  /** Déjà servi (le produit a des photos et l'on ne complète que les produits sans photo). */
  gardees: number[];
  /** Au-delà des douze photos d'un produit. */
  enTrop: number[];
};

export type Rapport = { groupes: Groupe[]; sansProduit: number[]; ignores: number[] };

export const PHOTOS_MAX = 12;
export const EXTENSIONS_PHOTO = /\.(jpe?g|png|webp)$/i;

/** « DCD791-KIT (2) » → « dcd791-kit-2 » ; « Perceuse à percussion 18 V » → « perceuse-a-percussion-18-v ». */
export function cle(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Le nom sans son numéro d'ordre : « val-55-noir-2 » → { base: « val-55-noir », rang: 2 }. */
export function sansRang(nom: string): { base: string; rang: number } | null {
  const m = nom.match(/^(.+?)(?:[-_ .]+|\s*\()0*(\d{1,2})\)?$/);
  if (!m) return null;
  const base = cle(m[1]);
  return base ? { base, rang: Number(m[2]) } : null;
}

/** Un fichier à écarter d'office : dossier système, fichier caché, autre chose qu'une photo. */
export function aIgnorer(chemin: string): boolean {
  const morceaux = chemin.split("/");
  const nom = morceaux[morceaux.length - 1] ?? "";
  return !nom || nom.startsWith(".") || morceaux.some((m) => m === "__MACOSX") || !EXTENSIONS_PHOTO.test(nom);
}

/** Ce qu'aucune personne n'a déposé exprès : dossier, fichier caché, vignettes de Windows ou du Mac. */
const DU_SYSTEME = /(^|\/)(__MACOSX(\/.*)?|\.[^/]*|thumbs\.db|desktop\.ini|)$/i;

/** Les fichiers laissés de côté, dits : des photos d'iPhone en HEIC disparaissaient sans un mot, « Rien à envoyer ». */
export function ecartesDits(chemins: string[]): string | null {
  const noms = chemins.filter((c) => !DU_SYSTEME.test(c)).map((c) => c.split("/").pop()!);
  if (!noms.length) return null;
  const reste = noms.length - 3;
  const liste = `${noms.slice(0, 3).join(", ")}${reste > 0 ? ` et ${enNombre(reste)} autre${reste > 1 ? "s" : ""}` : ""}`;
  return `${noms.length > 1 ? `${enNombre(noms.length)} fichiers laissés` : "Un fichier laissé"} de côté : ${liste}. Seules les photos JPEG, PNG ou WebP se déposent${
    noms.some((n) => /\.hei[cf]$/i.test(n)) ? " ; une photo d'iPhone (HEIC) s'enregistre d'abord en JPEG" : ""}.`;
}

/** L'index de rapprochement : chaque clé mène à un produit (et parfois à une déclinaison). */
export function indexer(produits: ProduitReference[]): Map<string, Cible> {
  const index = new Map<string, Cible>();
  const noms = new Map<string, number>();
  for (const p of produits) noms.set(cle(p.nom), (noms.get(cle(p.nom)) ?? 0) + 1);
  // Du moins sûr au plus sûr : une référence l'emporte sur un nom.
  for (const p of produits) if (noms.get(cle(p.nom)) === 1 && cle(p.nom)) index.set(cle(p.nom), { produit: p, varianteId: null, libelle: null });
  for (const p of produits) if (cle(p.slug)) index.set(cle(p.slug), { produit: p, varianteId: null, libelle: null });
  for (const p of produits) {
    for (const v of p.variantes) {
      if (!cle(v.sku)) continue;
      const plusieurs = p.variantes.length > 1;
      index.set(cle(v.sku), { produit: p, varianteId: plusieurs ? v.id : null, libelle: plusieurs ? v.libelle : null });
    }
  }
  return index;
}

/** Le produit d'un fichier, et son rang parmi les photos du même produit. `rang: null` : le fichier
 *  est trouvé par son dossier ; son rang est sa place dans ce dossier, que `rapprocher` calcule. */
export function cibleDe(chemin: string, index: Map<string, Cible>): { cible: Cible; rang: number | null } | null {
  const morceaux = chemin.split("/").filter(Boolean);
  const nom = (morceaux[morceaux.length - 1] ?? "").replace(EXTENSIONS_PHOTO, "");
  const dossier = morceaux.length > 1 ? morceaux[morceaux.length - 2] : null;
  const essais: { cle: string; rang: number | null }[] = [{ cle: cle(nom), rang: 0 }];
  const r = sansRang(nom);
  if (r) essais.push({ cle: r.base, rang: r.rang });
  if (dossier) {
    // Un dossier par référence : les fichiers y sont rangés par leur nom (1.jpg, 2.jpg… 10.jpg, ou
    // IMG_1298 … IMG_1301 d'un appareil photo). Le rang ne se lit donc pas dans le nom seul.
    essais.push({ cle: cle(dossier), rang: null });
    const rd = sansRang(dossier);
    if (rd) essais.push({ cle: rd.base, rang: null });
  }
  for (const e of essais) {
    const cible = e.cle ? index.get(e.cle) : undefined;
    if (cible) return { cible, rang: e.rang };
  }
  return null;
}

/** Le rapport : ce qui part, où, et ce qui reste. `completer` : ajouter aussi
 *  aux produits qui ont déjà des photos (sinon, seuls les produits sans photo
 *  en reçoivent — un second envoi du même dossier ne double rien). `choix` :
 *  l'article déjà connu d'une photo (son index → l'article), dit à la main ou
 *  gardé d'un envoi interrompu ; elle part, même vers un article qui a déjà des
 *  photos, après celles que leur nom place. Son nom dit encore sa version. */
export function rapprocher(fichiers: FichierPhoto[], produits: ProduitReference[], completer: boolean, choix: Record<number, string> = {}): Rapport {
  const index = indexer(produits);
  const parId = new Map(produits.map((p) => [p.id, p]));
  type Photo = { index: number; rang: number; nom: string; varianteId: string | null; libelle: string | null; choisie: boolean };
  const parProduit = new Map<string, { produit: ProduitReference; photos: Photo[] }>();
  const parDossier = new Map<string, Photo[]>();
  const sansProduit: number[] = [];
  const ignores: number[] = [];
  const vus = new Set<string>();

  fichiers.forEach((f, i) => {
    const signature = `${f.chemin.split("/").pop()}|${f.taille}`;
    if (aIgnorer(f.chemin) || vus.has(signature)) {
      ignores.push(i);
      return;
    }
    vus.add(signature);
    const choisi = parId.get(choix[i] ?? "");
    const nomme = cibleDe(f.chemin, index);
    const trouve = choisi ? { cible: nomme?.cible.produit === choisi ? nomme.cible : { produit: choisi, varianteId: null, libelle: null }, rang: 1000 + i } : nomme;
    if (!trouve) {
      sansProduit.push(i);
      return;
    }
    const { cible, rang } = trouve;
    const g = parProduit.get(cible.produit.id) ?? { produit: cible.produit, photos: [] };
    const photo: Photo = { index: i, rang: rang ?? 0, nom: f.chemin, varianteId: cible.varianteId, libelle: cible.libelle, choisie: Boolean(choisi) };
    g.photos.push(photo);
    parProduit.set(cible.produit.id, g);
    if (rang === null) {
      const dossier = f.chemin.split("/").filter(Boolean).slice(0, -1).join("/");
      const duDossier = parDossier.get(dossier) ?? [];
      duDossier.push(photo);
      parDossier.set(dossier, duDossier);
    }
  });

  // Dans un dossier par référence, le rang d'une photo est sa place dans l'ordre des noms (1, 2, 3…,
  // comme « -2 », « -3 » à côté de la référence) : IMG_1298 … IMG_1301 partent dans cet ordre.
  for (const photos of parDossier.values()) {
    photos.sort((a, b) => a.nom.localeCompare(b.nom, "fr", { numeric: true }));
    photos.forEach((p, n) => { p.rang = n + 1; });
  }

  const groupes: Groupe[] = [...parProduit.values()]
    .map(({ produit, photos }) => {
      photos.sort((a, b) => a.rang - b.rang || a.nom.localeCompare(b.nom, "fr", { numeric: true }));
      const garde = (p: Photo) => !completer && produit.photos > 0 && !p.choisie;
      const partent = photos.filter((p) => !garde(p));
      const place = Math.max(0, PHOTOS_MAX - produit.photos);
      return {
        produit,
        envoyer: partent.slice(0, place).map((p) => ({ index: p.index, varianteId: p.varianteId, libelle: p.libelle })),
        gardees: photos.filter(garde).map((p) => p.index),
        enTrop: partent.slice(place).map((p) => p.index),
      };
    })
    .sort((a, b) => a.produit.nom.localeCompare(b.produit.nom, "fr"));

  return { groupes, sansProduit, ignores };
}

/** Après un envoi : les photos qui ne sont pas parties (réseau coupé, session finie, refusées), dans leur ordre d'envoi, puis
 *  celles qui attendent leur article. Chacune garde le sien, dit à la main (`choix`) ou donné par son nom (`places`) : un
 *  article servi à moitié reçoit la suite, et personne ne choisit deux fois. */
export function resteAEnvoyer<T>(fichiers: T[], rapport: Rapport, choix: Record<number, string>, parties: ReadonlySet<number>): { fichiers: T[]; choix: Record<number, string>; places: Record<number, string> } {
  const restent = [
    ...rapport.groupes.flatMap((g) => g.envoyer.filter((e) => !parties.has(e.index)).map((e) => ({ i: e.index, article: g.produit.id }))),
    ...rapport.sansProduit.map((i) => ({ i, article: null })),
  ];
  const suite = { fichiers: restent.map((r) => fichiers[r.i]), choix: {} as Record<number, string>, places: {} as Record<number, string> };
  restent.forEach(({ i, article }, n) => {
    if (article) (choix[i] ? suite.choix : suite.places)[n] = article;
  });
  return suite;
}
