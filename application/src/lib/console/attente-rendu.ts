/* Après un geste en place (components/console/Retours.tsx), la page que le serveur rend de nouveau met
   parfois du temps : un téléphone sur un réseau lent, une boutique qu'on vient d'effacer. */

/** Ce que l'écran attend dans la transition de vue : le navigateur tient l'image figée tout ce temps. */
export const ATTENTE_FIGEE = 3_000;
/** Ce qu'il attend encore ensuite, la page de nouveau vivante et le bouton toujours « en cours ». */
export const ATTENTE_SUITE = 15_000;

/** Attend que le repère de la page change (le serveur le change à chaque rendu). Vrai : la page neuve est
 *  posée. Faux : le délai est passé, l'écran montre encore l'ancienne ; rien ne doit alors s'y dire fini. */
export function attendRendu({ avant, lire, observe, delai }: {
  avant: string | null;
  lire: () => string | null;
  /** Prévient à chaque changement ; rend de quoi arrêter. */
  observe: (change: () => void) => () => void;
  delai: number;
}): Promise<boolean> {
  // Posée entre deux attentes : plus rien ne changera pour le dire.
  if (lire() !== avant) return Promise.resolve(true);
  return new Promise((resoudre) => {
    const fin = (posee: boolean) => {
      arrete();
      clearTimeout(minuterie);
      resoudre(posee);
    };
    const arrete = observe(() => { if (lire() !== avant) fin(true); });
    const minuterie = setTimeout(() => fin(false), delai);
  });
}
