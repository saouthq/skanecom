import { BoutonFavori } from "@/components/BoutonFavori";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Gabarit } from "@/components/Gabarit";
import { CarteProduit } from "@/components/CarteProduit";
import { FicheAchat } from "@/components/FicheAchat";
import { FicheProjet } from "@/components/Projets";
import { FilAriane, type Etape } from "@/components/FilAriane";
import { GalerieEditoriale, GalerieVignettes } from "@/components/Galerie";
import { FournisseurSelection } from "@/components/SelectionVariante";
import { SpecsVariante } from "@/components/SpecsVariante";
import { VusRecemment } from "@/components/VusRecemment";
import { OffresLot } from "@/components/OffresLot";
import { AvisProduit, ResumeAvis } from "@/components/AvisProduit";
import { Bulle } from "@/components/Icones";
import { rassurances } from "@/components/Rassurances";
import { contactVente, DemanderPhoto } from "@/components/ContactProduit";
import { cadre as chargeCadre, marqueAffichee, paiementsDe, type Cadre } from "@/lib/boutique";
import { achetesEnsemble, chargeProduit, listeProduits, lotsDesProduits, prixDepuis, produitRetire, promoJusquAu, varianteParDefaut, type Produit } from "@/lib/catalogue";
import type { Lot } from "@/lib/lots";
import { photosDeLaFiche, photosProduit } from "@/lib/photos";
import { balisesProduit, filLd, partageFiche, produitLd, scriptLd } from "@/lib/seo";
import { chargeAvis, type AvisProduit as Avis } from "@/lib/avis";
import { formatePrix } from "@/lib/prix";
import { lienConseil } from "@/lib/faits";
import { cheminDePartage, texte } from "@/lib/theme";
import { imageDePartage } from "@/lib/partage";
import { phraseColis } from "@/lib/colis";
import { champ, t } from "@/lib/i18n";
import { identiteLegale } from "@/lib/legal";
import { TexteDescription } from "@/components/TexteDescription";
import { ConseilsLies } from "@/components/Conseils";
import { conseilsCitant } from "@/lib/conseils";

/* ============================================================================
   LA FICHE PRODUIT — une par gabarit.

   · ÉDITORIALE : les photos en grand à gauche, le bloc d'achat collant à
     droite, le détail replié en accordéons. On regarde, puis on choisit.
   · TECHNIQUE : galerie à vignettes, bloc d'achat dense (référence, stock
     chiffré, prix TTC), puis description et tableau de caractéristiques
     en clair — ce qu'un artisan vient vérifier.

   Tout ce qui est dit du service (délai, frais, paiement, retrait, conseil)
   vient d'un réglage ou d'un module actif, jamais du code.

   La fiche est générée à la première visite puis servie depuis le cache :
   `generateStaticParams` vide est indispensable, sans lui une route à
   segment dynamique n'est jamais mise en cache.
   ========================================================================== */
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ boutique: string; slug: string }> };

/** La description d'une fiche, pour un lien partagé et les moteurs : son
 *  premier paragraphe, sur une ligne, coupé au mot vers 160 caractères. */
function resumeDe(texte: string, max = 160): string {
  const un = (texte.split(/\n\s*\n/)[0] ?? "").replace(/\s+/g, " ").trim();
  if (un.length <= max) return un;
  const coupe = un.slice(0, max - 1);
  return `${coupe.slice(0, Math.max(coupe.lastIndexOf(" "), max - 30)).replace(/[\s,;:.—–-]+$/, "")}…`;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { boutique, slug } = await params;
  const cadre = await chargeCadre(boutique);
  const produit = await chargeProduit(cadre.boutique.id, slug);
  if (!produit) return {};

  const nom = champ(produit, "nom");
  const prix = prixDepuis(produit);
  const description =
    produit.meta_description_fr ??
    (prix !== null && !cadre.prixMasques ? t.seo.produitDescription(nom, formatePrix(prix), cadre.siteVitrine ? null : cadre.livraison.cod) : resumeDe(champ(produit, "description") ?? ""));
  const premiere = (produit.images ?? [])[0];
  // Sans photo encore, la photo d'ouverture de la boutique ; sans description, celle de la boutique.
  const cheminPartage = premiere?.chemin ?? cheminDePartage(cadre.theme);
  const partage = cheminPartage ? { ...(imageDePartage(cheminPartage)), alt: photosProduit(produit)[0]?.alt ?? cadre.boutique.nom } : null;
  const resume = description || texte(cadre.theme.textes, "seo_description") || texte(cadre.theme.textes, "resume") || t.seo.descriptionSite(cadre.boutique.nom, cadre.siteVitrine ? null : cadre.livraison.cod);

  return {
    // Un titre SEO saisi au backoffice est gardé tel quel, sans le gabarit du
    // site (qui ajouterait une deuxième fois le nom de la boutique).
    title: produit.meta_titre_fr ? { absolute: produit.meta_titre_fr } : nom,
    description: resume,
    alternates: { canonical: `/produit/${slug}` },
    // Partagée : le nom, la description, la photo ; son og:type « product » et son prix, la page les écrit (lib/seo.ts).
    ...partageFiche(cadre, { url: `/produit/${slug}`, title: nom, description: resume, ...(partage ? { images: [partage] } : {}) }),
  };
}

