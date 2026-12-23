/* ============================================================================
   LE CONTACT CORRIGÉ — la base écrit tout, avant et après (« Hajer M., +216 98 …
   (reçoit : Zohra M., +216 55 …) », migration …_a_qui_on_livre) ; l'historique
   de la boutique, la page du client et l'e-mail n'en redisent que ce qui a bougé.
   Module pur : testé dans tests/unitaires/racine-1-contact-change.test.ts.
   ========================================================================== */

const lit = (x: string) => {
  const m = /^(.*?)(?: \(reçoit : (.*)\))?$/.exec(x)!;
  return { commande: m[1], recoit: m[2] ?? null };
};
const MEME = "la même personne";

/** Avant et après, réduits : seul celui qui reçoit a changé, ou seul qui commande ; sinon tout. */
export function contactQuiChange(avant: string, apres: string): { avant: string; apres: string } {
  const [a, b] = [lit(avant), lit(apres)];
  if (a.commande === b.commande && a.recoit !== b.recoit) return { avant: `reçoit : ${a.recoit ?? MEME}`, apres: `reçoit : ${b.recoit ?? MEME}` };
  if (a.recoit === b.recoit) return { avant: a.commande, apres: b.commande };
  return { avant, apres };
}

/** « avant → après », tel que l'historique l'a écrit : ce qui a bougé seulement. */
export function contactChange(texte: string): string {
  const [avant, apres, ...reste] = texte.split(" → ");
  if (!apres || reste.length) return texte;
  const x = contactQuiChange(avant, apres);
  return `${x.avant} → ${x.apres.replace(/^reçoit : /, "")}`;
}
