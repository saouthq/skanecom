import type { Role } from "@/lib/console/session";
import type { Reglement } from "@/lib/reglement";
import type { Du } from "@/lib/gestion/reglements";
import type { Magasin } from "@/lib/commande";
import type { ChoixLieu } from "@/lib/gestion/lieux";
import type { IdentiteLegale } from "@/lib/legal";
import type { DevisImprime, VendeurDevis } from "@/components/FeuilleDevis";
import { lisReglement } from "@/lib/reglement";
import { millimes } from "@/lib/console/import";
import { formateMontant } from "@/lib/prix";
import { htDe } from "@/lib/tva";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LES DEVIS AU BACKOFFICE (module devis) — types, libellés et messages des
   écrans (supabase/migrations/…_devis.sql).
   ========================================================================== */

export type StatutDevis = "demande" | "envoye" | "accepte" | "refuse" | "annule" | "expire";
export type FiltreDevis = "a_chiffrer" | "envoyes" | "acceptes" | "clos";

export const FILTRES_DEVIS: { cle: FiltreDevis; libelle: string; vide: string }[] = [
  { cle: "a_chiffrer", libelle: "À chiffrer", vide: "Rien à chiffrer. Les demandes arrivent du panier de la boutique en ligne (« Demander un devis ») ; les vôtres se font ici, avec «\u00a0Nouveau devis\u00a0»." },
  { cle: "envoyes", libelle: "Envoyés", vide: "Aucun devis en attente de la réponse du client." },
  { cle: "acceptes", libelle: "Acceptés", vide: "Aucun devis accepté pour le moment." },
  { cle: "clos", libelle: "Refusés, annulés, expirés", vide: "Rien ici." },
];

export type LigneListeDevis = {
  numero: string;
  statut: StatutDevis;
  cree_le: string;
  envoye_le: string | null;
  valide_jusqu_au: string | null;
  clos_le: string | null;
  message: string | null;
  client: { id: string; nom: string | null; raison_sociale: string | null; telephone: string };
  /** « equipe » : fait à la main ; un brouillon tant qu'il n'est pas envoyé. */
  origine: "client" | "equipe";
  frais_livraison_millimes: number | null;
  articles: number;
  pieces: number;
  catalogue_millimes: number;
  total_millimes: number | null;
  commande: string | null;
};

export type ListeDevis = {
  filtre: FiltreDevis;
  actif: boolean;
  compteurs: Record<FiltreDevis, number>;
  /** Combien de devis sous ce filtre (la liste en rend une page). */
  total: number;
  devis: LigneListeDevis[];
};

export type LigneDevisGestion = {
  id: string;
  produit_nom: string;
  variante_libelle: string | null;
  sku: string | null;
  quantite: number;
  prix_catalogue_millimes: number;
  prix_actuel_millimes: number;
  prix_pro_millimes: number | null;
  prix_devis_millimes: number | null;
  stock: number;
  /** Où sont ses pièces (null : un seul lieu) ; ce qui en est attendu. */
  lieux: { nom: string; quantite: number }[] | null;
  attendu: { nom: string; date_prevue: string; quantite: number }[];
  /** Le prix d'achat hors taxe : à la direction, si la boutique suit ses achats. */
  achat_millimes: number | null;
  quantite_min: number;
  en_vente: boolean;
  variante_id: string;
  produit_id: string;
  /** Le taux de TVA de l'article, à défaut celui de la boutique (null : aucun des deux). */
  tva: number | null;
};

/** Le tarif de livraison d'une boutique qui a le même partout, et son seuil de gratuité (0 : aucun). */
export type TarifUnique = { frais_millimes: number; seuil_millimes: number };
/** Les « frais habituels » d'une liste en cours d'écriture ; null : ils dépendent du gouvernorat, ou la liste est vide. */
export const fraisHabituels = (tarif: TarifUnique | null | undefined, articles: number): number | null =>
  !tarif || articles <= 0 ? null : tarif.seuil_millimes > 0 && articles >= tarif.seuil_millimes ? 0 : tarif.frais_millimes;
