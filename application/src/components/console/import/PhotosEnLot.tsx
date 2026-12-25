import { Icone } from "@/components/console/Icone";
import { dateJournal } from "@/lib/console/libelles";
import type { ProduitReference } from "@/lib/console/photos-import";
import { ImportPhotos } from "./ImportPhotos";

export type LotPhotos = { id: string; cree_le: string; qui: string | null; photos: number; produits: number; retire_le: string | null; retire_par: string | null };

/** Où en est le catalogue, en tête de la page : « 12 articles, dont 3 sans photo. » */
export function photosQuiManquent(produits: ProduitReference[], vide: string): string {
  if (!produits.length) return vide;
  const sans = produits.filter((p) => p.photos === 0).length;
  return `${produits.length.toLocaleString("fr-FR")} article${produits.length > 1 ? "s" : ""}, ${sans ? `dont ${sans.toLocaleString("fr-FR")} sans photo` : "tous avec leur photo"}. Chaque photo est allégée avant de partir : même une photo de téléphone passe.`;
}

/** Les photos en lot, le même écran à la console et au backoffice : le dépôt, puis les envois précédents, qui se
 *  relisent et se retirent d'un geste. `nomDe` : le nom de qui a fait le geste, au lieu de son adresse. */
export function PhotosEnLot({ base, produits, lots, nomDe = (qui) => qui }: {
  base: string; produits: ProduitReference[]; lots: LotPhotos[]; nomDe?: (qui: string) => string;
}) {
  return (
    <>
      {produits.length ? <ImportPhotos base={base} produits={produits} /> : null}
      <noscript><p className="message">Cette étape demande JavaScript : c&apos;est le navigateur qui lit le dossier et réduit les photos.</p></noscript>

      <section className="carte" aria-labelledby="t-pi-lots">
        <div className="carte-tete">
          <div>
            <h2 id="t-pi-lots" className="carte-titre-icone"><Icone nom="journal" /> Envois précédents</h2>
            <p>{lots.length ? "Un envoi se retire d'un geste : ses photos quittent les articles, celles posées sur les fiches restent." : "Aucune photo envoyée d'ici pour l'instant."}</p>
          </div>
        </div>
        {lots.length ? (
          <ul className="pi-lots" role="list">
            {lots.map((l) => (
              <li key={l.id} className="pi-lot" data-retire={l.retire_le ? "" : undefined}>
                <span className="pi-lot-texte">
                  <span className="pi-lot-titre tabular-nums">
                    {l.retire_le ? "Retiré" : `${l.photos} photo${l.photos > 1 ? "s" : ""} · ${l.produits} article${l.produits > 1 ? "s" : ""}`}
                  </span>
                  <span className="pi-lot-detail tabular-nums">
                    {dateJournal(l.cree_le)}{l.qui ? ` · ${nomDe(l.qui)}` : ""}
                    {l.retire_le ? ` · retiré le ${dateJournal(l.retire_le)}${l.retire_par ? ` par ${nomDe(l.retire_par)}` : ""}` : ""}
                  </span>
                </span>
                {!l.retire_le && l.photos > 0 ? (
                  <details className="pi-lot-retirer">
                    <summary className="btn btn-second btn-petit">Retirer ces photos…</summary>
                    <form action={`${base}/retirer`} method="post" className="pi-lot-confirmer">
                      <input type="hidden" name="lot" value={l.id} />
                      <p>{l.photos > 1 ? `Les ${l.photos} photos de cet envoi quitteront` : "La photo de cet envoi quittera"} {l.produits > 1 ? `ses ${l.produits} articles` : "son article"}.</p>
                      <button type="submit" className="btn btn-danger btn-petit">Oui, retirer</button>
                    </form>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
