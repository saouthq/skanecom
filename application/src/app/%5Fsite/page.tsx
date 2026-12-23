import type { Metadata } from "next";
import "./site.css";
import { clientService } from "@/lib/console/service";
import { adresseGestion } from "@/lib/console/portes";
import { adresseReferencable } from "@/lib/seo";
import { typographie } from "@/lib/typographie";
import { adresseHote, comparatif, contenuSite, hoteSite, prixFormule, prixFormuleTtc, reponsePrix, reserveA, structureSite, type ContenuSite } from "@/lib/site";
import { habitDe, ordreDesDemos } from "@/lib/site-habillage";
import { contenuEnCache } from "@/lib/site-cache";
import { CeQueGoogleLit, ChoixMetier, PageHabillee, SceneBoutique } from "@/components/site/Habillage";
import { FormulaireSite } from "@/components/site/FormulaireSite";
import commandes from "./commandes.webp";
import tableau from "./tableau.webp";
import { PHOTOS } from "./photos";

/* ============================================================================
   LA PAGE DE SKANECOM — des photos d'abord, peu de mots. L'ouverture porte la
   photo et la lettre d'une vraie boutique, qui change avec le métier choisi
   (components/site/Habillage.tsx) ; puis les boutiques à visiter, le chemin
   d'une commande en trois photos, le backoffice tel qu'il est, la promesse du
   référencement dite honnêtement, les formules (le prix seulement s'il est
   fixé et que la console le montre), les questions, et la demande, qui
   devient un prospect de la console.

   Le reste de la page est blanc et sans couleur à elle : les photos en
   apportent assez. Ce qui se détaille (toutes les fonctions, le comparatif)
   s'ouvre quand on le demande.

   Régénérée toutes les dix minutes, et tout de suite après un geste de la
   console qui change ce qu'elle montre (lib/site-cache.ts) : une démonstration
   mise sur le site, un prix fixé y paraissent sans déploiement.
   ========================================================================== */

export const revalidate = 600;

const TITRE = "SkanEcom — votre boutique en ligne, prête à vendre dans toute la Tunisie";
const DESCRIPTION =
  "Une boutique à votre image, sur votre nom de domaine, trouvée sur Google. Paiement à la livraison, commandes suivies jusqu'à la porte du client, backoffice au téléphone.";

export function generateMetadata(): Metadata {
  const hote = hoteSite();
  const url = hote ? `${adresseHote(hote)}/` : undefined;
  const indexable = Boolean(hote) && adresseReferencable(hote);
  return {
    title: { absolute: TITRE },
    description: DESCRIPTION,
    alternates: url ? { canonical: url } : undefined,
    robots: indexable ? { index: true, follow: true } : { index: false, follow: false },
    icons: { icon: { url: "/favicon.ico", type: "image/svg+xml" } },
    openGraph: { type: "website", siteName: "SkanEcom", locale: "fr_TN", title: TITRE, description: DESCRIPTION, url },
  };
}

async function lireContenu(): Promise<ContenuSite> {
  try {
    return await contenuEnCache(async () => {
      const { data, error } = await clientService().rpc("site_contenu");
      if (error) throw new Error(error.message);
      return contenuSite(data);
    });
  } catch (e) {
    // La page vend quand même : sans modèles ni formules, le reste et la demande restent.
    console.error(`site_contenu : ${(e as Error).message}`);
    return contenuSite(null);
  }
}

