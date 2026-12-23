import commercant from "./commercant-2400.webp";
import commercantDemi from "./commercant-1200.webp";
import commercantPortrait from "./commercant-portrait-1200.webp";
import commercantPortraitDemi from "./commercant-portrait-600.webp";
import sourire from "./sourire-1800.webp";
import sourireDemi from "./sourire-900.webp";
import commande from "./commande-1200.webp";
import commandeDemi from "./commande-600.webp";
import colis from "./colis-1200.webp";
import colisDemi from "./colis-600.webp";
import livraison from "./livraison-1200.webp";
import livraisonDemi from "./livraison-600.webp";
import etageres from "./etageres-1600.webp";
import etageresDemi from "./etageres-800.webp";
import cliente from "./cliente-1200.webp";
import clienteDemi from "./cliente-600.webp";
import assis from "./commercant-assis-1200.webp";
import assisDemi from "./commercant-assis-600.webp";
import scooter from "./scooter-1200.webp";
import scooterDemi from "./scooter-600.webp";

/* Les photos du site, en deux largeurs chacune (crédits : CREDITS.md, à côté). */
type Fichier = { src: string; width: number; height: number };
const deux = (g: Fichier, p: Fichier) => ({ src: g.src, width: g.width, height: g.height, srcSet: `${p.src} ${p.width}w, ${g.src} ${g.width}w` });

export const PHOTOS = {
  commercant: deux(commercant, commercantDemi),
  commercantPortrait: deux(commercantPortrait, commercantPortraitDemi),
  sourire: deux(sourire, sourireDemi),
  commande: deux(commande, commandeDemi),
  colis: deux(colis, colisDemi),
  livraison: deux(livraison, livraisonDemi),
  etageres: deux(etageres, etageresDemi),
  cliente: deux(cliente, clienteDemi),
  commercantAssis: deux(assis, assisDemi),
  scooter: deux(scooter, scooterDemi),
};
