import type { Cadre } from "./boutique";
import type { Magasin } from "./commande";
import { t } from "./i18n";

/* ============================================================================
   LES MAGASINS DE RETRAIT — un seul, à l'adresse des réglages retrait.*, ou
   les lieux de stock ouverts au retrait (…_magasins_retrait) : la boutique en
   a alors un ou plusieurs, chacun avec son nom, ses horaires et ses délais.
   Les phrases de la vitrine qui parlent du retrait passent par ici.
   ========================================================================== */

/** Les magasins où l'on retire sa commande : ceux de ses lieux, sinon celui des réglages, sinon aucun. */
export function magasinsDe(cadre: Pick<Cadre, "retrait" | "magasins">): Magasin[] {
  return cadre.magasins.length ? cadre.magasins : cadre.retrait ? [cadre.retrait] : [];
}

/** Ses villes, sans doublon, à la suite d'un « à » : « Sfax », « Sfax ou à Gabès », « Sfax, à Gabès ou à Tunis ». */
export function villesApresA(magasins: Pick<Magasin, "ville">[]): string {
  const villes = [...new Set(magasins.map((m) => m.ville.trim()))];
  return villes.length < 2 ? (villes[0] ?? "") : `${villes.slice(0, -1).join(", à ")} ou à ${villes.at(-1)}`;
}

/** Le magasin en une ligne : « Magasin Gabès, avenue Farhat Hached, Gabès » (sans nom, l'adresse seule). */
export function magasinEnLigne(m: Magasin): string {
  return [m.nom, m.adresse, m.ville].filter(Boolean).join(", ");
}

/** Quand la commande serait prête dans ce magasin. Un lieu de stock dit aussi ce qu'il a : « Tout est sur place :
 *  prête sous 2 heures », « 1 article à faire venir : prête sous 2 jours ». */
export function pretDans(aFaireVenir: number | null | undefined, heures: number): string {
  const pret = t.commande.pretSous(heures);
  return typeof aFaireVenir === "number" ? t.commande.pretIci(aFaireVenir, pret) : pret;
}

/** « Gratuit, à Sfax ou à Gabès… » : ce que la fiche et le pied disent du retrait. À l'adresse des réglages, le
 *  délai est toujours le même : on l'annonce. Avec des lieux, il dépend de ce que le magasin a du panier : il se
 *  lit à la commande, pas avant. */
export function texteRetrait(cadre: Pick<Cadre, "retrait" | "magasins" | "livraison">): string {
  if (cadre.magasins.length) return t.produit.retraitMagasinsTexte(villesApresA(cadre.magasins), cadre.magasins.length);
  const r = cadre.retrait;
  return r ? t.produit.retraitMagasinTexte(r.ville, t.commande.pretSous(r.delai_heures), cadre.livraison.rappel) : "";
}
