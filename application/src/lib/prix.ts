/* ============================================================================
   PRIX — millimes (base) → dinar tunisien (écran)

   LE FORMAT RETENU : `189,000 TND` · `1 249,000 TND`

   Pourquoi celui-là, et pas un autre :
   - Le dinar tunisien a TROIS décimales (1 TND = 1000 millimes) et l'usage
     local les écrit TOUJOURS, même à zéro : « 189,000 » et jamais « 189 ».
     Les tronquer ferait lire 189 millimes à un Tunisien.
   - Séparateur décimal : la VIRGULE (usage francophone et tunisien).
   - Séparateur de milliers : U+00A0, espace insécable — un prix ne se
     coupe jamais en fin de ligne. (L'espace fine U+202F était plus juste,
     mais certaines polices la dessinent si étroite qu'un prix en gras se
     lisait « 1962,251 » : Archivo, 1,6 px.) ⚠️ C'est un caractère invisible : pour
     retrouver un prix par grep, chercher les chiffres (`189,000`), pas la
     forme groupée.
   - Devise écrite « TND » et non « DT » : c'est le code ISO, il reste juste
     le jour où la page s'affiche en arabe.
   - Rien n'est calculé en flottant : les millimes sont des entiers, la
     division se fait par quotient et reste. Un arrondi de centime sur un
     panier est une erreur qu'on ne rattrape jamais.

   Le montant se pose TOUJOURS dans un <bdi> (composant `Prix`) : en RTL,
   l'algorithme bidi déplace « TND » d'un côté à l'autre selon le contexte —
   ça se décide, ça ne se subit pas (charte §8).
   ========================================================================== */

const ESPACE_INSECABLE = "\u00a0";
const MILLIMES_PAR_DINAR = 1000;

export const DEVISE = "TND";

/** Groupe les milliers : 1249 → « 1 249 » (espace insécable). */
function groupe(entier: string): string {
  return entier.replace(/\B(?=(\d{3})+(?!\d))/g, ESPACE_INSECABLE);
}

/**
 * Montant SANS devise : 189000 → « 189,000 » · 1249000 → « 1 249,000 ».
 * Le composant `Prix` ajoute la devise dans son propre <span>, ce qui permet
 * de la composer en plus petit sans toucher au nombre.
 */
export function formateMontant(millimes: number): string {
  const negatif = millimes < 0;
  const absolu = Math.abs(Math.round(millimes));
  const dinars = Math.floor(absolu / MILLIMES_PAR_DINAR);
  const reste = absolu % MILLIMES_PAR_DINAR;
  return `${negatif ? "−" : ""}${groupe(String(dinars))},${String(reste).padStart(3, "0")}`;
}

/** Prix complet en texte brut : « 189,000 TND ». Pour les métadonnées, les
 *  attributs `alt`, les données structurées et tout ce qui n'est pas du JSX. */
export function formatePrix(millimes: number): string {
  return `${formateMontant(millimes)} ${DEVISE}`;
}

/** Valeur décimale pour le SEO (schema.org attend un point, pas une virgule). */
export function prixDecimal(millimes: number): string {
  return (millimes / MILLIMES_PAR_DINAR).toFixed(3);
}

/** Dinars entiers saisis dans un filtre → millimes. */
export function dinarsVersMillimes(dinars: number): number {
  return Math.round(dinars * MILLIMES_PAR_DINAR);
}

/** Millimes → dinars, sans arrondi (189500 → 189,5), pour pré-remplir les
 *  bornes d'un filtre. C'est l'appelant qui arrondit, et dans le bon sens :
 *  vers le bas pour le minimum, vers le haut pour le maximum. Arrondi ici au
 *  plus proche, un article à 189,500 TND proposerait un minimum de 190 et
 *  sortirait de la fourchette. Le résultat est un nombre à virgule : il ne
 *  sert qu'à proposer une borne, aucun montant n'en est tiré. */
export function millimesVersDinars(millimes: number): number {
  return millimes / MILLIMES_PAR_DINAR;
}

/** L'ancien prix à barrer à côté du prix d'une carte : celui de la déclinaison au prix affiché (le plus bas).
 *  « −15 % » sans l'ancien prix laissait le client chercher de quoi (alpha, nadia N075) ; et barrer celui d'une
 *  autre déclinaison annoncerait une remise que ce prix n'a pas. */
export function ancienPrixCarte(variantes: { prix_millimes: number; prix_barre_millimes?: number | null }[]): number | null {
  const bas = Math.min(...variantes.map((v) => v.prix_millimes));
  const barres = variantes.flatMap((v) => (v.prix_millimes === bas && v.prix_barre_millimes && v.prix_barre_millimes > bas ? [v.prix_barre_millimes] : []));
  return barres.length ? Math.max(...barres) : null;
}

/** Une ligne livrée : ce qu'elle a coûté en tout, ses pièces, celles déjà revenues. */
export type LigneRendue = { valeur: number; quantite: number; deja: number };

/** Ce que valent n pièces d'une ligne : leur part entière, comme private.prix_des_pieces. Arrondi à la pièce, deux
 *  pièces à 23,333 en tout se rendaient 23,334 : un millime de plus que la vente, au taux d'un autre article. */
const desPieces = (valeur: number, quantite: number, n: number) =>
  quantite > 0 ? n * Math.floor(valeur / quantite) + Math.max(0, n - (quantite - (valeur % quantite))) : 0;
export const valeurRendue = (l: LigneRendue, n: number): number =>
  desPieces(l.valeur, l.quantite, l.deja + n) - desPieces(l.valeur, l.quantite, l.deja);
