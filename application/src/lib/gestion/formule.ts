/* ============================================================================
   UNE FONCTION À PORTÉE DE CLIC, OU PAS

   « Allumer « Précommandes sur arrivage » » menait Nadia à une case fermée :
   sa formule ne l'ouvre pas, et rien ne le disait avant le clic. Avant de
   proposer d'allumer une fonction, un écran demande ici si la formule l'ouvre.
   ========================================================================== */

/** Ce que la formule n'ouvre pas, avec celle qui l'ouvre ; null : aucune, SkanEcom l'ouvre sur demande (gestion_formule). */
export type Fermes = Record<string, { nom: string } | null>;

/** La phrase à montrer à la place du lien ; null quand la fonction s'allume d'ici. */
export function horsFormule(fermes: Fermes, droit: string): string | null {
  if (!(droit in fermes)) return null;
  const nom = fermes[droit]?.nom;
  return nom ? `Cela vient avec la formule ${nom}, pas avec la vôtre.` : "Votre formule ne l'ouvre pas : SkanEcom le fait sur demande.";
}