/* `droits` : la fonction que la formule ouvre ou non (plateforme.droits) ; la carte dit alors dans quelle formule. */
const ATOUTS: { titre: string; texte: string; droits?: { quoi?: string; codes: string[] } }[] = [
  { titre: "Le paiement à la livraison, bien tenu",
    texte: "Chaque commande est confirmée, préparée, remise au livreur. Un colis refusé à la porte est noté avec son motif, et l'article revient dans le stock." },
  { titre: "Vos tailles, vos couleurs, votre stock",
    texte: "Chaque taille, chaque couleur a son stock, son prix et sa photo. Arrivages et inventaire se font au téléphone, code-barres compris." },
  { titre: "Votre boutique dans la poche",
    texte: "Les commandes du jour, l'appel ou le WhatsApp du client d'un geste, le stock à réassortir. Chacun dans l'équipe a son rôle : appels, préparation, magasin, comptabilité." },
  { titre: "Des clients qui reviennent",
    texte: "Favoris, alerte de retour en stock, avis de vos clients, WhatsApp sur chaque page, relance des paniers laissés.",
    droits: { quoi: "Retour en stock et relance des paniers", codes: ["catalogue.prevenir_retour", "commande.relance_paniers"] } },
  { titre: "Le paiement en ligne, quand vous voulez",
    texte: "Konnect se branche sur votre propre compte : l'argent va chez vous, jamais chez nous.", droits: { codes: ["module.paiement_en_ligne"] } },
  { titre: "Vos factures, faites pour vous",
    texte: "Avec SkanFact, le logiciel de facturation relié à la boutique, chaque vente a sa facture ; une société peut demander la sienne à son nom.",
    droits: { codes: ["module.skanfact"] } },
  // Mourad, deux magasins et quatre employés (alpha, N003) : rien ne disait que c'était pour lui aussi.
  { titre: "Un magasin, ou plusieurs",
    texte: "Chaque magasin, chaque dépôt a son stock. Le client retire sa commande où il préfère ; un colis part du lieu qui livre sa région." },
  { titre: "Vos clients professionnels",
    texte: "Des prix à eux, des devis à accepter en ligne, une facture au nom de leur société.", droits: { codes: ["module.comptes_pro", "module.devis"] } },
  { titre: "Votre fichier, importé en quelques minutes",
    texte: "Celui de votre caisse ou de votre tableur : l'écran reconnaît vos colonnes, montre ce qui va changer, et tout s'annule." },
];

/* Le chemin d'une commande, dans l'ordre. */
const CHEMIN = [
  { photo: PHOTOS.commande, alt: "Une femme en manteau, son téléphone à la main", titre: "Elle commande.",
    texte: "En deux minutes, depuis son téléphone, sans carte bancaire." },
  { photo: PHOTOS.colis, alt: "Des mains nouent une ficelle autour d'un colis en papier brun", titre: "Vous préparez.",
    texte: "Vous l'appelez d'un geste, vous confirmez, le stock suit tout seul." },
  { photo: PHOTOS.livraison, alt: "Un scooter blanc devant une porte rose", titre: "Le livreur encaisse.",
    texte: "Votre livreur habituel. Un refus est noté, et l'article revient en stock." },
];

const PROMESSES = [
  "Première sur son propre nom, en quelques semaines",
  "Tous vos produits signalés à Google et à Bing",
  "Votre catalogue prêt pour Google Shopping",
  "Des fiches que les assistants IA savent lire",
];

const QUESTIONS: { q: string; r: string }[] = [
  { q: "Comment ça se passe ?",
    r: "Vous laissez votre numéro. On vous appelle, on parle de votre commerce, on vous montre la démonstration de votre métier. Puis on monte votre boutique avec vous : vos couleurs, vos produits, votre adresse (maboutique.tn, ou une adresse gratuite en .skanecom.com). Et vous vendez." },
  { q: "Faut-il une carte bancaire ou un compte en ligne ?",
    r: "Non. Vos clients paient à la livraison, en espèces, au livreur. Le paiement en ligne (Konnect) se branche plus tard si vous le voulez, sur votre propre compte." },
  { q: "J'ai déjà une adresse en .tn ou .com : puis-je la garder ?",
    r: "Oui : ce nom de domaine se branche sur la boutique. En attendant, elle a une adresse gratuite en .skanecom.com." },
  { q: "Qui livre mes colis ?",
    r: "Votre livreur habituel. Vous notez le transporteur et le numéro de suivi ; votre client suit sa commande depuis la boutique." },
  { q: "Je n'y connais rien en informatique.",
    r: "Ce n'est pas un problème : nous montons la boutique avec vous, et le backoffice se tient au téléphone, comme vos messages." },
  { q: "Mes clients et mes chiffres sont-ils à moi ?",
    r: "Oui. Vos clients, vos commandes et vos produits s'exportent à tout moment depuis votre backoffice." },
];

