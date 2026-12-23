import { formeUnique, memeMatricule, noyauMatricule } from "@/lib/matricule";
import { PIECES, type Piece } from "@/lib/identite";

/* ============================================================================
   EST-CE BIEN SON CLIENT SKANFACT ? (alpha, console N072, nadia N087) — la
   boutique de Nadia avait été reliée à une homonyme : sa carte d'identité
   finissait par 915, celle de la fiche par 236, et rien ne le disait. Avant de
   relier, on compare ce que la boutique a donné (son matricule, ou la pièce de
   son propriétaire, dont la base ne garde en clair que la fin) au numéro que
   porte la fiche. Le nom seul ne prouve rien.
   ========================================================================== */

export type Donne = { matricule: string | null; piece: Pick<Piece, "genre" | "fin"> | null };
export type Comparaison = {
  /** `oui` : le même numéro ; `non` : un autre numéro ; `inconnu` : rien à comparer. */
  sien: "oui" | "non" | "inconnu";
  /** Ce qui se lit à côté du client trouvé. */
  mot: string;
  /** La phrase de la confirmation, ou du refus. */
  phrase: string;
};

/** Le numéro d'une fiche SkanFact, à montrer : un matricule en entier, une pièce d'identité par sa fin seulement. */
export function numeroMontre(identifiant: string | null | undefined): string | null {
  const brut = (identifiant ?? "").trim();
  if (!brut) return null;
  return noyauMatricule(brut) ? brut : `numéro finissant par ${formeUnique(brut).slice(-3)}`;
}

export function compareClient(identifiant: string | null | undefined, d: Donne): Comparaison {
  const numero = numeroMontre(identifiant);
  if (d.matricule && noyauMatricule(d.matricule)) {
    if (memeMatricule(d.matricule, identifiant)) return { sien: "oui", mot: "Le matricule de la boutique", phrase: "" };
    if (!numero) {
      return { sien: "inconnu", mot: "Sans matricule dans SkanFact", phrase: `Sa fiche SkanFact ne porte aucun numéro, et la boutique a donné le matricule ${d.matricule}.` };
    }
    return { sien: "non", mot: `Pas le matricule de la boutique (${d.matricule})`, phrase: `Sa fiche SkanFact porte le ${noyauMatricule(identifiant) ? `matricule ${numero}` : numero}, et la boutique a donné le matricule ${d.matricule}.` };
  }
  if (d.piece) {
    const donnee = `${PIECES[d.piece.genre].court} finissant par ${d.piece.fin}`;
    if (!numero) {
      return { sien: "inconnu", mot: "Sans numéro dans SkanFact", phrase: `Sa fiche SkanFact ne porte aucun numéro, et la boutique a donné une pièce d'identité (${donnee}).` };
    }
    // Un matricule n'est pas une pièce d'identité, même s'il finissait pareil.
    if (!noyauMatricule(identifiant) && formeUnique(identifiant ?? "").endsWith(d.piece.fin)) {
      return { sien: "oui", mot: `Finit comme la pièce donnée (${donnee})`, phrase: "" };
    }
    return { sien: "non", mot: `Pas la pièce donnée par la boutique (${donnee})`, phrase: `Sa fiche SkanFact porte le ${noyauMatricule(identifiant) ? `matricule ${numero}` : numero}, et la boutique a donné une pièce d'identité (${donnee}). C'est peut-être un homonyme.` };
  }
  return { sien: "inconnu", mot: "", phrase: "La boutique n'a donné ni matricule ni pièce d'identité : seul le nom le désigne." };
}
