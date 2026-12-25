/* ============================================================================
   ANNULER UNE COMMANDE DÉJÀ PARTIE (public.gestion_annuler_partie ; alpha,
   Nadia N108) — pourquoi, et où est le colis. Le motif se lit chez le client :
   les mots de la base (…_annuler_apres_le_depart) sont redits ici avant le
   geste. Ce n'est pas un refus : ni les chiffres, ni la fiche du client.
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

/** Ce que le client lira sur sa commande et dans son e-mail, avant d'appuyer. */
export function ceQuIlLira(cause: Cause | "", motif: string, { payee, regle }: { payee: boolean; regle: string | null }): string | null {
  if (!cause || (cause === "autre" && !motif.trim())) return null;
  const argent = payee ? "Vous l'aviez payée en ligne : la boutique vous rembourse." : regle ? `Vous aviez déjà réglé ${regle} : la boutique vous rend cet argent.` : null;
  if (cause === "client") return `Annulée à votre demande : ${argent ? "elle ne vous sera pas livrée." : "rien ne vous sera livré ni demandé."}${argent ? ` ${argent}` : ""}`;
  const pourquoi = cause === "autre" ? motif.trim().replace(/[.\s]+$/, "") : CAUSES.find((c) => c.cle === cause)!.lu;
  return `Annulée par la boutique : elle ne vous sera pas livrée${argent ? `. ${argent}` : ", et vous n'avez rien à payer."} Motif : ${pourquoi}.`;
}

/** Le message après le geste (?fait=…), selon ce que devient le colis. */
export const annuleeFaite = (colis: string | null): string => (colis === "revient" ? "annuler-revient" : colis === "perdu" ? "annuler-perdu" : "annuler");

/** « 1 colis annulé en route, perdu » : à côté des refus, sans s'y mêler. */
export function colisAnnules(n: number, perdus = 0): string {
  const s = n > 1 ? "s" : "";
  return `${n} colis annulé${s} en route${perdus ? (perdus >= n ? `, perdu${s}` : `, dont ${perdus} perdu${perdus > 1 ? "s" : ""}`) : ""}`;
}
