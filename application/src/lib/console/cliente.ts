import { typographie } from "@/lib/typographie";

/* ============================================================================
   UNE DÉMONSTRATION DEVIENT CLIENTE, SE REMPLIT ET SE VIDE (migration
   …_une_demonstration_devient_cliente) — ce que la fiche demande avant le
   geste, et ce qu'elle dit après (console N109, N113).
   ========================================================================== */

/** Ce que rend public.console_avant_cliente. */
export type AvantCliente = {
  prospects: { id: string; nom: string; ville: string | null }[];
  commandes: number; clients: number; avis: number;
  /** Le métier voulu pour elle : son préréglage, ou celui de son prospect. */
  metier: { code: string; nom: string } | null;
};

/** Ce que rend public.console_devient_cliente. */
export type DevenueCliente = { deja?: boolean; avant?: string; prospect?: string; hote?: string; videe?: Vidage; commandes?: number };
export type Vidage = { commandes?: number; clients?: number; avis?: number; produits?: number };

/** L'adresse d'une cliente ne dit pas « démonstration » : « demo-dar-zitouna » propose « dar-zitouna ». null : rien à changer. */
export function adresseSansDemo(slug: string): string | null {
  const net = slug.replace(/^demo-|-demo$/g, "");
  return net !== slug && net.length >= 2 ? net : null;
}

const compte = (n: number | undefined, un: string, plusieurs = `${un}s`) => (n ? `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}` : null);

/** « 140 commandes, 65 clients et 12 avis » ; null : elle n'a rien. */
export function activiteDite(v: Vidage): string | null {
  const l = [compte(v.commandes, "commande"), compte(v.clients, "client"), compte(v.avis, "avis", "avis")].filter((x): x is string => x !== null);
  return l.length ? (l.length > 1 ? `${l.slice(0, -1).join(", ")} et ${l[l.length - 1]}` : l[0]) : null;
}

/** Après le geste : ce qui vient de se passer, et la suite. */
export function clienteDite(r: DevenueCliente): string {
  if (r.deja) return "Cette boutique est déjà une boutique cliente.";
  const efface = r.videe ? activiteDite(r.videe) : null;
  return typographie([
    `Boutique cliente, en préparation : ${r.avant === "active" ? "sa vitrine vient de fermer au public" : "sa vitrine n'est pas ouverte au public"}.`,
    r.prospect ? `Prospect « ${r.prospect} » : gagné.` : null,
    r.hote ? `Son adresse est ${r.hote} ; l'ancienne y mène.` : null,
    efface ? `Effacé avec la démonstration : ${efface}.` : r.commandes ? `Elle garde ${compte(r.commandes, "commande")} de la démonstration, qui ${r.commandes > 1 ? "comptent" : "compte"} dans ses chiffres.` : null,
    "La suite : sa formule, son propriétaire, ses mentions légales. « Ouvrir la boutique », en haut de cette page, dit ce qui manque.",
  ].filter(Boolean).join(" "));
}

export function videeDite(v: Vidage, tout: boolean): string {
  const activite = activiteDite(v);
  if (!tout) return activite ? `Activité effacée : ${activite}. Son catalogue reste.` : "Elle n'avait aucune activité : rien n'a changé.";
  const l = [compte(v.produits, "article"), activite].filter(Boolean).join(", ");
  return typographie(`Démonstration vidée${l ? ` : ${l}` : ""}. Posez le préréglage de son métier ou prenez le catalogue d'une autre démonstration : c'est comme au premier jour.`);
}

/** Ce que rend public.console_sources_demonstration. */
export type SourceDemo = { id: string; slug: string; nom: string; nb_produits: number; rayons_communs: number; metier?: string | null; meme_metier?: boolean };

/** Les démonstrations à copier, rangées : d'abord celles de son métier. Rien n'est choisi d'office quand aucune n'en est
 *  (alpha, console N113 : la liste posait DEWALT à une épicerie fine). */
export function choixSources(sources: SourceDemo[], metier: string | null): { memes: SourceDemo[]; autres: SourceDemo[]; dit: string | null; dOffice: string } {
  const memes = sources.filter((s) => s.meme_metier);
  const autres = sources.filter((s) => !s.meme_metier);
  return {
    memes, autres,
    dit: memes.length ? null : metier ? `Aucune démonstration de ce métier (${metier}). Une autre peut dépanner : ses articles, ses photos et son accueil seront ceux d'un autre commerce.`
      : "On ne sait pas encore son métier : choisissez la démonstration la plus proche.",
    dOffice: memes[0]?.id ?? "",
  };
}

/** « DEWALT Tunisie · Outillage et quincaillerie · 209 articles ». */
export const sourceDite = (s: SourceDemo): string =>
  [s.nom, s.metier ?? null, compte(s.nb_produits, "article"), !s.meme_metier && s.rayons_communs ? `${s.rayons_communs} rayon${s.rayons_communs > 1 ? "s" : ""} en commun` : null].filter(Boolean).join(" · ");
