import { quandAVenir } from "@/lib/gestion/expiration";
import { formatePrix } from "@/lib/prix";

/* ============================================================================
   CE QU'ON DEMANDE AU SUIVI, SANS SE CONNECTER (clients N062) — un numéro de
   commande et un téléphone, d'autres les connaissent : l'étiquette du colis,
   un proche. La correction ou l'annulation d'une commande sans compte est
   donc une demande, que l'équipe applique après avoir rappelé le client
   (public.gestion_appliquer_demande). Ici, ce que l'écran en dit.
   ========================================================================== */

/** Ce que la correction donnerait si on l'appliquait maintenant (la base la rejoue à blanc). */
export type EffetCorrection = {
  ok: boolean; raison?: string; inchangee?: boolean;
  total_avant_millimes?: number; total_millimes?: number;
};

/** Pourquoi elle ne s'applique pas telle quelle, et quoi faire. */
const POURQUOI: Record<string, string> = {
  partie: "La commande est déjà partie : voyez la nouvelle adresse avec le livreur.",
  facturee: "Sa facture est déjà faite : elle ne se corrige plus ainsi.",
  payee: "Elle est payée, ou se paie en ligne, et la livraison à cette adresse n'a pas le même prix : voyez avec le client, puis corrigez-la vous-même.",
  devis: "Elle vient d'un devis, au prix convenu, et cette adresse change les frais : voyez avec le client, puis corrigez-la vous-même.",
  echange: "C'est un échange, à retirer au magasin : il ne se fait pas livrer d'ici.",
  hors_zone: "Vous ne livrez pas ce gouvernorat.",
};
export const pourquoiPas = (raison: string | undefined): string => POURQUOI[raison ?? ""] ?? "Elle ne s'applique pas telle quelle : voyez avec le client, puis corrigez la commande vous-même.";

/** « Le total passe de 195,000 à 197,000 TND. » */
export function effetDit(e: EffetCorrection): string {
  if (!e.ok) return pourquoiPas(e.raison);
  if (e.inchangee) return "La commande porte déjà ce nom et cette adresse.";
  if (e.total_avant_millimes === e.total_millimes) return "Le total ne change pas.";
  return `Le total passe de ${formatePrix(e.total_avant_millimes ?? 0)} à ${formatePrix(e.total_millimes ?? 0)}.`;
}

/** Relancée, sans appel ni réponse un jour plus tard : le client l'annule lui-même (private.annulable_des) ;
 *  sans compte, il le demande au suivi, et l'équipe le rappelle avant. */
export function phraseAnnulation(relance: string, compte: boolean, maintenant: Date): string {
  const des = new Date(new Date(relance).getTime() + 86_400_000);
  const quoi = compte ? "annuler lui-même" : "demander l'annulation";
  return des <= maintenant ? `Il peut maintenant ${quoi}.` : `Sans l'un ni l'autre, il pourra ${quoi} ${quandAVenir(des.toISOString(), maintenant)}.`;
}

/** Où ses mots arrivent ; `telephone` : pas d'e-mail, et la boutique envoie ses réponses par ce canal (commande.messages_reponse). */
export type Arrivee = { compte?: boolean; courriel?: boolean; telephone?: "sms" | "whatsapp" | null };
const PAR = { sms: "par SMS", whatsapp: "sur WhatsApp" };

/** Où le client lira la réponse (ou le message de la boutique, `premier`) : jamais un écran ou un e-mail promis à qui ne l'aura pas. */
export function ouLaReponse({ compte, courriel, telephone }: Arrivee, premier = false): string {
  const la = premier ? "le" : "la";
  if (!courriel && telephone) return compte ? `Il ${la} lit sur sa commande, et ${la} reçoit ${PAR[telephone]}.` : `Il ${la} reçoit ${PAR[telephone]}.`;
  if (compte) return courriel ? `Il ${la} lit sur sa commande, et ${la} reçoit par e-mail.` : `Il ${la} lit sur sa commande. Il n'a pas donné d'adresse e-mail : prévenez-le ensuite d'un message ou d'un appel.`;
  return courriel ? `Il ${la} reçoit par e-mail.` : "Il n'a ni compte ni adresse e-mail : le suivi lui dit que vous avez répondu, pas vos mots. Appelez-le plutôt.";
}

/** Le message après l'envoi (?fait=…). */
export const reponseFaite = ({ compte, courriel, telephone }: Arrivee): string =>
  !courriel && telephone ? "repondu-telephone" : compte === false ? (courriel ? "repondu-par-courriel" : "repondu-a-appeler") : courriel ? "repondu-courriel" : "repondu";
/** … quand la boutique a écrit la première. */
export const messageParti = ({ compte, courriel, telephone }: Arrivee): string =>
  !courriel && telephone ? "ecrit-telephone" : courriel ? (compte === false ? "ecrit-par-courriel" : "ecrit-courriel") : "ecrit";
