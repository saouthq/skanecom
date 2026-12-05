"use client";

import { useSyncExternalStore } from "react";

/* ============================================================================
   LES FAVORIS — les pièces marquées d'un cœur (réglage catalogue.favoris) :
   une liste de slugs, la plus récente d'abord, 100 au plus, propre à chaque
   boutique. Elle vit dans ce navigateur ; pour un client connecté, le
   compte la garde aussi (public.garder_favoris, par /favoris/garder), si
   bien qu'elle le suit d'un appareil à l'autre. Ce que la page « Mes
   favoris » montre est relu en base (prix, stock, photo), jamais une copie
   qui aurait vieilli. Un stockage refusé (navigation privée) : le cœur
   marche le temps de la page, rien ne casse.
   ========================================================================== */

const MAX = 100;
const EVENEMENT = "skanecom:favoris";
const VIDE: string[] = [];
const SLUG = /^[a-z0-9-]{1,120}$/;

const cle = () => `skanecom.favoris.${document.documentElement.dataset.boutique ?? "boutique"}.v1`;

/** Ce que le navigateur garde sous cette clé ; `undefined` : lecture refusée. */
function brutDe(c: string): string | null | undefined {
  try {
    return window.localStorage.getItem(c);
  } catch {
    return undefined;
  }
}

function lit(brut: string | null | undefined): string[] {
  if (brut == null) return VIDE;
  try {
    const v = JSON.parse(brut);
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && SLUG.test(s)).slice(0, MAX) : VIDE;
  } catch {
    return VIDE;
  }
}

/* La liste que la page garde quand le stockage a refusé de l'écrire, avec ce
   que le stockage tenait alors : elle vaut tant qu'il n'a pas bougé (un
   autre onglet qui écrit reprend la main). */
let memoire: { cle: string; brut: string | null | undefined; liste: string[] } | null = null;

function ecrit(liste: string[]): void {
  const c = cle();
  const gardee = liste.slice(0, MAX);
  try {
    window.localStorage.setItem(c, JSON.stringify(gardee));
    memoire = null;
  } catch {
    /* stockage refusé : la page garde la liste */
    memoire = { cle: c, brut: brutDe(c), liste: gardee };
  }
  window.dispatchEvent(new CustomEvent(EVENEMENT));
}

/** Le compte, si la cliente est connectée : la base garde le geste. Sans
 *  session, la route ne fait rien (204). Un échec ne défait pas le cœur. */
function garde(ajouts: string[], retraits: string[]): Promise<string[] | null> {
  return fetch("/favoris/garder", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ajouts, retraits }),
  })
    .then((r) => (r.status === 200 ? (r.json() as Promise<{ favoris: string[] }>) : null))
    .then((rep) => rep?.favoris ?? null)
    .catch(() => null);
}

export function estFavori(liste: string[], slug: string): boolean {
  return liste.includes(slug);
}

/** Le cœur touché : ajoute en tête, ou retire. */
export function basculeFavori(slug: string): boolean {
  const liste = instantane();
  const aime = !liste.includes(slug);
  ecrit(aime ? [slug, ...liste.filter((s) => s !== slug)] : liste.filter((s) => s !== slug));
  void garde(aime ? [slug] : [], aime ? [] : [slug]);
  return aime;
}

/** À la connexion (ou au premier passage connecté) : la liste du navigateur
 *  rejoint celle du compte, et le navigateur reprend la liste fusionnée. */
export async function fusionneFavoris(): Promise<void> {
  const fusion = await garde(instantane(), []);
  if (fusion) ecrit(fusion);
}

let dernierBrut: string | null | undefined;
let dernier: string[] = VIDE;

/** La liste en cours : celle du navigateur, ou celle que la page garde. */
function instantane(): string[] {
  const c = cle();
  const brut = brutDe(c);
  if (memoire && memoire.cle === c && memoire.brut === brut) return memoire.liste;
  memoire = null;
  if (brut !== dernierBrut) {
    dernierBrut = brut;
    dernier = lit(brut);
  }
  return dernier;
}

function abonne(rappel: () => void): () => void {
  window.addEventListener("storage", rappel);
  window.addEventListener(EVENEMENT, rappel);
  return () => {
    window.removeEventListener("storage", rappel);
    window.removeEventListener(EVENEMENT, rappel);
  };
}

/** La liste, réactive ; vide tant que la page n'est pas hydratée. */
export function useFavoris(): string[] {
  return useSyncExternalStore(abonne, instantane, () => VIDE);
}
