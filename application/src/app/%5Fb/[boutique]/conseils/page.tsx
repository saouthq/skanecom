import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Gabarit } from "@/components/Gabarit";
import { EnteteListe } from "@/components/EnteteListe";
import { CarteConseil } from "@/components/Conseils";
import { cadre as chargeCadre } from "@/lib/boutique";
import { listeConseils } from "@/lib/conseils";
import { filLd, listeLd, scriptLd } from "@/lib/seo";
import { champ, t } from "@/lib/i18n";

/* ============================================================================
   LES CONSEILS DE LA BOUTIQUE — /conseils (migration …_conseils) : le plus
   récent à la une, en grand ; les autres en grille. Pour les moteurs : le
   fil d'Ariane et la liste des conseils. Une boutique sans conseil en ligne
   n'a pas cette page (introuvable) : une page vide desservirait la boutique.
   Dans l'aperçu de l'éditeur, la liste est celle que le brouillon publiera.
   ========================================================================== */
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ boutique: string }> };

async function laListe({ params }: Params) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  return { cadre, conseils: await listeConseils(cadre.boutique.id, cadre.apercu ? boutique : undefined) };
}

export async function generateMetadata(p: Params): Promise<Metadata> {
  const { cadre, conseils } = await laListe(p);
  if (conseils.length === 0) return {};
  const titres = conseils.slice(0, 3).map((c) => champ(c, "titre"));
  return {
    title: t.conseils.titre,
    description: t.seo.conseilsDescription(cadre.boutique.nom, titres).slice(0, 300),
    alternates: { canonical: "/conseils" },
  };
}

export default async function PageConseils(p: Params) {
  const { cadre, conseils } = await laListe(p);
  if (conseils.length === 0) notFound();
  const [une, ...suite] = conseils;
  const fil = [{ nom: t.conseils.titre }];
  const donnees = [
    filLd(cadre, fil, "/conseils"),
    listeLd(cadre, t.conseils.titre, conseils.map((c) => ({ nom: champ(c, "titre"), chemin: `/conseils/${c.slug}` }))),
  ].filter((x) => x !== null);

  return (
    <Gabarit>
      {donnees.length ? <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(donnees)} /> : null}
      <div className="conseils-page">
        <EnteteListe gabarit={cadre.theme.code} fil={fil} titre={t.conseils.titre} chapo={t.conseils.chapo(cadre.boutique.nom)} />
        <section className="conseils-une" aria-label={t.conseils.une}>
          <CarteConseil conseil={une} forme="une" prioritaire />
        </section>
        {suite.length ? (
          <ul className="conseils-grille" role="list">
            {suite.map((c) => (
              <li key={c.slug}><CarteConseil conseil={c} /></li>
            ))}
          </ul>
        ) : null}
      </div>
    </Gabarit>
  );
}
