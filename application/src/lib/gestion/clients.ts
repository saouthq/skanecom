import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/console/session";
import type { Du } from "@/lib/gestion/reglements";
import { telephoneLisible } from "@/lib/gestion/libelles";

/* ============================================================================
   LES CLIENTS AU BACKOFFICE — types, libellés et petits outils des écrans
   (supabase/migrations/…_gestion_clients.sql).
   ========================================================================== */

export const FILTRES_CLIENTS = [
  { cle: "tous", libelle: "Tous", vide: "Aucun client pour le moment : ils arrivent avec les premières commandes." },
  { cle: "fideles", libelle: "Fidèles", vide: "Aucun client n'a encore été livré deux fois." },
  { cle: "refus", libelle: "Avec refus", vide: "Aucun client n'a refusé de colis." },
  { cle: "surveilles", libelle: "Surveillés", vide: "Aucun client surveillé." },
  { cle: "bloques", libelle: "Bloqués", vide: "Aucun client bloqué." },
] as const;
export type FiltreClients = (typeof FILTRES_CLIENTS)[number]["cle"];

export type LigneClient = {
  id: string;
  /** Son nom, sinon celui de sa société (private.nom_du_client). */
  nom: string | null;
  raison_sociale: string | null;
  telephone: string;
  /** Où le joindre, quand il a donné un autre numéro depuis (private.telephone_a_appeler). */
  telephone_appel?: string | null;
  /** Cherché par numéro, et trouvé par celui d'une de ses commandes, pas le sien. */
  autre_telephone?: string | null;
  email: string | null;
  compte: boolean;
  nb_commandes: number;
  nb_refus: number;
  livrees: number;
  encaisse: number;
  niveau_risque: Confiance;
  derniere_commande: string | null;
  depuis: string;
};

export type ListeClients = {
  filtre: FiltreClients;
  total: number;
  compteurs: Record<FiltreClients, number>;
  clients: LigneClient[];
};

export type Confiance = "normal" | "surveille" | "bloque";

export type FicheClient = {
  id: string;
  nom: string | null;
  /** Le nom tel qu'il a été saisi : vide pour une société dont on ne connaît que la raison sociale. */
  nom_saisi: string | null;
  raison_sociale: string | null;
  matricule_fiscal: string | null;
  telephone: string;
  /** Où le joindre : le dernier numéro donné, sur une commande ou sur sa fiche. */
  telephone_appel?: string | null;
  /** Le numéro de sa dernière commande, quand ce n'est pas celui de sa fiche. */
  telephone_commande?: { telephone: string; numero: string } | null;
  email: string | null;
  compte: boolean;
  nb_commandes: number;
  nb_refus: number;
  niveau_risque: Confiance;
  note_interne: string | null;
  depuis: string;
  chiffres: { livrees: number; refusees: number; annulees: number; en_cours: number; encaisse: number; /** Ce qui est ressorti ; puis ce qui s'est déduit de sa dette, sans qu'un dinar sorte. */ rembourse?: number; deduit?: number; du?: Du | null; /** Payé avant d'être livré ; puis ce qui est à lui rendre (…_avance_sur_la_fiche_client). */ avance?: number; a_rendre?: number };
  commandes: { numero: string; statut: string; cree_le: string; total_millimes: number; refus_origine: string | null; ville: string | null; articles: number }[];
  /** Ses avoirs encore à dépenser (…_avoir_au_bout). */
  avoirs?: { code: string; solde_millimes: number; fin: string | null; commande: string }[];
  adresses: { nom: string; telephone: string; ligne1: string; ligne2: string | null; ville: string; gouvernorat: string; code_postal: string | null; par_defaut: boolean }[];
  livraisons: { ligne1: string; ville: string | null; gouvernorat: string | null; fois: number; derniere: string }[];
  journal: { le: string; avant: { niveau: Confiance } | null; apres: { niveau: Confiance; motif: string | null } | null; auteur: string | null }[];
};

export const NIVEAUX: { cle: Confiance; libelle: string; aide: string }[] = [
  { cle: "normal", libelle: "Normal", aide: "Ses commandes suivent le chemin habituel." },
  { cle: "surveille", libelle: "Surveillé", aide: "Il commande, mais ses commandes s'affichent signalées à l'appel." },
  { cle: "bloque", libelle: "Bloqué", aide: "La boutique en ligne refuse ses commandes, par son compte comme par son numéro." },
];

export const LIBELLES_CONFIANCE: Record<Confiance, string> = { normal: "Normal", surveille: "Surveillé", bloque: "Bloqué" };

/** Ce qu'on lit d'un client qu'on ne connaît que par son numéro. */
export const nomOuNumero = (c: { nom: string | null; telephone: string }) => c.nom ?? telephoneLisible(c.telephone);

/** Où joindre un client : le dernier numéro qu'il a donné. La base en décide (private.telephone_a_appeler), l'écran le lit ici et nulle part ailleurs ; une base d'avant ne le dit pas, on prend celui de sa dernière commande. */
export const numeroAAppeler = (c: { telephone: string; telephone_appel?: string | null; telephone_commande?: { telephone: string } | null }) =>
  c.telephone_appel ?? c.telephone_commande?.telephone ?? c.telephone;

