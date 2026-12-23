/* ============================================================================
   « RETOUR » FERME LE PANNEAU — le menu, le panier, les filtres, la photo en
   grand couvrent l'écran d'un téléphone : on fait « retour » pour en sortir,
   comme dans toute application. Le panneau restait ouvert, et c'est la page
   dessous qui changeait (testeurs du 23/12, N029).

   En s'ouvrant, un panneau ajoute à l'historique une entrée à la même
   adresse ; « Retour » la quitte, et le ferme. Refermé autrement (la croix,
   Échap), il la retire lui-même : l'historique est comme avant.

   Un lien suivi depuis le panneau laisse son entrée derrière lui (la retirer
   pendant que la page suivante arrive ferait revenir en arrière) : elle est
   sautée quand on y repasse.

   L'événement est arrêté avant le routeur : même page, rien à recharger, et
   le défilement ne bouge pas.
   ========================================================================== */

const CLE = "skanecomPanneau";

type Panneau = { cle: string; adresse: string; fermer: () => void };
const ouverts: Panneau[] = [];
let compteur = 0;
let ecoute = false;
/** Les retours que nous demandons nous-mêmes : leur événement n'est pas un geste. */
let demandes = 0;

function cleDe(etat: unknown): string | null {
  const cle = etat && typeof etat === "object" ? (etat as Record<string, unknown>)[CLE] : null;
  return typeof cle === "string" ? cle : null;
}

function recule() {
  demandes += 1;
  window.history.back();
}

/** À une adresse qui porte une ancre (« #avis »), le navigateur donne le focus à l'ancre juste après l'événement :
 *  il quittait la photo d'où l'on était parti, et le clavier repartait du haut de la page. */
function gardeFocus() {
  const avant = document.activeElement as HTMLElement | null;
  if (!avant || avant === document.body) return;
  setTimeout(() => {
    if (avant.isConnected && document.activeElement === document.body) avant.focus({ preventScroll: true });
  }, 0);
}

function auRetour(e: PopStateEvent) {
  if (demandes > 0) {
    demandes -= 1;
    gardeFocus();
    // Arrivé sur l'entrée d'un panneau suivi d'un lien : une de plus à sauter.
    if (!restee(e.state)) return e.stopImmediatePropagation();
  }
  const haut = ouverts.at(-1);
  if (haut && cleDe(e.state) !== haut.cle) {
    ouverts.pop();
    if (window.location.href === haut.adresse) e.stopImmediatePropagation();
    haut.fermer();
    gardeFocus();
    return;
  }
  if (restee(e.state)) {
    e.stopImmediatePropagation();
    saute();
  }
}

/** L'entrée d'un panneau qui n'est plus ouvert. */
function restee(etat: unknown): boolean {
  const cle = cleDe(etat);
  return cle !== null && !ouverts.some((p) => p.cle === cle);
}

/** Sans l'annoncer comme une demande : la page d'arrivée, elle, est à rendre par le routeur. */
function saute() {
  window.history.back();
}

/** Un panneau s'ouvre : « Retour » appellera `fermer`. Rend de quoi l'oublier quand il se ferme autrement ;
 *  `navigue` : on le quitte par un lien. */
export function fermeAuRetour(fermer: () => void): (navigue: boolean) => void {
  if (!ecoute) {
    ecoute = true;
    // En capture : avant le routeur, qui sinon rechargerait la page.
    window.addEventListener("popstate", auRetour, { capture: true });
    // La page revient de la mémoire du navigateur sur l'entrée d'un panneau refermé.
    window.addEventListener("pageshow", (e) => { if (e.persisted && restee(window.history.state)) saute(); });
  }
  const panneau: Panneau = { cle: `${Date.now().toString(36)}-${++compteur}`, adresse: window.location.href, fermer };
  window.history.pushState({ [CLE]: panneau.cle }, "", window.location.href);
  ouverts.push(panneau);
  return (navigue) => {
    const rang = ouverts.indexOf(panneau);
    if (rang < 0) return; // déjà fermé par « Retour »
    ouverts.splice(rang, 1);
    if (!navigue && cleDe(window.history.state) === panneau.cle) recule();
  };
}
