/* ============================================================================
   LA MISE EN PLACE D'UNE BOUTIQUE (C6) — les onze étapes que rend
   public.console_mise_en_place, dites pour Skander : ce qu'il faut faire,
   ce qu'on en sait, où le faire. Les étapes « manuelles » se cochent depuis
   la console ; les autres se constatent dans la base.
   ========================================================================== */

import { LIBELLES_THEME } from "./libelles";

export type CleEtape =
  | "recueil" | "marque" | "catalogue" | "domaine" | "branchements"
  | "legal" | "conditions" | "equipe" | "commande_test" | "formation" | "mise_en_ligne";

export type EtapeBrute = {
  cle: CleEtape;
  manuelle: boolean;
  fait: boolean;
  le: string | null;
  par?: string | null;
  detail?: Record<string, unknown>;
};

export type MiseEnPlace = { creee_le: string; etapes: EtapeBrute[] };

export const ETAPES_MISE_EN_PLACE: Record<CleEtape, { titre: string; aide: string }> = {
  recueil: { titre: "Recueil des éléments", aide: "Logo, couleurs, photos, fichier catalogue, conditions de livraison, transporteur habituel." },
  marque: { titre: "Marque", aide: "Gabarit, couleurs, logo et images de l'accueil." },
  catalogue: { titre: "Catalogue", aide: "Import, contrôle des prix et du stock, photos." },
  domaine: { titre: "Domaine", aide: "Le domaine du client, branché sur la vitrine." },
  branchements: { titre: "Branchements", aide: "Le livreur et le WhatsApp de confirmation, dans les réglages du backoffice." },
  legal: { titre: "Informations légales", aide: "Raison sociale, siège, RNE, matricule fiscal, courriel, dans les réglages du backoffice." },
  conditions: { titre: "Conditions de service", aide: "Les conditions de SkanEcom et l'accord de traitement des données, acceptés par le propriétaire depuis son backoffice." },
  equipe: { titre: "Équipe", aide: "Le propriétaire invité, et ses employés." },
  commande_test: { titre: "Commande test", aide: "De bout en bout : commande, confirmation, bordereau, livraison et refus simulés." },
  formation: { titre: "Formation", aide: "Une à deux heures avec l'équipe du client." },
  mise_en_ligne: { titre: "Mise en ligne", aide: "La boutique ouverte, puis un suivi rapproché le premier mois." },
};

const LEGAUX: Record<string, string> = {
  "legal.raison_sociale": "raison sociale",
  "legal.adresse": "siège",
  "legal.identifiant_rne": "RNE",
  "legal.matricule_fiscal": "matricule fiscal",
  "legal.email": "courriel",
};

/** Personne ne pourrait joindre cette boutique depuis sa vitrine : ni téléphone, ni WhatsApp, ni e-mail, ni formulaire
 *  (private.joignable ; bêta, Hajer H001). Une réponse d'avant ne le dit pas : on n'empêche rien. */
export const injoignable = (m: MiseEnPlace | null): boolean =>
  (m?.etapes ?? []).some((e) => e.cle === "branchements" && e.detail?.joignable === false);
export const SANS_CONTACT = "Personne ne pourrait la joindre : ni téléphone, ni WhatsApp, ni e-mail. Le commerçant en ajoute un dans Réglages → Contact ; elle s'ouvre au public ensuite.";

