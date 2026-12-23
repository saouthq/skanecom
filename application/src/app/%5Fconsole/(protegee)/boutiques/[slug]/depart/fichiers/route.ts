import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { clientService } from "@/lib/console/service";
import { effacerFichiers } from "@/lib/console/effacement";
import { listerFichiers, retirerFichiers } from "@/lib/gestion/fichiers";
import { enNombre } from "@/lib/gestion/mots";

/* Terminer l'effacement des fichiers d'une boutique dont les données sont déjà
   parties : la base refuse pour toute autre. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/depart`;
  return ecriture(req, async ({ user, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    const service = clientService(ip);
    const { data, error } = await service.rpc("console_fichiers_a_effacer", { p_acteur: user.id, p_boutique_id: b.id });
    if (error) return versAvecErreur(page, error.hint ? `${error.message}.` : messageBase(error));
    const droit = data as { slug: string; gardes: string[] };
    const f = await effacerFichiers(droit.slug, droit.gardes, { lister: listerFichiers, retirer: retirerFichiers });
    await service.rpc("console_noter_fichiers_effaces", { p_acteur: user.id, p_boutique_id: b.id, p_nombre: f.effaces, p_fini: f.fini });
    const n = `${enNombre(f.effaces)} fichier${f.effaces > 1 ? "s" : ""} retiré${f.effaces > 1 ? "s" : ""}`;
    return f.fini ? vers(`${page}?${new URLSearchParams({ ok: `C'est fini : ${n}.` })}`)
      : versAvecErreur(page, `${n}, mais il en reste. ${f.raison ?? ""} Recommencez.`);
  });
}
