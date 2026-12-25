/* ============================================================================
   ANNULER UNE COMMANDE DÉJÀ PARTIE (public.gestion_annuler_partie ; alpha,
   Nadia N108) — pourquoi, et où est le colis. Le motif se lit chez le client :
   les mots de la base (…_annuler_apres_le_depart), montrés avant le geste. Ce n'est pas un refus : ni les chiffres, ni la fiche du client.
   ========================================================================== */

export type Cause = "jamais_arrivee" | "perdue" | "client" | "autre";
export type Colis = "revenu" | "revient" | "perdu";

/** Ce que l'équipe coche, et ce que le client lira. */
export const CAUSES: { cle: Cause; titre: string; lu: string }[] = [
  { cle: "jamais_arrivee", titre: "Le colis n'est jamais arrivé", lu: "Le colis n'est jamais arrivé" },
  { cle: "perdue", titre: "Il s'est perdu ou abîmé en route", lu: "Le colis s'est perdu ou abîmé en route" },
  { cle: "client", titre: "Le client n'en veut plus", lu: "" },
  { cle: "autre", titre: "Autre raison", lu: "" },
];

/** Prête au magasin : rien ne s'est perdu en route. */
export const causesPour = (retrait: boolean) => (retrait ? CAUSES.filter((c) => c.cle === "client" || c.cle === "autre") : CAUSES);

export const DEVENIRS: { cle: Colis; titre: string; detail: string }[] = [
  { cle: "revenu", titre: "Il est revenu chez vous", detail: "Ses pièces sont remises en vente." },
  { cle: "revient", titre: "Il est en chemin vers vous", detail: "Ses pièces attendent : vous noterez « Colis revenu » à son arrivée." },
  { cle: "perdu", titre: "Il ne reviendra pas", detail: "Perdu ou abîmé : ses pièces ne sont pas remises en vente." },
];

/** À la place du motif écrit à la main, dans les phrases préparées. */
export const MOTIF = "{motif}";
/** `raison/colis` → ce que le client lira sur sa commande (annuler-partie-lu.ts). */
export type Lectures = Record<string, string>;
/** La phrase, avant d'appuyer ; null tant que la raison n'est pas dite. */
export function ceQuIlLira(lues: Lectures, cause: Cause | "", colis: Colis | "", motif: string): string | null {
  const dit = motif.trim().replace(/[.\s]+$/, "");
  if (!cause || (cause === "autre" && !dit)) return null;
  return lues[`${cause}/${colis}`]?.replace(MOTIF, () => dit) ?? null;
}

/** Le message après le geste (?fait=…), selon ce que devient le colis. */
export const annuleeFaite = (colis: string | null): string => (colis === "revient" ? "annuler-revient" : colis === "perdu" ? "annuler-perdu" : "annuler");

/** « 1 colis annulé en route, perdu » : à côté des refus, sans s'y mêler. */
export function colisAnnules(n: number, perdus = 0): string {
  const s = n > 1 ? "s" : "";
  return `${n} colis annulé${s} en route${perdus ? (perdus >= n ? `, perdu${s}` : `, dont ${perdus} perdu${perdus > 1 ? "s" : ""}`) : ""}`;
}
