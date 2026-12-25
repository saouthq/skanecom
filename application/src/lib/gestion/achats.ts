/* ============================================================================
   LES ACHATS (réglage achats.suivi, migration 125200) — prix d'achat, marges,
   fournisseurs. Lisibles du propriétaire et de l'administrateur seulement :
   la base refuse les autres (private.achats_exige).

   Un prix d'achat est HT, un prix de vente TTC : la marge se compte hors taxe
   dès que le taux de TVA est connu (migration 134200) ; sinon sur le TTC,
   comme avant, et l'écran le dit.
   ========================================================================== */

import type { SupabaseClient } from "@supabase/supabase-js";
import { formateMontant } from "@/lib/prix";
import { millimes } from "@/lib/console/import";
import { enNombre } from "@/lib/gestion/mots";
import { htDe } from "@/lib/tva";
import { typographie } from "@/lib/typographie";

export type EtatAchats = { actif: boolean; lisible: boolean };

export async function etatAchats(sb: SupabaseClient, boutiqueId: string): Promise<EtatAchats> {
  const { data } = await sb.rpc("gestion_achats_etat", { p_boutique_id: boutiqueId });
  const e = (data ?? {}) as Partial<EtatAchats>;
  return { actif: Boolean(e.actif), lisible: Boolean(e.lisible) };
}

/** Ce que la boutique sait de sa TVA (gestion_tva_etat). */
export type EtatTva = { defaut: number | null; articles: number; avec_taux: number };

/** Elle ne s'en occupe pas : ni taux habituel, ni taux sur un seul article. On ne lui parle alors ni de HT, ni de
 *  TTC : ce qu'elle a payé, ce qu'elle vend (bêta, Slim S007). */
export const sansTva = (e: EtatTva | null | undefined): boolean => Boolean(e) && e!.defaut === null && e!.avec_taux === 0;
export async function boutiqueSansTva(sb: SupabaseClient, boutiqueId: string): Promise<boolean> {
  return sansTva((await sb.rpc("gestion_tva_etat", { p_boutique_id: boutiqueId })).data as EtatTva | null);
}

/** La marge en % du prix de vente (« 32 % »), ou null si l'on ne sait pas. */
export function tauxMarge(prixVente: number, cout: number | null | undefined): number | null {
  if (cout === null || cout === undefined || prixVente <= 0) return null;
  return Math.round(((prixVente - cout) / prixVente) * 1000) / 10;
}

/** La marge d'un article : hors taxe si son taux de TVA est connu, sinon sur son prix TTC (`surTtc`). */
export function margeArticle(prixTtc: number, cout: number | null | undefined, tva: number | null | undefined): { taux: number | null; surTtc: boolean } {
  const ht = htDe(prixTtc, tva);
  return { taux: tauxMarge(ht ?? prixTtc, cout), surTtc: ht === null };
}

export const libelleTaux = (t: number | null) => (t === null ? "—" : `${String(t).replace(".", ",")} %`);

/** `base` : ce que rapportent les ventes au coût connu, hors taxe quand leur taux l'est ; `…sans_tva` : combien ne le sont pas. */
export type MargeCommande = {
  ventes: number; ventes_couvertes: number; base: number; cout: number; marge: number;
  lignes: number; lignes_sans_cout: number; lignes_sans_tva: number;
};

export type Marges = {
  tva_defaut: number | null;
  mois: { mois: string; ventes: number; ventes_couvertes: number; base: number; sans_tva: number; cout: number; commandes: number }[];
  produits: { produit_id: string; produit: string; pieces: number; ventes: number; base: number; sans_tva: number; marge: number }[];
  stock: { valeur_achat: number; valeur_vente: number; valeur_vente_couverte: number; pieces: number; declinaisons_sans_cout: number };
};

export type Fournisseur = {
  id: string; nom: string; telephone: string | null; email: string | null; note: string | null;
  attendus: number; pieces_attendues: number; montant_attendu: number; recus: number;
  /** Les lignes attendues que `montant_attendu` ne compte pas : leur prix n'est pas écrit. */
  lignes_sans_prix: number;
};

export type AchatsArrivages = {
  fournisseurs: { id: string; nom: string }[];
  arrivages: Record<string, {
    fournisseur_id: string | null; fournisseur: string | null;
    reliquat_de: string | null; reliquat_de_nom: string | null;
    reliquat: { id: string; nom: string; statut: string; pieces: number } | null;
    prix: Record<string, number>;
    /** Un arrivage reçu : ce qui est vraiment entré en stock, par version, et ses prix corrigés depuis. */
    recues?: Record<string, number> | null;
    corrections?: { variante_id: string; avant: number | null; apres: number; le: string; par: string | null }[] | null;
  }>;
};

