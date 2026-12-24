import { Icone } from "./Icone";
import { enNombre } from "@/lib/gestion/mots";
import { PHOTOS_PAR_PARTIE, partiesDePhotos } from "@/lib/gestion/export-complet";

/* Tout emporter : les données en un fichier, les photos à côté (par archives
   de deux cents). Le même bloc au backoffice (« Vos données ») et dans la
   console, avant d'effacer une boutique partie (alpha, console N067). */
export function ExportEntier({ adresse, photos }: { adresse: (quoi: "tout" | "photos", partie?: number) => string; photos: number }) {
  const parties = partiesDePhotos(photos);
  return (
    <ul className="rg-exports rg-exports-entier" role="list" aria-label="Tout télécharger">
      <li className="rg-export">
        <span className="rg-export-texte">
          <b>Toutes les données</b>
          <span className="aide">Un seul fichier : commandes, factures, clients, catalogue, stock, SAV, avis, devis, pages, réglages. Avec un mode d&apos;emploi.</span>
        </span>
        <a className="btn btn-primaire btn-petit" href={adresse("tout")} download>
          <Icone nom="telecharger" taille={14} /> Tout télécharger (ZIP)
        </a>
      </li>
      <li className="rg-export">
        <span className="rg-export-texte">
          <b>Les photos{photos ? ` (${enNombre(photos)})` : ""}</b>
          <span className="aide">
            {photos === 0 ? "La boutique n'a pas encore de photo."
              : <>Rangées par produit : photos des fiches, des rayons, de l&apos;accueil, logo.{parties > 1 ? ` En ${parties} fichiers de ${PHOTOS_PAR_PARTIE} photos : téléchargez-les tous.` : ""}</>}
          </span>
        </span>
        {photos === 0 ? null : (
          <span className="rg-export-parties">
            {Array.from({ length: parties }, (_, i) => (
              <a key={i} className="btn btn-second btn-petit" href={adresse("photos", i + 1)} download>
                <Icone nom="photo" taille={14} /> {parties > 1 ? `Partie ${i + 1} sur ${parties}` : "Télécharger (ZIP)"}
              </a>
            ))}
          </span>
        )}
      </li>
    </ul>
  );
}
