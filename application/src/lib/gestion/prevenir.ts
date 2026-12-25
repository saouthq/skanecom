import { contactQuiChange } from "@/lib/contact-change";
import { formatePrix } from "@/lib/prix";
import { jourLong, type EcheanceChangee } from "@/lib/reglement";
import { quand } from "./libelles";

/* ============================================================================
   PRÉVENIR LE CLIENT — ce que rend public.gestion_prevenir
   (…_client_prevenu.sql) : de quoi il faut lui parler (sa commande est prête,
   elle a changé, on lui a répondu), ce qui est parti tout seul, ce que
   l'équipe a noté. Et les phrases : pourquoi rien n'est parti, le message
   prêt, le bon geste pour CE client-là.

   Le constat (alpha, clients N040) : « prête » était marquée, l'écran disait
   « prévenez le client », et rien ne retenait si quelqu'un l'avait fait.
   ========================================================================== */

export type Sujet = "prete" | "modifiee" | "reponse" | "partie" | "appel" | "retard" | "refusee" | "echeance";
export type EtatSujet = {
  sujet: Sujet; depuis: string;
  courriel: { etat: string; le: string } | null;
  message: { etat: string; canal: string; le: string } | null;
  note: { canal: string; le: string; auteur: string | null } | null;
  /** Personne ne l'a prévenu encore : ni un envoi, ni l'équipe. */
  reste: boolean;
};
export type ChangementLu = { le: string; quoi: "adresse" | "contact" | "articles" | "magasin" | "livraison" | "prix"; /** « client » : corrigé par lui, rien à lui en dire. */ par?: string | null; avant?: string | null; apres?: string | null; total_avant?: number; total_apres?: number };
export type Prevenir = { courriels: boolean; adresse: boolean; messages: "aucun" | "sms" | "whatsapp"; sujets: EtatSujet[]; changements: ChangementLu[]; /** Le dernier jour annoncé, « 2027-01-22 ». */ arrivee?: string | null;
  /** Pas d'e-mail : ses réponses lui arrivent par ce canal (private.reponse_au_telephone). */ reponse_par?: "sms" | "whatsapp" | null;
  /** Livrée : la date où il règle a changé depuis qu'il l'a lue (…_echeance_deplacee). */ echeance?: EcheanceChangee | null };

export const TITRE_SUJET: Record<Sujet, (prenom: string) => string> = {
  prete: (p) => `Prévenir ${p} : sa commande est prête`,
  modifiee: (p) => `Prévenir ${p} : sa commande a changé`,
  reponse: (p) => `Prévenir ${p} : vous lui avez écrit`,
  partie: (p) => `Prévenir ${p} : son colis est parti`,
  appel: (p) => `Écrire à ${p} : vous l'avez appelé sans le joindre`,
  retard: (p) => `Prévenir ${p} : son colis est en retard`,
  refusee: (p) => `Prévenir ${p} : son colis n'a pas été livré`,
  echeance: (p) => `Prévenir ${p} : la date de son règlement a changé`,
};

/** Prévenu : de quoi. */
const DE_QUOI: Record<Sujet, string> = { prete: "Commande prête", modifiee: "Commande changée", reponse: "Votre message",
  partie: "Colis parti", appel: "Appel manqué", retard: "Retard", refusee: "Colis non livré", echeance: "Échéance changée" };

/** Un numéro fixe tunisien (7x, 3x…) ne reçoit ni SMS ni WhatsApp : on l'appelle. */
export function recoitDesMessages(telephone: string): boolean {
  const n = telephone.replace(/\D/g, "").replace(/^00/, "");
  const huit = n.length === 8 ? n : n.startsWith("216") && n.length === 11 ? n.slice(3) : null;
  return huit === null ? n.length > 8 : /^[2459]/.test(huit);
}

const PAR: Record<string, string> = { whatsapp: "sur WhatsApp", sms: "par SMS", appel: "au téléphone" };

/** Ce qui l'a prévenu, ou null : « Commande prête : e-mail envoyé aujourd'hui à 10:12. » */
export function dejaPrevenu(s: EtatSujet, nomDe: (qui: string | null) => string | null | undefined, maintenant: Date): string | null {
  if (s.note) {
    const qui = nomDe(s.note.auteur);
    return `${DE_QUOI[s.sujet]} : client prévenu ${PAR[s.note.canal] ?? ""}${qui ? ` par ${qui}` : ""}, ${quand(s.note.le, maintenant)}.`;
  }
  for (const [nom, e] of [["e-mail", s.courriel], [s.message?.canal === "whatsapp" ? "WhatsApp" : "SMS", s.message]] as const) {
    if (e?.etat === "fait") return `${DE_QUOI[s.sujet]} : ${nom} envoyé ${quand(e.le, maintenant)}.`;
    if (e?.etat === "a_envoyer") return `${DE_QUOI[s.sujet]} : ${nom} en cours d'envoi.`;
  }
  return null;
}

