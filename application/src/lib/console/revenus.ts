import { attendOuverture } from "@/lib/maintenance";

/* ============================================================================
   LES REVENUS DE SKANECOM — ce que rend public.console_revenus, et les
   totaux que la page en tire. Une boutique « ouverte pour l'équipe
   seulement » est active en base, mais ses visiteurs voient « Ouverture
   prochaine » : elle ne rapporte encore rien, elle compte à l'ouverture
   (alpha, 23/12 : 447 TND annoncés au lieu de 248).
   ========================================================================== */

/** Quand un client en retard passe dans « À surveiller » : dit à côté du compte des retards (alpha, console N095 :
 *  « 1 client en retard » ici, et rien là-bas, sans un mot pour dire pourquoi). */
export const retardDit = (jours: number): string =>
  `dans « À surveiller » ${jours ? `après ${jours} jour${jours > 1 ? "s" : ""} de retard` : "dès le premier jour de retard"}`;

export type FormuleRevenus = { code: string; nom: string; prix: number | null; actives: number; en_preparation: number; suspendues: number };
export type BoutiqueRevenus = {
  slug: string; nom: string; statut: string; formule: string | null; formule_nom: string | null;
  /** Son prix : le sien s'il en a un (prix_propre), sinon celui de sa formule. */
  prix: number | null; prix_propre?: boolean; personnalisee?: boolean;
  /** Ouverte pour son équipe seulement (posé par bilanRevenus). */
  pour_equipe?: boolean;
  /** L'échu et les jours de retard sont ceux d'aujourd'hui, comptés par la base (private.situation_du_jour). */
  skanfact: { raison_sociale: string; contrat: boolean; lue_le: string | null; reste: string | null; echu: string | null; retard: number | null } | null;
};
export type DonneesRevenus = {
  formules: FormuleRevenus[];
  boutiques: BoutiqueRevenus[];
  skanfact: { reliees: number; lues: number; reste: string; echu: string; en_retard: number; lue_le: string | null };
  /** Après combien de jours un retard se signale (…_seuil_de_retard). */
  seuil_retard?: number;
};

/** Les boutiques (slug) qui n'attendent que leur ouverture au public. */
export function slugsPourEquipe(boutiques: { slug: string; message: string | null }[] | null | undefined): Set<string> {
  return new Set((boutiques ?? []).filter((b) => attendOuverture(b.message)).map((b) => b.slug));
}

export function bilanRevenus(r: DonneesRevenus, pourEquipe: Set<string>) {
  const boutiques = r.boutiques.map((b): BoutiqueRevenus => (b.statut === "active" && pourEquipe.has(b.slug) ? { ...b, pour_equipe: true } : b));
  const somme = (l: BoutiqueRevenus[]) => l.reduce((n, b) => n + (b.prix ?? 0), 0);
  const ouvertes = boutiques.filter((b) => b.statut === "active" && !b.pour_equipe);
  const aOuvrir = boutiques.filter((b) => b.statut === "en_preparation" || b.pour_equipe);
  const suspendues = boutiques.filter((b) => b.statut === "suspendue");
  const payantes = ouvertes.filter((b) => b.prix !== null);
  const formules = r.formules.map((f) => {
    const de = (l: BoutiqueRevenus[]) => l.filter((b) => b.formule === f.code);
    return { ...f, actives: de(ouvertes).length, en_preparation: de(aOuvrir).length, suspendues: de(suspendues).length, revenu: somme(de(ouvertes)) };
  });
  const total = (cle: "actives" | "en_preparation" | "suspendues") => formules.reduce((n, f) => n + f[cle], 0);
  return {
    boutiques, formules, ouvertes: ouvertes.length, payantes: payantes.length,
    mensuel: somme(payantes), aVenir: somme(aOuvrir), aOuvrir: aOuvrir.length, enPause: somme(suspendues),
    aFixer: ouvertes.filter((b) => b.formule && b.prix === null).length,
    sansFormule: ouvertes.filter((b) => !b.formule).length,
    // Une boutique à son propre prix compte, même quand aucune formule n'a encore le sien.
    aucunPrix: !payantes.length && r.formules.every((f) => f.prix === null),
    totaux: { actives: total("actives"), en_preparation: total("en_preparation"), suspendues: total("suspendues") },
  };
}
