import type { Vigilance } from "./pilotage";
import { enumere } from "./depart";
import { ETAPES_MISE_EN_PLACE, type EtapeBrute } from "./mise-en-place";

/** Le sujet du ticket « Demander l'ouverture » : un ticket en cours de ce nom coche l'étape chez la commerçante,
 *  et le dit à la console (private.ouverture_demandee, qui porte le même texte). */
export const SUJET_OUVERTURE = "Ouvrir ma boutique au public";

/** Refusé au dépannage : lever la page d'attente d'une boutique jamais ouverte, c'est l'ouvrir, sans que
 *  personne ne vérifie qu'on peut la joindre ni n'écrive à sa propriétaire (alpha, console N097). */
export const JAMAIS_OUVERTE = "Elle n'a jamais été ouverte au public : servez-vous du bouton « Ouvrir au public », en haut de sa fiche. Il vérifie qu'on peut la joindre, et prévient ses propriétaires.";
export const DEJA_EN_ATTENTE = "Elle n'est pas encore ouverte au public : ses visiteurs voient déjà une page d'attente.";

export type AFaire = {
  niveau: Vigilance["niveau"] | "calme";
  texte: string;
  href?: string;
  geste?: string;
  /** Ce n'est pas à nous de le faire : le numéro du commerçant d'abord. */
  appeler?: boolean;
};

/** « À faire maintenant », en tête de la fiche d'une boutique : une seule ligne, ce qui presse le plus.
 *  Elle demande l'ouverture : c'est la première chose dite, une personne attend (alpha, console N098 : la
 *  fiche disait « rien ne presse, la boutique tourne » d'une boutique que personne ne voyait encore). */
export function aFaireMaintenant({ slug, statut, signaux, etapes, enCours, pourEquipe }: {
  slug: string;
  statut: string;
  signaux: Vigilance[];
  etapes: EtapeBrute[];
  /** Ce que ses clients attendent encore (enCoursDit), fermée ou suspendue. */
  enCours: string[];
  /** Active, mais ouverte pour son équipe seulement. */
  pourEquipe: boolean;
}): AFaire {
  const de = (v: Vigilance, genre: string) => v.cle.endsWith(`:${genre}`);
  // Fermée avec des commandes à finir : la fiche le dit elle-même, plus bas, avec les colis et le SAV.
  const pressants = signaux.filter((v) => v.niveau !== "info" && !de(v, "reste"));
  const demande = pressants.find((v) => de(v, "ouverture"));
  const premier = demande ?? pressants[0];
  if (premier) {
    const reste = pressants.length - 1;
    const suite = reste ? ` (et ${reste} autre${reste > 1 ? "s signaux" : " signal"} plus bas)` : "";
    if (demande) {
      return { niveau: demande.niveau, href: demande.href, geste: "Voir sa demande",
        texte: `elle ${demande.texte}. Regardez sa boutique, puis « ${pourEquipe ? "Ouvrir au public" : "Ouvrir la boutique"} », en haut de cette page${suite}.` };
    }
    // Des commandes à confirmer : ce n'est pas à nous de les confirmer. Appeler le commerçant, ou entrer l'aider.
    const appeler = de(premier, "attente") || de(premier, "arret");
    return { niveau: premier.niveau, texte: `${premier.texte}${suite}`, geste: appeler ? "Entrer l'aider" : "Voir", appeler,
      href: de(premier, "arret") ? `/boutiques/${slug}/support?${new URLSearchParams({ motif: "Aider à traiter les commandes en attente" })}#ouvrir` : premier.href };
  }
  const suivante = etapes.find((e) => !e.fait);
  const etape = suivante ? { href: "#t-mise-en-place", geste: "La mise en place" } : {};
  if (statut === "en_preparation" && suivante) {
    return { niveau: "info", texte: `${ETAPES_MISE_EN_PLACE[suivante.cle].titre.toLowerCase()}, l'étape suivante de sa mise en place.`, ...etape };
  }
  if (pourEquipe) {
    return { niveau: "info", ...etape, texte: `elle n'est pas encore ouverte au public, son équipe seule la voit. ${suivante
      ? `L'étape suivante : ${ETAPES_MISE_EN_PLACE[suivante.cle].titre.toLowerCase()}.` : "Tout est prêt : « Ouvrir au public », en haut de cette page."}` };
  }
  // Ouverte sans un produit en vitrine : elle « tournait », disait la page.
  if (statut === "active" && etapes.some((e) => e.cle === "catalogue" && !e.fait)) {
    return { niveau: "attention", texte: "sa vitrine est ouverte sans un produit à vendre : importez son catalogue.", href: `/boutiques/${slug}/import`, geste: "Le catalogue" };
  }
  // Vitrine arrêtée, clients qui attendent encore : « rien à faire » était faux (alpha, N066).
  if (enCours.length) {
    return { niveau: "attention", texte: `${statut === "fermee" ? "fermée" : "suspendue"}, avec ${enumere(enCours)} : son équipe doit les finir.`,
      href: `/boutiques/${slug}/support`, geste: "Entrer l'aider", appeler: true };
  }
  return { niveau: "calme", texte: statut === "suspendue" ? "la boutique est suspendue ; rien d'autre n'attend."
    : statut === "fermee" ? "la boutique est fermée, et plus aucune commande n'est en cours." : "rien ne presse, la boutique tourne." };
}
