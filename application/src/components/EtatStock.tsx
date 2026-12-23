import { Coche } from "./Icones";
import { t } from "@/lib/i18n";
import type { EtatStock as Etat } from "@/lib/catalogue";

/* ============================================================================
   ÉTAT DE STOCK — l'exception se cadre, la normalité se dit calmement.

   Règle tenue de la charte (§6) et du défaut mesuré le 05/08 : sur une grille
   de huit produits, huit badges de même poids ne signalent plus rien. Donc
   « En stock » est un texte discret ; seuls « Plus que N » et « Rupture »
   portent un cadre.
   L'état ne passe JAMAIS par la seule couleur : il y a toujours un mot.
   ========================================================================== */

export function EtatStock({
  etat,
  restant,
  pour = null,
  discret = false,
}: {
  etat: Etat;
  restant: number;
  /** La taille ou la couleur choisie : le nombre est le sien (« Plus que 2 en L »). */
  pour?: string | null;
  /** Sur une grille : l'état normal se dit en gris, sans coche. Quatre marques
   *  vertes de poids identique ne signalent plus rien (juge visuel, 11/08). */
  discret?: boolean;
}) {
  if (etat === "rupture") {
    return <span className="etat etat-rupture">{t.stock.rupture}</span>;
  }
  if (etat === "faible") {
    return <span className="etat etat-faible">{pour ? t.stock.faibleSur(restant, pour) : t.stock.faible(restant)}</span>;
  }
  // Grille : rien. Le silence EST le signal « tout va bien », et il rend leur
  // force aux deux états qui méritent un cadre.
  if (discret) return null;

  // Au-dessus du seuil d'alerte, le public ne lit plus le chiffre (revue de Luna, doc. 6 : un
  // concurrent suivait les ventes) : « En stock », sans nombre. Le chiffre revient quand il en reste peu.
  return (
    <span className="dispo">
      <Coche taille={14} />
      {t.stock.enStock}
    </span>
  );
}
