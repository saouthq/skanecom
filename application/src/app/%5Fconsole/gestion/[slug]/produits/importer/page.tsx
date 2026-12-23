import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { DeposerImport } from "@/components/console/import/EcranImport";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { nomsEquipe } from "@/lib/gestion/noms";
import type { ImportListe } from "@/lib/console/import-ecran";

export const metadata: Metadata = { title: "Importer un fichier" };

/* Importer le fichier de sa caisse ou de son fournisseur, sans passer par un
   ticket : le dépôt, et les derniers imports. La suite est à /importer/<id>. */
export default async function ImporterUnFichier({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits?reserve=import`);
  const sb = await clientSession();
  const [{ data, error }, { data: cats }, nomDe] = await Promise.all([
    sb.rpc("gestion_imports", { p_boutique_id: boutique.boutique_id }),
    // Les rayons déjà là : les dire, pour que le fichier reprenne leurs noms au lieu d'en créer de presque pareils.
    sb.from("categories").select("nom_fr").eq("boutique_id", boutique.boutique_id).is("parent_id", null).order("position").limit(30),
    nomsEquipe(boutique.boutique_id),
  ]);
  if (error) throw new Error(`Imports illisibles : ${error.message}`);
  return (
    <div className="imp">
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Importer un fichier"
        description="Le fichier de votre caisse ou de votre fournisseur devient votre catalogue, ou met à jour vos prix et vos stocks."
      />
      <DeposerImport
        base={`/gestion/${slug}/produits/importer`} erreur={messages.erreur} ok={messages.ok} derniers={((data ?? []) as ImportListe[]).map((i) => ({ ...i, acteur: nomDe(i.acteur) }))}
        rayons={((cats ?? []) as { nom_fr: string | null }[]).map((c) => c.nom_fr).filter(Boolean) as string[]}
      />
    </div>
  );
}