/** Les frais que le client lira : fixés dans le devis, sinon connus d'avance. */
export const fraisDuDevis = (d: Pick<FicheDevis, "frais_livraison_millimes" | "frais_prevus_millimes">): number | null => d.frais_livraison_millimes ?? d.frais_prevus_millimes ?? null;

export type FicheDevis = {
  numero: string;
  statut: StatutDevis;
  version: string;
  cree_le: string;
  envoye_le: string | null;
  valide_jusqu_au: string | null;
  clos_le: string | null;
  envoye_par: string | null;
  message: string | null;
  note: string | null;
  motif: string | null;
  frais_livraison_millimes: number | null;
  /** Non fixés dans le devis, mais connus : le tarif unique, ou ceux de sa commande. */
  frais_prevus_millimes?: number | null;
  tarif?: TarifUnique | null;
  tva_livraison: number | null;
  total_millimes: number | null;
  commande: string | null;
  origine: "client" | "equipe";
  cree_par: string | null;
  a_moi: boolean | null;
  /** La direction, et la boutique suit ses achats : la marge se lit. */
  marge: boolean;
  reglement: Reglement | null;
  accord: { le: string; par: "client" | "equipe" } | null;
  /** Le lien du client (à la direction, devis envoyé). */
  jeton: string | null;
  vitrine_ouverte: boolean;
  /** Comment la commande peut partir, tant que l'accord reste à noter : le retrait, ses magasins, ses lieux de vente. */
  remise: { retrait: Magasin | null; magasins: Magasin[] | null; lieux: ChoixLieu[] | null } | null;
  client: {
    id: string; nom: string | null; raison_sociale: string | null; matricule_fiscal: string | null; email: string | null; telephone: string;
    commandes: number; refus: number; niveau_risque: string; pro: string | null; compte: boolean; note: string | null;
    echeance: boolean; reglement: Reglement | null; du: Du | null; adresse: LivraisonDevis | null;
  };
  lignes: LigneDevisGestion[];
  journal: EntreeJournal[];
};
/** L'adresse de sa dernière livraison. */
export type LivraisonDevis = { ligne1?: string | null; ligne2?: string | null; ville?: string | null; gouvernorat?: string | null; code_postal?: string | null };
export type EntreeJournal = {
  le: string; action: string; auteur: string | null;
  /** `articles` depuis …_devis_a_la_main : `total` compte alors le transport ; avant, non. */
  apres: { total?: number; articles?: number; frais?: number | null; motif?: string | null; par?: string; commande?: string; client?: string } | null;
};

/** Le catalogue d'où l'on compose un devis (gestion_devis_catalogue). */
export type VersionDevis = {
  id: string; sku: string; libelle: string | null; stock: number; prix_millimes: number; quantite_min: number; image: string | null;
  prix_pro_millimes: number | null; achat_millimes: number | null;
};
export type ProduitDevis = { id: string; nom: string; marque: string | null; image: string | null; tva: number | null; variantes: VersionDevis[] };
export type CatalogueDevis = {
  direction: boolean; marge: boolean; pro: boolean; echeance: boolean; tva_livraison: number | null; tarif?: TarifUnique | null; verification: string | null; statut: string;
  produits: ProduitDevis[];
};
/** Un client trouvé (gestion_chercher_client). */
export type ClientTrouve = {
  id: string; nom: string | null; raison_sociale: string | null; telephone: string; email: string | null; compte: boolean;
  /** Trouvé par le numéro d'une de ses commandes, pas par le sien. */
  autre_telephone?: string | null;
  nb_commandes: number; nb_refus: number; niveau_risque: "normal" | "surveille" | "bloque"; pro: string | null; reglement: Reglement | null; du: Du | null;
};

export const LIBELLES_STATUT_DEVIS: Record<StatutDevis, string> = {
  demande: "À chiffrer",
  envoye: "Envoyé",
  accepte: "Accepté",
  refuse: "Refusé par le client",
  annule: "Annulé",
  expire: "Expiré",
};