/** Rien n'est parti tout seul : pourquoi, en une phrase. */
export function pourquoiRien(p: Prevenir, s: EtatSujet): string {
  if (s.courriel?.etat === "refuse") return "Notre e-mail n'est pas parti : c'est à vous de le lui dire.";
  if (s.message?.etat === "refuse") return "Le message n'est pas parti : c'est à vous de le lui dire.";
  if (!p.adresse) return "Ce client n'a pas donné d'adresse e-mail : aucun message n'est parti, c'est à vous de le lui dire.";
  if (!p.courriels) return "Votre boutique n'envoie pas d'e-mail aux clients : c'est à vous de le lui dire.";
  return "Aucun message n'est parti : c'est à vous de le lui dire.";
}

const QUOI: Record<ChangementLu["quoi"], string> = { adresse: "l'adresse de livraison de ", contact: "le nom ou le téléphone de ", articles: "les articles de ", magasin: "le magasin de retrait de ", livraison: "", prix: "le prix de " };

/** « Bonjour Sana, ici Maison Selma. Votre commande … a changé : … » : le message prêt à envoyer. */
export function messageModifiee(c: { prenom: string; boutique: string; numero: string; totalMillimes: number; changement: ChangementLu | null }): string {
  const lu = c.changement;
  const x = lu?.quoi === "contact" && lu.avant && lu.apres ? { ...lu, apres: contactQuiChange(lu.avant, lu.apres).apres.replace(/^reçoit : (.*)$/, "$1 reçoit le colis") } : lu;
  return (
    `Bonjour ${c.prenom}, ici ${c.boutique}. ` +
    // Prise au magasin, finalement livrée (…_finalement_a_livrer) : ce qui l'attend, pas « nous avons changé ».
    (x?.quoi === "livraison" ? `Votre commande ${c.numero} vous sera livrée, au lieu du retrait au magasin` : `Nous avons changé ${x ? QUOI[x.quoi] : ""}votre commande ${c.numero}`) +
    `${x?.apres ? ` : ${x.apres.replace(/\.$/, "")}` : ""}. ` +
    `${x && x.total_avant !== undefined && x.total_apres !== undefined && x.total_avant !== x.total_apres ? `Nouveau total : ${formatePrix(c.totalMillimes)}, au lieu de ${formatePrix(x.total_avant)}. ` : `Le total ne change pas : ${formatePrix(c.totalMillimes)}. `}` +
    "Est-ce que cela vous convient ?"
  );
}

/** La réponse de la boutique, telle qu'elle l'a écrite. */
export const messageReponse = (c: { prenom: string; boutique: string; numero: string; reponse: string }): string =>
  `Bonjour ${c.prenom}, ici ${c.boutique}, au sujet de votre commande ${c.numero}. ${c.reponse}`;

/** Le colis ne va pas à l'acheteur, ou pas à son numéro. `recoit` : un autre nom, c'est lui qui ouvre la porte et qui paie ;
 *  `appele` : un autre numéro, c'est lui que le livreur appelle. Les mêmes règles que private.dit_a_l_acheteur : ce message et
 *  l'e-mail ne se contredisent pas. */
export type Autrui = { recoit: boolean; appele: boolean } | null;
export function autruiDe(contact: { telephone: string }, livraison: { nom?: string | null; telephone?: string | null }, retrait: boolean): Autrui {
  const [recoit, appele] = [Boolean(livraison.nom), Boolean(livraison.telephone) && livraison.telephone !== contact.telephone];
  return !retrait && (recoit || appele) ? { recoit, appele } : null;
}

