import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Gabarit } from "@/components/Gabarit";
import { FilAriane } from "@/components/FilAriane";
import { CarteProduit } from "@/components/CarteProduit";
import { CarteConseil, JOUR, TexteConseil } from "@/components/Conseils";
import { cadre as chargeCadre } from "@/lib/boutique";
import { chargeConseil, listeConseils, minutesDeLecture, misAJourLe, produitsDuConseil, sommaire } from "@/lib/conseils";
import { conseilLd, filLd, scriptLd, texteBrut, titreMeta } from "@/lib/seo";
import { jeuDePhoto, urlFichier } from "@/lib/photos";
import { typographie } from "@/lib/typographie";
import { cheminDePartage } from "@/lib/theme";
import { imageDePartage } from "@/lib/partage";
import { champ, localeOgDe, t } from "@/lib/i18n";

/* ============================================================================
   UN CONSEIL — « Comment choisir sa valise cabine » (migration …_conseils) :
   le fil d'Ariane, le titre, le chapô, l'auteur (ou la boutique), la date de
   publication et celle de la mise à jour, la couverture, le sommaire (dès
   trois intertitres), le texte ; puis les produits dont il parle, avec leur
   prix et leur stock réels (les cartes du gabarit), ses rayons, et d'autres
   conseils. Pour les moteurs : un Article (titre, image, dates, auteur,
   éditeur : la boutique) et le fil d'Ariane.

   Dans l'aperçu de l'éditeur (<boutique>~<jeton>.<version>), le conseil se
   lit avec son brouillon, même hors ligne. Mis en cache comme les fiches.
   ========================================================================== */
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ boutique: string; slug: string }> };

/** Le chapô, sur une ligne, coupé au mot vers 160 caractères : la description par défaut. */
function resumeDe(texte: string): string {
  return texteBrut(texte, 160).replace(/\n/g, " ");
}

async function leConseil({ params }: Params) {
  const { boutique, slug } = await params;
  const cadre = await chargeCadre(boutique);
  const conseil = await chargeConseil(cadre.boutique.id, slug, cadre.apercu ? boutique : undefined);
  return conseil ? { cadre, conseil, boutique } : null;
}

export async function generateMetadata(p: Params): Promise<Metadata> {
  const trouve = await leConseil(p);
  if (!trouve) return {};
  const { cadre, conseil } = trouve;
  const titre = champ(conseil, "titre");
  const description = (conseil.meta_description_fr ?? "").trim() || resumeDe(champ(conseil, "chapo") || champ(conseil, "corps"));
  const chemin = `/conseils/${conseil.slug}`;
  const image = conseil.couverture ?? cheminDePartage(cadre.theme);
  return {
    title: titreMeta(conseil.meta_titre_fr, titre),
    ...(description ? { description } : {}),
    alternates: { canonical: chemin },
    // Next remplace l'openGraph du layout en entier : le nom de la boutique et la langue sont redits ici.
    openGraph: {
      type: "article", siteName: cadre.boutique.nom, locale: localeOgDe(cadre.boutique.langue_defaut), url: chemin,
      title: titre, ...(description ? { description } : {}),
      publishedTime: conseil.publie_le, modifiedTime: conseil.modifie_le,
      ...(image ? { images: [{ ...imageDePartage(image), alt: conseil.couverture_alt_fr ?? titre }] } : {}),
    },
  };
}

