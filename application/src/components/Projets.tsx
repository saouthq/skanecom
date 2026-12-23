import Link from "next/link";
import { Photo } from "./Photo";
import { FilAriane, type Etape } from "./FilAriane";
import { GalerieProjet } from "./GalerieProjet";
import { TexteDescription } from "./TexteDescription";
import { SectionContact } from "./SectionsVitrine";
import { descendance, type Cadre } from "@/lib/boutique";
import type { Liste, Produit } from "@/lib/catalogue";
import { valeurAvecUnite } from "@/lib/caracteristiques";
import { cheminFiltres, type Filtres } from "@/lib/filtres";
import { photosProduit, urlPhoto } from "@/lib/photos";
import { champ, t } from "@/lib/i18n";

/* ============================================================================
   LES RÉALISATIONS — le catalogue d'un site vitrine en structure Studio : un
   studio d'architecture montre des projets, un artisan ses pièces, un
   traiteur ses tables. Ni prix ni panier : la photo, le nom, ce qui situe le
   projet (les caractéristiques « sur la carte » : le lieu, l'année…), puis
   « Parlons de votre projet ».

   · MurProjets — les projets accrochés comme sur un mur : six places de
     formats différents, qui se répètent (app/studio.css) ; la photo partagée
     mène à la fiche (TransitionsVue), la deuxième se montre au survol.
   · ListeProjets — « Toutes les réalisations » et chaque domaine (rayon) :
     les domaines en liens, les projets sur le mur.
   · FicheProjet — la page d'un projet : la photo d'un bord à l'autre, le nom
     et ses faits, le texte, les photos (la visionneuse au clic), le
     formulaire qui part « à propos de ce projet », et le projet suivant.
   ========================================================================== */

/** Ce qui situe un projet : les caractéristiques que la boutique montre sur la
 *  carte (« La Marsa, 2024 ») ; à défaut, son domaine (rayon). */
function ligneProjet(p: Produit): string {
  const faits = (p.caracteristiques ?? []).filter((c) => c.en_carte).map((c) => valeurAvecUnite(c.valeur, c));
  return faits.length ? faits.join(", ") : p.categorie ? champ(p.categorie, "nom") : "";
}

/* La largeur de chaque place du mur, dans l'ordre (app/studio.css, .st-mur). */
const PLACES = ["100vw", "42vw", "50vw", "58vw", "33vw", "66vw"];

function Projet({ produit, rang, prioritaire = false }: { produit: Produit; rang: number; prioritaire?: boolean }) {
  const nom = champ(produit, "nom");
  const ligne = ligneProjet(produit);
  const [, seconde] = photosProduit(produit);
  return (
    <article className="st-projet">
      <Link className="st-projet-lien" href={`/produit/${produit.slug}`}>
        <Photo photo={urlPhoto(produit)} survol={seconde ?? null} ratio="3 / 2" tailles={`(min-width: 900px) ${PLACES[rang % PLACES.length]}, 100vw`} prioritaire={prioritaire} nom={nom} />
        <span className="st-projet-legende">
          <h3 className="st-projet-nom">{nom}</h3>
          {ligne ? <span className="st-projet-ligne">{ligne}</span> : null}
        </span>
      </Link>
    </article>
  );
}

export function MurProjets({ produits, prioritaires = 0 }: { produits: Produit[]; prioritaires?: number }) {
  return (
    <div className="enveloppe st-mur" data-n={produits.length}>
      {produits.map((p, i) => <Projet key={p.id} produit={p} rang={i} prioritaire={i < prioritaires} />)}
    </div>
  );
}