export default async function FicheProduit({ params }: Params) {
  const { boutique, slug } = await params;
  const cadre = await chargeCadre(boutique);
  const produit = await chargeProduit(cadre.boutique.id, slug);
  if (!produit) {
    // Retiré de la vitrine : son adresse mène à son rayon (Google et les clients la connaissent encore).
    const retire = await produitRetire(cadre.boutique.id, slug);
    if (retire) redirect(retire.rayon ? `/categorie/${retire.rayon}` : "/catalogue");
    notFound();
  }

  const nom = champ(produit, "nom");
  const rayon = produit.categorie;
  const gabarit = cadre.theme.code;

  /* Le Studio : la page d'une réalisation (components/Projets.tsx), et la
     suivante dans l'ordre du catalogue — la dernière mène à la première. */
  if (cadre.theme.structure === "studio") {
    const tous = await listeProduits(cadre.boutique.id, {}, "selection", 1, 48);
    const ici = tous.produits.findIndex((p) => p.id === produit.id);
    const suivant = tous.produits.length > 1 ? tous.produits[(ici + 1) % tous.produits.length] : null;
    const oeuvre = {
      "@context": "https://schema.org",
      "@type": "CreativeWork",
      name: nom,
      description: champ(produit, "description"),
      image: photosProduit(produit).map((p) => p.src),
      ...(rayon ? { genre: champ(rayon, "nom") } : {}),
      creator: { "@type": "Organization", name: cadre.boutique.nom },
    };
    return (
      <Gabarit className="flex-1">
        <FicheProjet cadre={cadre} produit={produit} suivant={suivant && suivant.id !== produit.id ? suivant : null}
          fil={[{ nom: texte(cadre.theme.textes, "catalogue_titre", t.studio.realisations), href: "/catalogue" },
                ...(rayon ? [{ nom: champ(rayon, "nom"), href: `/categorie/${rayon.slug}` }] : []), { nom }]} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(oeuvre).replace(/</g, "\\u003c") }} />
      </Gabarit>
    );
  }

  /* Des voisins du même rayon, pris par la base ; les avis publiés (module
     avis) ; les pièces que les commandes réunissent avec celle-ci (réglage
     catalogue.achetes_ensemble) — elles ne se répètent pas dans les voisins. */
  const parRang = gabarit === "technique" ? 5 : 4;
  const [liste, avis, ensemble, lots, conseils, promoJusquA] = await Promise.all([
    listeProduits(cadre.boutique.id, rayon ? { rayon: rayon.slug } : {}, "selection", 1, cadre.achetesEnsemble ? 2 * parRang + 1 : parRang + 1),
    cadre.avis ? chargeAvis(cadre.boutique.id, produit.id) : Promise.resolve(null),
    cadre.achetesEnsemble ? achetesEnsemble(cadre.boutique.id, [produit.slug], parRang) : Promise.resolve([]),
    // Les packs qui la comptent (module promotions ; « lots » dans la base) ; un site vitrine ne vend pas en ligne.
    cadre.promotions && !cadre.siteVitrine ? lotsDesProduits(cadre.boutique.id, [produit.slug]) : Promise.resolve([] as Lot[]),
    // Les conseils qui citent cette fiche (migration …_conseils).
    cadre.conseils > 0 ? conseilsCitant(cadre.boutique.id, { produit: produit.slug }) : Promise.resolve([]),
    cadre.prixBarres && !cadre.prixMasques ? promoJusquAu(cadre.boutique.id, produit) : Promise.resolve(null),
  ]);
  const dejaProposes = new Set([produit.id, ...ensemble.map((p) => p.id)]);
  const voisins = liste.produits.filter((p) => !dejaProposes.has(p.id)).slice(0, parRang);

  const fil: Etape[] = [
    ...(rayon ? [{ nom: champ(rayon, "nom"), href: `/categorie/${rayon.slug}` }] : [{ nom: t.commun.toutLeCatalogue, href: "/catalogue" }]),
    { nom },
  ];

  /* Données structurées : ce qui fait apparaître le prix, la disponibilité et la note
     dans un résultat Google (lib/seo.ts). */
  const donnees = produitLd(cadre, produit, avis);

  const filStructure = filLd(cadre, fil, `/produit/${slug}`);

  return (
    <Gabarit className={gabarit === "technique" ? "enveloppe flex-1" : "flex-1"}>
      {/* Partagée, la fiche se présente comme un produit, avec son prix (React place ces balises dans le <head>). */}
      {balisesProduit(cadre, produit).map((b) => <meta key={b.propriete} property={b.propriete} content={b.contenu} />)}
      {filStructure ? <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(filStructure)} /> : null}
      {gabarit === "technique" ? (
        <FicheTechnique cadre={cadre} produit={produit} fil={fil} avis={avis} lots={lots} promoJusquA={promoJusquA} />
      ) : (
        <FicheEditoriale cadre={cadre} produit={produit} fil={fil} avis={avis} lots={lots} promoJusquA={promoJusquA} />
      )}

      {lots.length > 0 ? (
        <section id="fiche-packs" className={`${gabarit === "technique" ? "te-section" : "enveloppe ed-section"} fiche-lots`} aria-labelledby="fiche-lots-titre">
          <div className={gabarit === "technique" ? "te-section-tete" : "ed-section-tete"}>
            <div>
              <h2 id="fiche-lots-titre">{t.lots.titre}</h2>
              <p className="fiche-ensemble-chapo">{t.lots.chapo}</p>
            </div>
          </div>
          <OffresLot lots={lots} />
        </section>
      ) : null}

      <AvisProduit
        avis={avis}
        produitId={produit.id}
        section={gabarit === "technique" ? "te-section" : "enveloppe ed-section"}
        tete={gabarit === "technique" ? "te-section-tete" : "ed-section-tete"}
      />

      <ConseilsLies conseils={conseils} gabarit={gabarit} titre={t.conseils.liesProduit} id="fiche-conseils-titre" enveloppe={gabarit !== "technique"} />

      {ensemble.length > 0 ? (
        <section className={`${gabarit === "technique" ? "te-section" : "enveloppe ed-section"} fiche-ensemble`} aria-labelledby="fiche-ensemble-titre">
          <div className={gabarit === "technique" ? "te-section-tete" : "ed-section-tete"}>
            <div>
              <h2 id="fiche-ensemble-titre">{t.ensemble.titre}</h2>
              <p className="fiche-ensemble-chapo">{t.ensemble.chapo}</p>
            </div>
          </div>
          <div className={gabarit === "technique" ? "te-grille te-grille-rang" : "ed-grille"}>
            {ensemble.map((p) => (
              <CarteProduit key={p.id} produit={p} gabarit={gabarit} prixBarres={cadre.prixBarres} prixMasques={cadre.prixMasques} />
            ))}
          </div>
        </section>
      ) : null}

      {voisins.length > 0 ? (
        <section className={gabarit === "technique" ? "te-section" : "enveloppe ed-section"}>
          <div className={gabarit === "technique" ? "te-section-tete" : "ed-section-tete"}>
            <h2>{gabarit === "technique" ? t.produit.memeRayon : t.produit.vousAimerez}</h2>
            {rayon ? (
              <Link className="lien-souligne" href={`/categorie/${rayon.slug}`}>
                {t.commun.voirLeRayon}
              </Link>
            ) : null}
          </div>
          <div className={gabarit === "technique" ? "te-grille te-grille-rang" : "ed-grille"}>
            {voisins.map((p) => (
              <CarteProduit key={p.id} produit={p} gabarit={gabarit} prixBarres={cadre.prixBarres} prixMasques={cadre.prixMasques} />
            ))}
          </div>
        </section>
      ) : null}

      <VusRecemment
        courant={produit.slug}
        section={gabarit === "technique" ? "te-section" : "enveloppe ed-section"}
        tete={gabarit === "technique" ? "te-section-tete" : "ed-section-tete"}
      />

      <script type="application/ld+json" dangerouslySetInnerHTML={scriptLd(donnees)} />
    </Gabarit>
  );
}

