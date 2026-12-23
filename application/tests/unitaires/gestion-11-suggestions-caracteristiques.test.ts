import { describe, expect, test } from "bun:test";
import { suggestions } from "@/lib/gestion/suggestions-caracteristiques";

/* Les caractéristiques qu'on renseigne d'ordinaire, selon les rayons de la
   boutique : six idées au plus, celles des rayons d'abord, sans ce que la
   boutique a déjà (accents, casse et ponctuation indifférents). */

const noms = (rayons: string[], deja: string[] = []) => suggestions(rayons, deja).map((s) => s.nom);

describe("suggestions", () => {
  test("des perceuses : couple, vitesse, mandrin, tension, puis poids et garantie", () => {
    expect(suggestions(["Perceuses-visseuses"], [])).toEqual([
      { nom: "Couple", unite: "Nm", type: "nombre", pour: "les perceuses" },
      { nom: "Vitesse à vide", unite: "tr/min", type: "nombre", pour: "les perceuses" },
      { nom: "Mandrin", unite: "mm", type: "nombre", pour: "les perceuses" },
      { nom: "Tension", unite: "V", type: "nombre", pour: "les perceuses" },
      { nom: "Poids", unite: "kg", type: "nombre", pour: "tout le catalogue" },
      { nom: "Garantie", unite: "ans", type: "nombre", pour: "tout le catalogue" },
    ]);
  });

  test("des valises : volume en litres, dimensions, nombre de roues", () => {
    expect(suggestions(["Valises cabine"], [])).toEqual([
      { nom: "Volume", unite: "L", type: "nombre", pour: "les bagages" },
      { nom: "Dimensions", type: "texte", pour: "les bagages" },
      { nom: "Nombre de roues", type: "nombre", pour: "les bagages" },
      { nom: "Poids", unite: "kg", type: "nombre", pour: "tout le catalogue" },
      { nom: "Garantie", unite: "ans", type: "nombre", pour: "tout le catalogue" },
    ]);
  });

  test("le nom du rayon est lu sans égard à la casse ni aux accents usuels", () => {
    expect(noms(["TRONÇONNEUSES"])).toEqual(["Diamètre de lame", "Profondeur de coupe", "Poids", "Garantie"]);
    expect(noms(["Vêtements femme"])).toEqual(["Matière", "Coupe", "Entretien", "Poids", "Garantie"]);
    expect(noms(["Cosmétiques"])).toEqual(["Contenance", "Type de peau", "Poids", "Garantie"]);
    expect(noms(["Décoration"])).toEqual(["Dimensions", "Matière", "Couleur", "Poids", "Garantie"]);
  });

  test("aucun rayon reconnu : seulement poids et garantie, pour tout le catalogue", () => {
    expect(suggestions(["Divers"], [])).toEqual([
      { nom: "Poids", unite: "kg", type: "nombre", pour: "tout le catalogue" },
      { nom: "Garantie", unite: "ans", type: "nombre", pour: "tout le catalogue" },
    ]);
    expect(noms([])).toEqual(["Poids", "Garantie"]);
  });

  test("six idées au plus", () => {
    const s = suggestions(["Perceuses", "Scies", "Meuleuses", "Laser"], []);
    expect(s).toHaveLength(6);
    expect(s.map((x) => x.pour)).toEqual(["les perceuses", "les perceuses", "les perceuses", "les perceuses", "les scies", "les scies"]);
  });

  test("une idée commune à deux rayons n'est proposée qu'une fois (la première l'emporte)", () => {
    const s = suggestions(["Perceuses", "Batteries"], []);
    expect(s.filter((x) => x.nom === "Tension")).toEqual([{ nom: "Tension", unite: "V", type: "nombre", pour: "les perceuses" }]);
    expect(s.map((x) => x.nom)).toEqual(["Couple", "Vitesse à vide", "Mandrin", "Tension", "Capacité", "Poids"]);
  });

  test("ce que la boutique a déjà n'est pas proposé, même écrit autrement ; la place libérée sert aux suivantes", () => {
    expect(noms(["Perceuses", "Scies"], ["couple", "VITESSE A VIDE", " Mandrin "]))
      .toEqual(["Tension", "Diamètre de lame", "Profondeur de coupe", "Poids", "Garantie"]);
  });

  test("la comparaison ignore accents, casse et ponctuation", () => {
    expect(noms(["Perceuses"], ["COUPLE", "vitesse-à-vide", "mandrin."])).toEqual(["Tension", "Poids", "Garantie"]);
    expect(noms(["Divers"], ["poids", "Garantie"])).toEqual([]);
    expect(noms(["Mesure"], ["precision", "portee"])).toEqual(["Couleur du laser", "Poids", "Garantie"]);
  });

  test("une caractéristique avec son unité dans le nom (« Tension (V) ») reste distincte de « Tension »", () => {
    expect(noms(["Perceuses"], ["Tension (V)"])).toContain("Tension");
  });

  test("l'ordre des rayons de la boutique ne change pas l'ordre des idées", () => {
    expect(noms(["Batteries", "Perceuses"])).toEqual(noms(["Perceuses", "Batteries"]));
  });

  test("les rayons du jardin et de l'outillage à main", () => {
    expect(noms(["Tondeuses"])).toEqual(["Largeur de coupe", "Volume du bac", "Poids", "Garantie"]);
    expect(noms(["Tournevis"])).toEqual(["Matière", "Longueur", "Poids", "Garantie"]);
    expect(noms(["Ponceuses"])).toEqual(["Taille du plateau", "Grain", "Poids", "Garantie"]);
  });

  test("un rayon « Batterie de cuisine » reçoit aussi les idées des batteries : un homonyme, des idées seulement", () => {
    // Voulu : un repérage par racines sur le nom du rayon (des limites de mot n'y changeraient rien) ;
    // ce ne sont que des idées, le commerçant choisit, et celles de la maison restent proposées.
    expect(suggestions(["Batterie de cuisine"], [])).toEqual([
      { nom: "Capacité", unite: "Ah", type: "nombre", pour: "les batteries" },
      { nom: "Tension", unite: "V", type: "nombre", pour: "les batteries" },
      { nom: "Dimensions", type: "texte", pour: "la maison" },
      { nom: "Matière", type: "texte", pour: "la maison" },
      { nom: "Couleur", type: "texte", pour: "la maison" },
      { nom: "Poids", unite: "kg", type: "nombre", pour: "tout le catalogue" },
    ]);
  });
  test("un rayon « Sacs à main » reçoit aussi les idées de l'outillage à main : un homonyme, des idées seulement", () => {
    // Voulu : « main » y est un mot entier, des limites de mot n'y changeraient rien ; ce ne sont que
    // des idées, le commerçant choisit, et celles des bagages restent proposées.
    expect(suggestions(["Sacs à main"], [])).toEqual([
      { nom: "Matière", type: "texte", pour: "l'outillage à main" },
      { nom: "Longueur", unite: "mm", type: "nombre", pour: "l'outillage à main" },
      { nom: "Volume", unite: "L", type: "nombre", pour: "les bagages" },
      { nom: "Dimensions", type: "texte", pour: "les bagages" },
      { nom: "Nombre de roues", type: "nombre", pour: "les bagages" },
      { nom: "Poids", unite: "kg", type: "nombre", pour: "tout le catalogue" },
    ]);
  });
});

describe("les métiers venus avec l'alpha", () => {
  const noms = (rayons: string[]) => suggestions(rayons, []).map((x) => x.nom);
  test("une librairie : l'auteur, la langue, le nombre de pages", () => {
    expect(noms(["Romans", "Bandes dessinées"])).toEqual(["Auteur", "Langue", "Nombre de pages", "Poids", "Garantie"]);
  });
  test("les enfants : l'âge conseillé ; l'électroménager : la capacité, la classe d'énergie", () => {
    expect(noms(["Jouets"])).toContain("Âge conseillé");
    expect(noms(["Réfrigérateurs"])).toEqual(["Capacité", "Puissance", "Classe d'énergie", "Poids", "Garantie"]);
  });
});