export function ListeProjets({
  cadre,
  liste,
  filtres,
  base,
  titre,
  chapo,
  fil,
  rayonActif,
}: {
  cadre: Cadre;
  liste: Liste;
  filtres: Filtres;
  base: string;
  titre: string;
  chapo: string | null;
  fil: Etape[] | null;
  /** Le domaine montré (son slug) ; `null` : toutes les réalisations. */
  rayonActif: string | null;
}) {
  const pages = Math.max(1, Math.ceil(liste.total / liste.par_page));
  const compte = (slug: string) => descendance(cadre.categories, slug).reduce((n, c) => n + (c.nb_produits ?? 0), 0);
  const domaines = cadre.racines.filter((r) => compte(r.slug) > 0);
  return (
    <div className="st-liste">
      <header className="enveloppe st-page-tete">
        {fil ? <FilAriane etapes={fil} /> : null}
        <h1 className="vi-titre st-page-titre">{titre}</h1>
        {chapo ? <p className="chapo st-page-chapo">{chapo}</p> : null}
        {domaines.length > 1 ? (
          <nav className="st-onglets" aria-label={t.studio.domainesTitre}>
            <Link href="/catalogue" aria-current={rayonActif === null ? "page" : undefined}>
              {t.studio.toutes} <span className="st-onglet-n">{cadre.boutique.nb_produits}</span>
            </Link>
            {domaines.map((r) => (
              <Link key={r.slug} href={`/categorie/${r.slug}`} aria-current={rayonActif === r.slug ? "page" : undefined}>
                {champ(r, "nom")} <span className="st-onglet-n">{compte(r.slug)}</span>
              </Link>
            ))}
          </nav>
        ) : null}
      </header>
      {liste.produits.length ? (
        <MurProjets produits={liste.produits} prioritaires={1} />
      ) : (
        <div className="enveloppe listing-vide">
          <h2>{t.accueil.selectionVideTitre}</h2>
          <p>{t.accueil.selectionVide}</p>
        </div>
      )}
      {pages > 1 ? (
        <nav className="enveloppe pagination st-pagination" aria-label={t.catalogue.pageSur(liste.page, pages)}>
          {liste.page > 1 ? (
            <Link className="btn btn-second" rel="prev" href={cheminFiltres(base, { ...filtres, page: liste.page - 1 })}>{t.catalogue.precedente}</Link>
          ) : null}
          <span className="legende">{t.catalogue.pageSur(liste.page, pages)}</span>
          {liste.page < pages ? (
            <Link className="btn btn-second" rel="next" href={cheminFiltres(base, { ...filtres, page: liste.page + 1 })}>{t.catalogue.suivante}</Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

export function FicheProjet({ cadre, produit, fil, suivant }: { cadre: Cadre; produit: Produit; fil: Etape[]; suivant: Produit | null }) {
  const nom = champ(produit, "nom");
  const photos = photosProduit(produit);
  const [ouverture, ...suite] = photos;
  const faits = (produit.caracteristiques ?? []).map((c) => ({ cle: c.cle, label: champ(c, "label"), valeur: valeurAvecUnite(c.valeur, c) }));
  const description = champ(produit, "description");
  const domaine = produit.categorie ? champ(produit.categorie, "nom") : null;
  return (
    <article className="st-fiche" data-fiche={produit.slug}>
      <div className="st-fiche-ouverture">
        <Photo photo={ouverture ?? null} ratio="16 / 9" tailles="100vw" prioritaire nom={nom} />
      </div>

      <header className="enveloppe st-fiche-tete">
        <div className="st-fiche-titres">
          <FilAriane etapes={fil} />
          <h1 className="vi-titre st-page-titre">{nom}</h1>
        </div>
        {faits.length || domaine ? (
          <dl className="st-faits">
            {domaine ? <div><dt>{t.studio.domaineFait}</dt><dd>{domaine}</dd></div> : null}
            {faits.map((f) => (
              <div key={f.cle}>
                <dt>{f.label}</dt>
                <dd>{f.valeur}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </header>

      {description ? (
        <div className="enveloppe st-fiche-corps">
          <h2 className="sr-only">{t.studio.leProjet}</h2>
          <div className="st-fiche-texte">
            <TexteDescription texte={description} />
            <a className="st-lien" href="#contact">{t.studio.ecrireAuSujet}</a>
          </div>
        </div>
      ) : null}

      {suite.length ? <GalerieProjet photos={photos} depuis={1} titre={t.studio.enImages} /> : null}

      <SectionContact rang={-1} section={null} cadre={cadre} produit={{ slug: produit.slug, nom }} />

      {suivant ? (
        <nav className="st-suivant" aria-label={t.studio.projetSuivant}>
          <Link className="st-suivant-lien" href={`/produit/${suivant.slug}`}>
            <span className="enveloppe st-suivant-textes">
              <span className="st-suivant-etiquette">{t.studio.projetSuivant}</span>
              <span className="st-suivant-nom">{champ(suivant, "nom")}</span>
            </span>
            <span className="st-suivant-photo" aria-hidden="true">
              <Photo photo={urlPhoto(suivant)} ratio="21 / 9" tailles="100vw" />
            </span>
          </Link>
        </nav>
      ) : null}
    </article>
  );
}