/** Son colis est parti : avec qui, jusqu'à quel jour l'attendre, combien préparer, et par qui. */
export function messagePartie(c: { prenom: string; boutique: string; numero: string; transporteur: string | null; suivi: string | null; jour: string | null; aPayerMillimes: number; /** Un échange : la pièce que le livreur reprend. */ aRendre?: boolean; autrui?: Autrui }): string {
  const somme = c.aPayerMillimes > 0 ? formatePrix(c.aPayerMillimes) : null;
  const debut = `Bonjour ${c.prenom}, ici ${c.boutique}. Votre commande ${c.numero} est partie${c.transporteur ? ` avec ${c.transporteur}` : ""}${c.suivi ? ` (suivi ${c.suivi})` : ""}.`;
  // « Il l'appellera » : seulement quand la phrase d'avant nomme la personne qui reçoit.
  const appel = c.autrui?.appele ? (c.autrui.recoit && somme && !c.aRendre ? "Il l'appellera avant de passer." : "Il appellera la personne qui reçoit avant de passer.")
    : c.autrui ? "Gardez votre téléphone près de vous : c'est vous qu'il appelle avant de passer." : "Gardez votre téléphone près de vous.";
  const suite = c.autrui?.recoit
    ? [c.jour ? `Elle arrivera au plus tard le ${c.jour}.` : null, somme ? `La personne qui reçoit réglera ${somme} au livreur.` : "Rien à payer au livreur.", c.aRendre ? "L'autre pièce est à lui rendre." : null]
    : [c.jour ? `Vous l'aurez au plus tard le ${c.jour}.` : null, somme ? `À préparer pour le livreur : ${somme}.` : "Rien à payer au livreur.", c.aRendre ? "Rendez-lui l'autre pièce." : null];
  return [debut, ...suite, appel].filter(Boolean).join(" ");
}

/** Appelé, pas joint : qui l'a appelé, et ce qu'on attend de lui. */
export const messageAppelManque = (c: { prenom: string; boutique: string; numero: string }): string =>
  `Bonjour ${c.prenom}, ici ${c.boutique}. Nous venons de vous appeler pour confirmer votre commande ${c.numero}, sans vous joindre. ` +
  "Répondez-nous ici, ou dites-nous quand vous rappeler. Nous la préparons dès que vous l'aurez confirmée.";

/** En retard : la date promise, sans l'oublier. */
export const messageRetard = (c: { prenom: string; boutique: string; numero: string; jour: string }): string =>
  `Bonjour ${c.prenom}, ici ${c.boutique}. Votre commande ${c.numero} devait arriver le ${c.jour} : elle est en retard, et nous nous en excusons. ` +
  "Nous demandons au livreur où elle est. L'avez-vous reçue entre-temps ?";

/** Revenue sans avoir été livrée, ou perdue par le livreur : ce qui s'est passé, et ce qu'on lui propose.
 *  `payee` : il a versé quelque chose, en ligne ou d'avance ; `avoirMillimes` : ce qui est revenu sur son avoir, dont la date
 *  est peut-être passée (`avoirArrete`) : on ne lui laisse pas croire qu'il se dépense encore. */
export const messageNonLivree = (c: { prenom: string; boutique: string; numero: string; perdu: boolean; payee: boolean; avoirMillimes?: number; avoirArrete?: boolean; autrui?: Autrui }): string =>
  `Bonjour ${c.prenom}, ici ${c.boutique}. ` +
  (c.perdu
    ? `Le livreur a perdu le colis de votre commande ${c.numero}, et nous nous en excusons.`
    : `Le livreur n'a pas pu ${c.autrui?.recoit ? "" : "vous "}remettre votre commande ${c.numero} : elle revient chez nous.`) +
  `${c.avoirMillimes ? ` Les ${formatePrix(c.avoirMillimes)} de votre avoir sont revenus dessus${c.avoirArrete ? ", mais il n'est plus valable" : ""}.` : ""} ` +
  `Voulez-vous que nous ${c.perdu ? "vous en envoyions un autre" : `${c.autrui?.recoit ? "" : "vous "}la renvoyions`}${c.payee ? ", ou préférez-vous être remboursé" : c.perdu ? ", ou préférez-vous en rester là" : ""} ?`;

/** La date où il règle a changé : pourquoi, la nouvelle au lieu de l'ancienne, et s'il n'a déjà plus le temps
 *  (alpha, clients N080). Une date passée ne se réclame pas sèchement : c'est la boutique qui l'a corrigée. */
export const messageEcheance = (c: { prenom: string; boutique: string; numero: string; resteMillimes: number; echeance: EcheanceChangee; aujourdhui: string }): string =>
  `Bonjour ${c.prenom}, ici ${c.boutique}. ` +
  (c.echeance.raison === "livraison"
    ? `Nous avons corrigé le jour de livraison de votre commande ${c.numero} : vous l'avez reçue le ${jourLong(c.echeance.livree_le)}. L'échéance change donc : `
    : `Le règlement convenu pour votre commande ${c.numero} a changé : `) +
  `${formatePrix(c.resteMillimes)} à régler avant le ${jourLong(c.echeance.apres)}, au lieu du ${jourLong(c.echeance.avant)}.` +
  (c.echeance.apres < c.aujourdhui ? " Cette date est déjà passée : dites-nous quand vous pouvez régler." : "");

