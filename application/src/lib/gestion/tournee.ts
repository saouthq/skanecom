import { formatePrix } from "@/lib/prix";
import { telephoneLisible } from "./libelles";
import { noteLue } from "./cadeau";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LA TOURNÉE DU LIVREUR, EN MESSAGE

   Une commerçante sans imprimante recopiait chaque adresse à la main pour son
   livreur : les bordereaux sont faits pour une feuille A4. Le même contenu part
   ici en texte, sur WhatsApp : qui, où, à quel numéro, combien encaisser, et ce
   que le livreur doit rapporter en tout.

   Du texte nu, sans étoiles de mise en forme : le message se relit à l'écran
   avant de partir, et se colle tel quel dans un SMS.
   ========================================================================== */

export type ColisTournee = {
  numero: string;
  nom: string;
  telephone: string;
  ligne1: string;
  ligne2: string | null;
  code_postal: string | null;
  ville: string;
  gouvernorat: string | null;
  note_client: string | null;
  /** Ce que la boutique dit au livreur de cette commande. */
  consigne?: string | null;
  statut_paiement: string;
  total: number;
  /** Il règle la boutique, par chèque ou virement (…_paiement_a_echeance) : le livreur ne demande rien. */
  reglement?: unknown;
  /** Un échange (…_echange_contre), et la pièce que le livreur doit reprendre. */
  echange?: boolean;
  a_reprendre?: string | null;
  /** Une visite sans colis : il reprend la pièce, et rend l'argent qu'on lui a confié au départ (…_reprise). */
  reprise?: boolean;
  /** L'écart d'un échange contre moins cher : ce que le livreur remet au client, en espèces (…_argent_a_rendre). */
  a_rendre?: number;
  /** Quelqu'un d'autre a commandé (un cadeau) : à appeler si la personne qui reçoit ne répond pas (…_a_qui_on_livre). */
  commande_par?: { nom: string; telephone: string } | null;
  /** Un cadeau : l'étiquette tait le montant, le livreur le lit ici (…_cadeau). */
  cadeau?: boolean;
  /** Faux : l'équipe a gardé la note du client pour elle. */
  note_au_livreur?: boolean;
};

/** Ce qui retient un colis à la boutique, comme le dit la liste des commandes (…_tournee_des_colis_prets). */
export type Attente = {
  /** « 1 pièce à « Magasin Sfax » », ou en route depuis lui. */
  attend?: string | null;
  /** Une précommande : l'arrivage n'est pas là. */
  attend_arrivage?: boolean;
};

/** Le livreur ne part qu'avec ce qui est prêt : les colis à qui il manque une pièce ne sont ni dans son message, ni dans
 *  son total. Ils sont nommés à part, sinon on croirait à un oubli. */
export function pretsAPartir<T extends Attente>(colis: T[]): { prets: T[]; attendent: T[] } {
  const manque = (c: Attente) => Boolean(c.attend || c.attend_arrivage);
  return { prets: colis.filter((c) => !manque(c)), attendent: colis.filter(manque) };
}

/** Annulée ou refusée pendant qu'une page de tournée restait ouverte : rien à porter, rien à demander au client (alpha, Nadia N108). */
export const plusAPorter = (c: { statut: string }): boolean => c.statut === "annulee" || c.statut === "refusee";

export const ceQuiManque = (c: Attente) => (c.attend ? `attend ${c.attend}` : "attend son arrivage");

/** Au-delà, un lien WhatsApp trop long s'ouvre vide ou coupé sur certains téléphones : la
 *  tournée part en plusieurs messages, jamais au milieu d'un colis. */
export const LONGUEUR_MESSAGE = 1800;

