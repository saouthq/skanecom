import { describe, expect, test } from "bun:test";
import { activiteDite, adresseSansDemo, choixSources, clienteDite, sourceDite, videeDite, type SourceDemo } from "@/lib/console/cliente";

/* Une démonstration devient cliente (alpha, console N109), se remplit et se vide (N113). */
const lisse = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("une démonstration devient cliente", () => {
  test("son adresse perd « demo »", () => {
    expect(adresseSansDemo("demo-dar-zitouna")).toBe("dar-zitouna");
    expect(adresseSansDemo("dar-zitouna-demo")).toBe("dar-zitouna");
    expect(adresseSansDemo("dar-zitouna")).toBeNull();
    expect(adresseSansDemo("demo-a")).toBeNull();
  });
  test("ce qu'elle porte d'inventé", () => {
    expect(lisse(activiteDite({ commandes: 1140, clients: 65, avis: 12 })!)).toBe("1 140 commandes, 65 clients et 12 avis");
    expect(activiteDite({ commandes: 1 })).toBe("1 commande");
    expect(activiteDite({ commandes: 0, clients: 0 })).toBeNull();
  });
  test("elle se referme, et la suite est dite", () => {
    const t = lisse(clienteDite({ avant: "active", prospect: "Dar Zitouna", hote: "dar-zitouna.skanecom.com", videe: { commandes: 140, clients: 65 } }));
    expect(t).toContain("sa vitrine vient de fermer au public");
    expect(t).toContain("Prospect « Dar Zitouna » : gagné.");
    expect(t).toContain("Son adresse est dar-zitouna.skanecom.com ; l'ancienne y mène.");
    expect(t).toContain("Effacé avec la démonstration : 140 commandes et 65 clients.");
    expect(t).toContain("« Ouvrir la boutique »");
  });
  test("sans rien d'effacé, ses commandes inventées sont dites", () => {
    expect(clienteDite({ avant: "en_preparation", commandes: 2 })).toContain("comptent dans ses chiffres");
    expect(clienteDite({ avant: "en_preparation", commandes: 1 })).toContain("compte dans ses chiffres");
    const sans = clienteDite({ avant: "en_preparation" });
    expect(sans).toContain("n'est pas ouverte au public"); expect(sans).not.toContain("démonstration");
    expect(clienteDite({ deja: true })).toBe("Cette boutique est déjà une boutique cliente.");
  });
});

describe("vider une démonstration", () => {
  test("son activité, ou tout", () => {
    expect(videeDite({ commandes: 3 }, false)).toBe("Activité effacée : 3 commandes. Son catalogue reste.");
    expect(videeDite({}, false)).toBe("Elle n'avait aucune activité : rien n'a changé.");
    expect(lisse(videeDite({ produits: 209, commandes: 3 }, true))).toContain("Démonstration vidée : 209 articles, 3 commandes.");
    expect(videeDite({}, true)).toContain("Démonstration vidée. Posez");
  });
});

describe("remplir une démonstration", () => {
  const s = (id: string, plus: Partial<SourceDemo> = {}): SourceDemo => ({ id, slug: id, nom: id, nb_produits: 209, rayons_communs: 0, ...plus });
  test("aucune du même métier : rien n'est choisi d'office, et c'est dit", () => {
    const c = choixSources([s("dewalt")], "Épicerie fine");
    expect(c.dOffice).toBe(""); expect(c.memes).toEqual([]); expect(c.autres.length).toBe(1);
    expect(c.dit).toContain("Aucune démonstration de ce métier (Épicerie fine)");
    expect(choixSources([s("dewalt")], null).dit).toContain("On ne sait pas encore son métier");
  });
  test("une du même métier est proposée", () => {
    const c = choixSources([s("autre"), s("olive", { meme_metier: true })], "Épicerie fine");
    expect(c.dOffice).toBe("olive"); expect(c.dit).toBeNull();
  });
  test("chacune dit son métier et sa taille", () => {
    expect(sourceDite(s("DEWALT", { metier: "Outillage" }))).toBe("DEWALT · Outillage · 209 articles");
    expect(sourceDite(s("X", { rayons_communs: 2 }))).toBe("X · 209 articles · 2 rayons en commun");
    expect(sourceDite(s("X", { rayons_communs: 1, nb_produits: 1 }))).toBe("X · 1 article · 1 rayon en commun");
  });
});
