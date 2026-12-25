/* ============================================================================
   D'OÙ PART UNE COMMANDE (…_lieu_des_commandes.sql) — les formes que la base
   rend quand la boutique range son stock en plusieurs lieux. À un seul lieu,
   elle rend null partout : aucun écran n'en parle.
   ========================================================================== */

/** Un lieu, dans les choix (filtres, listes déroulantes). */
export type ChoixLieu = { id: string; nom: string };

/** Le lieu demandé dans l'adresse (?lieu=…), s'il a la forme d'un identifiant ; sinon tous. */
export function lieuDemande(x: string | undefined): string | null {
  return /^[0-9a-f-]{36}$/.test(x ?? "") ? x! : null;
}

/** Des pièces à prendre dans un lieu ; `ici` : le lieu de la commande. */
export type Prise = { lieu: string; quantite: number; ici: boolean };

/** D'où la commande pourrait partir : combien de ses articles ce lieu a en entier. */
export type LieuPossible = ChoixLieu & { articles: number; complets: number };

/** « Gabès » quand tout s'y prend ; « Gabès (3), Dépôt (2) » sinon ; null sans lieux. */
export function ouPrendre(prises: Prise[] | null | undefined): string | null {
  if (!prises?.length) return null;
  if (prises.length === 1) return prises[0].lieu;
  return prises.map((p) => `${p.lieu} (${p.quantite})`).join(", ");
}

/** Ce qu'un lieu a de la commande, dans la liste où on le choisit : « Gabès · tout y est », « Sfax · 1 article sur 3 ». */
export function libelleLieuPossible(l: LieuPossible): string {
  if (l.articles === 0) return l.nom;
  return `${l.nom} · ${l.complets >= l.articles ? "tout y est" : l.complets === 0 ? "aucun article complet" : `${l.complets} article${l.complets > 1 ? "s" : ""} sur ${l.articles}`}`;
}

/** Les pièces de plusieurs colis, additionnées par lieu (la liste de préparation), dans l'ordre où elles viennent. */
export function sommePrises(listes: (Prise[] | null | undefined)[]): Prise[] {
  const m = new Map<string, Prise>();
  for (const p of listes.flatMap((l) => l ?? [])) {
    const deja = m.get(p.lieu);
    m.set(p.lieu, deja ? { ...deja, quantite: deja.quantite + p.quantite } : { ...p });
  }
  return [...m.values()];
}

/** Avant d'enregistrer une livraison (private.depart_propose) : le lieu qui a tout, s'il y en a un ; celui qui dessert le gouvernorat. */
export type DepartPropose = { lieu: string | null; dessert: string | null; habituel: string | null };
/** Ce qu'il manque à chaque lieu pour cette commande. */
export type LieuDuPanier = ChoixLieu & { manquent: number };

const articles = (n: number) => `${n} article${n > 1 ? "s" : ""}`;

/** « Magasin Sfax · tout y est », « Magasin Gabès · il y manque 2 articles ». */
export const libelleDepart = (l: LieuDuPanier): string => `${l.nom} · ${l.manquent === 0 ? "tout y est" : `il y manque ${articles(l.manquent)}`}`;

/** D'où part la livraison, et pourquoi (alpha, Mourad N094). `choisi` : ce que l'équipe a pris elle-même, « » sinon.
 *  `demande` : personne n'a tout et personne n'a choisi, la question se pose. */
export function direDepart(p: DepartPropose, lieux: LieuDuPanier[], choisi: string): { valeur: string; demande: boolean; phrase: string } {
  const de = (id: string | null) => lieux.find((l) => l.id === id);
  const ici = de(choisi) ?? de(p.lieu);
  if (!ici) return { valeur: "", demande: true, phrase: "Aucun lieu n'a tout. D'où part-elle ? Ce qui manque s'y fera envoyer." };
  const sien = de(p.dessert);
  return {
    valeur: ici.id, demande: false,
    // (une pièce en précommande manque partout : le lieu que la base donne pour complet l'est)
    phrase: ici.manquent > 0 && ici.id !== p.lieu ? `${ici.nom} n'a pas tout : ${articles(ici.manquent)} à y faire venir.`
      : sien && sien.id !== ici.id && sien.manquent > 0 ? `${ici.nom} a tout. ${sien.nom}, qui dessert ce gouvernorat, n'a pas tout.`
      : `${ici.nom} a tout.`,
  };
}

/** La même chose sur la fiche d'une commande pas encore partie : pourquoi ce lieu, et le mieux placé s'il n'a pas tout.
 *  Null : rien à en dire. */
export function departDeLaFiche(lieu: ChoixLieu & { dessert?: string | null }, lieux: LieuPossible[]): { phrase: string; proposer: ChoixLieu | null } | null {
  const aTout = (l: LieuPossible) => l.articles > 0 && l.complets >= l.articles;
  const ici = lieux.find((l) => l.id === lieu.id);
  if (!ici || ici.articles === 0 || lieux.length < 2) return null;
  const sien = lieux.find((l) => l.id === lieu.dessert);
  if (aTout(ici)) return sien && sien.id !== ici.id && !aTout(sien) ? { phrase: `${ici.nom} a tout. ${sien.nom}, qui dessert ce gouvernorat, n'a pas tout.`, proposer: null } : null;
  const mieux = sien && aTout(sien) ? sien : lieux.find(aTout);
  return mieux ? { phrase: `${ici.nom} n'a pas tout, ${mieux.nom} si.`, proposer: { id: mieux.id, nom: mieux.nom } }
    : { phrase: "Aucun lieu n'a tout. Gardez celui-ci, ou choisissez d'où elle part : ce qui manque s'y fera envoyer.", proposer: null };
}
