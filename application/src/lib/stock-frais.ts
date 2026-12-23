"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { StockFrais } from "./catalogue";

/* ============================================================================
   LE STOCK DE MAINTENANT — la page servie est la même pour tous et se garde
   cinq minutes : après une vente, « Plus que 2 » y restait quand il n'en
   restait qu'une (testeurs du 23/12). Une fois affichée, la page demande le
   stock des seules pièces qu'elle montre (GET /stock, public.stock_vitrine),
   et le corrige : une vente, une annulation, un arrivage se voient à la
   visite suivante, sans vider le cache de la boutique.

   Un seul magasin pour la page, comme les prix pro (lib/prix-pro.ts) : la
   fiche et chaque carte s'y inscrivent, un seul appel part pour toutes
   (soixante pièces au plus). Relu quand on revient sur l'onglet, ou sur la
   page par « Retour » ; jamais deux fois la même pièce en dix secondes.
   Une lecture qui échoue ne change rien : la page garde ce qu'elle disait.
   ========================================================================== */

/** { produit : { déclinaison : { stock, faible } } } — un produit absent n'a pas été relu. */
export type StocksFrais = Record<string, StockFrais>;

const VIDE: StocksFrais = {};
export const FRAIS_MS = 10_000;
const PAR_APPEL = 60;

let stocks: StocksFrais = VIDE;
const abonnes = new Set<() => void>();
/** Les pièces à l'écran, et combien de composants les montrent. */
const montrees = new Map<string, number>();
const lues = new Map<string, number>();
let minuterie: ReturnType<typeof setTimeout> | undefined;
let ecoute = false;

async function lit() {
  minuterie = undefined;
  const maintenant = Date.now();
  const produits = [...montrees.keys()].filter((p) => maintenant - (lues.get(p) ?? 0) >= FRAIS_MS);
  for (const p of produits) lues.set(p, maintenant);
  for (let i = 0; i < produits.length; i += PAR_APPEL) {
    const page = produits.slice(i, i + PAR_APPEL);
    try {
      const r = await fetch(`/stock?p=${page.join(",")}`, { cache: "no-store" });
      const rep = r.ok ? ((await r.json()) as { produits?: StocksFrais }) : null;
      if (!rep?.produits) throw new Error("illisible");
      stocks = { ...stocks, ...rep.produits };
      for (const f of abonnes) f();
    } catch {
      // Hors ligne, serveur muet : la prochaine occasion relira.
      for (const p of page) lues.delete(p);
    }
  }
}

function planifie() {
  minuterie ??= setTimeout(() => void lit(), 30);
}

function ecouteRetours() {
  if (ecoute) return;
  ecoute = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") planifie();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) planifie();
  });
}

function montre(produits: string[]): () => void {
  for (const p of produits) montrees.set(p, (montrees.get(p) ?? 0) + 1);
  if (produits.length) {
    ecouteRetours();
    planifie();
  }
  return () => {
    for (const p of produits) {
      const n = (montrees.get(p) ?? 1) - 1;
      if (n > 0) montrees.set(p, n);
      else montrees.delete(p);
    }
  };
}

function abonne(rappel: () => void) {
  abonnes.add(rappel);
  return () => {
    abonnes.delete(rappel);
  };
}

/** Le stock frais des pièces de la page (celles de ce composant comprises, dès qu'il arrive). */
export function useStockFrais(produits: string[]): StocksFrais {
  const cle = produits.join(",");
  useEffect(() => montre(cle ? cle.split(",") : []), [cle]);
  return useSyncExternalStore(abonne, () => stocks, () => VIDE);
}
