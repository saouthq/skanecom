import type { Metadata } from "next";
import "./site.css";
import { clientService } from "@/lib/console/service";
import { adresseGestion } from "@/lib/console/portes";
import { adresseReferencable } from "@/lib/seo";
import { typographie } from "@/lib/typographie";
import { adresseHote, comparatif, contenuSite, hoteSite, prixFormule, prixFormuleTtc, reponsePrix, reserveA, structureSite, type ContenuSite } from "@/lib/site";
import { contenuEnCache } from "@/lib/site-cache";
import { ApercuVivant } from "@/components/site/ApercuVivant";
import { FormulaireSite } from "@/components/site/FormulaireSite";

/* ============================================================================
   LA PAGE DE SKANECOM — ce qu'on vend, montré tel quel : les vraies vitrines
   de démonstration (celles que la console met sur le site), ce que fait la
   plateforme, la promesse du référencement dite honnêtement, les formules
   (le prix seulement s'il est fixé et que la console le montre), le déroulé,
   les questions, et la demande qui devient un prospect de la console.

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

/* --- De petites icônes, au trait (dessinées d'après Lucide, licence ISC) --- */
const TRACES: Record<string, React.ReactNode> = {
  colis: <><path d="M21 8 12 3 3 8v8l9 5 9-5Z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
  etiquette: <><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9Z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  telephone: <><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></>,
  coeur: <path d="M12 20s-7.5-4.4-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.6-7.5 10-7.5 10Z" />,
  carte: <><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 10h19M6.5 15h4" /></>,
  facture: <><path d="M6 2.5h12v19l-3-2-3 2-3-2-3 2Z" /><path d="M9 8h6M9 12h6" /></>,
  magasin: <><path d="M4 10v10h16V10" /><path d="M3 10 5 4h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z" /><path d="M10 20v-5h4v5" /></>,
  importer: <><path d="M12 15V4M8 8l4-4 4 4" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></>,
  devis: <><path d="M13 2.5H6a1 1 0 0 0-1 1v17a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5Z" /><path d="M13 2.5v6h6M9 13h6M9 17h4" /></>,
  coche: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  fleche: <path d="M5 12h14m-5-5 5 5-5 5" />,
  externe: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
};
function Trait({ nom, taille = 20 }: { nom: keyof typeof TRACES; taille?: number }) {
  return (
    <svg className="sp-trait" width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TRACES[nom]}</svg>
  );
}

/* `droits` : la fonction que la formule ouvre ou non (plateforme.droits) ; la carte dit alors dans quelle formule. */
const ATOUTS: { icone: keyof typeof TRACES; titre: string; texte: string; droits?: { quoi?: string; codes: string[] } }[] = [
  { icone: "colis", titre: "Le paiement à la livraison, bien tenu",
    texte: "Chaque commande est confirmée, préparée, remise au livreur. Un colis refusé à la porte est noté avec son motif, et l'article revient dans le stock." },
  { icone: "etiquette", titre: "Vos tailles, vos couleurs, votre stock",
    texte: "Chaque taille, chaque couleur a son stock, son prix et sa photo. Arrivages et inventaire se font au téléphone, code-barres compris." },
  { icone: "telephone", titre: "Votre boutique dans la poche",
    texte: "Les commandes du jour, l'appel ou le WhatsApp du client d'un geste, le stock à réassortir. Chacun dans l'équipe a son rôle : appels, préparation, magasin, comptabilité." },
  { icone: "coeur", titre: "Des clients qui reviennent",
    texte: "Favoris, alerte de retour en stock, avis de vos clients, WhatsApp sur chaque page, relance des paniers laissés.",
    droits: { quoi: "Retour en stock et relance des paniers", codes: ["catalogue.prevenir_retour", "commande.relance_paniers"] } },
  { icone: "carte", titre: "Le paiement en ligne, quand vous voulez",
    texte: "Konnect se branche sur votre propre compte : l'argent va chez vous, jamais chez nous.", droits: { codes: ["module.paiement_en_ligne"] } },
  { icone: "facture", titre: "Vos factures, faites pour vous",
    texte: "Avec SkanFact, le logiciel de facturation relié à la boutique, chaque vente a sa facture ; une société peut demander la sienne à son nom.",
    droits: { codes: ["module.skanfact"] } },
  // Mourad, deux magasins et quatre employés (alpha, N003) : rien ne disait que c'était pour lui aussi.
  { icone: "magasin", titre: "Un magasin, ou plusieurs",
    texte: "Chaque magasin, chaque dépôt a son stock. Le client retire sa commande où il préfère ; un colis part du lieu qui livre sa région." },
  { icone: "devis", titre: "Vos clients professionnels",
    texte: "Des prix à eux, des devis à accepter en ligne, une facture au nom de leur société.", droits: { codes: ["module.comptes_pro", "module.devis"] } },
  { icone: "importer", titre: "Votre fichier, importé en quelques minutes",
    texte: "Celui de votre caisse ou de votre tableur : l'écran reconnaît vos colonnes, montre ce qui va changer, et tout s'annule." },
];

