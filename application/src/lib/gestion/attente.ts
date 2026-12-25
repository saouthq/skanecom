/* ============================================================================
   DEPUIS QUAND IL ATTEND (…_depuis_quand_il_attend ; alpha, Mourad N101) —
   une cliente attendait le SAV depuis 21 jours, en huitième ligne
   d'Aujourd'hui, sans date. Chaque demande sans réponse dit son âge, et passé
   trois jours elle remonte en tête, la plus ancienne d'abord.
   ========================================================================== */

/** Au-delà, un client qui n'a rien reçu relance, ou va ailleurs. */
export const ATTEND_TROP_JOURS = 3;

const age = (iso: string, maintenant: Date) => maintenant.getTime() - Date.parse(iso);

/** « 35 min », « 7 h », « 21 jours » : depuis quand. */
export function depuis(iso: string, maintenant: Date): string {
  const minutes = Math.max(1, Math.round(age(iso, maintenant) / 60_000));
  if (minutes < 60) return `${minutes}\u00a0min`;
  const heures = Math.round(minutes / 60);
  return heures < 48 ? `${heures}\u00a0h` : `${Math.round(heures / 24)}\u00a0jours`;
}

export const attendTrop = (iso: string | null | undefined, maintenant: Date) => Boolean(iso) && age(iso!, maintenant) >= ATTEND_TROP_JOURS * 86_400_000;

/** « Attend une réponse depuis 21 jours. » ; à plusieurs, le plus ancien. `quoi` : ce qui est attendu. */
export const phraseAttente = (nombre: number, iso: string, quoi: string, maintenant: Date) =>
  `${nombre > 1 ? "Le plus ancien attend" : "Attend"} ${quoi} depuis ${depuis(iso, maintenant)}.`;

/** Les tâches du matin : les alertes de tête restent en tête, puis qui attend depuis trop longtemps (le plus ancien d'abord), puis le reste, dans son ordre. */
export function lesPlusVieuxDabord<T extends { alerte?: boolean; attend?: string | null }>(taches: T[], maintenant: Date): T[] {
  const tete = taches.findIndex((t) => !t.alerte);
  const alertes = tete === -1 ? taches : taches.slice(0, tete);
  const reste = tete === -1 ? [] : taches.slice(tete);
  const vieilles = reste.filter((t) => attendTrop(t.attend, maintenant)).sort((a, b) => Date.parse(a.attend!) - Date.parse(b.attend!));
  return [...alertes, ...vieilles, ...reste.filter((t) => !vieilles.includes(t))];
}
