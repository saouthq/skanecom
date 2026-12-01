import type { Metadata } from "next";
import { Gabarit } from "@/components/Gabarit";
import { AccueilEditorial } from "@/components/AccueilEditorial";
import { AccueilTechnique } from "@/components/AccueilTechnique";
import { AccueilBento } from "@/components/AccueilBento";
import { AccueilImmersif } from "@/components/AccueilImmersif";
import { AccueilMonoproduit } from "@/components/AccueilMonoproduit";
import { AccueilStudio } from "@/components/AccueilStudio";
import { cadre as chargeCadre } from "@/lib/boutique";
import { donneesAccueil } from "@/lib/accueil";
import { boutiqueLd, descriptionBoutique, produitLd, scriptLd, titreBoutique } from "@/lib/seo";

/* ============================================================================
   L'ACCUEIL — composé des SECTIONS du thème de la boutique, dans l'ordre
   qu'elle a choisi (table `themes.sections`, ou les sections par défaut du
   gabarit), rendues par les composants de SON gabarit. Aucun texte de
   marque n'est écrit ici : il vient du thème.

   Chaque section « sélection » a sa propre liste (un rayon, ou tout le
   catalogue, dans l'ordre choisi) ; les avis, les questions et les marques
   (la bibliothèque, migration 59) sont lus avec elles, en parallèle.
   ========================================================================== */

export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ boutique: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  return { title: { absolute: titreBoutique(cadre) }, alternates: { canonical: "/" } };
}

export default async function Accueil({ params }: Params) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);

  const donnees = await donneesAccueil(cadre);
  // Qui est la boutique, pour Google et les assistants : son nom, son logo, ses réseaux, comment la joindre.
  // Une boutique à produit unique vend sur son accueil : le produit s'y présente aussi à Google.
  const vendu = cadre.theme.structure === "monoproduit" ? [...donnees.pieces.values()][0] : undefined;
  const structure = cadre.apercu ? [] : [
    ...boutiqueLd(cadre, descriptionBoutique(cadre)),
    ...(vendu ? [produitLd(cadre, vendu, donnees.vente?.avis ?? null)] : []),
  ];

  return (
    <Gabarit className="flex-1">
      {structure.length ? <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(structure)} /> : null}
      {cadre.theme.code === "technique" ? (
        <div className="enveloppe">
          <AccueilTechnique cadre={cadre} donnees={donnees} />
        </div>
      ) : cadre.theme.structure === "bento" ? (
        <AccueilBento cadre={cadre} donnees={donnees} />
      ) : cadre.theme.structure === "immersif" ? (
        <AccueilImmersif cadre={cadre} donnees={donnees} />
      ) : cadre.theme.structure === "monoproduit" ? (
        <AccueilMonoproduit cadre={cadre} donnees={donnees} />
      ) : cadre.theme.structure === "studio" ? (
        <AccueilStudio cadre={cadre} donnees={donnees} />
      ) : (
        <AccueilEditorial cadre={cadre} donnees={donnees} />
      )}
    </Gabarit>
  );
}
