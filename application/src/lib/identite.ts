/* ============================================================================
   LA PIÈCE D'IDENTITÉ D'UN COMMERÇANT SANS MATRICULE FISCAL (alpha, nadia
   N076) — pour la facture que SkanEcom lui fait. Donnée par le propriétaire
   dans son Abonnement, chiffrée par le serveur, lue par un super-administrateur
   (migration …_identite_de_facturation). Ici : les mots et la forme attendue.
   ========================================================================== */

export type GenrePiece = "cin" | "sejour" | "passeport";
export type Piece = { genre: GenrePiece; nom: string; fin: string; donnee_le: string; lue_le: string | null };

export const PIECES: Record<GenrePiece, { titre: string; court: string }> = {
  cin: { titre: "Carte d'identité (CIN)", court: "CIN" },
  sejour: { titre: "Carte de séjour", court: "Carte de séjour" },
  passeport: { titre: "Passeport", court: "Passeport" },
};
export const estPiece = (v: string): v is GenrePiece => Object.hasOwn(PIECES, v);

/** Le numéro sans espaces, ou ce qui cloche : huit chiffres pour une CIN tunisienne, six à vingt caractères sinon. */
export function lisNumero(genre: GenrePiece, brut: string): { numero: string } | { erreur: string } {
  const n = brut.toUpperCase().replace(/[\s.-]/g, "");
  if (genre === "cin") return /^\d{8}$/.test(n) ? { numero: n } : { erreur: "Une CIN compte 8 chiffres." };
  return /^[0-9A-Z]{6,20}$/.test(n) ? { numero: n } : { erreur: "Ce numéro compte de 6 à 20 lettres ou chiffres." };
}

/** Le chiffré d'une boutique ne se déchiffre pas pour une autre. */
export const contexteIdentite = (boutiqueId: string) => `identite:${boutiqueId}`;

/** « CIN se terminant par 678 ». */
export const pieceDite = (p: Pick<Piece, "genre" | "fin">) => `${PIECES[p.genre].court} se terminant par ${p.fin}`;