/** « Bonjour Walid » : le prénom d'une personne, jamais le premier mot d'une société (« Bonjour Bâtiplus »). */
export function prenomDe(c: { nom: string | null; raison_sociale?: string | null }): string {
  return c.nom && c.nom !== c.raison_sociale ? c.nom.trim().split(/\s+/)[0] : "";
}

/** La société à écrire à côté du nom, quand elle n'est pas déjà le nom. */
export const societeACote = (c: { nom: string | null; raison_sociale?: string | null }) =>
  c.raison_sociale && c.raison_sociale !== c.nom ? c.raison_sociale : null;

/** Qui règle la confiance et écrit la note : la relation client. */
export const PEUT_JUGER: Role[] = ["proprietaire", "admin", "confirmateur"];

/** La pastille de confiance d'un client (rien pour « normal »). */
export function pastilleConfiance(n: Confiance): { texte: string; classe: string } | null {
  if (n === "bloque") return { texte: "Bloqué", classe: "ui-etat ui-etat-point ui-etat-rouge" };
  if (n === "surveille") return { texte: "Surveillé", classe: "ui-etat ui-etat-point ui-etat-ambre" };
  return null;
}

/** Ce qu'on peut dire d'un client avant de l'appeler — la réponse d'abord :
 *  nouveau (aucune livraison tentée), fiable (livré, jamais refusé), à
 *  prendre avec prudence (un refus), à risque (deux refus, ou la moitié des
 *  livraisons tentées). La confiance posée par l'équipe se lit à part. */
export function verdictClient(c: Pick<FicheClient, "nb_refus" | "chiffres">): { niveau: "neuf" | "fiable" | "prudence" | "risque"; texte: string } {
  const livrees = c.chiffres.livrees;
  const tentees = c.nb_refus + livrees;
  const s = (n: number) => (n > 1 ? "s" : "");
  if (tentees === 0) {
    const n = c.chiffres.en_cours;
    return {
      niveau: "neuf",
      texte: n ? `Nouveau client : ${n === 1 ? "sa première commande est en cours" : `${n} commandes en cours`}, rien de livré encore.` : "Aucune livraison tentée pour l'instant.",
    };
  }
  if (c.nb_refus === 0) return { niveau: "fiable", texte: `Fiable : ${livrees} livraison${s(livrees)}, aucun refus.` };
  const taux = Math.round((c.nb_refus / tentees) * 100);
  return {
    niveau: c.nb_refus >= 2 || taux >= 50 ? "risque" : "prudence",
    texte: `${c.nb_refus} refus sur ${tentees} livraison${s(tentees)} tentée${s(tentees)} (${taux} %).`,
  };
}

/** Le taux de refus d'un client, en mots : « 1 refus sur 3 livraisons tentées ». */
export function tauxRefus(refus: number, livrees: number): string | null {
  const tentees = refus + livrees;
  if (tentees === 0) return null;
  return `${refus} refus sur ${tentees} livraison${tentees > 1 ? "s" : ""} tentée${tentees > 1 ? "s" : ""}`;
}

export function messageClients(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle dans l'équipe ne permet pas ce geste : la confiance d'un client revient à la relation client.";
    case "client":
      return "Ce client n'existe pas dans cette boutique.";
    default:
      return message;
  }
}

/* ---- Choisir un client, ou créer sa fiche sur place (ChoixClient.tsx) ------- */

/** Ce que private.client_choisi attend : sa fiche, ou de quoi en faire une. */
export type ClientDonne = { id?: string; telephone?: string; nom?: string; email?: string; raison_sociale?: string; matricule_fiscal?: string };

/** Les champs client_… d'un formulaire ; null : aucun client choisi ni créé. `pro` : lui ouvrir un compte professionnel d'abord. */
export function lisClient(f: { get(cle: string): unknown }): { client: ClientDonne; pro: boolean } | null {
  const t = (cle: string) => String(f.get(cle) ?? "").trim();
  const client: ClientDonne = {};
  const garde = (cle: keyof ClientDonne, champ: string) => { const v = t(champ); if (v) client[cle] = v; };
  garde("id", "client_id");
  garde("telephone", "client_tel");
  garde("nom", "client_nom");
  garde("email", "client_email");
  garde("raison_sociale", "client_raison");
  garde("matricule_fiscal", "client_matricule");
  return client.id || client.telephone || client.nom || client.raison_sociale ? { client, pro: f.get("client_pro") === "on" } : null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Le numéro du client désigné par ?client= : l'adresse d'une page porte sa fiche, jamais son numéro (alpha, Mourad N074). null : pas un client de cette boutique, ou pas à lire pour ce membre. */
export async function numeroDuClient(sb: SupabaseClient, boutiqueId: string, id: string | undefined): Promise<string | null> {
  if (!id || !UUID.test(id)) return null;
  const { data } = await sb.from("clients").select("telephone").eq("boutique_id", boutiqueId).eq("id", id).maybeSingle();
  return (data as { telephone: string | null } | null)?.telephone ?? null;
}
