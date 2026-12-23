/* ============================================================================
   « PARTAGER MA BOUTIQUE » (components/console/PartagerBoutique.tsx) — le
   jour de l'ouverture, une commerçante cherchait son lien pour sa story
   Instagram (alpha, 23/12). Le message est prêt, elle le change si elle
   veut, et rien ne part sans elle.
   ========================================================================== */

/** « chez-nadia.tn » : l'adresse telle qu'on la dit, sans « https:// ». */
export function adresseDite(adresse: string): string {
  return adresse.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

export function messageDePartage(nom: string): string {
  return `La boutique ${nom} est en ligne\u00a0! Regardez les articles et commandez depuis votre téléphone.`;
}

/** Le message et le lien, comme ils se collent dans une conversation : le lien seul sur sa ligne s'y ouvre d'un doigt. */
export function messageEtLien(message: string, adresse: string): string {
  return [message.trim(), adresse].filter(Boolean).join("\n");
}