/** Refuser à la remise, changer d'avis après, et ce que la boutique échange : la même chose qu'aux conditions de vente. */
function retourEtRefus(cadre: Cadre): string {
  return [t.produit.retourEtRefusTexte, phraseColis(cadre), t.produit.retractationTexte(identiteLegale(cadre).retractationJours), cadre.echanges].filter(Boolean).join(" ");
}

function FicheEditoriale({ cadre, produit, fil, avis, lots, promoJusquA }: { cadre: Cadre; produit: Produit; fil: Etape[]; avis: Avis | null; lots: Lot[]; promoJusquA: string | null }) {
  const origine = texte(cadre.theme.textes, "origine") || undefined;
  const description = champ(produit, "description");
  // Trois lignes ; la réponse à « puis-je ouvrir le colis ? », quand la boutique l'a donnée, en est toujours.
  const toutes = rassurances(cadre).filter((r) => r.cle !== "rappel");
  const lignes = phraseColis(cadre) ? [...toutes.filter((r) => r.cle !== "refus").slice(0, 2), ...toutes.filter((r) => r.cle === "refus")] : toutes.slice(0, 3);
  // Le module « Demander conseil » : sa carte sur chaque fiche, pas seulement en structure technique.
  const conseil = lienConseil(cadre, champ(produit, "nom"));

  return (
    <FournisseurSelection produit={produit}>
      {/* data-fiche : la photo d'une carte y atterrit (TransitionsVue), l'envol vers le panier en part. */}
      <div className="ed-fiche" data-fiche={produit.slug}>
        <GalerieEditoriale photos={photosDeLaFiche(produit, varianteParDefaut(produit))} nom={champ(produit, "nom")} />
        {/* Au téléphone, le cœur se pose sur la photo (la rangée d'achat n'a pas la place). */}
        <BoutonFavori slug={produit.slug} nom={champ(produit, "nom")} className="carte-favori fiche-favori-photo" />

        <div className="ed-fiche-panneau">
          <div className="ed-fiche-collant">
            <FilAriane etapes={fil} />
            {marqueAffichee(produit.marque, cadre) ? <p className="etiquette">{marqueAffichee(produit.marque, cadre)}</p> : null}
            <h1>{champ(produit, "nom")}</h1>
            <ResumeAvis avis={avis} />
            {cadre.siteVitrine || photosDeLaFiche(produit, varianteParDefaut(produit)).length > 0 ? null : <DemanderPhoto contact={contactVente(cadre)} piece={champ(produit, "nom")} reference={varianteParDefaut(produit)?.sku ?? null} />}
            <FicheAchat gabarit="editorial" prixBarres={cadre.prixBarres} promoJusquA={promoJusquA} prixMasques={cadre.prixMasques} delaiJours={cadre.livraison.delaiJours} fermes={cadre.livraison.fermes} achatExpress={cadre.achatExpress} prevenirRetour={cadre.prevenirRetour} guidePointures={cadre.guidePointures} paiement={paiementsDe(cadre)}
            partage={cadre.partage ? { boutique: cadre.boutique.nom } : null} contact={cadre.siteVitrine ? contactVente(cadre) : null} />
            <AppelLot lots={lots} />

            <ul className="ed-rassure">
              {lignes.map((r) => (
                <li key={r.cle}>
                  {r.icone}
                  <span>
                    <b>{r.titre}</b> {r.texte}
                  </span>
                </li>
              ))}
            </ul>

            {conseil ? (
              <a className="te-conseil ed-conseil" href={conseil} target="_blank" rel="noopener noreferrer">
                <Bulle taille={22} />
                <span>
                  <b>{t.produit.conseil}</b>
                  <span>{t.produit.conseilTexte}</span>
                </span>
              </a>
            ) : null}

            <div className="plis">
              {description ? (
                <details className="pli" open>
                  <summary>{t.produit.description}</summary>
                  <div>
                    <TexteDescription texte={description} />
                  </div>
                </details>
              ) : null}
              <details className="pli">
                <summary>{t.produit.caracteristiques}</summary>
                <div>
                  <SpecsVariante />
                </div>
              </details>
              {cadre.livraison.titre ? (
                <details className="pli">
                  <summary>{t.produit.livraisonEtDelais}</summary>
                  <div>
                    <p>{cadre.livraison.rappel ? t.produit.expeditionAvecRappel(origine) : t.produit.expeditionTexte(origine)}</p>
                  </div>
                </details>
              ) : null}
              <details className="pli">
                <summary>{t.produit.retourEtRefus}</summary>
                <div>
                  <p>{retourEtRefus(cadre)}</p>
                </div>
              </details>
            </div>
          </div>
        </div>
      </div>
    </FournisseurSelection>
  );
}

