/* ============================================================================
   UN MONTANT EN TOUTES LETTRES — l'usage tunisien au bas d'une facture :
   « Arrêtée la présente facture à la somme de : cent quatre-vingt-treize dinars
   et trois cents millimes ». L'orthographe d'usage : « quatre-vingts » et
   « deux cents » prennent un s en fin de nombre seulement, « mille » jamais.
   ========================================================================== */

const UNITES = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const DIZAINES = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante"];

/** `suivi` : un mot de nombre vient après (« quatre-vingt mille », « deux cent mille »). */
function jusquaCent(n: number, suivi: boolean): string {
  if (n <= 16) return UNITES[n];
  if (n < 20) return `dix-${UNITES[n - 10]}`;
  if (n >= 80) return n === 80 ? (suivi ? "quatre-vingt" : "quatre-vingts") : `quatre-vingt-${jusquaCent(n - 80, suivi)}`;
  const d = n >= 60 ? 6 : Math.floor(n / 10);
  const reste = n - d * 10;
  if (reste === 0) return DIZAINES[d];
  return reste === 1 || reste === 11 ? `${DIZAINES[d]} et ${UNITES[reste]}` : `${DIZAINES[d]}-${jusquaCent(reste, suivi)}`;
}
function jusquaMille(n: number, suivi: boolean): string {
  const c = Math.floor(n / 100), reste = n % 100;
  if (c === 0) return jusquaCent(reste, suivi);
  const cent = c === 1 ? "cent" : `${UNITES[c]} cent${reste === 0 && !suivi ? "s" : ""}`;
  return reste === 0 ? cent : `${cent} ${jusquaCent(reste, suivi)}`;
}

/** Un entier, jusqu'à 999 999 999. */
export function nombreEnLettres(n: number): string {
  if (n === 0) return UNITES[0];
  const millions = Math.floor(n / 1_000_000), milliers = Math.floor(n / 1000) % 1000, reste = n % 1000;
  return [
    millions ? `${jusquaMille(millions, false)} million${millions > 1 ? "s" : ""}` : null,
    milliers ? (milliers === 1 ? "mille" : `${jusquaMille(milliers, true)} mille`) : null,
    reste ? jusquaMille(reste, false) : null,
  ].filter(Boolean).join(" ");
}

/** 193 300 millimes → « cent quatre-vingt-treize dinars et trois cents millimes ». */
export function montantEnLettres(millimes: number): string {
  const dinars = Math.floor(millimes / 1000), reste = millimes % 1000;
  const d = dinars || !reste ? `${nombreEnLettres(dinars)}${dinars >= 1_000_000 && dinars % 1_000_000 === 0 ? " de" : ""} dinar${dinars > 1 ? "s" : ""}` : null;
  const m = reste ? `${nombreEnLettres(reste)} millime${reste > 1 ? "s" : ""}` : null;
  return [d, m].filter(Boolean).join(" et ");
}
