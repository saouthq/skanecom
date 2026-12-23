/* ============================================================================
   COLORIS PRODUIT — la SEULE exception à « aucune couleur en dur ».

   Ces hexadécimaux ne sont pas des jetons de marque : ce sont les couleurs des
   MARCHANDISES (un noir de valise, un bordeaux de coque). La charte l'exige
   même : « la marque est une charpente, la couleur vient des produits »
   (§3). Changer l'habillage du site ne doit RIEN changer ici, et
   réciproquement — d'où ce fichier à part, hors des composants.

   Les noms sont ceux saisis dans `variantes.options.couleur` par le
   backoffice. Un coloris inconnu ne casse rien : il rend une pastille neutre,
   et le NOM reste affiché à côté — la couleur seule ne porte jamais le sens
   (charte §6).
   ========================================================================== */

const COLORIS: Record<string, string> = {
  noir: "#1B1B1D",
  blanc: "#F4F1EA",
  gris: "#8A8D91",
  "gris anthracite": "#3C4046",
  "bleu marine": "#1F3A5F",
  bleu: "#2C5C8A",
  bordeaux: "#6E1F2E",
  rouge: "#9E2B25",
  champagne: "#D9C39A",
  beige: "#D9C9B0",
  camel: "#A5754A",
  cognac: "#8A5A2B",
  marron: "#5A3A22",
  "vert olive": "#5A6340",
  vert: "#3E6B4B",
  // le conducteur de terre : un seul aplat, entre ses deux couleurs
  "vert-jaune": "#7FA82E",
  jaune: "#E8A413",
  orange: "#D2732B",
  turquoise: "#2E8B96",
  rose: "#C98A96",
  violet: "#5B4470",
  argent: "#B9BCC0",
  or: "#B08D4F",
  terracotta: "#B4553A",
  "écru": "#EEE7D7",
  sable: "#D8C6A5",
  "gris perle": "#CBC9C4",
  "gris chiné": "#9B9B97",
  "rose poudré": "#E3B8B3",
  "vichy noir": "#4A4A4A",
  "noir fleuri": "#2A2A30",
  fauve: "#B07A45",
  "bleu ciel": "#A9C6E3",
  grenat: "#7A1F2B",
  nude: "#D9A88F",
  corail: "#E2725B",
  // Les teintes courantes des bagages et de la maroquinerie.
  "bleu nuit": "#1C2841",
  "bleu roi": "#2647A0",
  "bleu canard": "#1F5F6B",
  "bleu pétrole": "#1D4E5A",
  anthracite: "#3C4046",
  kaki: "#6B6A44",
  taupe: "#8B7D6B",
  chocolat: "#4A2C1D",
  "vert sapin": "#24453A",
  "vert émeraude": "#1F6B4F",
  moutarde: "#C99A2E",
  lavande: "#A89BC8",
  prune: "#5E2A4A",
  "rose gold": "#C9967E",
  "or rose": "#C9967E",
  titane: "#7D8085",
  transparent: "#E6E8EA",
  // D'autres noms courants, en mode comme en bagagerie.
  indigo: "#2B3A6B",
  ivoire: "#F1EBDC",
  "crème": "#EFE6D2",
  "off white": "#F2EFE8",
  olive: "#5A6340",
  army: "#5C6147",
  aqua: "#6FB5B8",
  menthe: "#A9D3BE",
  pin: "#2F4A3C",
  magenta: "#A8265F",
  fuchsia: "#C02A74",
  saumon: "#E9A08A",
  lilas: "#B9A3CC",
  lavender: "#A89BC8",
  platine: "#D3D1CB",
  galets: "#A8A298",
  angora: "#E2DACD",
  brun: "#5A3A22",
  bronze: "#80684A",
  cuivre: "#B2704A",
  "doré": "#B08D4F",
  "dorée": "#B08D4F",
  "argenté": "#B9BCC0",
  "argentée": "#B9BCC0",
  noire: "#1B1B1D",
  blanche: "#F4F1EA",
  grise: "#8A8D91",
  bleue: "#2C5C8A",
  verte: "#3E6B4B",
  violette: "#5B4470",
};

/** Pastille neutre quand le coloris n'est pas encore cartographié : jamais un
 *  aplat criard qui mentirait sur la marchandise. */
const INCONNU = "#C9BCA6";

/** Le nom tel quel, puis de moins en moins précis (« bleu nuit mat » →
 *  « bleu nuit » → « bleu » ; « blanc/bleu » → « blanc ») : un coloris nommé librement garde au moins sa
 *  teinte de base. Rien de reconnu : `undefined`. */
function teinte(nom: string): string | undefined {
  const mots = nom.trim().toLowerCase().split(/[\s/&,]+/).filter(Boolean);
  for (let n = mots.length; n > 0; n--) {
    const t = COLORIS[mots.slice(0, n).join(" ")];
    if (t) return t;
  }
  return undefined;
}

export function couleurDeColoris(nom: string): string {
  return teinte(nom) ?? INCONNU;
}

/** Vrai si le coloris est cartographié — utile pour décider d'afficher une
 *  pastille ou seulement le nom. */
export function colorisConnu(nom: string): boolean {
  return teinte(nom) !== undefined;
}
