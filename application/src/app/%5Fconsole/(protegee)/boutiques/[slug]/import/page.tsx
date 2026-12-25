import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import Link from "next/link";
import { DeposerImport } from "@/components/console/import/EcranImport";
import { Icone } from "@/components/console/Icone";
import type { ImportListe } from "@/lib/console/import-ecran";
import { titreBoutique } from "@/lib/console/titre-boutique";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: await titreBoutique(params, "Import") };
}

/* C5 · Importer un catalogue pour un client : le même écran et le même moteur
   que son backoffice (Catalogue → « Importer un fichier »), et ses photos. */
export default async function Import({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { user } = await exigeAdmin();
  const [{ slug }, { erreur, ok }] = await Promise.all([params, searchParams]);
  const { data } = await clientService().rpc("console_boutique", { p_slug: slug });
  if (!data) notFound();
  const { boutique } = data as { boutique: { id: string; nom: string } };
  // Les rayons déjà là (le métier en pose) : les dire, pour que le fichier reprenne leurs noms au lieu d'en créer de presque pareils.
  const [{ data: rayons }, { data: imports }] = await Promise.all([
    clientService().from("categories").select("nom_fr, parent_id").eq("boutique_id", boutique.id).is("parent_id", null).order("position").limit(40),
    // Les siens et ceux de la console : « ses prix sont faux depuis hier » se lit ici (alpha, console N111).
    clientService().rpc("console_imports", { p_acteur: user.id, p_boutique_id: boutique.id }),
  ]);
  const dejaLa = ((rayons ?? []) as { nom_fr: string | null }[]).map((r) => r.nom_fr).filter(Boolean) as string[];

  return (
    <div className="imp">
      <div className="sous-tete">
        <h2>Importer un catalogue</h2>
        <p>Le propriétaire et les administrateurs de la boutique ont le même écran chez eux : Catalogue, « Importer un fichier ».</p>
      </div>
      <DeposerImport base={`/boutiques/${slug}/import`} erreur={erreur} ok={ok} rayons={dejaLa} derniers={(imports ?? []) as ImportListe[]} />
      <section className="carte mt-5" aria-labelledby="t-photos">
        <div className="carte-tete">
          <div>
            <h2 id="t-photos" className="carte-titre-icone"><Icone nom="photo" /> Les photos des produits</h2>
            <p>Le dossier de photos du fournisseur (ou son .zip), nommées d&apos;après les références : la console les range sous leurs produits.</p>
          </div>
        </div>
        <div className="carte-pied">
          <Link href={`/boutiques/${slug}/import/photos`} className="btn btn-second">Déposer les photos</Link>
        </div>
      </section>
    </div>
  );
}
