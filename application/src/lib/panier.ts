"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  clePanier,
  PANIER_AJOUT,
  PANIER_EVENEMENT,
  PANIER_LIGNE,
  PANIER_OUVRIR,
  PANIER_VIDE,
  ajouteLigne,
  changeQuantite,
  litPanier,
  metAuJour,
  nombreArticles,
  notePrixPro,
  oubliePrixPro,
  retireLigne,
  serialisePanier,
  type AjoutAnnonce,
  type LigneAjoutee,
  type LigneDuJour,
  type LignePanier,
  type Panier,
} from "./panier-contrat";
import { totalAvecPaliers } from "./paliers";

/* ============================================================================
   PANIER LOCAL — l'implémentation navigateur du contrat.
   La FORME vit dans `panier-contrat.ts` (validé par Luna, à confirmer par Max) ;
   ici il n'y a que le stockage et la propagation. Le tunnel de Max remplacera
   ce fichier sans toucher au contrat.
   ========================================================================== */

/** La boutique de la page, posée par le layout sur <html data-boutique>. */
function cle(): string {
  return clePanier(document.documentElement.dataset.boutique ?? "boutique");
}

function lit(): Panier {
  if (typeof window === "undefined") return PANIER_VIDE;
  try {
    return litPanier(window.localStorage.getItem(cle()));
  } catch {
    return PANIER_VIDE; // navigation privée : le stockage peut lever
  }
}

function ecrit(panier: Panier): void {
  try {
    window.localStorage.setItem(cle(), serialisePanier(panier));
  } catch {
    /* stockage refusé : le panier ne survivra pas au rechargement, la page
       continue de fonctionner. Mieux qu'une boutique qui plante. */
  }
  window.dispatchEvent(new CustomEvent(PANIER_EVENEMENT));
}

export function ajouteAuPanier(ligne: Omit<LignePanier, "ajouteLe">, stockMax: number): void {
  ecrit(ajouteLigne(lit(), ligne, stockMax));
  // Le prix à l'unité réellement appliqué : une offre « 3 pour 147 » vaut 147, pas 3 × 59, pour les pixels aussi.
  const { total } = totalAvecPaliers(ligne.prixPro ?? ligne.prixMillimesAjout, ligne.quantite, ligne.paliers);
  window.dispatchEvent(new CustomEvent<LigneAjoutee>(PANIER_LIGNE, {
    detail: { sku: ligne.sku, libelle: ligne.libelle, quantite: ligne.quantite, prixMillimes: Math.round(total / Math.max(1, ligne.quantite)) },
  }));
}

/** Ouvre le tiroir du panier (posé dans l'en-tête). */
export function ouvrePanier(): void {
  window.dispatchEvent(new CustomEvent(PANIER_OUVRIR));
}

/** Après un ajout : l'en-tête fait voler la photo jusqu'au panier et montre
 *  la confirmation (components/ConfirmationAjout.tsx). */
export function annonceAjout(ajout: AjoutAnnonce): void {
  window.dispatchEvent(new CustomEvent<AjoutAnnonce>(PANIER_AJOUT, { detail: ajout }));
}

export function retireDuPanier(varianteId: string): void {
  ecrit(retireLigne(lit(), varianteId));
}

/** « Annuler » après un retrait (le tiroir du panier) : la ligne revient telle
 *  qu'elle était, à sa place. Revenue entre-temps par un autre chemin, elle
 *  n'est pas doublée. */
export function remetDansPanier(ligne: LignePanier, position: number): void {
  const panier = lit();
  if (panier.lignes.some((l) => l.varianteId === ligne.varianteId)) return;
  const lignes = [...panier.lignes];
  lignes.splice(Math.max(0, Math.min(position, lignes.length)), 0, ligne);
  ecrit({ ...panier, lignes, majLe: new Date().toISOString() });
}

/** Le lien d'une relance (/panier/<id>) : les pièces gardées par la boutique
 *  reviennent dans ce navigateur. Une pièce déjà au panier garde la plus
 *  grande des deux quantités : rien n'est doublé. */
export function reprendsPanier(lignes: { ligne: Omit<LignePanier, "ajouteLe">; stock: number }[]): void {
  let panier = lit();
  for (const { ligne, stock } of lignes) {
    const deja = panier.lignes.find((l) => l.varianteId === ligne.varianteId);
    panier = deja
      ? changeQuantite(panier, ligne.varianteId, Math.max(deja.quantite, ligne.quantite), stock)
      : ajouteLigne(panier, ligne, stock);
  }
  ecrit(panier);
}