const NOMBRES = ["", "Une", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept", "Huit", "Neuf", "Dix", "Onze", "Douze"];

export default async function PageSite() {
  const c = await lireContenu();
  const demos = ordreDesDemos(c.demonstrations).map((d, i) => {
    const s = structureSite(d.structure);
    const habit = habitDe(d);
    return {
      habit, structure: d.structure, choix: `${d.nom} (modèle ${s.nom})`,
      // La première est déjà en grand dans l'ouverture : dans la liste, sa deuxième photo.
      facade: (i === 0 ? habit.photos[1] : null) ?? habit.photos[0],
    };
  });
  const habits = demos.map((d) => d.habit);
  const tableaux = comparatif(c);
  const gestion = adresseGestion();
  const hote = hoteSite();
  const annee = new Date().getFullYear();
  const donnees = hote ? {
    "@context": "https://schema.org", "@type": "Organization", name: "SkanEcom", url: `${adresseHote(hote)}/`,
    description: DESCRIPTION, areaServed: "TN",
  } : null;

  return (
    <PageHabillee habits={habits}>
      {donnees ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(donnees).replace(/</g, "\\u003c") }} /> : null}
      <a className="sp-evitement" href="#contenu">Aller au contenu</a>

      <header className="sp-entete">
        <a href="#haut" className="sp-marque" aria-label="SkanEcom, haut de la page">SkanEcom</a>
        <nav className="sp-nav" aria-label="La page">
          {demos.length ? <a href="#modeles">Boutiques</a> : null}
          <a href="#boutique">Backoffice</a>
          <a href="#google">Google</a>
          {c.formules.length ? <a href="#formules">Formules</a> : null}
          <a href="#questions">Questions</a>
        </nav>
        <div className="sp-entete-gestes">
          {gestion ? <a className="sp-lien-discret" href={`${gestion}/connexion`}>Se connecter</a> : null}
          <a className="sp-bouton sp-bouton-petit" href="#demander">Demander ma boutique</a>
        </div>
      </header>

      <main id="contenu">
        {/* ---- L'ouverture ---------------------------------------------------- */}
        <section id="haut" className="sp-ouverture" aria-labelledby="sp-titre">
          {demos.length ? <SceneBoutique /> : null}
          <div className="sp-ouverture-texte">
            <h1 id="sp-titre">Votre boutique en ligne, de Bizerte à Ben&nbsp;Guerdane.</h1>
            <p>Nous la montons à votre image. Vos clients la trouvent sur Google et paient au livreur.</p>
            <a className="sp-bouton sp-bouton-clair" href="#demander">Demander ma boutique</a>
          </div>
          <ChoixMetier />
        </section>

        {/* ---- Les boutiques à visiter ------------------------------------------------ */}
        {demos.length ? (
          <section id="modeles" className="sp-section" aria-labelledby="sp-modeles">
            <div className="sp-tete">
              <h2 id="sp-modeles">{demos.length === 1 ? "Une boutique" : `${NOMBRES[demos.length] ?? demos.length} boutiques`} à visiter</h2>
              <p>Entrez, regardez, passez une commande d&apos;essai&nbsp;: rien n&apos;est livré.</p>
            </div>
            <ul className="sp-modeles" role="list">
              {demos.map(({ habit: h, choix, facade }) => (
                <li key={h.slug} className="sp-modele">
                  <a className="sp-modele-photo" href={h.url} target="_blank" rel="noopener" tabIndex={-1} aria-hidden="true">
                    {facade ? (
                      // eslint-disable-next-line @next/next/no-img-element -- photo de nos fichiers, déjà en deux largeurs
                      <img src={facade.src} srcSet={facade.jeu} sizes="(min-width: 800px) 60vw, 100vw" alt="" loading="lazy" />
                    ) : null}
                  </a>
                  <h3 style={{ fontFamily: h.variables["--h-titres"], fontWeight: h.variables["--h-graisse"], fontVariationSettings: h.variables["--h-axes"] }}>{h.nom}</h3>
                  {h.metier === h.nom ? null : <p>{h.metier}</p>}
                  <p className="sp-modele-gestes">
                    <a href={h.url} target="_blank" rel="noopener" aria-label={`Visiter ${h.nom}, dans un nouvel onglet`}>Visiter</a>
                    <a href="#demander" data-modele={choix}>Je veux ce style</a>
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* ---- Le chemin d'une commande ------------------------------------------------- */}
        <section className="sp-section" aria-labelledby="sp-chemin">
          <div className="sp-tete">
            <h2 id="sp-chemin">Une commande, du téléphone à la porte</h2>
          </div>
          <ol className="sp-chemin">
            {CHEMIN.map((e) => (
              <li key={e.titre}>
                {/* eslint-disable-next-line @next/next/no-img-element -- photo du site, en deux largeurs */}
                <img {...e.photo} sizes="(min-width: 800px) 33vw, 80vw" alt={e.alt} loading="lazy" />
                <h3>{e.titre}</h3>
                <p>{typographie(e.texte)}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ---- Le backoffice ------------------------------------------------------------- */}
        <section id="boutique" aria-labelledby="sp-boutique">
          <div className="sp-pleine">
            <picture>
              <source media="(max-width: 799px)" srcSet={PHOTOS.commercantPortrait.srcSet} sizes="100vw" />
              { }
              <img {...PHOTOS.commercant} sizes="100vw" alt="Un commerçant assis dans sa boutique, au milieu des colliers et des tissus, regarde son téléphone" loading="lazy" />
            </picture>
            <h2 id="sp-boutique">Toute la boutique tient dans votre téléphone.</h2>
          </div>
          <div className="sp-section sp-comptoir">
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element -- capture du backoffice, servie avec la page */}
              <img className="sp-comptoir-large" src={tableau.src} width={tableau.width} height={tableau.height} loading="lazy"
                alt="Le tableau de bord sur un ordinateur : les ventes de la période, jour par jour, et les commandes" />
              {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
              <img className="sp-comptoir-telephone" src={commandes.src} width={commandes.width} height={commandes.height} loading="lazy"
                alt="La journée sur un téléphone : le prochain client à appeler, avec son bouton d'appel" />
              <figcaption>La boutique de démonstration Escale Bagages. Clients et chiffres fictifs.</figcaption>
            </figure>
            <div className="sp-comptoir-texte">
              <p>
                Qui appeler, quoi préparer, ce qui manque en stock, ce que le livreur vous doit. Pour un magasin ou plusieurs,
                seul ou avec une équipe, sur téléphone comme sur ordinateur.
              </p>
              <details>
                <summary>Tout ce qu&apos;elle sait faire</summary>
                <ul className="sp-atouts" role="list">
                  {ATOUTS.map((a) => {
                    const reserve = a.droits ? reserveA(c.formules, a.droits.codes) : null;
                    return (
                      <li key={a.titre} className="sp-atout">
                        <h3>{typographie(a.titre)}</h3>
                        <p>{typographie(a.texte)}</p>
                        {reserve ? <p className="sp-atout-formule">{a.droits?.quoi ? `${a.droits.quoi} : ${reserve.charAt(0).toLowerCase()}${reserve.slice(1)}` : reserve}</p> : null}
                      </li>
                    );
                  })}
                </ul>
              </details>
            </div>
          </div>
        </section>

        {/* ---- Google -------------------------------------------------------------- */}
        <section id="google" className="sp-google" aria-labelledby="sp-google">
          <div className="sp-google-photo">
            {/* eslint-disable-next-line @next/next/no-img-element -- photo du site, en deux largeurs */}
            <img {...PHOTOS.etageres} sizes="(min-width: 1000px) 50vw, 100vw" alt="" loading="lazy" />
            {demos.length ? <CeQueGoogleLit /> : null}
          </div>
          <div className="sp-google-texte">
            <h2 id="sp-google">Trouvée sur Google, preuve à l&apos;appui</h2>
            <ul role="list">{PROMESSES.map((p) => <li key={p}>{typographie(p)}</li>)}</ul>
            <p>
              Personne ne peut vous promettre la première place sur «&nbsp;valise pas chère&nbsp;». Votre backoffice, lui, vous montre chaque jour
              combien de fois Google a affiché votre boutique, et sur quelles recherches.
            </p>
          </div>
        </section>

        {/* ---- Les formules ------------------------------------------------------- */}
        {c.formules.length ? (
          <section id="formules" className="sp-section" aria-labelledby="sp-formules">
            <div className="sp-tete">
              <h2 id="sp-formules">{c.formules.length === 1 ? "Une formule" : `${NOMBRES[c.formules.length] ?? c.formules.length} formules`}, la même boutique</h2>
              <p>Vitrine, backoffice, paiement à la livraison et référencement&nbsp;: toutes les ont.</p>
            </div>
            <ul className="sp-formules" role="list">
              {c.formules.map((f) => {
                const prix = prixFormule(f.prix_mensuel_millimes);
                return (
                  <li key={f.code} className="sp-formule">
                    <h3>{f.nom}</h3>
                    {f.description ? <p>{typographie(f.description)}</p> : null}
                    <p className="sp-formule-prix">{prix ?? "Prix donné au premier appel"}{prix ? <small>{prixFormuleTtc(f.prix_mensuel_millimes)}</small> : null}</p>
                  </li>
                );
              })}
            </ul>
            {tableaux.length ? (
              <details className="sp-comparer">
                <summary>Comparer les formules en détail</summary>
                <div className="sp-defile">
                  <table className="sp-tableau">
                    <thead>
                      <tr><th scope="col"><span className="sp-masque">Fonction</span></th>{c.formules.map((f) => <th key={f.code} scope="col">{f.nom}</th>)}</tr>
                    </thead>
                    {tableaux.map((g) => (
                      <tbody key={g.code}>
                        <tr className="sp-tableau-groupe"><th scope="colgroup" colSpan={c.formules.length + 1}>{g.titre}</th></tr>
                        {g.lignes.map((l) => (
                          <tr key={l.code}>
                            <th scope="row">{l.libelle}{l.description ? <span className="sp-tableau-aide">{l.description}</span> : null}</th>
                            {c.formules.map((f) => (
                              <td key={f.code}>{l.formules[f.code]
                                ? <span className="sp-oui"><Coche /><span className="sp-masque">Incluse</span></span>
                                : <span className="sp-non"><span aria-hidden="true">—</span><span className="sp-masque">Non incluse</span></span>}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    ))}
                  </table>
                </div>
              </details>
            ) : null}
          </section>
        ) : null}

        {/* ---- Questions ---------------------------------------------------------- */}
        <section id="questions" className="sp-section sp-questions" aria-labelledby="sp-questions">
          <h2 id="sp-questions">Questions</h2>
          <div className="sp-faq">
            {[{ q: "Combien ça coûte ?", r: reponsePrix(c.formules) }, ...QUESTIONS].map((q) => (
              <details key={q.q}>
                <summary>{typographie(q.q)}</summary>
                <p>{typographie(q.r)}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ---- La demande ---------------------------------------------------------- */}
        <section id="demander" className="sp-demande" aria-labelledby="sp-demander">
          {/* eslint-disable-next-line @next/next/no-img-element -- photo du site, en deux largeurs */}
          <img {...PHOTOS.sourire} sizes="(min-width: 1000px) 50vw, 100vw" alt="Le même commerçant, souriant, devant ses colliers" loading="lazy" />
          <div className="sp-demande-corps">
            <h2 id="sp-demander">Parlons de votre boutique.</h2>
            <p>Un nom, un numéro&nbsp;: nous vous rappelons, et nous vous montrons la démonstration de votre métier.</p>
            <FormulaireSite metiers={c.metiers} modeles={demos.map((d) => d.choix)} />
          </div>
        </section>
      </main>

      <footer className="sp-pied">
        <p className="sp-marque">SkanEcom</p>
        <nav aria-label="Pied de page">
          {demos.length ? <a href="#modeles">Boutiques</a> : null}
          <a href="#boutique">Backoffice</a>
          {c.formules.length ? <a href="#formules">Formules</a> : null}
          <a href="#questions">Questions</a>
          {gestion ? <a href={`${gestion}/connexion`}>Espace commerçant</a> : null}
        </nav>
        <p>© {annee} SkanEcom. Le formulaire sert seulement à vous rappeler&nbsp;; pour faire effacer vos informations, dites-le-nous à l&apos;appel.</p>
      </footer>
    </PageHabillee>
  );
}

function Coche() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}