const JOUR = dateFr({ weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" });

const pareil = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[-\s]+/g, " ").trim().toLowerCase();

/** Ce que le livreur demande au client : rien, si l'argent est déjà reçu ou se règle à la boutique (comme sur le bordereau). */
export const aEncaisser = (c: Pick<ColisTournee, "statut_paiement" | "total" | "reglement">) => (c.statut_paiement === "paye" || c.reglement ? 0 : c.total);

/** Pourquoi il n'y a rien à encaisser. L'échange d'abord : à zéro dinar, le bordereau d'un client professionnel disait « Réglé plus tard ». */
export type RienAEncaisser = "echange" | "paye" | "plus_tard" | null;
export const pourquoiRien = (c: Pick<ColisTournee, "statut_paiement" | "total" | "reglement" | "echange">): RienAEncaisser =>
  c.echange && c.total === 0 ? "echange" : c.statut_paiement === "paye" ? "paye" : c.reglement ? "plus_tard" : null;
/** … que le livreur redit au client qui demande. */
const RIEN: Record<Exclude<RienAEncaisser, null>, string> = {
  echange: "Échange : rien à encaisser", paye: "Déjà payé : rien à encaisser", plus_tard: "Il règle la boutique : rien à encaisser",
};
const rienAEncaisser = (c: ColisTournee) => { const p = pourquoiRien(c); return p ? RIEN[p] : "Rien à encaisser"; };

/** Les colis d'une même ville se suivent : le livreur lit sa tournée dans l'ordre où il roule. */
export function ordreTournee<T extends Pick<ColisTournee, "gouvernorat" | "ville" | "numero">>(colis: T[]): T[] {
  return [...colis].sort((a, b) =>
    (a.gouvernorat ?? "").localeCompare(b.gouvernorat ?? "", "fr") || a.ville.localeCompare(b.ville, "fr") || a.numero.localeCompare(b.numero));
}

function colisEnTexte(c: ColisTournee, rang: number): string {
  const ville = [c.code_postal, c.ville].filter(Boolean).join(" ");
  // « Kairouan, Kairouan » : la ville qui porte le nom de son gouvernorat ne le répète pas.
  const lieu = c.gouvernorat && pareil(c.gouvernorat) !== pareil(c.ville) ? `${ville} (${c.gouvernorat})` : ville;
  const somme = aEncaisser(c);
  const note = noteLue(c);
  return [
    `${rang}. ${c.nom}${c.reprise ? " (à reprendre, rien à livrer)" : ""}`,
    telephoneLisible(c.telephone),
    c.commande_par ? `Commandé par ${c.commande_par.nom}, ${telephoneLisible(c.commande_par.telephone)}` : null,
    [c.ligne1, c.ligne2, lieu].filter(Boolean).join(", "),
    // Une seule consigne, comme sur le bordereau : celle de la boutique remplace la note du client.
    c.consigne ? `À savoir : ${c.consigne}` : note ? `Note : ${note}` : null,
    c.a_rendre ? `À RENDRE AU CLIENT : ${formatePrix(c.a_rendre)}, en espèces. Rien à encaisser.` : somme > 0 ? `À encaisser : ${formatePrix(somme)}` : rienAEncaisser(c),
    // Qui reçoit paie parfois : la somme se demande, elle ne s'explique pas.
    c.cadeau ? `Cadeau : ne pas parler du prix${somme > 0 && !c.a_rendre ? ", demander seulement cette somme" : ""}.` : null,
    c.a_reprendre ? `À reprendre au client : ${c.a_reprendre}.${c.reprise ? (c.a_rendre ? " Sans elle, ne pas rendre l'argent." : "") : " Sans elle, ne pas remettre le colis."}` : null,
    `Commande ${c.numero}`,
  ].filter(Boolean).join("\n");
}

/** La tournée prête à envoyer : un message, ou plusieurs si elle est longue. */
export function messagesTournee(boutique: string, colis: ColisTournee[], le = new Date(), limite = LONGUEUR_MESSAGE): string[] {
  if (!colis.length) return [];
  const total = colis.reduce((s, c) => s + aEncaisser(c), 0);
  const rendus = colis.reduce((s, c) => s + (c.reprise ? 0 : c.a_rendre ?? 0), 0);
  // Ce qu'il rend en reprenant une pièce lui est confié au départ : ça ne se prend pas sur ses colis, déjà comptés.
  const confie = colis.reduce((s, c) => s + (c.reprise ? c.a_rendre ?? 0 : 0), 0);
  const reprises = colis.filter((c) => c.reprise).length;
  const quoi = [colis.length > reprises ? `${colis.length - reprises} colis` : null, reprises ? `${reprises} reprise${reprises > 1 ? "s" : ""}` : null].filter(Boolean).join(" et ");
  const tete = `${boutique}, tournée du ${JOUR.format(le)}\n${quoi}, ${total > 0 ? `${formatePrix(total)} à encaisser` : "rien à encaisser"}${rendus + confie ? `, ${formatePrix(rendus + confie)} à rendre` : ""}`;
  // Ce qu'il rend en route se prend sur ce qu'il encaisse ; s'il encaisse moins, il lui faut l'argent au départ.
  const avance = Math.max(rendus - total, 0) + confie;
  const pied = [
    total > rendus ? `Total à rapporter : ${formatePrix(total - rendus)}${rendus ? ` (${formatePrix(total)} moins ${formatePrix(rendus)} rendus)` : ""}` : null,
    avance ? `À prendre à la boutique avant de partir : ${formatePrix(avance)}, pour ce qui est à rendre` : null,
  ].filter(Boolean).join("\n") || null;

  const paquets: string[][] = [[]];
  let longueur = tete.length;
  for (const [i, c] of ordreTournee(colis).entries()) {
    const texte = colisEnTexte(c, i + 1);
    if (paquets.at(-1)!.length && longueur + texte.length + 2 > limite) {
      paquets.push([]);
      longueur = tete.length;
    }
    paquets.at(-1)!.push(texte);
    longueur += texte.length + 2;
  }
  return paquets.map((p, i) => [
    i === 0 ? tete : `${boutique}, tournée, suite`,
    ...p,
    // Le total à rapporter clôt la tournée : une seule fois, à la fin du dernier message.
    i === paquets.length - 1 ? pied : null,
    paquets.length > 1 ? `(message ${i + 1} sur ${paquets.length})` : null,
  ].filter(Boolean).join("\n\n"));
}

/** Sans numéro : WhatsApp demande à qui l'envoyer. Le livreur n'a pas de fiche ici. */
export const lienTournee = (message: string) => `https://wa.me/?text=${encodeURIComponent(message)}`;

/** Le bilan d'un geste groupé (commandes/lot) : combien de colis, ce que le livreur doit remettre pour eux, et ceux laissés de côté. null : on ne revient pas d'un geste groupé. */
export function bilanLot({ fait, n, ignorees, attendent, partis, recevoir }: { fait?: string; n?: string; ignorees?: string; attendent?: string; partis?: string; recevoir?: string }): string | null {
  if (fait !== "lot-expedier" && fait !== "lot-livrer") return null;
  const k = Number(n ?? 0);
  const s = k > 1 ? "s" : "";
  const fait_ = fait === "lot-expedier"
    ? (k ? `${k} commande${s} remise${s} au livreur.` : "Aucune commande remise au livreur.")
    : (k ? `${k} colis livré${s}${/^[1-9]\d{0,11}$/.test(recevoir ?? "") ? `, ${formatePrix(Number(recevoir))} à recevoir du livreur` : ""}.` : "Aucun colis marqué livré.");
  const cote = (ignorees ?? "").split(",").filter(Boolean);
  const pieces = (attendent ?? "").split(",").filter(Boolean);
  const apres = (partis ?? "").split(",").filter(Boolean);
  return [
    fait_,
    cote.length ? `Laissée${cote.length > 1 ? "s" : ""} de côté (elle${cote.length > 1 ? "s avaient" : " avait"} bougé entre-temps, ou ne v${cote.length > 1 ? "ont" : "a"} pas au livreur) : ${cote.join(", ")}.` : null,
    pieces.length ? `Pas partie${pieces.length > 1 ? "s" : ""}, des pièces sont encore dans un autre magasin : ${pieces.join(", ")}.` : null,
    apres.length ? `Toujours en route, partie${apres.length > 1 ? "s" : ""} après le jour choisi : ${apres.join(", ")}. Un départ noté en retard se corrige depuis ${apres.length > 1 ? "leur" : "sa"} fiche.` : null,
  ].filter(Boolean).join(" ");
}
