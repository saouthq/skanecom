import { entreeDe, type SectionBrute } from "@/lib/gestion/accueil";
import { datePassee, plat, textesDe } from "@/lib/gestion/date-ecrite";
import { jourLisible, jourTunis } from "@/lib/jours";
import { estFini, type Structure } from "@/lib/theme";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   LA PROMOTION FINIE QUE LA VITRINE ANNONCE ENCORE — « Soldes d'hiver, −20 %
   jusqu'au 31 janvier », en grand sur l'accueil le 8 février : les prix
   étaient remontés tout seuls, le texte non, et les clientes demandaient
   leurs −20 % (alpha, Nadia N104). Ici, on relit ce que la vitrine montre
   aujourd'hui (l'accueil, l'annonce) et on dit ce qui a fait son temps :

   · une date passée (« jusqu'au 31 janvier », « au 31/01 » : lib/gestion/date-ecrite.ts) ;
   · le nom ou le code d'une promotion finie, si le texte parle bien d'une
     remise : un code LIVRAISON ou un solde « Robes » sont aussi des mots de
     tous les jours ;
   · son pourcentage, si rien d'autre en cours ne le donne, et là encore si le
     texte parle d'une remise (« 30 % lin » n'en est pas une).

   On le dit au commerçant ; on ne touche jamais à ses textes.
   ========================================================================== */

/** Une promotion : un solde (son nom, son pourcentage), ou un code. */
export type Promotion = { nom: string; code?: boolean; pourcentage: number | null };
/** `finieLe` : son dernier jour, « 2027-01-31 ». */
export type PromotionFinie = Promotion & { finieLe: string };

export type TexteDepasse = {
  /** Où : la clé du bloc dans l'éditeur, ou null pour l'annonce. */
  cle: string | null;
  ou: string;
  /** Les mots en cause, tels qu'ils sont écrits. */
  mots: string;
  /** Pourquoi : la promotion finie, ou la date passée. */
  finieLe: string;
  promotion: string | null;
};

const echappe = (t: string) => t.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

/** Une remise, dans un texte à plat. « Payez à la remise du colis » et « offrez un foulard » n'en parlent pas. */
const PARLE_DE_REMISE = /solde|promo|(?<!\ba la )\bremises?\b(?! (?:en main|du colis))|reduction|rabais|\boffres?\b|demarque|braderie|liquidation|destockage|black friday|ventes? (?:privees?|flash)|\bcodes?\b/;
const MOINS_TANT = /[-−–]\s*\d{1,2}\s*%/;

/** Les mots d'un texte qui parlent d'une promotion finie : son nom, son code, ou son pourcentage. */
function promotionDite(texte: string, finies: PromotionFinie[], enCours: Promotion[]): { mots: string; promotion: PromotionFinie } | null {
  const p = plat(texte);
  const parle = PARLE_DE_REMISE.test(p);
  for (const f of finies) {
    if (enCours.some((e) => plat(e.nom) === plat(f.nom))) continue;
    // « HIVER10 » ne peut être qu'un code ; « LIVRAISON » ou « Robes », lus sans remise autour, non.
    if (!parle && !MOINS_TANT.test(p) && !(f.code && /\d/.test(f.nom))) continue;
    const m = f.nom.trim().length >= 4 ? new RegExp(`(?<![a-z0-9])${echappe(plat(f.nom.trim()))}(?![a-z0-9])`).exec(p) : null;
    if (m) return { mots: texte.slice(m.index, m.index + m[0].length), promotion: f };
  }
  for (const f of finies) {
    if (f.pourcentage === null || enCours.some((e) => e.pourcentage === f.pourcentage)) continue;
    const m = new RegExp(`([-−–]\\s*)?(?<!\\d)${f.pourcentage}\\s*%`).exec(p);
    if (m && (m[1] || parle)) return { mots: texte.slice(m.index, m.index + m[0].length), promotion: f };
  }
  return null;
}

/** Ce que la vitrine annonce encore et qui est fini : un relevé par bloc, l'annonce d'abord. */
export function textesDepasses({ sections, annonce, annonceJusquau, structure, finies, enCours, maintenant }: {
  sections: SectionBrute[];
  annonce: string;
  annonceJusquau: string;
  structure: Structure;
  finies: PromotionFinie[];
  enCours: Promotion[];
  maintenant: Date;
}): TexteDepasse[] {
  const jour = jourTunis(maintenant);
  const vus: { cle: string | null; ou: string; texte: string }[] = [];
  if (annonce.trim() && !estFini({ jusquau: annonceJusquau || undefined }, jour)) vus.push({ cle: null, ou: "L'annonce en tête du site", texte: annonce.trim() });
  for (const s of sections) {
    const nom = `« ${entreeDe(s.type, structure).nom} », sur l'accueil,`;
    // Ce qui ne s'affiche plus n'est plus dit ; une ouverture finie dit sa suite.
    if (estFini(s, jour)) {
      if (s.type === "hero") vus.push({ cle: s.cle ?? null, ou: nom, texte: textesDe(s.apres?.textes) });
      continue;
    }
    const diapos = s.type === "bannieres" ? (s.diapos ?? []).filter((d) => !estFini(d, jour)) : (s.diapos ?? []);
    for (const texte of [textesDe(s.textes), ...diapos.map((d) => textesDe(d.textes))]) vus.push({ cle: s.cle ?? null, ou: nom, texte });
  }
  const sortie: TexteDepasse[] = [];
  for (const v of vus) {
    if (!v.texte || sortie.some((x) => x.ou === v.ou && x.cle === v.cle)) continue;
    const promo = promotionDite(v.texte, finies, enCours);
    if (promo) { sortie.push({ cle: v.cle, ou: v.ou, mots: promo.mots, finieLe: promo.promotion.finieLe, promotion: promo.promotion.nom }); continue; }
    const date = datePassee(v.texte, jour);
    if (date) sortie.push({ cle: v.cle, ou: v.ou, mots: date.mots, finieLe: date.jour, promotion: null });
  }
  return sortie;
}

/** La carte d'« Aujourd'hui », en une phrase. */
export function phraseDepasse(d: TexteDepasse, maintenant: Date): string {
  const jour = jourLisible(d.finieLe, maintenant);
  return typographie(d.promotion
    ? `${d.ou} dit encore « ${d.mots} », et la promotion « ${d.promotion} » est finie depuis le ${jour}. Changez ce texte, ou donnez-lui un dernier jour.`
    : `${d.ou} dit encore « ${d.mots} » : ce jour est passé. Changez ce texte, ou donnez-lui un dernier jour.`);
}
