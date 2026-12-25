import { formeUnique, memeMatricule, noyauMatricule } from "@/lib/matricule";
import { PIECES, type Piece } from "@/lib/identite";
import { sansRole } from "./relance";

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

/* ----------------------------------------------------------------------------
   SA FICHE, À RECOPIER (console N078) — la clé de la console ne fait que lire :
   le client que SkanFact n'a pas encore s'y crée à la main. Tout ce que la
   boutique a déclaré, ligne à ligne ; ce qui manque se dit, avec où le trouver.
   -------------------------------------------------------------------------- */

export type LigneFiche = { nom: string; valeur: string | null; manque?: string };

export function ficheARecopier(d: {
  /** Le nom de la boutique, à défaut de mieux. */
  nom: string;
  matricule: string | null;
  piece: Pick<Piece, "genre" | "fin" | "nom"> | null;
  contact: { nom: string | null; telephone: string | null; email: string | null; adresse: string | null } | null;
  /** Les mentions légales de la boutique, par clé de réglage. */
  mentions: Record<string, string | undefined>;
}): LigneFiche[] {
  const premier = (...v: (string | null | undefined)[]) => v.map((x) => (x ?? "").trim()).find(Boolean) ?? null;
  // Sans matricule, la facture porte le nom de la pièce d'identité : c'est une personne, pas une enseigne.
  const personne = !d.matricule && d.piece ? d.piece.nom : null;
  return [
    { nom: "Raison sociale", valeur: premier(personne, d.mentions["legal.raison_sociale"], sansRole(d.contact?.nom), d.nom) },
    d.matricule || !d.piece
      ? { nom: "Matricule fiscal", valeur: premier(d.matricule), manque: "Pas donné : demandez-le-lui, ou une pièce d'identité." }
      : { nom: "Pièce d'identité", valeur: null, manque: `${PIECES[d.piece.genre].court} finissant par ${d.piece.fin} : son numéro se lit sur sa vue d'ensemble, carte «\u00a0Le client\u00a0».` },
    { nom: "Adresse", valeur: premier(d.mentions["legal.adresse"], d.contact?.adresse), manque: "Pas donnée." },
    { nom: "Téléphone", valeur: premier(d.contact?.telephone, d.mentions["contact.telephone"]), manque: "Pas donné." },
    { nom: "E-mail", valeur: premier(d.contact?.email, d.mentions["legal.email"]), manque: "Pas donné." },
  ];
}
