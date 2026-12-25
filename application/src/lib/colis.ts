import type { Cadre } from "./boutique";
import { t } from "./i18n";
import { identiteLegale } from "./legal";
import { normalise } from "./recherche-phrase";
import { typographie } from "./typographie";

/* ============================================================================
   OUVRIR LE COLIS AVANT DE PAYER (réglage livraison.ouvrir_colis) — la
   question de quelqu'un qui se méfie (alpha, clients N077). La boutique y
   répond une fois ; sa réponse se lit partout où la vitrine parle du refus à
   la remise. Tant qu'elle n'a rien dit, tout reste écrit comme avant.

   Sans paiement à la livraison, la question ne se pose pas : le colis est
   déjà payé (cadre.livraison.ouvrirColis vaut alors null, lib/boutique.ts).
   ========================================================================== */

type AvecColis = Pick<Cadre, "livraison">;

/** Le refus à la remise, en deux lignes : l'accueil, la fiche, le pied de page. */
export function refusDe({ livraison }: AvecColis): { titre: string; texte: string } {
  if (livraison.ouvrirColis === "oui") return { titre: t.colis.ouvrirTitre, texte: t.colis.ouvrirTexte };
  if (livraison.ouvrirColis === "non") return { titre: t.produit.refusPossible, texte: typographie(t.colis.fermeTexte) };
  return { titre: t.produit.refusPossible, texte: t.produit.refusPossibleTexte };
}

/** La phrase seule, là où le refus est déjà dit (fiche, conditions de vente, commande) ; rien si la boutique n'a rien dit. */
export function phraseColis({ livraison }: AvecColis): string | null {
  return livraison.ouvrirColis === "oui" ? t.colis.ouvrirPhrase : livraison.ouvrirColis === "non" ? t.colis.fermePhrase : null;
}

/** La réponse entière, pour les questions fréquentes et la page de livraison. */
export function reponseColis(cadre: Cadre): string | null {
  return cadre.livraison.ouvrirColis === "oui" ? t.colis.ouvrirReponse
    : cadre.livraison.ouvrirColis === "non" ? t.colis.fermeReponse(identiteLegale(cadre).retractationJours) : null;
}

/** Une page de la boutique écrite avant sa réponse (questions fréquentes, livraison et retours) : la réponse s'y ajoute,
 *  et la phrase d'origine sur le refus suit. Une page qui en parle déjà avec ses mots n'est pas touchée. */
export function avecLeColis(corps: string, page: { genre: string; slug: string }, cadre: Cadre): string {
  const reponse = reponseColis(cadre);
  const questions = page.genre === "questions";
  if (!reponse || !(questions || /livraison/.test(page.slug))) return corps;
  // La réponse proposée par nos modèles, recopiée dans la page, puis changée dans les réglages : la nouvelle prend sa place.
  const ancienne = [t.colis.ouvrirReponse, t.colis.fermeReponse(identiteLegale(cadre).retractationJours)].find((r) => r !== reponse && corps.includes(r));
  if (ancienne) return corps.replaceAll(ancienne, reponse);
  if (/\bouvr\w*( \w+)? (colis|paquet)/.test(normalise(corps))) return corps;
  return `${corps.replaceAll(t.produit.refusPossibleTexte, refusDe(cadre).texte)}\n\n${questions ? "###" : "##"} ${questions ? t.colis.question : t.colis.ouvrir}\n${reponse}`;
}
