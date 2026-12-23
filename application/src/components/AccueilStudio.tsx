import Link from "next/link";
import { Photo } from "./Photo";
import { PhotoOuverture } from "./PhotoOuverture";
import { Engagements } from "./AccueilEditorial";
import { SectionBannieres, SectionEntrees, SectionLookbook, SectionPiece } from "./SectionsCommunes";
import { AvisClients, Marques, Partenaires, QuestionsFrequentes } from "./SectionsBibliotheque";
import { Lignes, SectionContact, SectionEtapes, SectionServices } from "./SectionsVitrine";
import { MurProjets } from "./Projets";
import { descendance, racinesGarnies, type Cadre } from "@/lib/boutique";
import type { Produit } from "@/lib/catalogue";
import type { DonneesAccueil } from "@/lib/accueil";
import { aUnContact, contactDe } from "@/lib/contact";
import { texte, type Section } from "@/lib/theme";
import { urlFichier } from "@/lib/photos";
import { champ, t } from "@/lib/i18n";

/* ============================================================================
   L'ACCUEIL STUDIO — le site vitrine qui se fait contacter : un studio
   d'architecture, une agence, un artisan sur mesure, un restaurant.

   On y entre comme dans un lieu : la photo d'abord, bord à bord, sans rien
   posé dessus ; le titre dessous, à gauche. Les réalisations se suivent
   comme sur un mur d'accrochage, jamais deux fois au même format. Les
   domaines sont une liste de grands mots, qui montrent leur photo quand on
   les désigne. Une seule surface de couleur, l'aplat du contact.
   Ni cartes, ni pastilles, ni ombres : le blanc tient la page (app/studio.css).
   Les fiches et le catalogue sont ceux du Studio (components/Projets.tsx).
   Préfixe st- (vi- pour les sections communes).
   ========================================================================== */

type Props = { cadre: Cadre; donnees: DonneesAccueil };

export function AccueilStudio({ cadre, donnees }: Props) {
  const garnis = racinesGarnies(cadre);
  return (
    <div className="st-accueil">
      {cadre.theme.sections.map((s, i) => {
        switch (s.type) {
          case "hero":
            return <Ouverture key={i} rang={i} section={s} cadre={cadre} />;
          case "texte":
            return <Manifeste key={i} rang={i} section={s} />;
          case "selection": {
            const produits = donnees.selections.get(i) ?? [];
            return produits.length ? <Realisations key={i} rang={i} section={s} produits={produits} /> : null;
          }
          case "rayons":
            return garnis.length > 1 ? <Domaines key={i} rang={i} section={s} cadre={cadre} rayons={garnis} /> : null;
          case "editorial":
            return <Recit key={i} rang={i} section={s} cadre={cadre} />;
          case "services":
            return <SectionServices key={i} rang={i} section={s} />;
          case "etapes":
            return <SectionEtapes key={i} rang={i} section={s} />;
          case "contact":
            return <SectionContact key={i} rang={i} section={s} cadre={cadre} />;
          case "piece":
            return <SectionPiece key={i} rang={i} section={s} donnees={donnees} cadre={cadre} />;
          case "lookbook":
            return <SectionLookbook key={i} rang={i} section={s} donnees={donnees} cadre={cadre} />;
          case "bannieres":
            return <SectionBannieres key={i} rang={i} section={s} cadre={cadre} />;
          case "entrees":
            return <SectionEntrees key={i} rang={i} section={s} />;
          case "engagements":
            return <Engagements key={i} rang={i} section={s} cadre={cadre} />;
          case "avis":
            return donnees.avis ? (
              <div key={i} className="enveloppe ed-section" data-section={i}>
                <AvisClients avis={donnees.avis} gabarit="editorial"
                  tete={<Tete titre={texte(s.textes, "titre", t.accueil.avisTitre)} etiquette={texte(s.textes, "etiquette", t.accueil.avisEtiquette)} />} />
              </div>
            ) : null;
          case "questions": {
            const q = donnees.questions.get(i);
            return q ? (
              <div key={i} className="enveloppe ed-section" data-section={i}>
                <QuestionsFrequentes questions={q} gabarit="editorial"
                  tete={() => <Tete titre={texte(s.textes, "titre", t.accueil.questionsTitre)} etiquette={texte(s.textes, "etiquette") || undefined} />} />
              </div>
            ) : null;
          }
          case "partenaires":
            return (
              <div key={i} className="enveloppe ed-section" data-section={i}>
                <Partenaires logos={s.diapos} gabarit="editorial" chapo={texte(s.textes, "chapo") || undefined}
                  tete={<Tete titre={texte(s.textes, "titre", t.accueil.partenairesTitre)} etiquette={texte(s.textes, "etiquette") || undefined} />} />
              </div>
            );
          case "marques":
            return donnees.marques.length ? (
              <div key={i} className="enveloppe ed-section" data-section={i}>
                <Marques marques={donnees.marques} gabarit="editorial"
                  tete={<Tete titre={texte(s.textes, "titre", t.accueil.marquesTitre)} etiquette={texte(s.textes, "etiquette") || undefined} />} />
              </div>
            ) : null;
        }
      })}
    </div>
  );
}

