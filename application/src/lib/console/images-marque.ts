import { contraste, estFoncee, melange, versHex } from "@/lib/couleur";
import { definitionDe, gabaritDe, structureDe } from "@/lib/theme";

/* ============================================================================
   LE LOGO ET LES IMAGES DE LA MARQUE — ce que la console téléverse, et les
   règles de chaque emplacement, communes au navigateur (qui prépare le
   fichier) et au serveur (qui le revérifie avant de le déposer).

   Deux familles :
   · les TRACÉS (logo, monogramme, icône d'onglet) : PNG à fond transparent,
     marges vides rognées ; un SVG est converti dans le navigateur (jamais
     déposé tel quel : un SVG peut porter du script) ;
   · les PHOTOS de l'accueil (ouverture et son cadrage pour téléphone,
     récit) : WebP, réduites avant l'envoi.
   ========================================================================== */

export type Emplacement = "logo" | "monogramme" | "favicon" | "ouverture" | "ouverture_portrait" | "recit" | "lookbook" | "banniere" | "partenaire" | "conseil";
export const EMPLACEMENTS: Emplacement[] = ["logo", "monogramme", "favicon", "ouverture", "ouverture_portrait", "recit"];

export type Regle = {
  titre: string;
  /** Où l'image paraît. */
  role: string;
  /** Ce qu'il faut fournir. */
  conseil: string;
  genre: "trace" | "photo";
  /** La boîte où l'image est réduite (px). */
  boite: { largeur: number; hauteur: number };
  /** Le plus grand côté, au moins (px) : en dessous, l'image serait floue. */
  minimum: number;
  forme?: "carre" | "portrait";
  /** Libellé du geste réussi. */
  fait: string;
};

export const REGLES: Record<Emplacement, Regle> = {
  logo: {
    titre: "Logo",
    role: "En tête de chaque page, et en grand dans le pied de page.",
    conseil: "SVG ou PNG à fond transparent. Les marges vides sont rognées.",
    genre: "trace", boite: { largeur: 2400, hauteur: 480 }, minimum: 240, fait: "Logo enregistré",
  },
  monogramme: {
    titre: "Signe seul",
    role: "Le filigrane des produits qui attendent leur photo.",
    conseil: "Un signe ou une initiale, à fond transparent (SVG ou PNG).",
    genre: "trace", boite: { largeur: 512, hauteur: 512 }, minimum: 96, fait: "Signe enregistré",
  },
  favicon: {
    titre: "Icône d'onglet",
    role: "Dans l'onglet du navigateur, les favoris et l'écran d'accueil du téléphone.",
    conseil: "Carrée, 256 px au moins. Complétée en carré sinon.",
    genre: "trace", boite: { largeur: 256, hauteur: 256 }, minimum: 48, forme: "carre", fait: "Icône enregistrée",
  },
  ouverture: {
    titre: "Photo d'ouverture",
    role: "La grande photo en haut de l'accueil.",
    conseil: "Paysage, 2 400 px de large idéalement, 1 200 au moins.",
    genre: "photo", boite: { largeur: 2400, hauteur: 2400 }, minimum: 1200, fait: "Photo d'ouverture enregistrée",
  },
  ouverture_portrait: {
    titre: "Cadrage pour téléphone",
    role: "La même photo recadrée en hauteur, pour les téléphones. Sans elle, le téléphone recadre la photo paysage en son centre.",
    conseil: "Portrait, 1 000 px de haut au moins.",
    genre: "photo", boite: { largeur: 1600, hauteur: 1600 }, minimum: 1000, forme: "portrait", fait: "Cadrage pour téléphone enregistré",
  },
  recit: {
    titre: "Photo du récit",
    role: "À côté du texte qui raconte la boutique, plus bas sur l'accueil.",
    conseil: "1 000 px au moins sur son plus grand côté.",
    genre: "photo", boite: { largeur: 2000, hauteur: 2000 }, minimum: 1000, fait: "Photo du récit enregistrée",
  },
  // Le backoffice seul la dépose (l'écran de la console n'a pas d'emplacement lookbook).
  lookbook: {
    titre: "Photo du lookbook",
    role: "La photo d'un look, avec des points sur les pièces portées.",
    conseil: "Une photo où les pièces se voient bien, 1 200 px au moins sur son plus grand côté.",
    genre: "photo", boite: { largeur: 2000, hauteur: 2000 }, minimum: 1200, fait: "Photo du lookbook enregistrée",
  },
  // Le backoffice seul la dépose (section « bannieres », migration 75).
  banniere: {
    titre: "Photo de la bannière",
    role: "Une bannière de la bande qui défile, sur toute la largeur de la page.",
    conseil: "Paysage, 2 400 px de large idéalement, 1 200 au moins ; le sujet au centre, le texte se pose en bas à gauche.",
    genre: "photo", boite: { largeur: 2400, hauteur: 2400 }, minimum: 1200, fait: "Photo de la bannière enregistrée",
  },
  // Le backoffice seul la dépose (un conseil, dans l'éditeur de la vitrine, migration …_conseils).
  conseil: {
    titre: "Image de couverture",
    role: "En tête du conseil, à ses proportions, et sur sa carte dans la liste des conseils.",
    conseil: "Paysage de préférence, 1 600 px de large idéalement, 1 000 au moins ; le sujet au centre (les cartes la recadrent).",
    genre: "photo", boite: { largeur: 2400, hauteur: 2400 }, minimum: 1000, fait: "Image de couverture enregistrée",
  },
  // Le backoffice seul le dépose (section « partenaires ») : la transparence est gardée (WebP).
  partenaire: {
    titre: "Logo du partenaire",
    role: "Dans la rangée des partenaires de l'accueil.",
    conseil: "PNG à fond transparent de préférence, 300 px de large au moins.",
    genre: "photo", boite: { largeur: 600, hauteur: 300 }, minimum: 120, fait: "Logo enregistré",
  },
};

