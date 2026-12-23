import { t } from "./i18n";
import { formatePrix } from "./prix";

/* ============================================================================
   CE QUI SUIT LA COMMANDE, VU DU CLIENT (private.commande_pour_acheteur) — sa
   facture, ce que la boutique a changé, ce qu'il a dit et ce qu'elle lui a
   répondu, son échange. Les mêmes phrases dans « Mes commandes », au suivi
   sans compte et dans les e-mails.
   ========================================================================== */

/** La facture au nom d'une société : demandée ; faite (son numéro, SkanFact) ; remise. */
export type FactureDite = { societe: string; numero: string | null; remise_le: string | null };
export type Changement = { le: string; quoi: "adresse" | "articles" | "magasin"; avant?: string; apres?: string; total_avant?: number; total_apres?: number };
export type GenreDemande = "non_recue" | "retard" | "echange";
export type DemandeDite = {
  genre: GenreDemande; message: string | null; cree_le: string; traitee_le: string | null; issue: "acceptee" | "refusee" | null; reponse: string | null;
  piece: string | null; voulue: string | null; echange: string | null;
};
export type SuitesClient = {
  facture?: FactureDite | null;
  changements?: Changement[];
  demandes?: DemandeDite[];
  /** Ce que le client peut dire maintenant de sa commande. */
  peut_dire?: GenreDemande[];
  retractation_reponse?: string | null;
  /** L'échange, s'il se demande encore : jusqu'à quand, et les autres versions en stock de chaque ligne. */
  echange_possible?: { jusqu_a: string; versions: Record<string, { id: string; libelle: string }[]> } | null;
  /** Cette commande EST un échange : d'où vient la pièce, ce qu'il reste à rendre au livreur. */
  echange_de?: string | null;
  a_rendre?: { nom: string; libelle: string | null; quantite: number }[] | null;
  /** Les échanges faits sur cette commande. */
  echanges?: { numero: string; statut: string }[] | null;
};

const JOUR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Africa/Tunis" });
export const jourDit = (iso: string): string => JOUR.format(new Date(iso)).replace(/^1 /, "1er ");

/** « Facture n° F-2026-0012, au nom de Bâtiplus SARL : la boutique vous la remet. » */
export function phraseFacture(f: FactureDite): string {
  const x = t.suites.facture;
  return f.remise_le ? x.remise(f.numero, f.societe, jourDit(f.remise_le)) : f.numero ? x.faite(f.numero, f.societe) : x.demandee(f.societe);
}

/** Ce que la boutique a changé : « Adresse changée par la boutique le 28 décembre. Avant : … Total : 67,000 → 64,000 TND. » */
export function phraseChangement(c: Changement): string {
  const x = t.suites.changement;
  return [
    x.quoi[c.quoi](jourDit(c.le)),
    c.avant ? x.avant(c.avant) : null,
    c.total_avant !== undefined && c.total_apres !== undefined && c.total_avant !== c.total_apres ? x.total(formatePrix(c.total_avant), formatePrix(c.total_apres)) : null,
  ].filter(Boolean).join(" ");
}

/** Ce qu'il a dit, et où ça en est. */
export function phraseDemande(d: DemandeDite): string {
  const x = t.suites.demande;
  const le = jourDit(d.cree_le);
  if (d.genre === "echange") {
    const quoi = x.echange(d.piece ?? "", d.voulue, le);
    if (d.issue === "acceptee") return `${quoi} ${d.echange ? x.accepte(d.echange) : x.accepteSans}`;
    if (d.issue === "refusee") return `${quoi} ${x.refuse}`;
    return d.traitee_le ? quoi : `${quoi} ${x.attend}`;
  }
  return `${x[d.genre](le)}${d.traitee_le ? "" : ` ${x.attend}`}`;
}