/** Un changement du prix d'achat d'une déclinaison (gestion_couts_historique) ; `apres` null : retiré. */
export type ChangementCout = {
  variante_id: string; avant: number | null; apres: number | null; le: string;
  provenance: "depart" | "saisie" | "grille" | "fichier" | "defait" | "arrivage" | "correction";
  arrivage: string | null; prix_arrivage: number | null;
  /** Une correction : ce que le bon disait avant elle ; null, il n'avait pas de prix. */
  prix_arrivage_avant?: number | null;
};
const ORIGINES: Record<ChangementCout["provenance"], string> = {
  depart: "connu avant cet historique", saisie: "saisi sur la fiche", grille: "saisie en série", fichier: "venu d'un fichier importé",
  defait: "import annulé", arrivage: "à la réception d'un arrivage",
  correction: "prix d'un arrivage corrigé",
};
/** D'où vient ce prix d'achat : « moyenne après l'arrivage « Décembre », à 41,200 la pièce ». */
export function origineCout(c: ChangementCout): string {
  if (c.provenance === "correction" && c.arrivage !== null && c.prix_arrivage !== null)
    return typographie(`arrivage « ${c.arrivage} » corrigé : ${ditCorrection(c.prix_arrivage_avant ?? null, c.prix_arrivage)}`);
  if (c.provenance !== "arrivage" || c.arrivage === null || c.prix_arrivage === null) return ORIGINES[c.provenance];
  return typographie(c.apres === c.prix_arrivage ? `prix de l'arrivage « ${c.arrivage} »` : `moyenne après l'arrivage « ${c.arrivage} », à ${formateMontant(c.prix_arrivage)} la pièce`);
}

/** « 17,500 au lieu de 175,000 » ; « 17,500, il n'avait pas de prix ». */
export const ditCorrection = (avant: number | null, apres: number): string =>
  `${formateMontant(apres)}${avant === null ? ", il n'avait pas de prix" : ` au lieu de ${formateMontant(avant)}`}`;

/* ---------------- UN PRIX QUI SURPREND ----------------
   À la réception, 175 tapé au lieu de 17,5 passait sans un mot : le prix moyen montait au-dessus du prix de vente
   (alpha, Mourad N100). La question se pose avant d'enregistrer, comme à l'inventaire. */
export type PrixTape = { nom: string; prix: number | null; connu: number | null | undefined; vente: number | null | undefined };

/** Le double ou la moitié du prix qu'on payait : une virgule oubliée le multiplie par dix, un gros rabais ne l'atteint pas.
 *  Au-dessus du prix de vente (hors taxe, comme le prix d'achat) : l'article se vendrait à perte. */
export function prixSurprenants(lignes: PrixTape[]): PrixTape[] {
  return lignes.filter(({ prix, connu, vente }) =>
    prix !== null && (Boolean(connu && (prix >= connu * 2 || prix * 2 <= connu)) || Boolean(vente && prix > vente)));
}
/** « tapé 175,000, d'habitude 17,012, vendu 22,521 HT ». */
export const ditPrixSurprenant = ({ prix, connu, vente }: PrixTape, ht = ""): string =>
  [`tapé ${formateMontant(prix ?? 0)}`, connu ? `d'habitude ${formateMontant(connu)}` : null,
   vente && prix !== null && prix > vente ? `vendu ${formateMontant(vente)}${ht}` : null].filter(Boolean).join(", ");

/** Le prix de vente hors taxe de chaque version, à comparer à ce qu'on tape ; rien si la base ne le donne pas. */
export async function ventesHt(sb: SupabaseClient, boutiqueId: string): Promise<Record<string, number>> {
  return ((await sb.rpc("gestion_prix_de_vente_ht", { p_boutique_id: boutiqueId })).data ?? {}) as Record<string, number>;
}

/** Ce que rend gestion_corriger_prix_arrivage, dit au commerçant. */
export type PrixCorriges = { nom: string; corriges: number; moyens: number; repris: number; ventes: number; reliquat: number };
export function ditPrixCorriges(r: PrixCorriges): string {
  const pluriel = r.corriges > 1;
  return typographie([
    `« ${r.nom} » : ${pluriel ? `${enNombre(r.corriges)} prix corrigés` : "prix corrigé"}.`,
    r.moyens ? "Le prix d'achat moyen et la marge suivent." : null,
    r.repris ? (r.repris === r.corriges
      ? `Le prix d'achat ${pluriel ? "de ces articles" : "de l'article"} a été écrit à la main depuis : il ne change pas.`
      : `${r.repris > 1 ? `${enNombre(r.repris)} articles ont` : "Un article a"} un prix d'achat écrit à la main depuis : il ne change pas.`) : null,
    r.ventes ? `${r.ventes > 1 ? `${enNombre(r.ventes)} ventes faites depuis prennent` : "Une vente faite depuis prend"} le bon coût ; les mois passés ne bougent pas.` : null,
    r.reliquat ? "Le reliquat attendu prend le même prix." : null,
  ].filter(Boolean).join(" "));
}