/** Au-delà, une image envoyée sans être réduite (navigateur sans script) est refusée. */
export const COTE_MAX = 6000;

/** Ce qui ne va pas dans une image de ces dimensions, ou null. `source` :
 *  l'image choisie, avant que le navigateur la prépare (réduite, rognée,
 *  mise au carré) — seuls comptent alors sa finesse et son sens. */
export function defautImage(e: Emplacement, largeur: number, hauteur: number, source = false): string | null {
  const r = REGLES[e];
  const grand = Math.max(largeur, hauteur);
  const taille = `${largeur} × ${hauteur} px`;
  if (grand < r.minimum) return `Image trop petite (${taille}) : ${r.titre.toLowerCase()} demande ${r.minimum.toLocaleString("fr-FR")} px au moins sur son plus grand côté.`;
  if (r.forme === "portrait" && hauteur <= largeur) return `Le cadrage pour téléphone est en hauteur : cette image (${taille}) est plus large que haute.`;
  if (source) return null;
  if (grand > COTE_MAX) return `Image trop grande (${taille}) : ${COTE_MAX.toLocaleString("fr-FR")} px au plus.`;
  if (r.forme === "carre" && (largeur / hauteur < 0.8 || largeur / hauteur > 1.25)) return `L'icône d'onglet est carrée : cette image fait ${taille}.`;
  if (e === "logo" && (largeur / hauteur > 20 || largeur / hauteur < 0.2)) return `Ce logo est trop allongé (${taille}) : recadrez-le au plus près du dessin.`;
  return null;
}

/**
 * Comment montrer un logo qu'on vient de choisir : « masque » (peint d'une seule teinte, celle du texte) s'il est
 * noir, gris ou blanc d'un seul ton ; « image » (avec ses couleurs) dès qu'il a une couleur, ou plusieurs tons.
 * Vécu (alpha, console N099) : un rond vert avec un cadre, passé d'office en monochrome, devenait un rond noir.
 * `pixels` : ceux du canevas, quatre octets chacun (rouge, vert, bleu, opacité).
 */
export function modeDuLogo(pixels: ArrayLike<number>): "masque" | "image" {
  const tons = new Array<number>(256).fill(0);
  let vus = 0;
  let colores = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    // Les bords adoucis, à demi transparents, ne disent rien de sûr.
    if (pixels[i + 3] < 200) continue;
    const [r, v, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    vus += 1;
    if (Math.max(r, v, b) - Math.min(r, v, b) > 32) colores += 1;
    tons[Math.round(0.299 * r + 0.587 * v + 0.114 * b)] += 1;
  }
  if (!vus) return "masque";
  // Un pixel sur cent : une petite touche de couleur compte, une poussière de l'enregistrement, non.
  const seuil = vus / 100;
  if (colores > seuil) return "image";
  const bord = (sens: number[]) => { let n = 0; return sens.find((t) => (n += tons[t]) > seuil) ?? 0; };
  const croissant = tons.map((_, t) => t);
  return bord(croissant.toReversed()) - bord(croissant) > 64 ? "image" : "masque";
}

/** Une teinte d'un logo, et la part du dessin qu'elle couvre (de 0 à 1). */
export type TeinteLogo = { hex: string; part: number };

