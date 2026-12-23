/* ============================================================================
   LES CARACTÉRISTIQUES QU'ON RENSEIGNE D'ORDINAIRE — selon les rayons de la
   boutique (leur nom), des idées à ajouter d'un geste sur l'écran des
   caractéristiques : le nom, l'unité, nombre ou texte. Celles que la
   boutique a déjà ne sont pas proposées.
   ========================================================================== */

export type Suggestion = { nom: string; unite?: string; type: "nombre" | "texte"; pour: string };

const PAR_RAYON: [RegExp, string, Omit<Suggestion, "pour">[]][] = [
  [/perceu|visseu|perfora|burin/i, "les perceuses", [
    { nom: "Couple", unite: "Nm", type: "nombre" }, { nom: "Vitesse à vide", unite: "tr/min", type: "nombre" },
    { nom: "Mandrin", unite: "mm", type: "nombre" }, { nom: "Tension", unite: "V", type: "nombre" },
  ]],
  [/scie|tron[cç]onn/i, "les scies", [
    { nom: "Diamètre de lame", unite: "mm", type: "nombre" }, { nom: "Profondeur de coupe", unite: "mm", type: "nombre" },
  ]],
  [/meule/i, "les meuleuses", [{ nom: "Diamètre de disque", unite: "mm", type: "nombre" }, { nom: "Vitesse à vide", unite: "tr/min", type: "nombre" }]],
  [/pon[cç]|rabot/i, "le ponçage", [{ nom: "Taille du plateau", unite: "mm", type: "nombre" }, { nom: "Grain", type: "texte" }]],
  [/laser|mesure/i, "la mesure", [{ nom: "Portée", unite: "m", type: "nombre" }, { nom: "Précision", unite: "mm/m", type: "nombre" }, { nom: "Couleur du laser", type: "texte" }]],
  [/batter|chargeur|accu/i, "les batteries", [{ nom: "Capacité", unite: "Ah", type: "nombre" }, { nom: "Tension", unite: "V", type: "nombre" }]],
  [/jardin|tondeu|taille/i, "le jardin", [{ nom: "Largeur de coupe", unite: "cm", type: "nombre" }, { nom: "Volume du bac", unite: "L", type: "nombre" }]],
  [/main|cl[eé]s?|tournevis|pince/i, "l'outillage à main", [{ nom: "Matière", type: "texte" }, { nom: "Longueur", unite: "mm", type: "nombre" }]],
  [/valise|bagage|sac/i, "les bagages", [{ nom: "Volume", unite: "L", type: "nombre" }, { nom: "Dimensions", type: "texte" }, { nom: "Nombre de roues", type: "nombre" }]],
  [/v[eê]tement|robe|chemise|pantalon|mode/i, "la mode", [{ nom: "Matière", type: "texte" }, { nom: "Coupe", type: "texte" }, { nom: "Entretien", type: "texte" }]],
  [/beaut|cosm[eé]t|soin|parfum/i, "la beauté", [{ nom: "Contenance", unite: "ml", type: "nombre" }, { nom: "Type de peau", type: "texte" }]],
  [/livre|roman|jeunesse|manga|\bbd\b|scolaire/i, "les livres", [{ nom: "Auteur", type: "texte" }, { nom: "Langue", type: "texte" }, { nom: "Nombre de pages", type: "nombre" }]],
  [/b[eé]b[eé]|enfant|jouet|gar[cç]on|fille/i, "les enfants", [{ nom: "Âge conseillé", type: "texte" }, { nom: "Matière", type: "texte" }]],
  [/m[eé]nager|r[eé]frig|cong[eé]l|lave-|cuisson|climatis/i, "l'électroménager", [{ nom: "Capacité", unite: "L", type: "nombre" }, { nom: "Puissance", unite: "W", type: "nombre" }, { nom: "Classe d'énergie", type: "texte" }]],
  [/meuble|d[eé]co|maison|cuisine/i, "la maison", [{ nom: "Dimensions", type: "texte" }, { nom: "Matière", type: "texte" }, { nom: "Couleur", type: "texte" }]],
];

const PARTOUT: Omit<Suggestion, "pour">[] = [
  { nom: "Poids", unite: "kg", type: "nombre" },
  { nom: "Garantie", unite: "ans", type: "nombre" },
];

const cleDe = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Six idées au plus, celles des rayons d'abord, sans ce que la boutique a déjà. */
export function suggestions(rayons: string[], deja: string[]): Suggestion[] {
  const pris = new Set(deja.map(cleDe));
  const out: Suggestion[] = [];
  for (const [motif, pour, liste] of PAR_RAYON) {
    if (!rayons.some((r) => motif.test(r))) continue;
    for (const s of liste) if (!pris.has(cleDe(s.nom))) { pris.add(cleDe(s.nom)); out.push({ ...s, pour }); }
  }
  for (const s of PARTOUT) if (!pris.has(cleDe(s.nom))) { pris.add(cleDe(s.nom)); out.push({ ...s, pour: "tout le catalogue" }); }
  return out.slice(0, 6);
}
