import { initiales, styleAvatar, LogoSkanEcom } from "./Coquille";
import { porte } from "@/lib/console/session";
import { contactSkanEcom, moyensDeJoindre } from "@/lib/console/joindre";
import { Joindre } from "./Joindre";

/* Les pages d'entrée (connexion, double authentification, lien d'accès,
   refus) : sur ordinateur, deux panneaux — la marque à gauche, avec une
   petite scène de ce que l'outil fait (une commande à confirmer, une
   livraison encaissée, le mois qui monte), et le formulaire à droite. Sur
   téléphone, le formulaire seul, la marque au-dessus. La scène est un décor
   (aria-hidden) : elle ne dit rien que le texte ne dise.

   La porte de la console (lib/console/portes.ts) ne ressemble pas à celle
   des boutiques : une autre lumière, une autre scène, et le mot « Console »
   à côté de la marque — on sait d'un coup d'œil à quelle adresse on est.

   Celle des boutiques dit où nous joindre : qui n'arrive pas à entrer ne
   peut pas ouvrir de ticket (alpha, 28/12). */
const BOUTIQUES_SCENE: [string, string, boolean, number[]][] = [
  ["Mode et bagages", "M", true, [40, 62, 48, 80, 66, 92]],
  ["Outillage", "O", true, [58, 44, 70, 52, 84, 76]],
  ["Maison", "D", false, [12, 18, 14, 22, 20, 26]],
];

export async function Porte({ titre, description, qui, large = false, pied, children }: {
  titre: React.ReactNode;
  description?: React.ReactNode;
  /** Le compte en cours, rappelé en haut (double authentification…). */
  qui?: string | null;
  large?: boolean;
  pied?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const console = (await porte()) === "console";
  const contact = console ? null : await contactSkanEcom();
  return (
    <main id="principal" className={`porte${console ? " porte-console" : ""}`}>
      {console ? (
        <aside className="porte-marque" aria-hidden="true">
          <p className="porte-marque-nom"><span className="app-logo"><LogoSkanEcom /></span> SkanEcom <i className="porte-etiquette">Console</i></p>
          <div className="porte-scene">
            <div className="ps-carte ps-boutiques">
              <span className="ps-ligne ps-doux">Boutiques<b>cette semaine</b></span>
              {BOUTIQUES_SCENE.map(([nom, initiale, ouverte, barres], i) => (
                <span key={nom} className="ps-boutique">
                  <i className="ps-initiale">{initiale}</i>
                  <span><b>{nom}</b><span className="ps-doux">{ouverte ? "Ouverte" : "En préparation"}</span></span>
                  <span className="ps-barres ps-barres-fines">
                    {barres.map((h, j) => <i key={j} style={{ blockSize: `${h}%`, animationDelay: `${600 + i * 120 + j * 60}ms` }} />)}
                  </span>
                </span>
              ))}
            </div>
            <div className="ps-carte ps-veille">
              <i className="ps-coche" />
              <span><b>Rien à signaler</b><span className="ps-doux">tout tourne</span></span>
            </div>
          </div>
          <p className="porte-marque-texte">
            <b>Toutes les boutiques, d&apos;un seul regard.</b>
            <span>Les ouvrir, les régler, les accompagner : cette adresse est réservée à l&apos;équipe SkanEcom.</span>
          </p>
        </aside>
      ) : (
      <aside className="porte-marque" aria-hidden="true">
        <p className="porte-marque-nom"><span className="app-logo"><LogoSkanEcom /></span> SkanEcom</p>
        <div className="porte-scene">
          <div className="ps-carte ps-commande">
            <span className="ps-ligne"><b>CMD-2026-00012</b><i className="ps-pastille">À confirmer</i></span>
            <span className="ps-ligne ps-doux">Amel B. · Tunis<b>236,000 TND</b></span>
            <span className="ps-boutons"><i className="ps-bouton ps-bouton-plein">Appeler</i><i className="ps-bouton">WhatsApp</i></span>
          </div>
          <div className="ps-carte ps-livree">
            <i className="ps-coche" />
            <span><b>Livrée</b><span className="ps-doux">le livreur a encaissé</span></span>
          </div>
          <div className="ps-carte ps-mois">
            <span className="ps-doux">Encaissé ce mois-ci</span>
            <b className="ps-chiffre">18 420 <small>TND</small></b>
            <span className="ps-barres">
              {[38, 52, 44, 66, 58, 80, 72, 94].map((h, i) => <i key={i} style={{ blockSize: `${h}%`, animationDelay: `${700 + i * 70}ms` }} />)}
            </span>
          </div>
        </div>
        <p className="porte-marque-texte">
          <b>Votre boutique, de la commande au paiement.</b>
          <span>Confirmer, préparer, livrer, encaisser : tout au même endroit, sur téléphone comme sur ordinateur.</span>
        </p>
      </aside>
      )}

      <div className="porte-cote">
        <div className={`porte-boite${large ? " porte-boite-large" : ""}`}>
          <div className="porte-tete">
            <span className="app-logo" aria-hidden="true"><LogoSkanEcom /></span>
            {console ? <span className="porte-etiquette porte-etiquette-claire">Console</span> : null}
            {qui ? (
              <span className="porte-qui">
                <span className="avatar" style={styleAvatar(qui)} aria-hidden="true">{initiales(qui)}</span>
                <span>{qui}</span>
              </span>
            ) : null}
            <h1>{titre}</h1>
            {description ? <p>{description}</p> : null}
          </div>
          {children}
          {pied ? <div className="porte-pied">{pied}</div> : null}
          {contact && moyensDeJoindre(contact).length ? (
            <p className="porte-pied porte-joindre"><b>Vous n&apos;arrivez pas à entrer ?</b> Joignez SkanEcom <Joindre contact={contact} />.</p>
          ) : null}
        </div>
      </div>
    </main>
  );
}
