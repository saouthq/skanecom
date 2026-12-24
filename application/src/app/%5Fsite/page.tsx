import "./site.css";
import { typographie } from "@/lib/typographie";
import { adresseHote, comparatif, hoteSite, prixFormule, prixFormuleTtc, reponsePrix, structureSite } from "@/lib/site";
import { habitDe, ordreDesDemos } from "@/lib/site-habillage";
import { lireContenu } from "@/lib/site-lecture";
import { EnTeteSite, JoindreSite, metadonnees, PiedSite } from "@/components/site/Cadre";
import { CeQueGoogleLit, ChoixMetier, PageHabillee, SceneBoutique } from "@/components/site/Habillage";
import { FormulaireSite } from "@/components/site/FormulaireSite";
import { ECRANS } from "./ecrans";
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
   apportent assez. Ce qui se détaille (la gestion, le comparatif)
   s'ouvre quand on le demande, ou a sa page (gestion/page.tsx).

   Régénérée toutes les dix minutes, et tout de suite après un geste de la
   console qui change ce qu'elle montre (lib/site-cache.ts) : une démonstration
   mise sur le site, un prix fixé y paraissent sans déploiement.
   ========================================================================== */

export const revalidate = 600;

const TITRE = "SkanEcom — votre boutique en ligne, prête à vendre dans toute la Tunisie";
const DESCRIPTION =
  "Une boutique à votre image, sur votre nom de domaine, trouvée sur Google. Paiement à la livraison, commandes suivies jusqu'à la porte du client, backoffice au téléphone.";

export const generateMetadata = () => metadonnees({ titre: TITRE, description: DESCRIPTION, chemin: "/" });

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
  const hote = hoteSite();
  const donnees = hote ? {
    "@context": "https://schema.org", "@type": "Organization", name: "SkanEcom", url: `${adresseHote(hote)}/`,
    description: DESCRIPTION, areaServed: "TN",
  } : null;

  return (
    <PageHabillee habits={habits}>
      {donnees ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(donnees).replace(/</g, "\\u003c") }} /> : null}
      <EnTeteSite contenu={c} page="accueil" />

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
              <img className="sp-comptoir-large" {...ECRANS.tableau} loading="lazy"
                alt="Le tableau de bord sur un ordinateur : les ventes de la période, jour par jour, et les commandes" />
              {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
              <img className="sp-comptoir-telephone" {...ECRANS.aujourdhuiTelephone} loading="lazy"
                alt="La journée sur un téléphone : le prochain client à appeler, avec son bouton d'appel" />
              <figcaption>La boutique de démonstration Escale Bagages. Clients et chiffres fictifs.</figcaption>
            </figure>
            <div className="sp-comptoir-texte">
              <p>
                Qui appeler, quoi préparer, ce qui manque en stock, ce que le livreur vous doit. Pour un magasin ou plusieurs,
                seul ou avec une équipe, sur téléphone comme sur ordinateur.
              </p>
              <a className="sp-bouton" href="/gestion">Voir toute la gestion</a>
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
              <p>Vitrine, backoffice, paiement à la livraison, factures et référencement&nbsp;: toutes les ont.</p>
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
            <JoindreSite contenu={c} />
          </div>
        </section>
      </main>

      <PiedSite contenu={c} page="accueil" />
    </PageHabillee>
  );
}

function Coche() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}
