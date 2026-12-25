import "../site.css";
import { typographie } from "@/lib/typographie";
import { reserveA } from "@/lib/site";
import { lireContenu } from "@/lib/site-lecture";
import { EnTeteSite, metadonnees, PiedSite } from "@/components/site/Cadre";
import { ECRANS } from "../ecrans";
import { PHOTOS } from "../photos";

/* ============================================================================
   LA GESTION — ce qu'un commerçant achète sans le voir sur une vitrine. Ses
   questions de tous les jours, et pour chacune l'écran qui y répond, tel
   qu'il est (outils/captures-site.mjs), posé sur une photo ; l'éditeur de la
   vitrine en grand ; les chiffres ; puis le reste, dit en une phrase.
   Skander, 23/12 : « montrer aussi la gestion, le backoffice ».

   Une fonction que toutes les formules n'ouvrent pas dit laquelle l'a.
   ========================================================================== */

export const revalidate = 600;

type Image = { src: string; width: number; height: number };

export const generateMetadata = () => metadonnees({
  titre: "Gérer sa boutique en ligne au téléphone : commandes, livreurs, stock — SkanEcom",
  description: "Les vrais écrans de SkanEcom : qui appeler, quoi préparer, ce que le livreur vous doit, ce qu'il faut recommander. Sur téléphone comme sur ordinateur.",
  chemin: "/gestion",
});

/* `cote` : de quel côté poser le téléphone, pour ne pas cacher un visage. */
const QUESTIONS: { ecran: Image; photo: Image & { srcSet: string }; cote?: "gauche"; titre: string; texte: string; alt: string }[] = [
  { ecran: ECRANS.commandes, photo: PHOTOS.commande, titre: "Qui appeler en premier ?",
    texte: "La commande qui attend depuis le plus longtemps est en haut. Un geste appelle le client, un autre lui écrit sur WhatsApp.",
    alt: "L'écran des commandes à confirmer, au téléphone : chaque client avec son bouton d'appel" },
  { ecran: ECRANS.saisie, photo: PHOTOS.commercantAssis, cote: "gauche", titre: "Et mes ventes sur Instagram ?",
    texte: "Notez-les ici, comme celles de WhatsApp, du téléphone et du magasin : le même stock, la même livraison.",
    alt: "L'écran pour saisir une commande : téléphone, WhatsApp, Instagram, Facebook, TikTok ou magasin" },
  { ecran: ECRANS.colis, photo: PHOTOS.colis, titre: "Où en est ce colis ?",
    texte: "Reçue, confirmée, expédiée, livrée : chaque étape a son heure. Un colis refusé est noté, et l'article revient en stock.",
    alt: "L'écran d'une commande expédiée, avec ses quatre étapes" },
  { ecran: ECRANS.encaissements, photo: PHOTOS.scooter, titre: "Combien me doit le livreur ?",
    texte: "L'argent encore chez lui, celui qu'il a versé, et l'écart. Vous collez les numéros de son bordereau, l'écran fait le compte.",
    alt: "L'écran des encaissements : l'argent chez les livreurs, reçu, et l'écart" },
  { ecran: ECRANS.stock, photo: PHOTOS.etageres, titre: "Qu'est-ce que je recommande ?",
    texte: "Les quantités se calculent sur vos ventes des soixante derniers jours. Le bon de commande est prêt à envoyer.",
    alt: "L'écran du stock : les pièces en stock, à commander et en rupture" },
  { ecran: ECRANS.clients, photo: PHOTOS.cliente, cote: "gauche", titre: "Ce client est-il sérieux ?",
    texte: "Ses commandes, ses refus, ce qu'il vous a déjà réglé : vous le savez avant d'expédier.",
    alt: "L'écran des clients, avec leurs commandes, leurs refus et le total encaissé" },
];

/* `droits` : la fonction que la formule ouvre ou non (plateforme.droits) ; la ligne dit alors dans quelle formule. */
const AUSSI: { titre: string; texte: string; droits?: { quoi?: string; codes: string[] } }[] = [
  { titre: "Vos tailles, vos couleurs, votre stock",
    texte: "Chaque taille, chaque couleur a son stock, son prix et sa photo. Arrivages et inventaire se font au téléphone, code-barres compris." },
  { titre: "Un magasin, ou plusieurs",
    texte: "Chaque magasin, chaque dépôt a son stock. Le client retire sa commande où il préfère ; un colis part du magasin qui a toutes ses pièces, celui de sa région d'abord." },
  { titre: "Une équipe, chacun son rôle",
    texte: "Appels, préparation, magasin, comptabilité : chaque personne a son compte, et ne voit que ses écrans." },
  { titre: "Des clients qui reviennent",
    texte: "Favoris, alerte de retour en stock, avis de vos clients, WhatsApp sur chaque page, relance des paniers laissés.",
    droits: { quoi: "Retour en stock et relance des paniers", codes: ["catalogue.prevenir_retour", "commande.relance_paniers"] } },
  { titre: "Une facture pour chaque commande",
    texte: "Un bouton la fait, avec son numéro et votre matricule fiscal : à imprimer, par e-mail ou sur WhatsApp. Reliée à SkanFact, la boutique les fait toute seule.",
    droits: { quoi: "Les factures automatiques, avec SkanFact", codes: ["module.skanfact"] } },
  { titre: "Le paiement en ligne, quand vous voulez",
    texte: "Konnect se branche sur votre propre compte : l'argent va chez vous, jamais chez nous.", droits: { codes: ["module.paiement_en_ligne"] } },
  { titre: "Vos clients professionnels",
    texte: "Des prix à eux, des devis à accepter en ligne, une facture au nom de leur société.", droits: { codes: ["module.comptes_pro", "module.devis"] } },
  { titre: "Votre fichier, importé en quelques minutes",
    texte: "Celui de votre caisse ou de votre tableur : l'écran reconnaît vos colonnes, montre ce qui va changer, et tout s'annule." },
];

