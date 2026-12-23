/* La typographie française : une espace fine insécable avant « ? ! ; : » »
   et après « « » — le signe ne passe plus seul à la ligne ; un nombre ne se
   sépare plus de son unité (« 18 V », « 2,8 kg », « 5 Ah », « 15 % ») ni de ses
   milliers (« 34 000 », fine insécable). Appliquée aux textes des pages
   (lib/texte-riche), à ceux des sections de l'accueil (texte() de lib/theme)
   et aux conseils, à l'affichage : ce qui est enregistré ne change pas. */
/** Les unités qu'un nombre précède (« 18 V », « 2,8 kg ») : une liste, pas « tout mot court » —
 *  « de 10:30 à 19:00 » ne lie pas « 30 à ». */
const UNITE = /(\d) (?=(?:mAh|kWh|Wh|Ah|mA|kV|mV|kW|W|V|A|Nm|N|kg|mg|g|km|cm|mm|m|ml|cl|dl|l|L|°C|°|%|kHz|MHz|GHz|Hz|Go|Mo|To|min|ms|h|s|TND|DT|€)(?![\p{L}\d]))/gu;

export function typographie(texte: string): string {
  return texte
    .replace(/[ \u00a0]+([?!;:»])/g, "\u202f$1")
    .replace(/«[ \u00a0]+/g, "«\u202f")
    .replace(/(\d) (?=\d{3}(?!\d))/g, "$1\u202f")
    .replace(UNITE, "$1\u00a0");
}

/** Un texte écrit sans point final, suivi d'une autre phrase : « … sous 3 jours Vous pouvez… » se lisait d'un trait. */
export function enPhrase(texte: string): string {
  const x = texte.trim();
  return !x || /[.!?…:;][»")\s]*$/.test(x) ? x : `${x}.`;
}

/** « chez Maison Selma », mais « chez Nadia » pour la boutique « Chez Nadia » : le message de partage disait
 *  « chez Chez Nadia » (alpha, 28/12). Pareil pour « Au Bon Coin » : « au Bon Coin ». */
export function chezBoutique(nom: string): string {
  const propre = nom.trim();
  const debut = propre.match(/^(chez|aux?|à)(?=[\s'’])/i)?.[1];
  return debut ? `${debut.toLowerCase()}${propre.slice(debut.length)}` : `chez ${propre}`;
}