function FicheTechnique({ cadre, produit, fil, avis, lots, promoJusquA }: { cadre: Cadre; produit: Produit; fil: Etape[]; avis: Avis | null; lots: Lot[]; promoJusquA: string | null }) {
  const conseil = lienConseil(cadre, champ(produit, "nom"));
  const description = champ(produit, "description");
  const rayon = produit.categorie ? champ(produit.categorie, "nom") : null;

  return (
    <FournisseurSelection produit={produit}>
      <FilAriane etapes={fil} />
      <div className="te-fiche" data-fiche={produit.slug}>
        <GalerieVignettes photos={photosDeLaFiche(produit, varianteParDefaut(produit))} />
        <BoutonFavori slug={produit.slug} nom={champ(produit, "nom")} className="carte-favori fiche-favori-photo" />

        <div className="te-fiche-achat">
          {marqueAffichee(produit.marque, cadre) ? <p className="te-fiche-marque">{marqueAffichee(produit.marque, cadre)}</p> : null}
          <h1>{champ(produit, "nom")}</h1>
          <ResumeAvis avis={avis} />
          <SpecsVariante mode="ref" />
          <SpecsVariante mode="cles" />
          {cadre.siteVitrine || photosDeLaFiche(produit, varianteParDefaut(produit)).length > 0 ? null : <DemanderPhoto contact={contactVente(cadre)} piece={champ(produit, "nom")} reference={varianteParDefaut(produit)?.sku ?? null} />}
          <FicheAchat gabarit="technique" prixBarres={cadre.prixBarres} promoJusquA={promoJusquA} prixMasques={cadre.prixMasques} delaiJours={cadre.livraison.delaiJours} fermes={cadre.livraison.fermes} achatExpress={cadre.achatExpress} prevenirRetour={cadre.prevenirRetour} guidePointures={cadre.guidePointures} paiement={paiementsDe(cadre)}
            partage={cadre.partage ? { boutique: cadre.boutique.nom } : null} contact={cadre.siteVitrine ? contactVente(cadre) : null} />
          <AppelLot lots={lots} />

          <ul className="te-rassure">
            {rassurances(cadre).map((r) => (
              <li key={r.cle}>
                {r.icone}
                <span>
                  <b>{r.titre}</b>
                  <span>{r.texte}</span>
                </span>
              </li>
            ))}
          </ul>

          {conseil ? (
            <a className="te-conseil" href={conseil} target="_blank" rel="noopener noreferrer">
              <Bulle taille={22} />
              <span>
                <b>{t.produit.conseil}</b>
                <span>{t.produit.conseilTexte}</span>
              </span>
            </a>
          ) : null}
        </div>
      </div>

      <div className="te-fiche-details">
        {description ? (
          <section>
            <h2>{t.produit.description}</h2>
            <TexteDescription texte={description} />
          </section>
        ) : null}
        <section id="caracteristiques">
          <h2>{t.produit.caracteristiques}</h2>
          <SpecsVariante marque={produit.marque} rayon={rayon} />
        </section>
      </div>
    </FournisseurSelection>
  );
}

/** Sous le bloc d'achat : le pack qui compte cette pièce, et le chemin vers lui. */
function AppelLot({ lots }: { lots: Lot[] }) {
  const lot = lots[0];
  if (!lot) return null;
  return (
    <a href="#fiche-packs" className="fiche-appel-lot">
      <span className="etiquette">{t.lots.titre}</span>
      <span>
        <b>{lot.nom}</b> · {formatePrix(lot.prix_millimes)} <s>{formatePrix(lot.valeur_millimes)}</s>
      </span>
    </a>
  );
}
