import { estUnJour, jourHegire, jourLisible, jourTunis, type Fermeture } from "./jours";

/* ============================================================================
   LES HORAIRES D'UNE PÉRIODE — le ramadan, l'été, un inventaire. Écrits une
   fois (réglages contact.periode_*), ils remplacent les horaires partout
   pendant la période, et les habituels reviennent seuls après : la page
   Contact ne montre plus deux horaires contraires (alpha, Mourad N095).

   La base dit la même phrase pour les magasins (private.horaires_du_jour).
   ========================================================================== */

const JOUR_MS = 86_400_000;
export type PeriodeHoraires = { du: string; au: string; texte: string };

/** La période posée, passée, en cours ou à venir ; `null` : aucune, ou à moitié écrite. */
export function periodeDe(reglages: Record<string, unknown>): PeriodeHoraires | null {
  const [du, au, texte] = ["contact.periode_du", "contact.periode_au", "contact.periode_horaires"].map((c) => reglages[c]);
  if (!estUnJour(du) || !estUnJour(au) || au < du || typeof texte !== "string" || !texte.trim()) return null;
  return { du, au, texte: texte.trim() };
}

export type EtatPeriode = "a-venir" | "en-cours" | "finie";
export const etatDe = (p: PeriodeHoraires, jour = jourTunis()): EtatPeriode => (jour < p.du ? "a-venir" : jour > p.au ? "finie" : "en-cours");

/** Les horaires à montrer ce jour-là : ceux de la période, avec leur dernier jour ; sinon les habituels. */
export function horairesDuJour(reglages: Record<string, unknown>, habituels: string | null, jour = jourTunis()): string | null {
  const p = periodeDe(reglages);
  if (!p || etatDe(p, jour) !== "en-cours") return habituels;
  // L'année ne s'écrit pas : le jour est proche, et la base ne l'écrit pas non plus.
  return `${p.texte}, jusqu'au ${jourLisible(p.au, new Date(`${p.au}T12:00:00Z`))}`;
}

/** Ce qui ne va pas dans une période tapée au backoffice, avec le champ à corriger ; `null` : tout va, ou rien n'est écrit. */
export function refusPeriode(du: string, au: string, texte: string): { cle: string; refus: string } | null {
  if (!du && !au && !texte) return null;
  if (!texte) return { cle: "contact.periode_horaires", refus: "Écrivez vos horaires pendant cette période, ou videz ses deux jours." };
  if (!estUnJour(du)) return { cle: "contact.periode_du", refus: "Choisissez le premier jour de ces horaires." };
  if (!estUnJour(au)) return { cle: "contact.periode_au", refus: "Choisissez le dernier jour : le lendemain, vos horaires habituels reviennent." };
  if (au < du) return { cle: "contact.periode_au", refus: "Le dernier jour vient après le premier." };
  return null;
}

/** Les jours sans livraison à venir (deux mois) que les horaires d'une période ne couvrent pas : la page Contact y dit
 *  « ouvert » (alpha, Mourad N106 : l'Aïd coché les 9 et 10 mars, la période finie le 8). */
export function fermeturesSansHoraires(fermetures: Fermeture[], periode: PeriodeHoraires | null, jour = jourTunis()): Fermeture[] {
  const loin = new Date(Date.parse(`${jour}T12:00:00Z`) + 60 * JOUR_MS).toISOString().slice(0, 10);
  return fermetures.filter((f) => f.au >= jour && f.du <= loin && !(periode && periode.du <= f.du && f.au <= periode.au));
}

/** Le prochain ramadan (ou celui qui court), à un jour près : la lune décide. `null` si le serveur ne connaît pas ce calendrier. */
export function prochainRamadan(jour = jourTunis(), hegire: typeof jourHegire = jourHegire): Pick<Fermeture, "du" | "au"> | null {
  const base = Date.parse(`${jour}T12:00:00Z`);
  const iso = (i: number) => new Date(base + i * JOUR_MS).toISOString().slice(0, 10);
  const mois = (i: number) => hegire(new Date(base + i * JOUR_MS))?.mois;
  if (mois(0) === undefined) return null;
  let debut = 0;
  // Déjà commencé : on remonte à son premier jour (trente jours au plus).
  if (mois(0) === 9) while (mois(debut - 1) === 9) debut -= 1;
  else while (mois(debut) !== 9) debut += 1;
  let fin = debut;
  while (mois(fin + 1) === 9) fin += 1;
  return { du: iso(debut), au: iso(fin) };
}

/** Où les clients lisent ces horaires. Le pied des pages ne les donne que sur un site sans commande en ligne
 *  (Pied.tsx, « Nous joindre ») : le promettre à une boutique qui vend, c'est la faire chercher pour rien. */
export const ouSontLesHoraires = (siteVitrine: boolean) => ({
  tousLesJours: siteVitrine ? "Sur la page Contact et au pied des pages." : "Sur la page Contact, sous le téléphone.",
  periode: siteVitrine ? "page Contact, pied des pages" : "page Contact, retrait en magasin",
});

/** Où les horaires de la boutique sont écrits, à part ceux du service client : dits là où on les change (N095). */
export type AutreHoraire = { nom: string; horaires: string | null; lien: string };
export function autresHoraires(base: string, reglages: Record<string, unknown>, retraitActif: boolean, lieux: { id: string; nom: string; retrait: boolean; horaires: string | null }[]): AutreHoraire[] {
  if (!retraitActif) return [];
  const ouverts = lieux.filter((l) => l.retrait);
  if (ouverts.length) return ouverts.map((l) => ({ nom: l.nom, horaires: l.horaires, lien: `${base}/stock/lieux` }));
  const adresse = reglages["retrait.adresse"];
  const horaires = reglages["retrait.horaires"];
  return typeof adresse === "string" && adresse
    ? [{ nom: "Retrait en magasin", horaires: typeof horaires === "string" && horaires ? horaires : null, lien: `${base}/reglages/livraison#t-retrait` }]
    : [];
}
