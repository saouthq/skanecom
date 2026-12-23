import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Gabarit } from "@/components/Gabarit";
import { Listing } from "@/components/Listing";
import { ListeProjets } from "@/components/Projets";
import { EnteteListe } from "@/components/EnteteListe";
import { cadre as chargeCadre } from "@/lib/boutique";
import { listeProduits } from "@/lib/catalogue";
import { cheminFiltres, estCanonique, litSegments, nombreFiltresActifs, versCriteres } from "@/lib/filtres";
import { critereSeul, filLd, pageFiltree, paginee, scriptLd } from "@/lib/seo";
import { champ, t } from "@/lib/i18n";
import { texte } from "@/lib/theme";

/* Tout le catalogue, filtres dans le chemin (lib/filtres.ts) : chaque liste
   filtrée est une page mise en cache, servie même pendant une panne de la base. */
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ boutique: string; filtres?: string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { boutique, filtres } = await params;
  const cadre = await chargeCadre(boutique);
  const f = litSegments(filtres);
  // Une liste filtrée par un seul critère, assez fournie, est une page pour Google (lib/seo.ts) ;
  // toute autre liste filtrée se partage, mais ne s'indexe pas. Ses pages suivantes gardent son titre
  // et sa description, avec leur rang (« — page 2 ») ; elles restent hors de l'index, comme avant.
  const premiere = { ...f, page: 1 };
  const page = critereSeul(premiere) ? pageFiltree(cadre, premiere, await listeProduits(cadre.boutique.id, versCriteres(f), f.tri, f.page), null, cadre.boutique.nb_produits) : null;
  const meta = paginee({
    titre: page?.titre ?? (cadre.theme.structure === "studio" ? texte(cadre.theme.textes, "catalogue_titre", t.studio.realisations) : t.catalogue.titre),
    description: page?.description ?? t.seo.catalogueDescription(cadre.boutique.nom, cadre.siteVitrine ? null : cadre.livraison.cod),
  }, f.page);
  return {
    title: meta.titre,
    description: meta.description,
    alternates: { canonical: cheminFiltres("/catalogue", f) },
    ...(nombreFiltresActifs(f) > 0 && !(page && f.page === 1) ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function Catalogue({ params }: Params) {
  const { boutique, filtres } = await params;
  const f = litSegments(filtres);
  if (!estCanonique("/catalogue", filtres, f)) redirect(cheminFiltres("/catalogue", f));

  const cadre = await chargeCadre(boutique);
  const liste = await listeProduits(cadre.boutique.id, versCriteres(f), f.tri, f.page);

  // Le Studio : les réalisations, en grand (components/Projets.tsx).
  if (cadre.theme.structure === "studio") {
    return (
      <Gabarit className="flex-1">
        <ListeProjets cadre={cadre} liste={liste} filtres={f} base="/catalogue" titre={texte(cadre.theme.textes, "catalogue_titre", t.studio.realisations)}
          chapo={texte(cadre.theme.textes, "catalogue_chapo") || null} fil={null} rayonActif={null} />
      </Gabarit>
    );
  }

  // La page d'une liste filtrée, en sa première page comme dans les suivantes (son titre, son fil).
  const page = pageFiltree(cadre, { ...f, page: 1 }, liste, null, cadre.boutique.nb_produits);
  const fil = page ? [{ nom: t.catalogue.titre, href: "/catalogue" }, { nom: page.titre }] : [{ nom: t.catalogue.titre }];
  const filStructure = filLd(cadre, fil, cheminFiltres("/catalogue", f));

  return (
    <Gabarit>
      {filStructure ? <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(filStructure)} /> : null}
      <EnteteListe
        gabarit={cadre.theme.code}
        fil={fil}
        titre={page?.titre ?? t.catalogue.titre}
        chapo={cadre.theme.code === "technique" ? t.catalogue.chapo : null}
        sousRayons={cadre.racines.map((c) => ({ slug: c.slug, nom: champ(c, "nom") }))}
      />
      <Listing
        boutiqueId={cadre.boutique.id}
        liste={liste}
        filtres={f}
        base="/catalogue"
        corpus={cadre.boutique.nb_produits}
        avecRayons
        gabarit={cadre.theme.code}
        prixBarres={cadre.prixBarres}
        prixMasques={cadre.prixMasques}
        filtresRapides={cadre.filtresRapides}
      />
    </Gabarit>
  );
}
