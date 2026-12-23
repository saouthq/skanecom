import { attendOuverture } from "@/lib/maintenance";
import { decoupe, type Decoupe, type Offre } from "./formules";
import { totauxContrat, type ContratSkanFact } from "./skanfact";

/* ============================================================================
   CE QUI SERA FACTURÉ LE MOIS PROCHAIN (public.console_echeances, confronté
   aux contrats de SkanFact) — pour chaque boutique cliente : ce qui part, ce
   qu'elle devrait payer, et ce qui cloche. « 4 boutiques sur 4 comptent »,
   disait Revenus, quand une seule avait un contrat : les trois autres
   n'auraient pas été facturées, sans que rien le dise (alpha, 28/12).
   ========================================================================== */

export type Echeance = {
  id: string; slug: string; nom: string; statut: string; offre: Offre | null;
  /** Le mot de sa page d'attente, si sa vitrine en montre une. */
  attente: string | null;
  premiere_le: string | null;
  client: string | null; raison_sociale: string | null; contrat: string | null;
  prochaine_le: string | null; periode: Offre["periode"];
};

export type LigneFacture = {
  slug: string; nom: string;
  /** « part » : une facture partira ; « brouillon » : à émettre à la main ; « manque » : elle devrait payer, rien ne
   *  part ; « rien » : rien à facturer ce mois-ci, et c'est normal. */
  genre: "part" | "brouillon" | "manque" | "rien";
  le: string | null;
  montant: Decoupe | null;
  etat: string;
  /** Ce qui cloche, et où le régler. */
  souci: string | null;
  href: string;
};

const PAS = { mois: 1, trimestre: 3, annee: 12 } as const;
/** « 2026-12 » → « 2027-01 » (ou le mois d'avant, `pas` négatif). */
export function moisVoisin(mois: string, pas = 1): string {
  const [a, m] = mois.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + pas, 1)).toISOString().slice(0, 7);
}

/** Le jour de l'échéance d'un contrat dans ce mois, ou null : on avance de période en période depuis la prochaine. */
export function echeanceDansLeMois(prochaine: string, periode: keyof typeof PAS, jour: number, mois: string): string | null {
  let m = prochaine.slice(0, 7);
  if (m === mois) return prochaine.slice(0, 10);
  for (let i = 0; m < mois && i < 600; i++) m = moisVoisin(m, PAS[periode]);
  if (m !== mois) return null;
  const [a, mm] = m.split("-").map(Number);
  const dernier = new Date(Date.UTC(a, mm, 0)).getUTCDate();
  return `${m}-${String(Math.min(jour, dernier)).padStart(2, "0")}`;
}

/** Le contrat facture-t-il ce qu'on a convenu ? On compare le montant convenu : le hors taxe, ou le tout compris. */
export const auPrixConvenu = (t: Decoupe, o: Pick<Offre, "prix" | "ttc" | "ttc_fixe">): boolean => (o.ttc_fixe ? t.ttc === o.ttc : t.ht === o.prix);