export default async function PageGestion() {
  const c = await lireContenu();
  return (
    <>
      <EnTeteSite contenu={c} page="gestion" />
      <main id="contenu">
        <section className="sp-section sp-g-ouverture" aria-labelledby="g-titre">
          <h1 id="g-titre">Toute votre boutique se gère d&apos;ici.</h1>
          <p>Voici les vrais écrans de SkanEcom. Rien à installer&nbsp;: votre téléphone suffit, l&apos;ordinateur du magasin marche aussi.</p>
          <a className="sp-bouton" href="/#demander">Demander ma boutique</a>
          <figure className="sp-g-ecrans">
            {/* eslint-disable-next-line @next/next/no-img-element -- capture servie avec la page */}
            <img className="sp-comptoir-large" {...ECRANS.aujourdhui} fetchPriority="high"
              alt="L'écran « Aujourd'hui » sur un ordinateur : le prochain client à appeler, les colis à préparer, l'argent chez les livreurs" />
            {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
            <img className="sp-comptoir-telephone" {...ECRANS.aujourdhuiTelephone} alt="Le même écran, sur un téléphone" />
          </figure>
        </section>

        <section className="sp-section" aria-labelledby="g-questions">
          <div className="sp-tete"><h2 id="g-questions">Les questions de tous les jours</h2></div>
          <ul className="sp-g-questions" role="list">
            {QUESTIONS.map((q) => (
              <li key={q.titre}>
                <div className="sp-g-scene" data-cote={q.cote}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- photo du site, en deux largeurs */}
                  <img className="sp-g-photo" {...q.photo} sizes="(min-width: 1000px) 33vw, (min-width: 640px) 50vw, 100vw" alt="" loading="lazy" />
                  {/* eslint-disable-next-line @next/next/no-img-element -- capture servie avec la page */}
                  <img className="sp-g-telephone" {...q.ecran} alt={q.alt} loading="lazy" />
                </div>
                <h3>{typographie(q.titre)}</h3>
                <p>{typographie(q.texte)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="sp-g-nuit" aria-labelledby="g-vitrine">
          <div>
            <h2 id="g-vitrine">Votre vitrine, vous la changez vous-même.</h2>
            <p>Une photo, un titre, une couleur, tout un modèle&nbsp;: vous voyez le résultat tout de suite. Vos clients, eux, ne le voient que quand vous publiez.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- capture servie avec la page */}
          <img {...ECRANS.vitrine} loading="lazy" alt="L'éditeur de la vitrine : les modèles à gauche, la boutique telle qu'elle sera à droite" />
        </section>

        <section className="sp-section sp-g-chiffres" aria-labelledby="g-chiffres">
          <div>
            <h2 id="g-chiffres">Le soir, vous savez où vous en êtes.</h2>
            <p>Ce qui est vendu, livré, vraiment encaissé. Les refus, et d&apos;où ils viennent. Les articles qui partent, ceux qui dorment.</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- capture servie avec la page */}
          <img {...ECRANS.tableau} loading="lazy" alt="Le tableau de bord : les ventes livrées, le taux de confirmation, les refus, et les commandes jour par jour" />
        </section>

        <section className="sp-section" aria-labelledby="g-aussi">
          <div className="sp-tete"><h2 id="g-aussi">Et encore</h2></div>
          <ul className="sp-atouts" role="list">
            {AUSSI.map((a) => {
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
          <p className="sp-g-note">Écrans de la boutique de démonstration Escale Bagages. Clients et chiffres fictifs.</p>
        </section>

        <section className="sp-pleine sp-g-fin" aria-labelledby="g-fin">
          { }
          <picture>
            <source media="(max-width: 799px)" srcSet={PHOTOS.commercantPortrait.srcSet} sizes="100vw" />
            { }
            <img {...PHOTOS.commercant} sizes="100vw" alt="Un commerçant assis dans sa boutique regarde son téléphone" loading="lazy" />
          </picture>
          <div>
            <h2 id="g-fin">On vous la montre&nbsp;?</h2>
            <p>Laissez votre numéro&nbsp;: nous vous rappelons, et nous l&apos;ouvrons avec vous.</p>
            <a className="sp-bouton sp-bouton-clair" href="/#demander">Demander ma boutique</a>
          </div>
        </section>
      </main>
      <PiedSite contenu={c} page="gestion" />
    </>
  );
}
