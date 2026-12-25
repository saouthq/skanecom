import { typographie } from "@/lib/typographie";
import { phraseAttente } from "./attente";

/* ============================================================================
   LES SUITES D'UNE COMMANDE, SUR AUJOURD'HUI — le titre et la phrase de chaque
   carte. Trois chantiers y écrivaient (la voie, le geste, l'âge) : la carte
   disait trois phrases à la suite, « lisez-le » pour trois messages, et « il »
   de quelqu'un qu'on ne connaît pas. Ici : le geste d'abord, puis la voie en
   cinq mots, puis l'âge ; les mêmes mots pour une demande et pour dix.
   ========================================================================== */

/** Ce que rend public.gestion_suites. */
export type CleSuite = "relance" | "non_recue" | "retard" | "plus_voulue" | "echange" | "message" | "correction" | "a_corriger" | "a_annuler" | "a_prevenir" | "piece_attendue" | "reprise" | "echange_a_regler" | "avance_a_rendre" | "facture";
export type Suite = { nombre: number; numero: string; depuis?: string | null; /** Combien, écrites au suivi (…_la_voie_se_dit_partout). */ au_suivi?: number };

/** Les suites où un client attend qu'on lui réponde. */
export const ATTEND_UNE_REPONSE: ReadonlySet<CleSuite> = new Set<CleSuite>(["non_recue", "retard", "plus_voulue", "echange", "message", "a_corriger", "a_annuler"]);

export const SUITES_DITES: Record<CleSuite, { titres: [string, string]; geste: string }> = {
  relance: { titres: ["Client qui vous relance", "Clients qui vous relancent"], geste: "Appelez, ou répondez : sans réponse d'ici un jour, le client peut annuler." },
  non_recue: { titres: ["Colis dit non reçu", "Colis dits non reçus"], geste: "Marqué livré, jamais reçu selon le client : voyez avec le livreur, puis répondez." },
  retard: { titres: ["Client qui attend son colis", "Clients qui attendent leur colis"], geste: "Relancez le livreur, puis répondez." },
  plus_voulue: { titres: ["Client qui ne veut plus de son colis", "Clients qui ne veulent plus de leur colis"], geste: "Arrêtez le colis chez le livreur, ou appelez pour garder la vente." },
  echange: { titres: ["Échange demandé", "Échanges demandés"], geste: "Enregistrez l'échange, ou répondez." },
  message: { titres: ["Message d'un client", "Messages de clients"], geste: "À lire avant d'appeler ou d'envoyer le colis." },
  correction: { titres: ["Commande corrigée par le client", "Commandes corrigées par le client"], geste: "Adresse, téléphone ou articles : à relire avant d'appeler." },
  a_annuler: { titres: ["Annulation demandée au suivi", "Annulations demandées au suivi"], geste: "Demandée sans se connecter : appelez avant d'annuler." },
  a_corriger: { titres: ["Correction demandée au suivi", "Corrections demandées au suivi"], geste: "Demandée sans se connecter : appelez avant de corriger." },
  a_prevenir: { titres: ["Client à prévenir : c'est prêt", "Clients à prévenir : c'est prêt"], geste: "La commande attend au magasin, et personne ne l'a dit au client." },
  piece_attendue: { titres: ["Pièce échangée à récupérer", "Pièces échangées à récupérer"], geste: "Le client a la nouvelle : l'ancienne doit encore vous revenir." },
  reprise: { titres: ["Pièce à reprendre chez un client", "Pièces à reprendre chez des clients"], geste: "Donnez le bordereau au livreur, puis enregistrez le retour quand la pièce arrive." },
  echange_a_regler: { titres: ["Échange arrêté à régler", "Échanges arrêtés à régler"], geste: "Nouvelle pièce pas remise, ancienne chez vous : à rendre, ou à rembourser." },
  avance_a_rendre: { titres: ["Client à rembourser", "Clients à rembourser"], geste: "Payée d'avance, puis annulée, refusée ou moins chère : rendez la somme, puis « C'est rendu »." },
  facture: { titres: ["Facture à remettre", "Factures à remettre"], geste: "Au nom d'une société, sur une commande livrée : après la remise, « Je l'ai remise »." },
};

export const titreSuite = (cle: CleSuite, nombre: number): string => SUITES_DITES[cle].titres[nombre > 1 ? 1 : 0];

/** Écrit au suivi, sans se connecter : on le sait avant d'ouvrir la commande (Nadia N114). Les demandes à appliquer le disent déjà. */
const voie = (cle: CleSuite, s: Suite): string => {
  const n = s.au_suivi ?? 0;
  if (!n || cle === "a_annuler" || cle === "a_corriger") return "";
  return `${s.nombre === 1 ? "Écrit" : n === s.nombre ? "Tous écrits" : `Dont ${n} ${n > 1 ? "écrits" : "écrit"}`} sans se connecter : à vérifier.`;
};

/** Le geste, la voie, l'âge. (Une pièce à récupérer ou une facture à remettre n'attend pas de réponse.) */
export const detailSuite = (cle: CleSuite, s: Suite, maintenant: Date): string =>
  typographie([SUITES_DITES[cle].geste, voie(cle, s), s.depuis && ATTEND_UNE_REPONSE.has(cle) ? phraseAttente(s.nombre, s.depuis, "une réponse", maintenant) : ""].filter(Boolean).join(" "));
