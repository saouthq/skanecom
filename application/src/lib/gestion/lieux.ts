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