/** Le livreur passe reprendre une pièce (…_reprise) : le client sait quoi préparer, et ce qu'on lui rend. Un autre a reçu
 *  la commande : c'est chez lui que le livreur passe, et à lui qu'il remet l'argent. */
export const messageDeReprise = (c: { prenom: string; boutique: string; numero: string; pieces: string; rendreMillimes: number; autrui?: Autrui }): string =>
  `Bonjour ${c.prenom}, ici ${c.boutique}. Notre livreur passe ${c.autrui?.recoit ? "" : "chez vous "}reprendre ${c.pieces} (commande ${c.numero})${c.autrui?.recoit ? ", chez la personne qui a reçu le colis" : ""}.` +
  `${c.rendreMillimes ? ` Il ${c.autrui?.recoit ? "lui" : "vous"} remet ${formatePrix(c.rendreMillimes)} en espèces.` : ""}`;

/** L'avoir rendu sur un retour, prêt à envoyer : le code, ce qu'il vaut, où le dépenser. */
export const messageAvoir = (c: { prenom: string; boutique: string; numero: string; soldeMillimes: number; code: string; jusquau: string | null }): string =>
  `Bonjour ${c.prenom}, ici ${c.boutique}. Pour le retour de votre commande ${c.numero}, voici votre avoir de ${formatePrix(c.soldeMillimes)} : ${c.code}. ` +
  `Tapez ce code au moment de commander sur le site, ou donnez-le-nous au magasin ou au téléphone.${c.jusquau ? ` Il est valable jusqu'au ${c.jusquau}.` : ""}`;

/** Ce que la liste des commandes dit d'une commande déjà partie ou livrée (public.gestion_signes). */
export const SIGNES: Record<string, { texte: string; classe: string; icone: "echange" | "camion" | "telephone" | "rendre" | "cloche" | "fichier" | "message" | "crayon" | "croix" | "cadeau" | "bouclier" }> = {
  echange: { texte: "Échange", classe: "ui-etat ui-etat-bleu", icone: "echange" },
  // Qui prépare le colis doit le voir dès la liste : ni prix sur l'étiquette, ni reçu dedans (…_cadeau).
  cadeau: { texte: "Cadeau", classe: "ui-etat ui-etat-bleu", icone: "cadeau" },
  demande_relance: { texte: "Le client vous relance", classe: "ui-etat ui-etat-rouge", icone: "telephone" },
  demande_non_recue: { texte: "Pas reçue, dit le client", classe: "ui-etat ui-etat-rouge", icone: "camion" },
  demande_retard: { texte: "Le client attend son colis", classe: "ui-etat ui-etat-ambre", icone: "camion" },
  demande_plus_voulue: { texte: "N'en veut plus", classe: "ui-etat ui-etat-rouge", icone: "croix" },
  demande_echange: { texte: "Échange demandé", classe: "ui-etat ui-etat-ambre", icone: "echange" },
  demande_message: { texte: "Le client vous écrit", classe: "ui-etat ui-etat-ambre", icone: "message" },
  demande_correction: { texte: "Corrigée par le client", classe: "ui-etat ui-etat-bleu", icone: "crayon" },
  demande_a_corriger: { texte: "Correction demandée", classe: "ui-etat ui-etat-ambre", icone: "crayon" },
  demande_a_annuler: { texte: "Annulation demandée", classe: "ui-etat ui-etat-rouge", icone: "croix" },
  // À côté de la demande : elle a été écrite au suivi, par le client ou par un autre (…_la_voie_se_dit_partout).
  sans_se_connecter: { texte: "Écrit sans se connecter", classe: "ui-etat ui-etat-ambre", icone: "bouclier" },
  retractation: { texte: "Rétractation demandée", classe: "ui-etat ui-etat-ambre", icone: "rendre" },
  doublon: { texte: "Doublon ?", classe: "ui-etat ui-etat-ambre", icone: "fichier" },
  a_prevenir: { texte: "Client à prévenir", classe: "ui-etat ui-etat-ambre", icone: "cloche" },
  facture: { texte: "Facture à remettre", classe: "ui-etat ui-etat-ambre", icone: "fichier" },
};

/** « Le prochain appel » (public.gestion_prochain_appel) : celles qu'on vient d'essayer attendent leur heure. */
export type ProchainAppel = { numero: string; contact_nom: string; note_client: string | null; pas_avant: string | null };