function Tete({ titre, etiquette }: { titre: string; etiquette?: string }) {
  return (
    <div className="ed-section-tete st-tete">
      <div>
        {etiquette ? <p className="etiquette" key={etiquette} data-texte="etiquette">{etiquette}</p> : null}
        <h2 key={titre} data-texte="titre" data-lignes="" className="vi-titre"><Lignes texte={titre} /></h2>
      </div>
    </div>
  );
}

/* L'ouverture : la photo d'un bord à l'autre de l'écran, puis le titre à gauche
   et, à sa droite, le chapô et les deux gestes. */
function Ouverture({ rang, section, cadre }: { rang: number; section: Extract<Section, { type: "hero" }>; cadre: Cadre }) {
  const titre = texte(section.textes, "titre", cadre.boutique.nom);
  const chapo = texte(section.textes, "chapo") || texte(cadre.theme.textes, "resume");
  const etiquette = texte(section.textes, "etiquette");
  const alt = texte(section.textes, "image_alt", cadre.boutique.nom);
  const lien = section.lien ?? "/catalogue";
  const cta = texte(section.textes, "cta", t.studio.toutesLesRealisations);
  const image = section.image && !section.image.detouree ? section.image : null;
  const contact = aUnContact(contactDe(cadre)) || Boolean(cadre.formulaire);
  return (
    <section className="st-ouverture" data-section={rang} data-sans-image={image ? undefined : ""}>
      {image ? (
        <div className="st-ouverture-media">
          <PhotoOuverture className="st-ouverture-image" paysage={urlFichier(image.chemin)} portrait={image.portrait ? urlFichier(image.portrait) : undefined} alt={alt} />
        </div>
      ) : null}
      <div className="enveloppe st-ouverture-tete">
        <div className="st-ouverture-titres">
          {etiquette ? <p className="etiquette" key={etiquette} data-texte="etiquette">{etiquette}</p> : null}
          <h1 className="vi-titre st-ouverture-titre" key={titre} data-texte="titre" data-lignes=""><Lignes texte={titre} /></h1>
        </div>
        <div className="st-ouverture-suite">
          {chapo ? <p className="chapo" key={chapo} data-texte="chapo">{chapo}</p> : null}
          <div className="st-gestes">
            <Link className="btn btn-primaire" href={lien}><span key={cta} data-texte="cta">{cta}</span></Link>
            {contact && lien !== "/contact" ? <Link className="st-lien" href="/contact">{t.studio.parlonsDeVotreProjet}</Link> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Le manifeste en deux temps : sa première phrase, en encre ; la suite, en retrait. */
function deuxTemps(corps: string): [string, string] {
  const m = /^(.+?[.!?…])\s+(\S[\s\S]*)$/.exec(corps.trim());
  return m ? [m[1], m[2]] : [corps.trim(), ""];
}

/* Le manifeste : un paragraphe composé en grand, décalé vers la droite ; sa suite en retrait. */
function Manifeste({ rang, section }: { rang: number; section: Extract<Section, { type: "texte" }> }) {
  const titre = texte(section.textes, "titre");
  const corps = texte(section.textes, "texte");
  if (!titre && !corps) return null;
  const etiquette = texte(section.textes, "etiquette");
  const [fort, suite] = deuxTemps(corps);
  return (
    <section className="enveloppe st-manifeste st-section" data-section={rang}>
      {etiquette ? <p className="etiquette" key={etiquette} data-texte="etiquette">{etiquette}</p> : null}
      {titre ? <h2 className="st-manifeste-titre" key={titre} data-texte="titre">{titre}</h2> : null}
      {corps ? (
        <p className="st-manifeste-texte" key={corps} data-texte="texte">
          <span className="st-manifeste-fort">{fort}</span>
          {suite ? <> <span className="st-manifeste-suite">{suite}</span></> : null}
        </p>
      ) : null}
    </section>
  );
}

/* La tête d'une section : le titre ; en face, son lien. */
function TeteSection({ etiquette, titre, lien }: { etiquette?: string; titre: string; lien?: { href: string; texte: string } }) {
  return (
    <div className="enveloppe st-section-tete">
      <div>
        {etiquette ? <p className="etiquette" key={etiquette} data-texte="etiquette">{etiquette}</p> : null}
        <h2 className="vi-titre" key={titre} data-texte="titre" data-lignes=""><Lignes texte={titre} /></h2>
      </div>
      {lien ? <Link className="st-lien" href={lien.href}><span key={lien.texte} data-texte="cta">{lien.texte}</span></Link> : null}
    </div>
  );
}

/* Les réalisations choisies : le mur (components/Projets.tsx). */
function Realisations({ rang, section, produits }: { rang: number; section: Extract<Section, { type: "selection" }>; produits: Produit[] }) {
  const lien = section.lien ?? (section.rayon ? `/categorie/${section.rayon}` : "/catalogue");
  const titre = texte(section.textes, "titre", t.studio.realisations);
  const cta = texte(section.textes, "cta", t.studio.toutesLesRealisations);
  return (
    <section className="st-realisations st-section" data-section={rang}>
      <TeteSection etiquette={texte(section.textes, "etiquette") || undefined} titre={titre} lien={{ href: lien, texte: cta }} />
      <MurProjets produits={produits} />
    </section>
  );
}

/* Les domaines (les rayons) : de grands mots, l'un sous l'autre, et le nombre
   de projets ; en face, la photo du domaine désigné (le premier, sinon). */
function Domaines({ rang, section, cadre, rayons }: { rang: number; section: Extract<Section, { type: "rayons" }>; cadre: Cadre; rayons: Cadre["racines"] }) {
  const compte = (slug: string) => descendance(cadre.categories, slug).reduce((n, c) => n + (c.nb_produits ?? 0), 0);
  const titre = texte(section.textes, "titre", t.studio.domainesTitre);
  const photos = rayons.some((r) => r.image_chemin);
  return (
    <section className="st-domaines-section st-section" data-section={rang}>
      <TeteSection etiquette={texte(section.textes, "etiquette") || undefined} titre={titre} />
      <ul className="enveloppe st-domaines" role="list" data-photos={photos ? "" : undefined}>
        {rayons.map((r) => (
          <li key={r.slug}>
            <Link className="st-domaine" href={`/categorie/${r.slug}`}>
              <span className="st-domaine-nom">{champ(r, "nom")}</span>
              <span className="st-domaine-n">{t.studio.domaine(compte(r.slug))}</span>
              {r.image_chemin ? (
                <span className="st-domaine-photo">
                  <Photo photo={{ src: urlFichier(r.image_chemin), alt: "" }} ratio="4 / 5" tailles="(min-width: 900px) 36vw, 28vw" />
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* Le récit : la photo d'un bord à l'autre, le texte sur un pan de mur blanc
   qui vient mordre dessus. */
function Recit({ rang, section, cadre }: { rang: number; section: Extract<Section, { type: "editorial" }>; cadre: Cadre }) {
  const titre = texte(section.textes, "titre");
  const corps = texte(section.textes, "texte");
  if (!titre && !corps) return null;
  const etiquette = texte(section.textes, "etiquette");
  const cta = texte(section.textes, "cta", t.accueil.recitLien);
  return (
    <section className="st-recit st-section" data-section={rang} data-sans-image={section.image ? undefined : ""}>
      {section.image ? (
        <div className="st-recit-image">
          <Photo photo={{ src: urlFichier(section.image.chemin), alt: texte(section.textes, "image_alt", cadre.boutique.nom) }} ratio="21 / 10" tailles="100vw" />
        </div>
      ) : null}
      <div className="enveloppe st-recit-corps">
        <div className="st-recit-texte">
          {etiquette ? <p className="etiquette" key={etiquette} data-texte="etiquette">{etiquette}</p> : null}
          {titre ? <h2 className="vi-titre" key={titre} data-texte="titre" data-lignes=""><Lignes texte={titre} /></h2> : null}
          {corps ? <p className="chapo" key={corps} data-texte="texte">{corps}</p> : null}
          {section.lien ? <Link className="st-lien" href={section.lien}><span key={cta} data-texte="cta">{cta}</span></Link> : null}
        </div>
      </div>
    </section>
  );
}