/** Après une commande passée : le panier est devenu une commande. */
export function videPanier(): void {
  ecrit(PANIER_VIDE);
}

/** Ajuste une ligne au stock réel (le tunnel le propose quand il en reste
 *  moins que demandé). */
export function ramenePanier(varianteId: string, quantite: number): void {
  ecrit(changeQuantite(lit(), varianteId, quantite, quantite));
}

/** Écrit le panier s'il a changé : une ligne qui n'a pas bougé ne réveille personne. */
function ecritSiChange(suivant: (p: Panier) => Panier): void {
  const avant = lit();
  const apres = suivant(avant);
  if (apres !== avant) ecrit(apres);
}

/** Le panier au prix du jour (POST /stock le donne quand on le regarde). */
export const metPanierAuJour = (duJour: LigneDuJour[]): void => ecritSiChange((p) => metAuJour(p, duJour));
/** Ce que ce pro voit en ce moment ; et, déconnecté, plus rien (lib/prix-pro.ts). */
export const notePrixProAuPanier = (pros: Readonly<Record<string, number>>): void => ecritSiChange((p) => notePrixPro(p, pros));
export const oubliePrixProDuPanier = (): void => ecritSiChange(oubliePrixPro);

export function changeQuantitePanier(varianteId: string, quantite: number): void {
  // Le plafond de stock est reposé à l'ajout ; ici on borne à ce qui est déjà
  // dans la ligne, la vérification réelle appartient au tunnel (contrat).
  // 999 : le plafond d'une ligne en base (au-delà, le tunnel refusait tout le panier).
  ecrit(changeQuantite(lit(), varianteId, quantite, 999));
}

/** Le panier complet, réactif. Même mécanique que le compteur : lu au montage
 *  seulement — le serveur ne peut pas connaître le stockage du navigateur. */
export function usePanier(): Panier {
  const [panier, setPanier] = useState<Panier>(PANIER_VIDE);

  useEffect(() => {
    const relit = () => setPanier(lit());
    relit();
    window.addEventListener("storage", relit);
    window.addEventListener(PANIER_EVENEMENT, relit);
    return () => {
      window.removeEventListener("storage", relit);
      window.removeEventListener(PANIER_EVENEMENT, relit);
    };
  }, []);

  return panier;
}

/* Le panier comme source externe (useSyncExternalStore) : lu pendant le
   rendu, sans effet, et `null` tant que la page n'est pas hydratée — le
   tunnel distingue ainsi « pas encore lu » de « vide ». L'instantané est
   gardé tant que le texte stocké ne change pas : même objet, pas de rendu. */
let dernierBrut: string | null | undefined;
let dernierPanier: Panier = PANIER_VIDE;

function instantane(): Panier {
  let brut: string | null = null;
  try {
    brut = window.localStorage.getItem(cle());
  } catch {}
  if (brut !== dernierBrut) {
    dernierBrut = brut;
    dernierPanier = litPanier(brut);
  }
  return dernierPanier;
}

function abonne(rappel: () => void): () => void {
  window.addEventListener("storage", rappel);
  window.addEventListener(PANIER_EVENEMENT, rappel);
  return () => {
    window.removeEventListener("storage", rappel);
    window.removeEventListener(PANIER_EVENEMENT, rappel);
  };
}

export function usePanierLu(): Panier | null {
  return useSyncExternalStore(abonne, instantane, () => null);
}

/**
 * Le compteur d'en-tête. Rendu à 0 côté serveur puis corrigé au montage :
 * le panier vit dans le navigateur, l'HTML servi ne peut pas le connaître, et
 * un rendu serveur qui devinerait produirait une erreur d'hydratation.
 */
export function useNombreArticles(): number {
  const [n, setN] = useState(0);

  useEffect(() => {
    const relit = () => setN(nombreArticles(lit()));
    relit();
    // `storage` : les autres onglets. L'événement maison : l'onglet courant.
    window.addEventListener("storage", relit);
    window.addEventListener(PANIER_EVENEMENT, relit);
    return () => {
      window.removeEventListener("storage", relit);
      window.removeEventListener(PANIER_EVENEMENT, relit);
    };
  }, []);

  return n;
}
