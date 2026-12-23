import aujourdhui from "./aujourdhui.webp";
import aujourdhuiTelephone from "./aujourdhui-telephone.webp";
import commandes from "./commandes-telephone.webp";
import saisie from "./saisie-telephone.webp";
import colis from "./colis-telephone.webp";
import encaissements from "./encaissements-telephone.webp";
import stock from "./stock-telephone.webp";
import clients from "./clients-telephone.webp";
import vitrine from "./vitrine.webp";
import tableau from "./tableau.webp";

/* Les vrais écrans de la gestion, photographiés par outils/captures-site.mjs (démonstration Escale Bagages). */
type Fichier = { src: string; width: number; height: number };
const image = ({ src, width, height }: Fichier) => ({ src, width, height });

export const ECRANS = {
  aujourdhui: image(aujourdhui),
  aujourdhuiTelephone: image(aujourdhuiTelephone),
  commandes: image(commandes),
  saisie: image(saisie),
  colis: image(colis),
  encaissements: image(encaissements),
  stock: image(stock),
  clients: image(clients),
  vitrine: image(vitrine),
  tableau: image(tableau),
};
