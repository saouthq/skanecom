import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { PageImport, type RechercheImport } from "@/components/console/import/PageImport";
import { exigeMembre } from "@/lib/console/session";
import { porteGestion } from "@/lib/console/import-serveur";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { nomsEquipe } from "@/lib/gestion/noms";

export const metadata: Metadata = { title: "Importer un fichier" };

/* Un import : ses colonnes, sa vérification, son résultat (le même écran à la console). */
export default async function ImportEnCours({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<RechercheImport> }) {
  const [{ slug, id }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits?reserve=import`);
  return (
    <div className="imp">
      <EnTetePage avant={<Link href={`/gestion/${slug}/produits/importer`}><Icone nom="retour" taille={14} /> Importer un autre fichier</Link>} titre="Importer un fichier" />
      {await PageImport({ porte: await porteGestion(slug, boutique.boutique_id), id, recherche, boutique: { slug, statut: boutique.statut }, nomDe: await nomsEquipe(boutique.boutique_id) })}
    </div>
  );
}
