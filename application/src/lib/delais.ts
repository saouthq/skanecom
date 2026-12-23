import { t } from "./i18n";

/* ============================================================================
   LES DÉLAIS QUE LA BOUTIQUE CONNAÎT — celui de chaque zone, et celui de
   « partout ailleurs » (réglage livraison.delai_ailleurs) pour le reste.

   Nadia livre le Sahel en 1 à 2 jours et n'a rien dit des vingt et un autres
   gouvernorats : sa vitrine promettait « 1 à 2 jours, partout en Tunisie »
   (testeurs du 23/12, N034). Un délai ne vaut pour tout le pays que si
   chaque gouvernorat en a un ; sinon, on dit pour qui il vaut.
   ========================================================================== */

export type Delai = { min: number; max: number };
/** Un délai et ceux pour qui il vaut (« Sousse, Monastir, Mahdia »). */
export type DelaiPour = Delai & { ou: string };
export type ZoneLivree = {
  nom_fr: string | null;
  nom_ar: string | null;
  delai_jours_min: number | null;
  delai_jours_max: number | null;
  /** Ses gouvernorats (migration …_delai_ailleurs) ; une zone vide ne compte pour personne. */
  gouvernorats?: string[];
};

/** « 2-4 » → 2 à 4 jours ouvrés ; vide ou illisible : `null`. */
export function lisDelai(v: unknown): Delai | null {
  const m = typeof v === "string" ? /^(\d{1,2})-(\d{1,2})$/.exec(v.trim()) : null;
  return m && Number(m[1]) <= Number(m[2]) ? { min: Number(m[1]), max: Number(m[2]) } : null;
}

/** Le délai d'une zone, ou celui de partout ailleurs si elle n'en a pas. */
export function delaiDeZone(z: ZoneLivree | null | undefined, ailleurs: Delai | null): Delai | null {
  return z && z.delai_jours_min !== null && z.delai_jours_max !== null ? { min: z.delai_jours_min, max: z.delai_jours_max } : ailleurs;
}

/** Pour qui vaut une zone : ses gouvernorats s'ils se lisent d'un coup d'œil, sinon le nom que la boutique lui donne. */
const ouDe = (z: ZoneLivree) => (z.gouvernorats?.length && z.gouvernorats.length <= 4 ? z.gouvernorats.join(", ") : (z.nom_fr ?? z.nom_ar ?? ""));

export type DelaisConnus = {
  /** Vrai pour toute la Tunisie : du plus court au plus long. `null` si un gouvernorat n'a pas de délai. */
  partout: Delai | null;
  /** Ce qu'on sait, zone par zone ; vide si l'on ne sait rien. */
  parZone: DelaiPour[];
};

export function delaisConnus(zones: ZoneLivree[], horsZone: boolean, ailleurs: Delai | null): DelaisConnus {
  const livrees = zones.filter((z) => z.gouvernorats === undefined || z.gouvernorats.length > 0);
  const delais = livrees.map((z) => delaiDeZone(z, ailleurs));
  const tous = horsZone || livrees.length === 0 ? [...delais, ailleurs] : delais;
  const connus = tous.filter((d): d is Delai => d !== null);
  return {
    partout: connus.length === tous.length ? { min: Math.min(...connus.map((d) => d.min)), max: Math.max(...connus.map((d) => d.max)) } : null,
    parZone: livrees.flatMap((z, i) => (delais[i] ? [{ ...delais[i], ou: ouDe(z) }] : []))
      .concat((horsZone || livrees.length === 0) && ailleurs ? [{ ...ailleurs, ou: livrees.length ? t.livraison.ailleurs : t.livraison.toutLePays }] : []),
  };
}

/** Le délai en une ligne, pour un pied de page ou un panier : pour tout le pays, pour la seule zone connue, ou rien. */
export function phraseDelai(d: DelaisConnus): string | null {
  if (d.partout) return t.livraison.delai(d.partout.min, d.partout.max);
  return d.parZone.length === 1 ? t.livraison.delaiPour(d.parZone[0].ou, d.parZone[0].min, d.parZone[0].max) : null;
}

/** La réponse à « Quels sont les délais ? » : tout le pays, ou zone par zone ; `null` si l'on ne sait rien. */
export function delaisEnClair(d: DelaisConnus): string | null {
  if (d.partout) return `${t.livraison.delai(d.partout.min, d.partout.max)}, partout en Tunisie.`;
  if (d.parZone.length === 0) return null;
  return [...d.parZone.map((z) => `- ${z.ou} : ${t.commande.delai(z.min, z.max)}`), "", t.livraison.ailleursDemandez].join("\n");
}