/** Les teintes d'un logo détouré, rangées par familles proches. Rien pour un logo plein (il porte son propre fond, il se
 *  voit partout) ni pour une image vide. `pixels` : ceux du canevas, quatre octets chacun. */
export function teintesDuLogo(pixels: ArrayLike<number>): TeinteLogo[] {
  const familles = new Map<string, number>();
  let vus = 0;
  let vides = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 40) vides += 1;
    if (pixels[i + 3] < 200) continue;
    vus += 1;
    const hex = versHex([pixels[i], pixels[i + 1], pixels[i + 2]].map((c) => Math.round(c / 17) * 17) as [number, number, number]);
    familles.set(hex, (familles.get(hex) ?? 0) + 1);
  }
  if (!vus || vides < (vus + vides) / 100) return [];
  return [...familles].map(([hex, n]) => ({ hex, part: n / vus }));
}

/** Le fond où la vitrine pose le logo, en haut des pages et dans le pied : la couleur de la page, sauf au gabarit
 *  technique, où ce sont deux aplats foncés (technique.css ; en sombre, apparence.css les assombrit encore). */
export function fondDuLogo(code: unknown, teintes: { fond: string; encre: string }): string {
  if (gabaritDe(code) !== "technique") return teintes.fond;
  return estFoncee(teintes.fond) ? melange("#000000", teintes.fond, 0.6) : teintes.encre;
}

/**
 * Un logo montré avec ses couleurs, que le fond de la vitrine avale : le dire, et dire quoi faire. Un tiers du dessin
 * suffit, c'est souvent le nom : un nom bleu nuit à côté d'un signe doré, sur un pied presque noir, il ne reste que le
 * signe. En dessous de 2 pour 1, on devine une forme, on ne lit plus.
 */
export function avisLogo(teintes: TeinteLogo[], fond: string): string | null {
  const perdu = teintes.reduce((n, t) => n + (contraste(t.hex, fond) < 2 ? t.part : 0), 0);
  if (perdu < 1 / 3) return null;
  const quoi = perdu > 0.9 ? "ce logo ne s'y voit presque pas" : "une partie de ce logo ne s'y voit presque pas";
  return estFoncee(fond)
    ? `Le haut et le bas de la vitrine sont foncés : ${quoi}. Choisissez « Monochrome », il sera clair, ou déposez un logo plus clair.`
    : `Le haut des pages est clair : ${quoi}. Choisissez « Monochrome », il sera foncé, ou déposez un logo plus foncé.`;
}

export type PhotoAccueil = { chemin: string | null; portrait: string | null; alt: string };

/** Ce que l'écran montre et tient à jour. */
export type ImagesMarque = {
  version: number;
  logo: { chemin: string; ratio: number; mode: "masque" | "image" } | null;
  monogramme: string | null;
  favicon: string | null;
  /** null : l'accueil n'a pas de section de ce type. */
  ouverture: PhotoAccueil | null;
  recit: PhotoAccueil | null;
};

type SectionBrute = { type?: string; image?: { chemin?: string; chemin_portrait?: string }; textes?: Record<string, string> };

/** L'accueil d'un thème qui n'a pas composé le sien (sections null) : celui
 *  de sa STRUCTURE, que la vitrine rend (lib/theme.ts, themeDeLaBoutique) —
 *  pas celui de son gabarit : un monoproduit n'a pas d'ouverture. */
export function sectionsParDefaut(code: unknown) {
  return definitionDe(structureDe(code)).sections;
}

/** Les images d'un thème tel que la base le rend (public.themes). */
export function imagesDuTheme(t: Record<string, unknown>): ImagesMarque {
  const sections = (Array.isArray(t.sections) ? t.sections : sectionsParDefaut(t.code)) as SectionBrute[];
  const photo = (type: string): PhotoAccueil | null => {
    const s = sections.find((x) => x?.type === type);
    if (!s) return null;
    return { chemin: s.image?.chemin ?? null, portrait: s.image?.chemin_portrait ?? null, alt: s.textes?.image_alt_fr ?? "" };
  };
  return {
    version: Number(t.version),
    logo: typeof t.logo_chemin === "string"
      ? { chemin: t.logo_chemin, ratio: Number(t.logo_ratio) || 5, mode: t.logo_mode === "image" ? "image" : "masque" }
      : null,
    monogramme: typeof t.monogramme_chemin === "string" ? t.monogramme_chemin : null,
    favicon: typeof t.favicon_chemin === "string" ? t.favicon_chemin : null,
    ouverture: photo("hero"),
    recit: photo("editorial"),
  };
}