export const CLASSES_STATUT_DEVIS: Record<StatutDevis, string> = {
  demande: "ui-etat ui-etat-point ui-etat-ambre",
  envoye: "ui-etat ui-etat-point ui-etat-violet",
  accepte: "ui-etat ui-etat-point ui-etat-vert",
  refuse: "ui-etat",
  annule: "ui-etat",
  expire: "ui-etat ui-etat-rouge",
};

/** « À chiffrer » pour la demande d'un client, « Brouillon » pour un devis que l'équipe prépare. */
export const libelleStatutDevis = (d: { statut: StatutDevis; origine: string }) =>
  d.statut === "demande" && d.origine === "equipe" ? "Brouillon" : LIBELLES_STATUT_DEVIS[d.statut];

/** Qui chiffre, envoie et annule un devis : c'est un prix. */
export const PEUT_CHIFFRER: Role[] = ["proprietaire", "admin"];
/** Qui prépare une liste (aux prix proposés) et note l'accord d'un client : la direction, et la personne aux appels. */
export const PEUT_PREPARER: Role[] = ["proprietaire", "admin", "confirmateur"];

/* ---- Les prix ------------------------------------------------------------- */

/** Une remise sur un prix : au millime, ou arrondie à 100 millimes ; `exact` si l'arrondi a changé le prix (57,000 − 2,5 % = 55,575 → 55,600). */
export function prixRemise(prix: number, remise: number, arrondir: boolean): { prix: number; exact: number | null } {
  const exact = Math.round(prix * (1 - remise / 100));
  const p = arrondir ? Math.round(exact / 100) * 100 : exact;
  return { prix: p, exact: p === exact ? null : exact };
}

export type MargeDevis = { base: number; cout: number; marge: number; sansAchat: number; sansTva: number; lignes: number };
/** La marge d'un devis, hors taxe, comme celle d'une commande (gestion_marge_commande) : sur les lignes au prix d'achat connu. */
export function margeDevis(lignes: { prix: number; quantite: number; achat: number | null; tva: number | null }[]): MargeDevis {
  const m = { base: 0, cout: 0, marge: 0, sansAchat: 0, sansTva: 0, lignes: lignes.length };
  for (const l of lignes) {
    if (l.achat === null) { m.sansAchat += 1; continue; }
    const ht = htDe(l.prix * l.quantite, l.tva);
    if (ht === null) m.sansTva += 1;
    m.base += ht ?? l.prix * l.quantite;
    m.cout += l.achat * l.quantite;
  }
  m.marge = m.base - m.cout;
  return m;
}

/* ---- Le formulaire (FormDevis.tsx) ----------------------------------------- */

export type DevisEcrit = {
  lignes: { variante_id: string; quantite: number; prix_millimes: number | null }[];
  options: { frais: number | null; validite_jours: number; note: string | null; reglement: Reglement | null };
  envoyer: boolean;
  version: string | null;
};

/** Un devis tel qu'il est tapé : `l:<version>` sa quantité, `prix:<version>` son prix ; ou ce qu'il faut corriger. */
export function lisDevis(f: { get(cle: string): unknown; entries(): Iterable<[string, unknown]> }): DevisEcrit | { erreur: string } {
  const t = (cle: string) => String(f.get(cle) ?? "").trim();
  const lignes: DevisEcrit["lignes"] = [];
  for (const [cle, brut] of f.entries()) {
    if (!cle.startsWith("l:")) continue;
    const variante_id = cle.slice(2);
    const quantite = Number(String(brut).replace(/\s/g, ""));
    if (!Number.isInteger(quantite) || quantite <= 0) return { erreur: "Une quantité est illisible : un nombre de pièces, une au moins." };
    const prix = t(`prix:${variante_id}`);
    const m = prix ? millimes(prix) : null;
    if (Number.isNaN(m)) return { erreur: "Un prix est illisible : écrivez par exemple 170,000." };
    lignes.push({ variante_id, quantite, prix_millimes: m });
  }
  if (!lignes.length) return { erreur: "Ajoutez au moins un article au devis." };
  const mode = t("frais_mode");
  let frais: number | null = mode === "offerte" ? 0 : null;
  if (mode === "montant") {
    frais = millimes(t("frais"));
    if (frais === null || Number.isNaN(frais)) return { erreur: "Le transport est illisible : écrivez par exemple 15,000, ou choisissez « Offert »." };
  }
  return {
    lignes, envoyer: t("envoyer") === "1", version: t("version") || null,
    options: { frais, validite_jours: Number.parseInt(t("validite"), 10) || 15, note: t("note") || null, reglement: lisReglement(f) },
  };
}

