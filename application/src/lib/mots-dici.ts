import { normalise } from "./recherche-phrase";

/* ============================================================================
   LES MOTS D'ICI — « trolley », « شنطة », « buisness » : on écrit comme on
   parle, la boutique écrit comme un catalogue, et la recherche répondait
   « rien » (alpha, clients N011). Quand rien n'a répondu, les mots connus se
   remplacent par celui des boutiques ; la page le dit (« Rien pour
   « trolley » : 4 pièces pour « valise » »).

   Une liste courte, tenue à la main : des mots qu'on dit vraiment, et des
   fautes que la recherche approchée (public.liste_produits) ne rattrape pas.
   Un mot inconnu ne se devine pas.
   ========================================================================== */

const MOTS: Record<string, string[]> = {
  // Les fautes où deux lettres se croisent : trop loin du mot pour la recherche approchée.
  buisness: ["business"], buisnes: ["business"], bisness: ["business"], bussiness: ["business"], busness: ["business"],
  trolley: ["valise"], trolly: ["valise"], troley: ["valise"], trollet: ["valise"], samsonite: ["valise"],
  cartable: ["sac", "sac à dos"], sacoche: ["sac"], pochette: ["sac"], tshirt: ["t-shirt"], teeshirt: ["t-shirt"],
  basket: ["chaussure", "sneaker"], baskets: ["chaussure", "sneaker"], tennis: ["chaussure", "sneaker"], espadrille: ["chaussure"],
  blouson: ["veste"], jean: ["pantalon"], jeans: ["pantalon"],
  chignole: ["perceuse"], perforatrice: ["perceuse", "perforateur"], disqueuse: ["meuleuse"], lapidaire: ["meuleuse"], visseuse: ["perceuse"],
  // En arabe : le nom arabe de la fiche d'abord, s'il y en a un.
  "شنطة": ["حقيبة", "valise", "sac"], "شنط": ["حقائب", "valise", "sac"], "فاليزة": ["حقيبة", "valise"], "فاليز": ["حقيبة", "valise"], "حقيبة": ["valise", "sac"], "صاك": ["sac"],
  "روبة": ["robe"], "فستان": ["robe"], "سروال": ["pantalon"], "قميص": ["chemise"], "سورية": ["chemise"], "صباط": ["chaussure"], "حذاء": ["chaussure"], "سباط": ["chaussure"],
  "مثقاب": ["perceuse"], "برسوز": ["perceuse"], "مطرقة": ["marteau"], "مفك": ["tournevis"], "تورنفيس": ["tournevis"], "براغي": ["vis"], "قفاز": ["gant"],
};

/** Un mot arabe, sans article ni voyelles, le ة et le ه confondus. */
const arabe = (mot: string): string => mot.normalize("NFKD").replace(/[\u064B-\u0655\u0670\u0640]/g, "").replace(/^\u0627\u0644(?=.{3})/, "").replace(/\u0647$/, "\u0629");

/** Ce que cette recherche voudrait dire dans une boutique, du plus proche au moins proche (trois essais au plus) ;
 *  vide si aucun de ses mots n'est connu. */
export function motsDIci(recherche: string): string[] {
  const mots = recherche.split(/\s+/).filter(Boolean).slice(0, 6);
  const lus = mots.map((m) => MOTS[/[\u0600-\u06FF]/.test(m) ? arabe(m) : normalise(m).replace(/ /g, "")] ?? null);
  const rangs = Math.max(0, ...lus.map((l) => l?.length ?? 0));
  const essais = Array.from({ length: rangs }, (_, i) => mots.map((m, j) => (lus[j] ? lus[j][Math.min(i, lus[j].length - 1)] : m)).join(" "));
  return [...new Set(essais)].filter((e) => e !== recherche).slice(0, 3);
}