const PROMESSES: { titre: string; texte: string }[] = [
  { titre: "Première sur son propre nom", texte: "Quelques semaines après la mise en ligne, qui cherche votre boutique la trouve." },
  { titre: "Tous vos produits dans Google et Bing", texte: "Chaque article leur est signalé ; quand vous changez un prix ou un stock, Bing le sait dans l'heure." },
  { titre: "Vos produits dans Google Shopping", texte: "Votre catalogue, présenté comme Google le demande pour ses annonces gratuites." },
  { titre: "Lisible par les assistants IA", texte: "Prix, stock, livraison, avis : vos fiches parlent la langue des moteurs et des assistants." },
];

const ETAPES: { titre: string; texte: string }[] = [
  { titre: "Vous laissez votre numéro", texte: "Deux minutes, juste en dessous." },
  { titre: "On vous appelle", texte: "On parle de votre commerce, et on vous montre la démonstration de votre métier." },
  { titre: "On monte votre boutique", texte: "Vos couleurs, votre logo, vos produits, votre adresse à vous (maboutique.tn), ou une adresse gratuite en .skanecom.com." },
  { titre: "Vous vendez", texte: "Les commandes arrivent ; vous les suivez depuis votre téléphone." },
];

const QUESTIONS: { q: string; r: string }[] = [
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

export default async function PageSite() {
  const c = await lireContenu();
  const demos = c.demonstrations.map((d) => {
    const s = structureSite(d.structure);
    return { ...d, url: adresseHote(d.hote), style: s.nom, pour: s.pour, choix: `${d.nom} (modèle ${s.nom})` };
  });
  // Deux démonstrations nées du même modèle : la preuve qu'il ne fait pas la boutique.
  const jumelle = demos.find((d, i) => demos.findIndex((x) => x.structure === d.structure) !== i);
  const jumeaux = jumelle ? [demos.find((d) => d.structure === jumelle.structure)!, jumelle] : null;
  const [une, deux] = [demos.find((d) => d.structure === "editorial") ?? demos[0], demos.find((d) => d.structure === "immersif") ?? demos[1]];
  const tableaux = comparatif(c);
  const gestion = adresseGestion();
  const hote = hoteSite();
  const annee = new Date().getFullYear();
  const donnees = hote ? {
    "@context": "https://schema.org", "@type": "Organization", name: "SkanEcom", url: `${adresseHote(hote)}/`,
    description: DESCRIPTION, areaServed: "TN",
  } : null;

  return (
    <>
      {donnees ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(donnees).replace(/</g, "\\u003c") }} /> : null}
      <a className="sp-evitement" href="#contenu">Aller au contenu</a>

      <header className="sp-entete">
        <div className="sp-enveloppe sp-entete-ligne">
          <a href="#haut" className="sp-marque" aria-label="SkanEcom, haut de la page">
            <span className="sp-marque-s" aria-hidden="true">S</span> SkanEcom
          </a>
          <nav className="sp-nav" aria-label="La page">
            {demos.length ? <a href="#modeles">Les modèles</a> : null}
            <a href="#boutique">La boutique</a>
            <a href="#google">Google</a>
            {c.formules.length ? <a href="#formules">Les formules</a> : null}
            <a href="#questions">Questions</a>
          </nav>
          <div className="sp-entete-gestes">
            {gestion ? <a className="sp-lien-discret" href={`${gestion}/connexion`}>Se connecter</a> : null}
            <a className="sp-bouton sp-bouton-plein sp-bouton-petit" href="#demander">Demander ma boutique</a>
          </div>
        </div>
      </header>

      <main id="contenu">
        {/* ---- L'ouverture ---------------------------------------------------- */}
        <section id="haut" className="sp-ouverture" aria-labelledby="sp-titre">
          <div className="sp-enveloppe sp-ouverture-grille">
            <div className="sp-ouverture-texte">
              <p className="sp-surtitre">Boutiques en ligne pour la Tunisie</p>
              <h1 id="sp-titre">Votre boutique en ligne, <em>prête à vendre</em> dans toute la Tunisie.</h1>
              <p className="sp-chapo">
                SkanEcom crée votre boutique à votre image, la met en ligne sur votre nom de domaine et la fait trouver sur Google.
                Vos clients paient à la livraison ; vous suivez chaque commande depuis votre téléphone.
              </p>
              <div className="sp-gestes">
                <a className="sp-bouton sp-bouton-plein" href="#demander">Demander ma boutique</a>
                {demos.length ? <a className="sp-bouton sp-bouton-trait" href="#modeles">Voir les modèles <Trait nom="fleche" taille={18} /></a> : null}
              </div>
              <ul className="sp-puces" role="list">
                <li><Trait nom="coche" taille={16} /> Paiement à la livraison</li>
                <li><Trait nom="coche" taille={16} /> Votre nom de domaine</li>
                <li><Trait nom="coche" taille={16} /> Trouvée sur Google</li>
                <li><Trait nom="coche" taille={16} /> Backoffice au téléphone</li>
              </ul>
            </div>
            {une ? (
              <div className="sp-ouverture-scene" role="group" aria-label="Deux boutiques de démonstration, en direct">
                <div className="sp-ecran">
                  <div className="sp-ecran-barre" aria-hidden="true"><i /><i /><i /><span>{une.hote}</span></div>
                  <ApercuVivant url={une.url} nom={une.nom} charger="apres-chargement" />
                </div>
                {deux ? (
                  <div className="sp-mobile">
                    <ApercuVivant url={deux.url} nom={deux.nom} appareil="telephone" charger="apres-chargement" />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>

        {/* ---- Les modèles ------------------------------------------------------ */}
        {demos.length ? (
          <section id="modeles" className="sp-section" aria-labelledby="sp-modeles">
            <div className="sp-enveloppe">
              <div className="sp-tete">
                <p className="sp-surtitre">Les modèles</p>
                <h2 id="sp-modeles">Choisissez l&apos;allure de votre boutique.</h2>
                <p>
                  Chaque modèle est une vraie boutique de démonstration : ouvrez-la, parcourez-la, passez une commande d&apos;essai — rien n&apos;est livré.
                  La vôtre prendra vos couleurs, votre logo, vos photos et vos produits.
                </p>
              </div>
              <ul className="sp-modeles" role="list">
                {demos.map((d) => (
                  <li key={d.slug} className="sp-modele">
                    <div className="sp-modele-cadre"><ApercuVivant url={d.url} nom={d.nom} /></div>
                    <div className="sp-modele-texte">
                      <p className="sp-modele-style">Modèle {d.style}</p>
                      <h3>{d.nom}</h3>
                      {d.pour ? <p>{d.pour}</p> : null}
                      <div className="sp-modele-gestes">
                        <a className="sp-lien" href={d.url} target="_blank" rel="noopener">Ouvrir la démonstration <Trait nom="externe" taille={15} /></a>
                        <a className="sp-lien sp-lien-fort" href="#demander" data-modele={d.choix}>Je veux ce style</a>
                      </div>
                    </div>
                  </li>
                ))}
                {/* La place laissée au bout de la dernière rangée (site.css, selon les colonnes) : jamais un trou. */}
                <li className="sp-modele-suite" data-rang3={demos.length % 3} data-rang2={demos.length % 2}>
                  <h3>Aucun ne vous ressemble tout à fait&nbsp;?</h3>
                  <p>
                    {jumeaux ? <>{jumeaux[0]!.nom} et {jumeaux[1]!.nom} partent du même modèle&nbsp;: les couleurs, les photos et les mots font le reste. </> : null}
                    Dites-nous votre métier et une boutique que vous aimez&nbsp;: nous partons du modèle le plus proche, et nous l&apos;habillons pour vous.
                  </p>
                  <a className="sp-bouton sp-bouton-trait" href="#demander">Parlez-nous de la vôtre <Trait nom="fleche" taille={18} /></a>
                </li>
              </ul>
            </div>
          </section>
        ) : null}

        {/* ---- La boutique -------------------------------------------------------- */}
        <section id="boutique" className="sp-section sp-section-douce" aria-labelledby="sp-boutique">
          <div className="sp-enveloppe">
            <div className="sp-tete">
              <p className="sp-surtitre">La boutique</p>
              <h2 id="sp-boutique">Tout ce qu&apos;il faut pour vendre. Rien à installer.</h2>
              <p>La vitrine que voient vos clients, et derrière elle le backoffice où vous tenez tout : commandes, stock, clients, livraisons.</p>
            </div>
            <ul className="sp-atouts" role="list">
              {ATOUTS.map((a) => {
                const reserve = a.droits ? reserveA(c.formules, a.droits.codes) : null;
                return (
                <li key={a.titre} className="sp-atout">
                  <span className="sp-atout-icone"><Trait nom={a.icone} taille={22} /></span>
                  <h3>{typographie(a.titre)}</h3>
                  <p>{typographie(a.texte)}</p>
                  {reserve ? <p className="sp-atout-formule">{a.droits?.quoi ? `${a.droits.quoi} : ${reserve.charAt(0).toLowerCase()}${reserve.slice(1)}` : reserve}</p> : null}
                </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* ---- Google -------------------------------------------------------------- */}
        <section id="google" className="sp-section sp-section-encre" aria-labelledby="sp-google">
          <div className="sp-enveloppe sp-google">
            <div className="sp-tete">
              <p className="sp-surtitre">Être trouvé</p>
              <h2 id="sp-google">Sur Google, Google Shopping et les assistants IA. <em>Et la preuve chaque mois.</em></h2>
              <p>
                Personne ne peut vous promettre la première place sur « valise pas chère ». Ce que nous faisons pour votre boutique, nous vous le montrons.
              </p>
            </div>
            <ul className="sp-promesses" role="list">
              {PROMESSES.map((p) => (
                <li key={p.titre}><span className="sp-promesse-coche"><Trait nom="coche" taille={16} /></span><div><h3>{typographie(p.titre)}</h3><p>{typographie(p.texte)}</p></div></li>
              ))}
            </ul>
            <div className="sp-preuve">
              <h3>La preuve, chiffres de Google à l&apos;appui</h3>
              <p>
                Votre backoffice montre ce que Google voit de votre boutique, relevé chaque jour : combien de fois elle est apparue, combien de
                personnes ont cliqué, sur quelles recherches, à quelle position. Et, si vous le voulez, un rapport par e-mail chaque mois.
              </p>
            </div>
          </div>
        </section>

        {/* ---- Les formules ------------------------------------------------------- */}
        {c.formules.length ? (
          <section id="formules" className="sp-section" aria-labelledby="sp-formules">
            <div className="sp-enveloppe">
              <div className="sp-tete">
                <p className="sp-surtitre">Les formules</p>
                <h2 id="sp-formules">{c.formules.length === 1 ? "Une formule" : `${["", "Une", "Deux", "Trois", "Quatre", "Cinq"][c.formules.length] ?? c.formules.length} formules`}, la même boutique.</h2>
                <p>Toutes ont la vitrine, le backoffice, le paiement à la livraison et le référencement. Elles diffèrent par ce qui fait vendre plus.</p>
              </div>
              <ul className="sp-formules" role="list">
                {c.formules.map((f, i) => {
                  const prix = prixFormule(f.prix_mensuel_millimes);
                  return (
                    <li key={f.code} className="sp-formule" data-mise-en-avant={i === 1 ? "" : undefined}>
                      <h3>{f.nom}</h3>
                      {f.description ? <p className="sp-formule-pour">{f.description}</p> : null}
                      <p className="sp-formule-prix">{prix ?? "Prix donné au premier appel"}{prix ? <small>{prixFormuleTtc(f.prix_mensuel_millimes)}</small> : null}</p>
                      <p className="sp-formule-compte">{f.droits.length} fonction{f.droits.length > 1 ? "s" : ""} en plus de la boutique</p>
                      <a className="sp-bouton sp-bouton-trait sp-bouton-bloc" href="#demander">En parler</a>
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
                                  ? <span className="sp-oui"><Trait nom="coche" taille={16} /><span className="sp-masque">Incluse</span></span>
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
            </div>
          </section>
        ) : null}

        {/* ---- Le déroulé ---------------------------------------------------------- */}
        <section className="sp-section sp-section-douce" aria-labelledby="sp-comment">
          <div className="sp-enveloppe">
            <div className="sp-tete">
              <p className="sp-surtitre">Comment ça se passe</p>
              <h2 id="sp-comment">De votre appel à votre première commande.</h2>
            </div>
            <ol className="sp-etapes">
              {ETAPES.map((e, i) => (
                <li key={e.titre}><span className="sp-etape-numero" aria-hidden="true">{i + 1}</span><h3>{typographie(e.titre)}</h3><p>{typographie(e.texte)}</p></li>
              ))}
            </ol>
          </div>
        </section>

        {/* ---- Questions ---------------------------------------------------------- */}
        <section id="questions" className="sp-section" aria-labelledby="sp-questions">
          <div className="sp-enveloppe sp-questions">
            <div className="sp-tete">
              <p className="sp-surtitre">Questions</p>
              <h2 id="sp-questions">Ce qu&apos;on nous demande avant de commencer.</h2>
            </div>
            <div className="sp-faq">
              {[{ q: "Combien ça coûte ?", r: reponsePrix(c.formules) }, ...QUESTIONS].map((q) => (
                <details key={q.q}>
                  <summary>{typographie(q.q)}</summary>
                  <p>{typographie(q.r)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ---- La demande ---------------------------------------------------------- */}
        <section id="demander" className="sp-section sp-section-demande" aria-labelledby="sp-demander">
          <div className="sp-enveloppe sp-demande">
            <div className="sp-tete">
              <p className="sp-surtitre">Demander ma boutique</p>
              <h2 id="sp-demander">Parlons de votre boutique.</h2>
              <p>Laissez votre numéro : nous vous rappelons pour en parler, et vous montrer la démonstration de votre métier.</p>
            </div>
            <div className="sp-carte-formulaire">
              <FormulaireSite metiers={c.metiers} modeles={demos.map((d) => d.choix)} />
            </div>
          </div>
        </section>
      </main>

      <footer className="sp-pied">
        <div className="sp-enveloppe sp-pied-grille">
          <div>
            <p className="sp-marque"><span className="sp-marque-s" aria-hidden="true">S</span> SkanEcom</p>
            <p className="sp-pied-texte">Des boutiques en ligne pour les commerçants de Tunisie.</p>
          </div>
          <nav aria-label="Pied de page" className="sp-pied-liens">
            {demos.length ? <a href="#modeles">Les modèles</a> : null}
            <a href="#boutique">La boutique</a>
            {c.formules.length ? <a href="#formules">Les formules</a> : null}
            <a href="#questions">Questions</a>
            <a href="#demander">Demander ma boutique</a>
            {gestion ? <a href={`${gestion}/connexion`}>Espace commerçant</a> : null}
          </nav>
        </div>
        <div className="sp-enveloppe sp-pied-bas">
          <p>© {annee} SkanEcom</p>
          <p>Les informations du formulaire servent seulement à vous rappeler. Pour les faire effacer, dites-le-nous à l&apos;appel.</p>
        </div>
      </footer>
    </>
  );
}
