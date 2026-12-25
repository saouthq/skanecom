import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import type { ProduitReference } from "@/lib/console/photos-import";
import { Icone } from "@/components/console/Icone";
import { PhotosEnLot, photosQuiManquent, type LotPhotos } from "@/components/console/import/PhotosEnLot";
import { titreBoutique } from "@/lib/console/titre-boutique";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  return { title: await titreBoutique(params, "Photos") };
}

/* C5 · Les photos des articles, d'un coup : le dossier du fournisseur (ou
   son .zip), rapproché du catalogue par les références. Les envois
   précédents se relisent, et se retirent d'un geste. */
export default async function PhotosImport({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  await exigeAdmin();
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const boutique = await boutiqueDe(slug);
  if (!boutique) notFound();
  const [{ data: refs, error }, { data: lots }] = await Promise.all([
    clientService().rpc("console_references", { p_boutique_id: boutique.id }),
    clientService().rpc("console_lots_photos", { p_boutique_id: boutique.id }),
  ]);
  if (error) throw new Error(`Catalogue illisible : ${error.message}`);
  const produits = (refs ?? []) as ProduitReference[];

  return (
    <div className="pile max-w-[56rem]">
      <div className="sous-tete">
        <p className="page-avant"><Link href={`/boutiques/${slug}/import`}><Icone nom="retour" taille={14} /> Importer un catalogue</Link></p>
        <h2>Les photos des articles</h2>
        <p>{photosQuiManquent(produits, "Le catalogue est vide : importez d'abord le fichier du catalogue, puis ses photos.")}</p>
      </div>

      {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
      {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
      <PhotosEnLot base={`/boutiques/${slug}/import/photos`} produits={produits} lots={(lots ?? []) as LotPhotos[]} />
    </div>
  );
}