/* ---- Ce qui manque --------------------------------------------------------- */

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "UTC" });
export const jourDevis = (iso: string) => JOUR.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
const s = (n: number) => (n > 1 ? "s" : "");

type AvecStock = { quantite: number; stock: number; lieux?: { nom: string; quantite: number }[] | null; attendu?: { nom: string; date_prevue: string; quantite: number }[] };
/** Combien de pièces il manque pour servir la ligne. */
export const manqueDe = (l: { quantite: number; stock: number }) => Math.max(0, l.quantite - Math.max(0, l.stock));

/** « 10 en stock (Sfax 6, Gabès 4). 50 attendues vers le 4 janvier. » : où est ce qu'on a, quand vient le reste. */
export function phraseStock(l: AvecStock): string {
  const ou = l.lieux?.length ? ` (${l.lieux.map((x) => `${x.nom} ${x.quantite}`).join(", ")})` : "";
  const venir = (l.attendu ?? []).map((a) => `${a.quantite} attendue${s(a.quantite)} vers le ${jourDevis(a.date_prevue)}`).join(", ");
  return `${l.stock > 0 ? `${l.stock} en stock${ou}` : "Rien en stock"}. ${venir ? `${venir}.` : "Rien d'attendu."}`;
}

/** Le rappel au moment d'envoyer : combien de pièces, sur combien d'articles ; null si tout y est. */
export function rappelManque(lignes: { quantite: number; stock: number }[]): string | null {
  const manquent = lignes.map(manqueDe).filter((n) => n > 0);
  if (!manquent.length) return null;
  const n = manquent.reduce((t, x) => t + x, 0);
  return `Il manque ${n} pièce${s(n)} sur ${manquent.length} article${s(manquent.length)}. Vous pouvez envoyer le devis : accepté, ce qui est en stock est mis de côté et la commande attend le reste avant de partir. Dites-le dans le mot au client.`;
}

/** De quoi le dire au client, dans le mot du devis : « 50 × Gaine 25 mm arrivent vers le 4 janvier. » */
export function motAttente(l: AvecStock & { nom: string }): string | null {
  const n = manqueDe(l);
  const a = l.attendu?.[0];
  return n && a ? `${n} × ${l.nom} : arrivée prévue vers le ${jourDevis(a.date_prevue)}.` : null;
}

/* ---- La feuille (components/FeuilleDevis.tsx) ------------------------------- */

/** Qui vend, sur la feuille : l'identité légale de la boutique. */
export function vendeurDevis(id: IdentiteLegale, juridique: string | null, logo: VendeurDevis["logo"] = null): VendeurDevis {
  return { nom: id.nom, raison: juridique, adresse: id.adresse, telephone: id.telephone, email: id.email, matricule: id.matriculeFiscal, logo };
}
/** La fiche du backoffice → la feuille ; la date est celle de l'envoi, sinon celle où il a été commencé. */
export function imprimeDevis(d: FicheDevis): DevisImprime {
  return {
    numero: d.numero, date: d.envoye_le ?? d.cree_le, valide: d.valide_jusqu_au, note: d.note, frais: fraisDuDevis(d), tvaLivraison: d.tva_livraison,
    reglement: d.reglement ?? d.client.reglement,
    client: { nom: d.client.nom, raison_sociale: d.client.raison_sociale, matricule_fiscal: d.client.matricule_fiscal, telephone: d.client.telephone, email: d.client.email },
    lignes: d.lignes.map((l) => ({ id: l.id, nom: l.produit_nom, libelle: l.variante_libelle, sku: l.sku, quantite: l.quantite, prix: l.prix_devis_millimes ?? 0, tva: l.tva })),
  };
}

/* ---- Le lien, les messages, le journal -------------------------------------- */

