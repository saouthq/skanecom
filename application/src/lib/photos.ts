import { champ } from "./i18n";
import type { Image, Produit, Variante } from "./catalogue";
import { AXES_SANS_ALLURE } from "@/lib/axes";

/* ============================================================================
   FICHIERS — photos, logos, monogrammes : sur R2, sous le dossier de chaque
   boutique (`<slug>/…`), servis par Cloudflare. Ils restent affichés même si
   la base tombe.

   NEXT_PUBLIC_FICHIERS_URL donne la base publique : le domaine du bucket R2
   en production, le relais local en développement (outils/api-locale.sh).
   La base vérifie déjà que chaque chemin est dans le dossier de sa boutique.
   ========================================================================== */

const BASE = (process.env.NEXT_PUBLIC_FICHIERS_URL ?? "").replace(/\/+$/, "");

export function urlFichier(chemin: string): string {
  if (/^https?:\/\//.test(chemin)) return chemin;
  return `${BASE}/${chemin.replace(/^\/+/, "")}`;
}

/** La largeur du logo pour une hauteur de 1 ; illisible ou absurde : 5, celle d'un nom écrit. */
export const ratioLogo = (ratio: unknown): number => { const r = Number(ratio); return Number.isFinite(r) && r >= 0.2 && r <= 20 ? r : 5; };

/* Une photo dont le nom porte sa largeur (`kilim-1200.webp`) a une sœur à la
   moitié de cette largeur, à côté (`kilim-600.webp`) : c'est la règle du
   dépôt. Le navigateur choisit alors celle de l'écran — un téléphone ne
   charge plus une photo de 1 200 px pour une vignette de 180. Les noms tirés
   au hasard (12 caractères hexadécimaux, sans tiret) n'y ressemblent jamais. */
const LARGEUR_AU_NOM = /-(\d{3,4})\.(webp|jpe?g|png|avif)$/i;

/** La plus petite largeur qu'on double d'une sœur : en dessous, inutile. */
export const LARGEUR_MIN_DOUBLEE = 480;

/** Le nom à donner à une photo de `largeur` px, et celui de sa sœur à mi-largeur. */
export function nomsDePhoto(base: string, largeur: number, extension: string): { photo: string; demi: string } {
  return { photo: `${base}-${largeur}.${extension}`, demi: `${base}-${Math.floor(largeur / 2)}.${extension}` };
}

/** La sœur à mi-largeur d'un chemin (ou d'une adresse) qui dit sa largeur, avec les deux largeurs. */
function soeur(chemin: string): { demi: string; largeur: number; moitie: number } | null {
  const m = LARGEUR_AU_NOM.exec(chemin);
  if (!m) return null;
  const largeur = Number(m[1]);
  if (largeur < LARGEUR_MIN_DOUBLEE) return null;
  const moitie = Math.floor(largeur / 2);
  return { demi: `${chemin.slice(0, m.index)}-${moitie}.${m[2]}`, largeur, moitie };
}

/** Le chemin de la sœur à mi-largeur (à retirer avec la photo), ou rien. */
export function cheminDemi(chemin: string): string | null {
  return soeur(chemin)?.demi ?? null;
}

/** Le `srcset` d'une photo de nos fichiers, ou rien si son nom ne dit pas sa largeur. */
export function jeuDePhoto(src: string): string | undefined {
  if (!BASE || !src.startsWith(`${BASE}/`)) return undefined;
  const s = soeur(src);
  return s ? `${s.demi} ${s.moitie}w, ${src} ${s.largeur}w` : undefined;
}

type PhotoAffichable = { src: string; alt: string; detoure?: boolean } | null;

export { AXES_SANS_ALLURE };

/** La photo attitrée d'une déclinaison : la sienne (au backoffice), sinon
 *  celle d'une sœur de même allure — même couleur, autre taille (la gérante
 *  attitre sa photo à « Bleu marine · S », la cliente choisit M). Rien
 *  sinon : la photo commune prend le relais chez l'appelant. */
export function imageDeDeclinaison(produit: Produit, variante: Variante): Image | undefined {
  const images = produit.images ?? [];
  const exacte = images.find((i) => i.variante_id === variante.id);
  if (exacte) return exacte;
  const traits = Object.keys(variante.options ?? {}).filter((k) => !AXES_SANS_ALLURE.test(k));
  if (traits.length === 0) return undefined;
  const parId = new Map((produit.variantes ?? []).map((v) => [v.id, v]));
  return images.find((i) => {
    const soeur = i.variante_id ? parId.get(i.variante_id) : undefined;
    return soeur !== undefined && traits.every((k) => soeur.options?.[k] === variante.options[k]);
  });
}

/** Plusieurs couleurs, et la choisie sans photo à elle : la photo montrée est peut-être celle d'une autre
 *  (« Rouge ou Bleu, la même photo, ni l'un ni l'autre », alpha, clients N056). La fiche le dit. */
export function couleurSansPhoto(produit: Produit, variante: Variante): boolean {
  if (!(produit.images ?? []).length || cheminDeDeclinaison(produit, variante)) return false;
  const cle = Object.keys(variante.options ?? {}).find((k) => /^(couleur|coloris|teinte)$/i.test(k));
  if (cle === undefined || new Set(produit.variantes.map((v) => v.options?.[cle])).size < 2) return false;
  // La description de la photo nomme la couleur (« Pull bleu marine, porté ») : c'est bien elle qu'on voit.
  const nu = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return !(produit.images ?? []).some((i) => !i.variante_id && nu(i.alt_fr ?? "").includes(nu(String(variante.options[cle]))));
}

/** L'événement que le bloc d'achat envoie quand la déclinaison choisie a sa photo (`detail.src`) :
 *  la galerie de la fiche la met en tête (components/Galerie.tsx). */
export const PHOTO_DE_DECLINAISON = "skanecom:photo-declinaison";

/** Le chemin de la photo d'une déclinaison (la photo portée par la
 *  déclinaison elle-même d'abord), ou rien. */
export function cheminDeDeclinaison(produit: Produit, variante: Variante): string | undefined {
  return variante.image_chemin ?? imageDeDeclinaison(produit, variante)?.chemin;
}

/** Photo de tête d'un produit : celle de la variante si elle en a une, sinon
 *  la première du produit, sinon rien (la niche dit « photo à venir »). On ne
 *  substitue JAMAIS l'image d'un autre produit. */
export function urlPhoto(produit: Produit, variante?: Variante | null): PhotoAffichable {
  const images = produit.images ?? [];
  if (variante?.image_chemin) {
    return { src: urlFichier(variante.image_chemin), alt: champ(produit, "nom") };
  }
  if (images.length === 0) return null;

  const propre = variante ? imageDeDeclinaison(produit, variante) : undefined;
  const image = propre ?? images.find((i) => i.variante_id === null) ?? images[0];

  return {
    src: urlFichier(image.chemin),
    alt: champ(image, "alt") || champ(produit, "nom"),
  };
}

/** La galerie de la fiche telle qu'elle s'ouvre : la photo de la déclinaison
 *  présélectionnée (varianteParDefaut, celle que le bloc d'achat choisit
 *  d'office) en tête, dès la page servie. Sinon le navigateur l'y remontait
 *  après coup (components/Galerie.tsx) : au téléphone, deux grandes photos
 *  chargées au lieu d'une, et la plus grande image affichée après le reste
 *  (mesure Lighthouse du 07/12 : 5,6 s sur une valise à quatre coloris). */
export function photosDeLaFiche(produit: Produit, preselection: Variante | null): { src: string; alt: string }[] {
  const toutes = photosProduit(produit);
  const chemin = preselection ? cheminDeDeclinaison(produit, preselection) : undefined;
  const rang = chemin ? toutes.findIndex((p) => p.src === urlFichier(chemin)) : -1;
  return rang > 0 ? [toutes[rang], ...toutes.filter((_, i) => i !== rang)] : toutes;
}

/** Toutes les photos d'un produit, pour la galerie de la fiche. */
export function photosProduit(produit: Produit): { src: string; alt: string }[] {
  return (produit.images ?? []).map((image) => ({
    src: urlFichier(image.chemin),
    alt: champ(image, "alt") || champ(produit, "nom"),
  }));
}

/** La deuxième photo du produit (sans variante attitrée), révélée au survol
 *  d'une carte. `null` si le produit n'en a qu'une. */
export function photoSurvol(produit: Produit): { src: string; alt: string } | null {
  const communes = (produit.images ?? []).filter((i) => i.variante_id === null);
  const seconde = communes[1];
  return seconde ? { src: urlFichier(seconde.chemin), alt: "" } : null;
}
