import { cheminDemi } from "@/lib/photos";

/* ============================================================================
   EFFACER LES FICHIERS D'UNE BOUTIQUE — après ses données, jamais avant.

   Les photos vivent hors de la base (R2), rangées sous l'adresse de la
   boutique. La base a déjà effacé ses données et n'autorise cette étape
   qu'ensuite (public.console_fichiers_a_effacer) ; elle dit aussi les photos
   qu'une autre boutique montre : celles-là restent.

   Trois ceintures, parce qu'un fichier effacé ne revient pas :
   · on ne liste que le dossier de la boutique (« maymar/ », jamais « maymar ») ;
   · chaque chemin rendu est revérifié avant d'être retiré ;
   · le temps est borné : ce qui reste attend un nouveau geste, et la console
     le dit. Rien ne repart tout seul.
   ========================================================================== */

export type BilanFichiers = { effaces: number; gardes: number; fini: boolean; raison: string | null };

export type Depot = {
  lister: (slug: string, suite: string | null) => Promise<{ chemins: string[]; suite: string | null }>;
  retirer: (chemins: string[]) => Promise<void>;
};

export async function effacerFichiers(
  slug: string, montres: string[], depot: Depot, fin: number = Date.now() + 20_000, maintenant: () => number = Date.now,
): Promise<BilanFichiers> {
  const bilan: BilanFichiers = { effaces: 0, gardes: 0, fini: false, raison: null };
  // Une photo gardée l'est avec sa sœur à mi-largeur : la vitrine sert l'une ou l'autre.
  const garde = new Set(montres.flatMap((c) => [c, cheminDemi(c) ?? c]));
  try {
    let suite: string | null = null;
    do {
      if (maintenant() >= fin) return { ...bilan, raison: "Le temps d'un passage est écoulé." };
      const page = await depot.lister(slug, suite);
      const intrus = page.chemins.find((c) => !c.startsWith(`${slug}/`));
      if (intrus !== undefined) return { ...bilan, raison: `Arrêté : « ${intrus} » n'est pas à cette boutique.` };
      const partent = page.chemins.filter((c) => !garde.has(c));
      await depot.retirer(partent);
      bilan.effaces += partent.length;
      bilan.gardes += page.chemins.length - partent.length;
      suite = page.suite;
    } while (suite !== null);
    return { ...bilan, fini: true };
  } catch (e) {
    return { ...bilan, raison: e instanceof Error ? e.message : String(e) };
  }
}
