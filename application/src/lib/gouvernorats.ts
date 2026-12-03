/* ============================================================================
   LES 24 GOUVERNORATS, EN SECOURS — la liste vit en base (public.gouvernorats),
   mais le tunnel de commande et le carnet d'adresses ne peuvent pas s'en
   passer : si sa lecture échoue, la liste restait vide et le client ne
   pouvait ni choisir un gouvernorat ni comprendre pourquoi sa commande ne
   partait pas. Cette copie (mêmes codes, même ordre) prend alors le relais.
   La base reste la référence : un test (supabase/tests/190) vérifie que les
   deux listes disent la même chose.
   ========================================================================== */

export type GouvernoratListe = { code: string; nom: string };

export const GOUVERNORATS_SECOURS: GouvernoratListe[] = [
  { code: "tunis", nom: "Tunis" }, { code: "ariana", nom: "Ariana" }, { code: "ben-arous", nom: "Ben Arous" },
  { code: "manouba", nom: "Manouba" }, { code: "bizerte", nom: "Bizerte" }, { code: "nabeul", nom: "Nabeul" },
  { code: "zaghouan", nom: "Zaghouan" }, { code: "beja", nom: "Béja" }, { code: "jendouba", nom: "Jendouba" },
  { code: "kef", nom: "Le Kef" }, { code: "siliana", nom: "Siliana" }, { code: "sousse", nom: "Sousse" },
  { code: "monastir", nom: "Monastir" }, { code: "mahdia", nom: "Mahdia" }, { code: "sfax", nom: "Sfax" },
  { code: "kairouan", nom: "Kairouan" }, { code: "kasserine", nom: "Kasserine" }, { code: "sidi-bouzid", nom: "Sidi Bouzid" },
  { code: "gabes", nom: "Gabès" }, { code: "medenine", nom: "Médenine" }, { code: "tataouine", nom: "Tataouine" },
  { code: "gafsa", nom: "Gafsa" }, { code: "tozeur", nom: "Tozeur" }, { code: "kebili", nom: "Kébili" },
];

/** La liste lue en base, ou le secours si elle n'est pas arrivée. */
export function gouvernoratsOuSecours(lus: { code: unknown; nom_fr: unknown }[] | null | undefined): GouvernoratListe[] {
  const liste = (lus ?? []).filter((g) => typeof g.code === "string" && typeof g.nom_fr === "string").map((g) => ({ code: g.code as string, nom: g.nom_fr as string }));
  return liste.length ? liste : GOUVERNORATS_SECOURS;
}