/** Ce que vaut une liste d'articles au prix d'achat, et combien n'en ont pas : « Commande de 90,000 » taisait
 *  trente-trois articles sans prix (alpha, Nadia N111). */
export function montantAchat(lignes: { quantite: number; prix: number | null | undefined }[]): { montant: number; sans_prix: number } {
  const connues = lignes.filter((l) => l.prix !== null && l.prix !== undefined);
  return { montant: connues.reduce((t, l) => t + l.prix! * l.quantite, 0), sans_prix: lignes.length - connues.length };
}

/** « sans compter 33 articles dont le prix d'achat n'est pas écrit » ; rien, si tous en ont un. */
export const sansCompter = (n: number): string =>
  n === 0 ? "" : `sans compter ${n > 1 ? `${enNombre(n)} articles` : "un article"} dont le prix d'achat n'est pas écrit`;

/** Un bon pointé : les pièces reçues, ce qui manque, leur valeur au prix tapé (`connu` : le prix d'achat qu'on avait déjà). */
export function sommeRecue(lignes: { annoncee: number; recue: number; prix: number | null; connu: number | null }[]) {
  const recues = lignes.filter((l) => l.recue > 0);
  const prixDe = (l: (typeof lignes)[number]) => l.prix ?? l.connu;
  return {
    pieces: recues.reduce((t, l) => t + l.recue, 0),
    manque: lignes.reduce((t, l) => t + Math.max(0, l.annoncee - l.recue), 0),
    montant: recues.reduce((t, l) => t + (prixDe(l) ?? 0) * l.recue, 0),
    sans_prix: recues.filter((l) => prixDe(l) === null).length,
  };
}

/** Les prix d'achat tapés dans un formulaire (`p:<version>`) : un champ vide dit « sans prix » ; null, l'un est illisible.
 *  `seulement` : ces versions-là ; un prix commencé en face d'un article pas reçu n'arrête pas les autres. */
export function prixTapes(f: FormData, seulement?: string[]): { variante_id: string; prix_achat: number | null }[] | null {
  const lus = [...f.entries()].filter(([cle]) => cle.startsWith("p:") && (!seulement || seulement.includes(cle.slice(2)))).map(([cle, brut]) => ({ variante_id: cle.slice(2), prix_achat: millimes(String(brut)) }));
  return lus.some((l) => Number.isNaN(l.prix_achat ?? 0)) ? null : lus;
}
/** Les prix à corriger d'un bon reçu, chacun avec celui que l'écran montrait (« a:… ») : pas touché, il ne part pas ; corrigé
 *  entre-temps par quelqu'un d'autre, la base le refuse au lieu de remettre l'ancien. Null : un prix ne se lit pas. */
export function prixCorriges(f: FormData): { variante_id: string; prix_achat: number; avant?: number | null }[] | null {
  return prixTapes(f)?.flatMap(({ variante_id, prix_achat }) => {
    const montre = f.get(`a:${variante_id}`);
    const avant = montre === null ? undefined : millimes(String(montre));
    return prix_achat === null || prix_achat === avant ? [] : [{ variante_id, prix_achat, ...(avant === undefined ? {} : { avant }) }];
  }) ?? null;
}

const MESSAGES: Record<string, string> = {
  role: "Seuls le propriétaire et l'administrateur voient et changent les prix d'achat.",
  coupe: "Le suivi des achats est coupé : allumez-le dans Réglages → Stock et achats.",
  prix_achat: "Prix d'achat illisible : écrivez par exemple 120,500.",
  nom: "Le nom du fournisseur : de 2 à 80 caractères.",
  double: "Un fournisseur porte déjà ce nom.",
  introuvable: "Ce fournisseur n'existe plus.",
  fournisseur: "Ce fournisseur n'existe plus.",
  etat: "Cet arrivage est déjà reçu ou annulé.",
};
export function messageAchats(indice: string | undefined, brut: string): string {
  return (indice && MESSAGES[indice]) || brut;
}

/** Ce que le formulaire d'un arrivage reçoit avec le suivi des achats (sinon undefined : il n'en parle pas). */
export async function achatsPourArrivage(sb: SupabaseClient, boutiqueId: string, arrivageId?: string) {
  const etat = await etatAchats(sb, boutiqueId);
  if (!etat.lisible) return undefined;
  const [{ data: a }, { data: c }, horsTva] = await Promise.all([
    sb.rpc("gestion_arrivages_achats", { p_boutique_id: boutiqueId }),
    sb.rpc("gestion_couts", { p_boutique_id: boutiqueId }),
    boutiqueSansTva(sb, boutiqueId),
  ]);
  const achats = a as AchatsArrivages | null;
  const ici = arrivageId ? achats?.arrivages[arrivageId] : undefined;
  return {
    fournisseurs: achats?.fournisseurs ?? [],
    fournisseur_id: ici?.fournisseur_id ?? null,
    prix: ici?.prix ?? {},
    couts: (c ?? {}) as Record<string, number | null>,
    sans_tva: horsTva,
  };
}
