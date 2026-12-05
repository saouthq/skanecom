/* ============================================================================
   LES TRANSPORTEURS CONNECTÉS (migration 125700) — un adaptateur par
   transporteur : créer le colis chez lui (référence, numéro de suivi,
   étiquette). Chaque boutique branche SON compte (Réglages → Livraison) ;
   la clé est chiffrée comme celle de Konnect.

   Prêt : « simulation » (sans clé : un colis fictif SIM-…, pour essayer le
   geste de bout en bout). Les autres attendent la documentation de l'API
   et une clé de test du transporteur : branchés, ils répondent « pas encore
   relié » plutôt que d'inventer un appel. Les relier, c'est écrire ici leur
   `creerColis` — rien d'autre ne change.
   ========================================================================== */

export type CodeTransporteur = "simulation" | "first_delivery" | "intigo" | "aramex";

export type ColisACreer = {
  numero: string;
  nom: string;
  telephone: string;
  adresse: string;
  ville: string | null;
  gouvernorat: string | null;
  /** Ce que le livreur encaisse (0 : déjà payé). */
  a_encaisser_millimes: number;
  articles: number;
  poids_grammes: number | null;
};

export type ColisCree = { reference: string; suivi: string; etiquette: string | null };
export type Resultat = { ok: true; colis: ColisCree } | { ok: false; raison: string };

type Adaptateur = {
  nom: string;
  /** Une clé d'API est-elle demandée pour le brancher ? */
  cle: boolean;
  /** Relié pour de vrai (sinon : préparé, en attente de la documentation et d'une clé). */
  relie: boolean;
  creerColis: (colis: ColisACreer, cle: string | null, mode: "essai" | "reel") => Promise<Resultat>;
};

const pasEncore = (nom: string) => async (): Promise<Resultat> => ({
  ok: false,
  raison: `${nom} n'est pas encore relié à SkanEcom : il faut leur documentation d'API et une clé de test. Écrivez le colis à la main en attendant.`,
});

export const TRANSPORTEURS: Record<CodeTransporteur, Adaptateur> = {
  simulation: {
    nom: "Simulation (essai, sans transporteur)",
    cle: false,
    relie: true,
    async creerColis(c) {
      // Un numéro stable pour une commande : recréer le colis rend le même.
      let h = 0;
      for (const ch of c.numero) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      const suivi = `SIM-${String(h % 100000000).padStart(8, "0")}`;
      return { ok: true, colis: { reference: suivi, suivi, etiquette: null } };
    },
  },
  first_delivery: { nom: "First Delivery", cle: true, relie: false, creerColis: pasEncore("First Delivery") },
  intigo: { nom: "Intigo", cle: true, relie: false, creerColis: pasEncore("Intigo") },
  aramex: { nom: "Aramex", cle: true, relie: false, creerColis: pasEncore("Aramex") },
};

// Object.hasOwn, pas `in` : « constructor » ou « toString » viennent du prototype, ce ne sont pas des codes.
export const estTransporteur = (x: string): x is CodeTransporteur => Object.hasOwn(TRANSPORTEURS, x);

/** Le contexte du chiffrement de la clé : lié à la boutique (une clé ne se déchiffre pas ailleurs). */
export const contexteTransporteur = (boutiqueId: string) => `transporteur:${boutiqueId}`;
