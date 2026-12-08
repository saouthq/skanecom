import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Gabarit } from "@/components/Gabarit";
import { Listing } from "@/components/Listing";
import { ListeProjets } from "@/components/Projets";
import { EnteteListe } from "@/components/EnteteListe";
import { ConseilsLies } from "@/components/Conseils";
import { cadre as chargeCadre, descendance } from "@/lib/boutique";
import { listeProduits, rayonDeplace } from "@/lib/catalogue";
import { conseilsCitant } from "@/lib/conseils";
import { cheminFiltres, estCanonique, litSegments, nombreFiltresActifs, versCriteres } from "@/lib/filtres";
import { champ, t } from "@/lib/i18n";
import { texte } from "@/lib/theme";
import { critereSeul, descriptionRayon, filLd, pageFiltree, racineDe as racineSite, scriptLd, titreMeta } from "@/lib/seo";

/* Un rayon, ses sous-rayons compris (rayons profonds de la quincaillerie :
   Plomberie › Raccords › Laiton). Filtres dans le chemin, comme le catalogue. */
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ boutique: string; slug: string; filtres?: string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { boutique, slug, filtres } = await params;
  const cadre = await chargeCadre(boutique);
  const categorie = cadre.categories.find((c) => c.slug === slug);
  if (!categorie) return {};
  const f = litSegments(filtres);
  // « Perceuses STANLEY » : le rayon filtré par un seul critère, assez fourni, est une page pour Google.
  const page = critereSeul(f)
    ? pageFiltree(cadre, f, await listeProduits(cadre.boutique.id, versCriteres(f, slug), f.tri, f.page), champ(categorie, "nom"),
        descendance(cadre.categories, slug).reduce((n, c) => n + (c.nb_produits ?? 0), 0))
    : null;
  if (page) return { title: page.titre, description: page.description, alternates: { canonical: cheminFiltres(`/categorie/${slug}`, f) } };
  return {
    // Ceux écrits « pour Google » au backoffice (Rayons → Dans Google) ; sinon le nom, et la description
    // du rayon quand elle dit quelque chose, sinon une phrase propre à ce rayon et à cette boutique.
    title: titreMeta(categorie.meta_titre_fr, champ(categorie, "nom")),
    description: descriptionRayon(cadre, categorie),
    alternates: { canonical: cheminFiltres(`/categorie/${slug}`, f) },
    ...(nombreFiltresActifs(f) > 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

/** Le rayon de premier niveau d'un rayon (lui-même s'il en est un) : la puce allumée des domaines. */
function racineDe<C extends { id: string; parent_id: string | null }>(categories: C[], c: C): C {
  let r = c;
  for (let garde = 0; r.parent_id && garde < 10; garde++) r = categories.find((x) => x.id === r.parent_id) ?? r;
  return r;
}

export default async function Rayon({ params }: Params) {
  const { boutique, slug, filtres } = await params;
  const base = `/categorie/${slug}`;
  const f = litSegments(filtres);
  if (!estCanonique(base, filtres, f)) redirect(cheminFiltres(base, f));

  const cadre = await chargeCadre(boutique);
  const categorie = cadre.categories.find((c) => c.slug === slug);
  if (!categorie) {
    // Un rayon renommé au backoffice : son ancienne adresse mène à la nouvelle (filtres gardés).
    const nouvelle = await rayonDeplace(cadre.boutique.id, slug);
    if (nouvelle && nouvelle !== slug) permanentRedirect(cheminFiltres(`/categorie/${nouvelle}`, f));
    notFound();
  }

  const famille = descendance(cadre.categories, slug);
  const sousRayons = cadre.categories.filter((c) => c.parent_id === categorie.id);
  const parent = cadre.categories.find((c) => c.id === categorie.parent_id);
  const [liste, conseils] = await Promise.all([
    listeProduits(cadre.boutique.id, versCriteres(f, slug), f.tri, f.page),
    // Les conseils qui citent ce rayon (migration …_conseils) : sous la liste.
    cadre.conseils > 0 ? conseilsCitant(cadre.boutique.id, { rayon: slug }) : Promise.resolve([]),
  ]);
  const nom = champ(categorie, "nom");

  // Le Studio : un domaine de réalisations (components/Projets.tsx).
  if (cadre.theme.structure === "studio") {
    const filStudio = filLd(cadre, [{ nom: texte(cadre.theme.textes, "catalogue_titre", t.studio.realisations), href: "/catalogue" },
      ...(parent ? [{ nom: champ(parent, "nom"), href: `/categorie/${parent.slug}` }] : []), { nom }], base);
    return (
      <Gabarit className="flex-1">
        {filStudio ? <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(filStudio)} /> : null}
        <ListeProjets cadre={cadre} liste={liste} filtres={f} base={base} titre={nom} chapo={champ(categorie, "description") || null}
          fil={[{ nom: texte(cadre.theme.textes, "catalogue_titre", t.studio.realisations), href: "/catalogue" }, ...(parent ? [{ nom: champ(parent, "nom"), href: `/categorie/${parent.slug}` }] : []), { nom }]}
          rayonActif={racineDe(cadre.categories, categorie).slug} />
      </Gabarit>
    );
  }

  const page = pageFiltree(cadre, f, liste, nom, famille.reduce((n, c) => n + (c.nb_produits ?? 0), 0));
  const fil = [
    { nom: t.commun.toutLeCatalogue, href: "/catalogue" },
    ...(parent ? [{ nom: champ(parent, "nom"), href: `/categorie/${parent.slug}` }] : []),
    ...(page ? [{ nom, href: `/categorie/${slug}` }, { nom: page.titre }] : [{ nom }]),
  ];
  /* Données structurées du rayon : son fil d'Ariane, et les pièces de la page
     (la liste que Google et les assistants lisent d'un coup). */
  const site = racineSite(cadre);
  const structure = [
    filLd(cadre, fil, cheminFiltres(base, f)),
    site && liste.produits.length ? {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: nom,
      numberOfItems: liste.produits.length,
      itemListElement: liste.produits.map((p, i) => ({
        "@type": "ListItem", position: i + 1, name: champ(p, "nom"), url: `${site}/produit/${p.slug}`,
      })),
    } : null,
  ].filter((x) => x !== null);

  return (
    <Gabarit>
      {structure.length ? <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(structure)} /> : null}
      <EnteteListe
        gabarit={cadre.theme.code}
        fil={fil}
        titre={page?.titre ?? nom}
        chapo={champ(categorie, "description")}
        sousRayons={sousRayons.map((c) => ({
          slug: c.slug,
          nom: champ(c, "nom"),
          compte: descendance(cadre.categories, c.slug).reduce((n, d) => n + (d.nb_produits ?? 0), 0),
          image: c.image_chemin ?? null,
        })).filter((r) => r.compte > 0) /* un sous-rayon encore vide (créé au backoffice) n'est pas une impasse pour le client */}
      />
      <Listing
        liste={liste}
        filtres={f}
        base={base}
        corpus={famille.reduce((n, c) => n + (c.nb_produits ?? 0), 0)}
        avecRayons={false}
        gabarit={cadre.theme.code}
        prixBarres={cadre.prixBarres}
        prixMasques={cadre.prixMasques}
        filtresRapides={cadre.filtresRapides}
      />
      <ConseilsLies conseils={conseils} gabarit={cadre.theme.code} titre={t.conseils.liesRayon} id="rayon-conseils-titre" />
    </Gabarit>
  );
}
