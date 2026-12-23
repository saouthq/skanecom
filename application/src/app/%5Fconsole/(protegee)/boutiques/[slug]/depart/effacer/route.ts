import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { clientService } from "@/lib/console/service";
import { ecrireAuxProprietaires } from "@/lib/console/depart-serveur";
import { effacerFichiers } from "@/lib/console/effacement";
import { courrielEffacee } from "@/lib/courriels/plateforme";
import { listerFichiers, retirerFichiers } from "@/lib/gestion/fichiers";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { enNombre } from "@/lib/gestion/mots";

/* EFFACER LES DONNÉES D'UNE BOUTIQUE (alpha, console N065).

   Le seul endroit du dépôt qui appelle public.console_effacer_boutique, et
   toujours derrière un formulaire : un super-administrateur, sur la page de
   CETTE boutique, qui en a tapé le nom. La base revérifie chaque condition
   (rôle, boutique fermée depuis sept jours, identifiant, adresse et nom qui
   désignent la même, export rendu ou renoncement coché) et fait tout en une
   fois, ou rien.
   Les fichiers partent ensuite, une fois les données effacées : interrompus,
   ils se reprennent d'un bouton (depart/fichiers), et l'accueil le rappelle. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/depart`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    // La boutique est celle de l'adresse : le formulaire ne la choisit pas, il doit seulement dire la même.
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    if (String(formulaire.get("boutique_id") ?? "") !== b.id) return versAvecErreur(`${page}#t-effacer`, "Rechargez la page : ce formulaire n'est pas celui de cette boutique.");
    if (formulaire.get("compris") !== "1") return versAvecErreur(`${page}#t-effacer`, "Cochez que vous avez compris : rien ne reviendra.", { champ: "compris" });
    const service = clientService(ip);
    const { data, error } = await service.rpc("console_effacer_boutique", {
      p_acteur: user.id, p_boutique_id: b.id, p_slug: slug, p_nom: String(formulaire.get("nom") ?? ""), p_sans_export: formulaire.get("sans_export") === "1",
    });
    if (error) {
      const champ = ({ nom: "nom", export: "sans_export" } as Record<string, string>)[error.hint ?? ""];
      return versAvecErreur(`${page}#t-effacer`, error.hint ? `${error.message}.` : messageBase(error), champ ? { champ } : {});
    }
    rafraichirVitrine(slug);
    const fait = data as { nom: string; courriels: string[] };
    const { data: droit, error: refus } = await service.rpc("console_fichiers_a_effacer", { p_acteur: user.id, p_boutique_id: b.id });
    const f = refus ? { effaces: 0, gardes: 0, fini: false, raison: refus.message }
      : await effacerFichiers((droit as { slug: string }).slug, (droit as { gardes: string[] }).gardes, { lister: listerFichiers, retirer: retirerFichiers });
    await service.rpc("console_noter_fichiers_effaces", { p_acteur: user.id, p_boutique_id: b.id, p_nombre: f.effaces, p_fini: f.fini });
    const ecrit = b.demonstration ? null : await ecrireAuxProprietaires(fait.courriels, (k) => courrielEffacee({ nom: fait.nom }, k));
    const ok = `Les données de cette boutique sont effacées. ${f.fini ? (f.effaces ? `${enNombre(f.effaces)} fichier${f.effaces > 1 ? "s" : ""} retiré${f.effaces > 1 ? "s" : ""} avec elles.` : "Elle n'avait déposé aucun fichier.") : `Ses fichiers ne sont pas tous partis (${enNombre(f.effaces)} pour l'instant) : terminez plus bas.`} ${ecrit?.phrase ?? ""}`;
    return vers(`${page}?${new URLSearchParams({ ok: ok.trim() })}`);
  });
}
