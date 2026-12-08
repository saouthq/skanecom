/* ============================================================================
   GOOGLE SEARCH CONSOLE — relever, chaque jour, ce que Google voit de chaque
   boutique (apparitions, clics, position, recherches, pages indexées), pour
   le prouver au commerçant. Une tâche de fond (lib/console/taches.ts,
   « search_console »).

   Ossature posée le 08/12 ; le lot « La preuve » l'écrit.
   ========================================================================== */

export type TourSearchConsole = { faits: number; echecs: number; raison: string | null };

/** Un tour : les boutiques dont le relevé est dû, relevées dans le temps donné. */
export async function tourSearchConsole(_fin: number): Promise<TourSearchConsole> {
  return { faits: 0, echecs: 0, raison: null };
}
