/* ============================================================================
   INDEXNOW — prévenir Bing (et par lui ChatGPT, Copilot, DuckDuckGo) des
   pages des boutiques qui ont changé, au lieu d'attendre qu'il relise le plan
   du site. Une tâche de fond (lib/console/taches.ts, « indexnow »).

   Ossature posée le 08/12 ; le lot « Bing et Google Shopping » l'écrit.
   ========================================================================== */

export type TourIndexNow = { faits: number; echecs: number; raison: string | null };

/** Un tour : ce qui a changé dans les boutiques référencées, annoncé à IndexNow, dans le temps donné. */
export async function tourIndexNow(_fin: number): Promise<TourIndexNow> {
  return { faits: 0, echecs: 0, raison: null };
}
