import "./site.css";
import { EnTeteSite, PiedSite } from "@/components/site/Cadre";
import { lireContenu } from "@/lib/site-lecture";

/* La page introuvable du site de SkanEcom : son en-tête, son pied, et par où repartir. */

export default async function Introuvable() {
  const c = await lireContenu();
  return (
    <>
      <title>Page introuvable — SkanEcom</title>
      <EnTeteSite contenu={c} page="introuvable" />
      <main id="contenu">
        <section className="sp-section sp-g-ouverture" aria-labelledby="ni-titre">
          <h1 id="ni-titre">Cette page n&apos;existe pas.</h1>
          <p>
            Le lien est peut-être incomplet. Repartez de <a href="/">l&apos;accueil</a>
            {c.demonstrations.length ? <>, visitez <a href="/#modeles">nos boutiques</a></> : null} ou regardez <a href="/gestion">comment tout se gère</a>.
          </p>
          <a className="sp-bouton" href="/#demander">Demander ma boutique</a>
        </section>
      </main>
      <PiedSite contenu={c} page="introuvable" />
    </>
  );
}