/** `contrats` null : SkanFact ne répond pas ; on dit alors ce que la console sait déjà. */
export function factureDuMois(b: Echeance, contrats: ContratSkanFact[] | null, mois: string): LigneFacture {
  const facturation = `/boutiques/${b.slug}/facturation`;
  const du = b.offre?.prix ? decoupe(b.offre.prix, b.offre.ttc ?? null) : null;
  const ligne = (x: Partial<LigneFacture> & Pick<LigneFacture, "genre" | "etat">): LigneFacture =>
    ({ slug: b.slug, nom: b.nom, le: null, montant: null, souci: null, href: facturation, ...x });
  const attend = b.statut === "active" && attendOuverture(b.attente);
  const ouverte = b.statut === "active" && !attend;
  const pourquoiPas = b.statut === "fermee" ? "Boutique fermée" : b.statut === "suspendue" ? "Boutique suspendue" : ouverte ? "" : "Pas encore ouverte";
  // Rien de convenu pour ce mois-ci : la première facture est plus tard.
  const plusTard = !b.contrat && b.premiere_le !== null && b.premiere_le.slice(0, 7) > mois;

  const k = b.contrat && contrats ? contrats.find((x) => x.id === b.contrat) ?? null : null;
  if (b.contrat && contrats && !k) {
    return ligne({ genre: ouverte && du ? "manque" : "rien", montant: ouverte ? du : null, etat: "Contrat introuvable", souci: "Le contrat suivi n'existe plus dans SkanFact : refaites-le." });
  }
  const actif = k ? k.actif : Boolean(b.contrat && b.prochaine_le);
  const prochaine = k ? k.prochaine.slice(0, 10) : b.prochaine_le;
  if (b.contrat && actif && prochaine) {
    const periode = k?.periode ?? b.periode ?? "mois";
    const le = echeanceDansLeMois(prochaine, periode, k?.jour ?? Number(prochaine.slice(8, 10)), mois);
    if (!le) return ligne({ genre: "rien", etat: "Pas d'échéance ce mois-ci" });
    const t = k ? totauxContrat(k) : null;
    const base = { le, montant: t ?? du, genre: k && !k.emettreSeul ? "brouillon" as const : "part" as const, etat: k && !k.emettreSeul ? "Brouillon à émettre dans SkanFact" : "Part d'elle-même" };
    if (!ouverte) return ligne({ ...base, souci: `${pourquoiPas}, mais son contrat court toujours : suspendez-le si elle ne doit plus payer.` });
    if (k?.refus) return ligne({ ...base, souci: `SkanFact a refusé la dernière : ${k.refus.motif}` });
    if (periode === "mois" && t && b.offre && du && !auPrixConvenu(t, b.offre)) {
      return ligne({ ...base, souci: "Le contrat ne facture pas le prix convenu : changez l'un ou l'autre." });
    }
    return ligne(base);
  }
  if (!ouverte) return ligne({ genre: "rien", etat: `${pourquoiPas} : rien ne part`, href: `/boutiques/${b.slug}` });
  if (!b.offre || b.offre.prix === null) return ligne({ genre: "manque", etat: "Aucun prix fixé", souci: "Ouverte sans prix : fixez-le, ou choisissez sa formule.", href: `/boutiques/${b.slug}/droits` });
  if (!du) return ligne({ genre: "rien", etat: "Gratuite" });
  if (plusTard) return ligne({ genre: "rien", le: b.premiere_le, etat: "Première facture convenue plus tard" });
  if (b.contrat) return ligne({ genre: "manque", montant: du, etat: "Contrat suspendu", souci: "Ouverte et payante, mais son contrat est suspendu : reprenez-le." });
  if (!b.client) return ligne({ genre: "manque", montant: du, etat: "Aucun client relié", souci: "Rien ne partira : reliez-la à son client SkanFact, puis créez son abonnement." });
  return ligne({ genre: "manque", montant: du, etat: "Aucun contrat", souci: "Rien ne partira : créez son abonnement dans Facturation." });
}

const additionne = (l: LigneFacture[]): Decoupe => l.reduce((s, x) => ({
  ht: s.ht + (x.montant?.ht ?? 0), tva: s.tva + (x.montant?.tva ?? 0), arrondi: s.arrondi + (x.montant?.arrondi ?? 0), ttc: s.ttc + (x.montant?.ttc ?? 0),
}), { ht: 0, tva: 0, arrondi: 0, ttc: 0 });

export function facturesDuMois(boutiques: Echeance[], contrats: ContratSkanFact[] | null, mois: string) {
  const rang = { manque: 0, part: 1, brouillon: 1, rien: 2 } as const;
  const lignes = boutiques.map((b) => factureDuMois(b, contrats, mois))
    .sort((a, b) => Number(Boolean(b.souci)) - Number(Boolean(a.souci)) || rang[a.genre] - rang[b.genre] || a.nom.localeCompare(b.nom, "fr"));
  const partent = lignes.filter((l) => l.genre === "part" || l.genre === "brouillon");
  const manquent = lignes.filter((l) => l.genre === "manque");
  return { lignes, partent: { n: partent.length, ...additionne(partent) }, manquent: { n: manquent.length, ...additionne(manquent) }, soucis: lignes.filter((l) => l.souci).length };
}