export default async function PageConseil(p: Params) {
  const trouve = await leConseil(p);
  if (!trouve) notFound();
  const { cadre, conseil, boutique } = trouve;
  const technique = cadre.theme.code === "technique";
  const titre = champ(conseil, "titre");
  const chapo = champ(conseil, "chapo");
  const corps = champ(conseil, "corps");
  const parties = sommaire(corps);
  const misAJour = misAJourLe(conseil);
  const chemin = `/conseils/${conseil.slug}`;

  const [produits, tous] = await Promise.all([
    produitsDuConseil(cadre.boutique.id, conseil.produits),
    listeConseils(cadre.boutique.id, cadre.apercu ? boutique : undefined),
  ]);
  const autres = tous.filter((c) => c.slug !== conseil.slug).slice(0, 3);
  const mots = corps.split(/\s+/).filter(Boolean).length;

  const fil = [{ nom: t.conseils.titre, href: "/conseils" }, { nom: titre }];
  const donnees = [
    conseilLd(cadre, {
      slug: conseil.slug, titre, description: (conseil.meta_description_fr ?? "").trim() || resumeDe(chapo || corps),
      couverture: conseil.couverture, auteur: conseil.auteur, publie_le: conseil.publie_le, modifie_le: conseil.modifie_le,
    }, produits.map((x) => ({ nom: champ(x, "nom"), slug: x.slug }))),
    filLd(cadre, fil, chemin),
  ].filter((x) => x !== null);
  const couverture = conseil.couverture ? urlFichier(conseil.couverture) : null;

  return (
    <Gabarit className="flex-1">
      {donnees.length ? <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(donnees)} /> : null}
      <article className="conseil" aria-labelledby="conseil-titre">
        <header className="enveloppe conseil-tete">
          <FilAriane etapes={fil} />
          <p className="etiquette conseil-surtitre">
            {conseil.rayons.length ? conseil.rayons.map((r) => champ(r, "nom")).join(" · ") : t.conseils.surtitre}
          </p>
          <h1 id="conseil-titre">{typographie(titre)}</h1>
          {chapo ? <p className="conseil-chapo">{typographie(chapo)}</p> : null}
          <p className="conseil-signature">
            <span className="conseil-auteur">
              <span className="conseil-auteur-initiale" aria-hidden="true">{(conseil.auteur ?? cadre.boutique.nom).trim().charAt(0)}</span>
              {t.conseils.par(conseil.auteur ?? cadre.boutique.nom)}
            </span>
            <span className="conseil-dates">
              <time dateTime={conseil.publie_le}>{t.conseils.publieLe(JOUR.format(new Date(conseil.publie_le)))}</time>
              {misAJour ? <> · <time dateTime={misAJour}>{t.conseils.misAJour(JOUR.format(new Date(misAJour)))}</time></> : null}
              {" · "}{t.conseils.minutes(minutesDeLecture(mots))}
            </span>
          </p>
        </header>

        {couverture ? (
          <figure className="enveloppe conseil-couverture">
            {/* La couverture à ses proportions (paysage, carré, portrait borné) : rien n'est rogné ; le jeu de tailles vient de jeuDePhoto. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={couverture} srcSet={jeuDePhoto(couverture)} sizes="(min-width: 1100px) 72rem, 100vw"
              alt={conseil.couverture_alt_fr ?? ""} fetchPriority="high" decoding="async" />
          </figure>
        ) : null}

        <div className="enveloppe conseil-corps" data-sommaire={parties.length >= 3 ? "" : undefined}>
          {parties.length >= 3 ? (
            <nav className="conseil-sommaire" aria-labelledby="conseil-sommaire-titre">
              <p id="conseil-sommaire-titre" className="conseil-sommaire-titre">{t.conseils.sommaire}</p>
              <ol>
                {parties.map((x) => (
                  <li key={x.ancre}><a href={`#${x.ancre}`}>{x.texte}</a></li>
                ))}
              </ol>
            </nav>
          ) : null}
          <TexteConseil corps={corps} />
        </div>

        {produits.length ? (
          <section className={`enveloppe ${technique ? "te-section" : "ed-section"} conseil-produits`} aria-labelledby="conseil-produits-titre">
            <div className={technique ? "te-section-tete" : "ed-section-tete"}>
              <div>
                <h2 id="conseil-produits-titre">{t.conseils.produits}</h2>
                {cadre.prixMasques ? null : <p className="fiche-ensemble-chapo">{t.conseils.produitsChapo}</p>}
              </div>
            </div>
            <div className={technique ? "te-grille" : "ed-grille"}>
              {produits.map((x) => (
                <CarteProduit key={x.id} produit={x} gabarit={cadre.theme.code} prixBarres={cadre.prixBarres} prixMasques={cadre.prixMasques} />
              ))}
            </div>
          </section>
        ) : null}

        {conseil.rayons.length ? (
          <nav className="enveloppe conseil-rayons" aria-labelledby="conseil-rayons-titre">
            <h2 id="conseil-rayons-titre" className="conseil-rayons-titre">{t.conseils.rayons}</h2>
            <ul className="sous-rayons" role="list">
              {conseil.rayons.map((r) => (
                <li key={r.slug}><Link href={`/categorie/${r.slug}`}>{champ(r, "nom")}</Link></li>
              ))}
            </ul>
          </nav>
        ) : null}
      </article>

      {autres.length ? (
        <section className={`enveloppe ${technique ? "te-section" : "ed-section"} conseils-autres`} aria-labelledby="conseils-autres-titre">
          <div className={technique ? "te-section-tete" : "ed-section-tete"}>
            <h2 id="conseils-autres-titre">{t.conseils.autres}</h2>
            <Link className={technique ? "te-lien-fleche" : "lien-souligne"} href="/conseils">{t.conseils.tous}</Link>
          </div>
          <ul className="conseils-grille" role="list">
            {autres.map((c) => (
              <li key={c.slug}><CarteConseil conseil={c} titre="h3" /></li>
            ))}
          </ul>
        </section>
      ) : null}
    </Gabarit>
  );
}