/** Ce qu'on sait d'une étape, en une ligne (ou null). */
export function detailEtape(e: EtapeBrute): string | null {
  const d = (e.detail ?? {}) as Record<string, unknown>;
  switch (e.cle) {
    case "marque":
      return e.fait ? `Gabarit ${(LIBELLES_THEME[String(d.gabarit)] ?? "Éditorial").toLowerCase()}${d.logo ? ", avec son logo" : ", sans logo"}.` : null;
    case "catalogue": {
      const publies = Number(d.publies ?? 0);
      const sansPhoto = Number(d.sans_photo ?? 0);
      const sansTexte = Number(d.sans_description ?? 0);
      const dont = [sansPhoto ? `${sansPhoto} sans photo` : null, sansTexte ? `${sansTexte} sans description` : null].filter(Boolean).join(" et ");
      if (!Number(d.produits ?? 0)) return "Aucun produit pour l'instant.";
      return `${publies} produit${publies > 1 ? "s" : ""} en vitrine${dont ? `, dont ${dont}` : ""}.`;
    }
    case "domaine":
      return d.hote ? `${d.hote}${d.certificat === "actif" ? " · certificat actif" : " · certificat en attente"}` : "Seulement l'adresse de la plateforme.";
    case "branchements": {
      const manque = [d.transporteur ? null : "le transporteur", d.whatsapp ? null : "le WhatsApp"].filter(Boolean);
      const base = manque.length ? `Manque ${manque.join(" et ")}.` : `Livreur : ${String(d.transporteur)}.`;
      // L'état réel du paiement en ligne (G9) : le module allumé n'est pas un paiement actif.
      const konnect: Record<string, string> = {
        a_brancher: " Paiement en ligne : compte Konnect à brancher.",
        eteint: " Paiement en ligne : compte branché, pas encore allumé par la boutique.",
        actif_essai: " Paiement en ligne actif, en mode essai (aucun argent réel).",
        actif: " Paiement en ligne actif.",
      };
      return `${base}${konnect[String(d.konnect)] ?? ""}`;
    }
    case "legal": {
      // Dans l'ordre du formulaire du backoffice (la base les rend triés par clé).
      const manquants = Object.keys(LEGAUX).filter((c) => ((d.manquants ?? []) as string[]).includes(c)).map((c) => LEGAUX[c]);
      // Une facture faite sans TVA ne se corrige plus : à savoir avant d'ouvrir (…_facturez_vous_la_tva).
      const tva = d.tva_dite === false ? " Reste à savoir si elle facture la TVA." : "";
      return `${manquants.length ? `Manque : ${manquants.join(", ")}.` : "Complètes : les pages légales de la vitrine les reprennent."}${tva}`;
    }
    case "conditions": {
      if (!d.en_vigueur) return "Aucune version publiée pour l'instant (console, Conditions de service).";
      if (e.fait) return `Version ${d.en_vigueur} acceptée${e.par ? ` par ${e.par}` : ""}.`;
      return d.acceptee ? `Version ${d.acceptee} acceptée ; la version ${d.en_vigueur} attend le propriétaire.` : `La version ${d.en_vigueur} attend l'accord du propriétaire.`;
    }
    case "equipe": {
      const n = Number(d.membres ?? 0);
      return n ? `${n} membre${n > 1 ? "s" : ""} actif${n > 1 ? "s" : ""}.` : "Personne pour l'instant.";
    }
    case "commande_test": {
      const n = Number(d.commandes ?? 0);
      if (!n) return "Aucune commande pour l'instant.";
      const livrees = Number(d.livrees ?? 0);
      const refusees = Number(d.refusees ?? 0);
      const dont = [
        livrees ? `${livrees} livrée${livrees > 1 ? "s" : ""}` : null,
        refusees ? `${refusees} refusée${refusees > 1 ? "s" : ""}` : null,
      ].filter(Boolean);
      return `${n} commande${n > 1 ? "s" : ""} en base${dont.length ? `, dont ${dont.join(" et ")}` : ", aucune encore livrée"}.`;
    }
    default:
      return null;
  }
}

/** Ce qui n'empêche pas d'ouvrir une boutique, mais que ses premiers visiteurs verront : des articles sans
 *  photo ou sans description, aucune commande d'essai. Dit dans le panneau « Ouvrir » (alpha, 23/12 : « Tout
 *  est prêt » pour 55 articles sans une photo). */
export function conseilsAvantOuverture(etapes: EtapeBrute[]): string[] {
  const de = (cle: CleEtape) => etapes.find((e) => e.cle === cle);
  const d = (de("catalogue")?.detail ?? {}) as Record<string, unknown>;
  const n = (k: string) => Number(d[k] ?? 0);
  const articles = (x: number, quoi: string) => `${x.toLocaleString("fr-FR")} article${x > 1 ? "s" : ""} en vitrine sans ${quoi}`;
  const essai = de("commande_test");
  return [
    n("sans_photo") ? articles(n("sans_photo"), "photo") : null,
    n("sans_description") ? articles(n("sans_description"), "description") : null,
    essai && !essai.fait ? "la commande d'essai, de bout en bout" : null,
  ].filter((x): x is string => x !== null);
}

/** « J+3 » : le jour de la mise en place où l'étape a été faite. */
export function jourDe(le: string, creeeLe: string): string {
  const jours = Math.max(0, Math.floor((new Date(le).getTime() - new Date(creeeLe).getTime()) / 86_400_000));
  return `J+${jours}`;
}
