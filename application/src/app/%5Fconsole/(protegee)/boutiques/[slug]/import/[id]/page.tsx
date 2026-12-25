import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { exigeAdmin } from "@/lib/console/session";
import { porteConsole } from "@/lib/console/import-serveur";
import { Icone } from "@/components/console/Icone";
import { PageImport, type RechercheImport } from "@/components/console/import/PageImport";

export const metadata: Metadata = { title: "Import" };

/* Un import : ses colonnes, sa vérification, son résultat (le même écran qu'au backoffice du commerçant). */
export default async function ImportEnCours({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<RechercheImport> }) {
  const { user } = await exigeAdmin();
  const [{ slug, id }, recherche] = await Promise.all([params, searchParams]);
  const boutique = await boutiqueDe(slug);
  if (!boutique) notFound();
  return (
    <div className="imp">
      <p className="page-avant"><Link href={`/boutiques/${slug}/import`}><Icone nom="retour" taille={14} /> Importer un autre fichier</Link></p>
      {await PageImport({ porte: porteConsole(slug, user.id, boutique.id), id, recherche, boutique: { slug, statut: boutique.statut } })}
    </div>
  );
}
