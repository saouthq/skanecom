import { getRequestExecutionContext } from "vinext/shims/request-context";

/** Un travail qui continue après la réponse (le Worker l'attend ; en local, Node le laisse finir) : son échec ne la gêne pas. */
export function enFond(travail: Promise<unknown>): void {
  const garde = travail.catch(() => undefined);
  try {
    getRequestExecutionContext()?.waitUntil(garde);
  } catch {
    // hors d'une requête : la promesse suit son cours
  }
}
