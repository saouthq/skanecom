import { notFound } from "next/navigation";
import { lisImport, type PorteImport } from "@/lib/console/import-serveur";
import { messageImport, type AnnulationImport } from "@/lib/console/import-ecran";
import { pasEncoreOuverte } from "@/lib/maintenance";
import { ColonnesImport, ResultatImport, VerifierImport } from "./EcranImport";

export type RechercheImport = { etape?: string; entete?: string; choix?: string; ok?: string; erreur?: string; annuler?: string };

/** Un import, à l'étape où il en est (les deux pages, backoffice et console, l'habillent de leur en-tête). */
export async function PageImport({ porte, id, recherche, nomDe = (qui) => qui, boutique }: {
  porte: PorteImport; id: string; recherche: RechercheImport;
  /** De qui est le catalogue : pas encore ouverte, ses clients ne verront rien « dès maintenant ». */
  boutique: { slug: string; statut: string };
  /** Le nom des membres (lib/gestion/noms.ts), au backoffice. */
  nomDe?: (qui: string) => string;
}) {
  const imp = await lisImport(porte, id);
  if (!imp) notFound();
  const commun = { imp, base: porte.base, console: porte.console, erreur: recherche.erreur };
  if (imp.statut === "applique" || imp.statut === "annule") {
    let simulation: AnnulationImport | null = null;
    let erreur = recherche.erreur;
    if (recherche.annuler === "1" && imp.statut === "applique") {
      const r = await porte.geste("annuler", id, { p_simuler: true });
      if (r.error) erreur = messageImport(r.error);
      else simulation = r.data as AnnulationImport;
    }
    return <ResultatImport {...commun} erreur={erreur} ok={recherche.ok} simulation={simulation} nomDe={nomDe} />;
  }
  if (imp.statut === "colonnes" || recherche.etape === "colonnes") return <ColonnesImport {...commun} entete={recherche.entete} choix={recherche.choix} />;
  return <VerifierImport {...commun} ouverte={!(await pasEncoreOuverte(boutique.statut, boutique.slug))} />;
}
