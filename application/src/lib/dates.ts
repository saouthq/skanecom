/* ============================================================================
   LES DATES EN FRANÇAIS — « 1er janvier », pas « 1 janvier » : le navigateur
   et le serveur écrivent le premier du mois comme les autres jours (bêta,
   Slim S009 : « Vendredi 1 janvier » en tête de « Aujourd'hui »).
   Toute date écrite avec son jour en chiffre passe par ici
   (tests/unitaires/dates.test.ts le vérifie).
   ========================================================================== */

export type DateFr = { format(date?: Date | number): string };

/** Comme `new Intl.DateTimeFormat("fr-FR", options)`, avec « 1er ». */
export function dateFr(options: Intl.DateTimeFormatOptions): DateFr {
  const f = new Intl.DateTimeFormat("fr-FR", options);
  return {
    format: (date) => f.formatToParts(date).map((p) => (p.type === "day" && p.value === "1" ? "1er" : p.value)).join(""),
  };
}
