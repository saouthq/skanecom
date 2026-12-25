/* ============================================================================
   LA TVA — les prix de vente de la plateforme sont TTC ; le taux d'un article
   (produits.tva, à défaut celui de la boutique, réglage catalogue.tva_defaut)
   en donne le hors taxe. Montants en millimes, taux en % entiers.

   Un taux inconnu ne se devine jamais : les fonctions rendent null, et l'écran
   le dit (« indiquez votre TVA »).
   ========================================================================== */

/** Les taux tunisiens qu'un article peut porter. */
export const TAUX_TVA = [19, 13, 7, 0] as const;
export type TauxTva = (typeof TAUX_TVA)[number];

/** Un taux reçu de la base ou d'un formulaire → le taux, ou null s'il n'en est pas un. */
export function tauxTva(v: unknown): TauxTva | null {
  if (v === null || v === undefined || v === "") return null;
  return TAUX_TVA.find((t) => t === Number(v)) ?? null;
}

/** « 19 % », et « 0 % (exonéré) ». */
export const libelleTva = (t: number) => (t === 0 ? "0 % (exonéré)" : `${t} %`);

/** La question « Facturez-vous la TVA ? » attend encore : le choix montré, et refusé, tant que rien n'est choisi. */
export const TVA_A_DIRE = "?";

/** Où en est la question : « TVA à 19 % », « Sans TVA » (un « non » enregistré : ""), « TVA au taux posé
 *  sur vos articles » quand elle n'a pas de taux à elle mais que ses articles portent le leur, sinon « TVA à dire ».
 *  `articles` : tous, pour dire « TVA sur 1 article sur 4 » : les autres partent sans TVA sur une facture. */
export function etatTva(reponse: string | null, articlesAvecTaux: number, articles = articlesAvecTaux): string {
  if (reponse) return `TVA à ${libelleTva(Number(reponse))}`;
  if (articlesAvecTaux > 0) return articlesAvecTaux < articles ? `TVA sur ${articlesAvecTaux.toLocaleString("fr-FR")} article${articlesAvecTaux > 1 ? "s" : ""} sur ${articles.toLocaleString("fr-FR")}` : "TVA au taux posé sur vos articles";
  return reponse === null ? "TVA à dire" : "Sans TVA";
}

/** 412 750 TTC à 7 % → 385 748 HT, au millime (null : taux inconnu). */
export function htDe(ttc: number, tva: number | null | undefined): number | null {
  return tva === null || tva === undefined ? null : Math.round((ttc * 100) / (100 + tva));
}

/** L'inverse : un prix HT lu dans un fichier → le TTC que la boutique affiche. */
export function ttcDe(ht: number, tva: number): number {
  return Math.round((ht * (100 + tva)) / 100);
}

export type Ventilation = { ht: number; ttc: number; tva: { taux: number; base: number; montant: number }[] };

/**
 * Un total TTC en HT et TVA, taux par taux (le plus fort d'abord). La TVA de
 * chaque taux est ce qui reste du TTC une fois le HT arrondi : HT + TVA font
 * toujours exactement le TTC. null dès qu'une ligne n'a pas de taux : un HT à
 * moitié su serait faux.
 */
export function ventilation(lignes: { ttc: number; tva: number | null | undefined }[]): Ventilation | null {
  const parTaux = new Map<number, number>();
  for (const l of lignes) {
    if (l.tva === null || l.tva === undefined) return null;
    parTaux.set(l.tva, (parTaux.get(l.tva) ?? 0) + l.ttc);
  }
  if (parTaux.size === 0) return null;
  const tva = [...parTaux].sort((a, b) => b[0] - a[0]).map(([taux, ttc]) => {
    const base = Math.round((ttc * 100) / (100 + taux));
    return { taux, base, montant: ttc - base };
  });
  return {
    ht: tva.reduce((s, t) => s + t.base, 0),
    ttc: [...parTaux.values()].reduce((s, n) => s + n, 0),
    tva: tva.filter((t) => t.taux > 0),
  };
}
