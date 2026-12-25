import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { PhotosEnLot, photosQuiManquent, type LotPhotos } from "@/components/console/import/PhotosEnLot";
import { clientSession, exigeMembre } from "@/lib/console/session";
import type { ProduitReference } from "@/lib/console/photos-import";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { nomsEquipe } from "@/lib/gestion/noms";

export const metadata: Metadata = { title: "Photos en lot" };

/* Les photos des articles, d'un coup (constat N104 : dix articles importés en une fois, puis dix fiches à ouvrir
   pour leurs photos). Le même écran que la console, avec la session de la boutique. */
export default async function PhotosDuCommercant({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`/gestion/${slug}/produits?reserve=import`);
  const sb = await clientSession();
  const p = { p_boutique_id: boutique.boutique_id };
  const [{ data: refs, error }, { data: lots }, nomDe] = await Promise.all([sb.rpc("gestion_references", p), sb.rpc("gestion_lots_photos", p), nomsEquipe(boutique.boutique_id)]);
  if (error) throw new Error(`Catalogue illisible : ${error.message}`);
  const produits = (refs ?? []) as ProduitReference[];
  return (
    <div className="imp">
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Photos en lot"
        description={photosQuiManquent(produits, "Votre catalogue est vide : ajoutez ou importez d'abord vos articles, puis leurs photos.")}
      />
      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        <PhotosEnLot base={`/gestion/${slug}/produits/importer/photos`} produits={produits} lots={(lots ?? []) as LotPhotos[]} nomDe={nomDe} />
      </div>
    </div>
  );
}