/** L'adresse du devis pour le client : /devis/<jeton> sur sa vitrine. */
export const lienDevis = (vitrine: string | null, jeton: string | null) => (vitrine && jeton ? `${vitrine.replace(/\/$/, "")}/devis/${jeton}` : null);

/** Le message WhatsApp prêt : le total, la validité, le lien (sinon, où le retrouver). */
export function messageDevisPret(d: { numero: string; articles: number; frais: number | null; valide: string }, qui: { prenom: string; boutique: string }, lien: string | null): string {
  return `Bonjour${qui.prenom ? ` ${qui.prenom}` : ""}, ici ${qui.boutique}. Votre devis ${d.numero} est prêt : ${formateMontant(d.articles + (d.frais ?? 0))} TND${d.frais === null ? " (plus la livraison)" : d.frais > 0 ? ", livraison comprise" : ""}, valable jusqu'au ${jourDevis(d.valide)}. `
    + (lien ? `Pour le lire, l'accepter ou le refuser, sans compte : ${lien}` : "Vous le retrouvez dans « Mes commandes » sur notre boutique en ligne.");
}

/** Le plus récent d'abord ; commencé et envoyé du même geste, « commencé » passe dessous. */
export const ordreJournal = (journal: EntreeJournal[]) =>
  [...journal].sort((a, b) => b.le.localeCompare(a.le) || Number(a.action === "devis.creer") - Number(b.action === "devis.creer"));

/** Par où le devis est parti (lib/courriels/devis.ts). */
export type Envoi = "parti" | "sans_adresse" | "echec" | "fermee";
/** Ce qu'on lit après « Envoyer » : par où il est parti, et ce qui reste à faire. */
export function phraseEnvoi(envoi: Envoi, email: string | null): string {
  if (envoi === "parti") return `Devis envoyé par e-mail à ${email}. Le message WhatsApp est prêt aussi, avec le lien.`;
  if (envoi === "echec") return `Devis prêt, mais l'e-mail à ${email} n'est pas parti : envoyez-lui le lien par WhatsApp, le message est prêt.`;
  if (envoi === "fermee") return "Devis prêt. Votre boutique en ligne n'est pas encore ouverte : le lien ne s'ouvrira qu'avec elle. En attendant, imprimez-le ou donnez les prix au téléphone.";
  return "Devis prêt. Pas d'adresse e-mail pour ce client : envoyez-lui le lien par WhatsApp, le message est prêt.";
}

/** Une ligne du journal d'un devis : ce qui s'est passé, avec le vrai total (transport compris). */
export function direJournal(j: Pick<EntreeJournal, "action" | "apres">): string {
  const a = j.apres ?? {};
  switch (j.action) {
    case "devis.creer": return "Devis commencé";
    case "devis.envoyer": {
      const total = a.articles === undefined ? (a.total ?? 0) + (a.frais ?? 0) : (a.total ?? 0);
      return `Envoyé : ${formateMontant(total)} TND${a.frais ? `, dont ${formateMontant(a.frais)} de livraison` : a.frais === null ? ", plus la livraison" : ""}`;
    }
    case "devis.accord":
      return `${a.par === "client" ? "Accepté par le client" : "Accord du client noté"}${a.commande ? ` : commande ${a.commande}` : ""}`;
    case "devis.refus": return `Refusé par le client${a.motif ? ` : ${a.motif}` : ""}`;
    default: return `Annulé${a.motif ? ` : ${a.motif}` : ""}`;
  }
}

export function messageDevis(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle dans l'équipe ne permet pas ce geste : un devis engage un prix, il revient à la direction.";
    case "change":
      return "Le devis a changé entre-temps (un collègue) : il est à jour ci-dessous, vérifiez avant de recommencer.";
    case "module":
      return "Le module des devis n'est pas actif pour cette boutique.";
    case "panier":
    case "telephone":
    case "client":
    case "nom":
    case "bloque":
    case "raison_sociale":
    case "envoye":
    case "expire":
      return `${message}.`;
    case "reglement_pro":
      return "Le chèque, le virement et l'échéance sont pour les comptes professionnels ouverts : ouvrez le sien d'abord, sur sa fiche.";
    default:
      return message;
  }
}
