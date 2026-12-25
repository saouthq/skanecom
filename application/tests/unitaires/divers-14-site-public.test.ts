import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

/* Le site public de SkanEcom (lib/site.ts, lib/site-hote.ts, lib/site-cache.ts) :
   son adresse et sa forme en « www. », ce que la base rend (toujours bien
   formé), le prix d'une formule (rien quand il n'est pas fixé), le comparatif,
   la demande lue champ par champ, les robots, l'e-mail à l'équipe, et le cache
   (le cache de Next est simulé, puis rendu à la fin). */

const vraiCache = { ...(await import("next/cache")) };
let expirees: { etiquette: string; profil: unknown }[] = [];
let echec: unknown = null;
let gardes: { cle: string[]; options: unknown }[] = [];
mock.module("next/cache", () => ({
  ...vraiCache,
  revalidateTag: (etiquette: string, profil: unknown) => {
    expirees.push({ etiquette, profil });
    if (echec) throw echec;
  },
  unstable_cache: (f: () => Promise<unknown>, cle: string[], options: unknown) => {
    gardes.push({ cle, options });
    return f;
  },
}));

const site = await import("@/lib/site");
const hote = await import("@/lib/site-hote");
const cache = await import("@/lib/site-cache");

const avant = { site: process.env.NEXT_PUBLIC_SITE_HOTE, port: process.env.PORT };
afterAll(() => {
  mock.module("next/cache", () => vraiCache);
});
afterEach(() => {
  if (avant.site === undefined) delete process.env.NEXT_PUBLIC_SITE_HOTE; else process.env.NEXT_PUBLIC_SITE_HOTE = avant.site;
  if (avant.port === undefined) delete process.env.PORT; else process.env.PORT = avant.port;
});
beforeEach(() => {
  expirees = [];
  echec = null;
  gardes = [];
});

describe("l'adresse du site", () => {
  test("réglée : en minuscules, sans espace ni « www. » devant", () => {
    process.env.NEXT_PUBLIC_SITE_HOTE = "  WWW.SkanEcom.com ";
    expect(hote.hoteSite()).toBe("skanecom.com");
    expect(site.hoteSite()).toBe("skanecom.com");
  });

  test("pas réglée : pas de site, aucun hôte n'en est un", () => {
    delete process.env.NEXT_PUBLIC_SITE_HOTE;
    expect(hote.hoteSite()).toBe("");
    expect(hote.hoteDuSite("skanecom.com")).toBeNull();
  });

  test("le site lui-même, sa forme en « www. » à rediriger, et tout le reste", () => {
    process.env.NEXT_PUBLIC_SITE_HOTE = "skanecom.com";
    expect(hote.hoteDuSite("skanecom.com")).toBe("site");
    expect(hote.hoteDuSite("www.skanecom.com")).toBe("www");
    expect(hote.hoteDuSite("maymar.skanecom.com")).toBeNull();
    expect(hote.hoteDuSite("")).toBeNull();
  });

  test("l'adresse publique d'un hôte : https, sauf en local (http et le port)", () => {
    expect(hote.adresseHote("skanecom.com")).toBe("https://skanecom.com");
    expect(hote.adresseHote("valises.localhost", "4300")).toBe("http://valises.localhost:4300");
    expect(hote.adresseHote("localhost", "80")).toBe("http://localhost:80");
    process.env.PORT = "4555";
    expect(site.adresseHote("skanecom.localhost")).toBe("http://skanecom.localhost:4555");
    delete process.env.PORT;
    expect(site.adresseHote("skanecom.localhost")).toBe("http://skanecom.localhost:4200");
  });
});

describe("ce que la base rend", () => {
  test("une réponse complète passe telle quelle, les fonctions de chaque formule en liste", () => {
    const c = site.contenuSite({
      formules: [{ code: "pro", nom: "Pro", description: null, prix_mensuel_millimes: null, droits: ["a"] }, { code: "x", nom: "X", description: null, prix_mensuel_millimes: 1, droits: null }],
      droits: [{ code: "a", groupe: "vendre", libelle: "A", description: null }],
      demonstrations: [{ slug: "d", nom: "D", hote: "d.localhost", structure: "bento" }],
      metiers: [{ code: "mode", nom: "Mode" }],
    });
    expect(c.formules[0].droits).toEqual(["a"]);
    expect(c.formules[1].droits).toEqual([]);
    expect(c.droits).toHaveLength(1);
    expect(c.demonstrations[0].slug).toBe("d");
    expect(c.metiers[0].code).toBe("mode");
  });

  test("où nous joindre, quand la console l'a réglé ; sinon rien", () => {
    expect(site.contenuSite({}, { email: "bonjour@skanecom.tn", telephone: "+21671000000", whatsapp: null }).joindre.map((m) => m.href))
      .toEqual(["tel:+21671000000", "mailto:bonjour@skanecom.tn"]);
    expect(site.contenuSite({}, { email: null, telephone: null, whatsapp: null }).joindre).toEqual([]);
  });

  test("une base muette ou une réponse étrange : des listes vides, jamais une page cassée", () => {
    for (const brut of [null, undefined, 3, "x", { formules: "non" }]) {
      expect(site.contenuSite(brut)).toEqual({ formules: [], droits: [], demonstrations: [], metiers: [], joindre: [] });
    }
  });
});

describe("le prix d'une formule", () => {
  test("fixé : en dinars, sans millimes inutiles, « par mois »", () => {
    expect(site.prixFormule(49000)).toBe("49\u00a0TND HT par mois");
    expect(site.prixFormule(1250500)).toBe("1\u00a0250,5\u00a0TND HT par mois");
    expect(site.prixFormule(0)).toBe("0\u00a0TND HT par mois");
  });

  test("pas fixé (ou illisible) : rien — la page ne l'invente pas", () => {
    for (const p of [null, undefined, Number.NaN, -1, Number.POSITIVE_INFINITY]) expect(site.prixFormule(p)).toBeNull();
  });
});

describe("ce que la page dit d'une fonction et du prix", () => {
  const f = (nom: string, droits: string[], prix: number | null = null) => ({ nom, droits, prix_mensuel_millimes: prix });
  test("dans quelles formules se trouve une fonction ; toutes ou aucune : rien à préciser", () => {
    const formules = [f("Essentiel", ["a"]), f("Pro", ["a", "b"]), f("Complète", ["a", "b", "c"])];
    expect(site.reserveA(formules, ["a"])).toBeNull();
    expect(site.reserveA(formules, ["b"])).toBe("Formules Pro et Complète");
    expect(site.reserveA(formules, ["b", "c"])).toBe("Formule Complète");
    expect(site.reserveA(formules, ["z"])).toBeNull();
    expect(site.reserveA([], ["a"])).toBeNull();
    expect(site.reserveA([...formules, f("Reine", ["b"]), f("Vide", [])], ["b"])).toBe("Formules Pro, Complète et Reine");
  });
  test("combien ça coûte : le plus petit prix fixé, sinon quand on le dit", () => {
    expect(site.reponsePrix([f("Pro", [], 99000), f("Essentiel", [], 49000), f("Libre", [])])).toStartWith(`À partir de ${site.prixFormule(49000)} (59,310\u00a0TND à payer, TVA et timbre fiscal compris), avec la formule Essentiel.`);
    expect(site.reponsePrix([f("Pro", [])])).toContain("au premier appel");
  });
});

describe("le comparatif des formules", () => {
  const formules = [
    { code: "essentiel", nom: "Essentiel", description: null, prix_mensuel_millimes: null, droits: ["favoris"] },
    { code: "pro", nom: "Pro", description: null, prix_mensuel_millimes: null, droits: ["favoris", "prix_barres"] },
  ];

  test("par famille, dans l'ordre de la page, chaque fonction et les formules qui l'ouvrent", () => {
    const t = site.comparatif({
      formules,
      droits: [
        { code: "favoris", groupe: "fideliser", libelle: "Favoris", description: "Le cœur" },
        { code: "prix_barres", groupe: "vendre", libelle: "Prix barrés", description: null },
      ],
    });
    expect(t.map((g) => g.titre)).toEqual(["Dans toutes les formules", "Vendre plus", "Faire revenir"]);
    expect(t[1].lignes[0]).toEqual({ code: "prix_barres", libelle: "Prix barrés", description: null, formules: { essentiel: false, pro: true } });
    expect(t[2].lignes[0].formules).toEqual({ essentiel: true, pro: true });
    // La facture simple est partout : la seule ligne qui en parlait la disait « Non incluse » en Essentiel.
    expect(t[0].lignes.find((l) => l.code === "factures")).toEqual({ code: "factures", libelle: "Une facture par commande, d'un bouton",
      description: "Son numéro, votre matricule fiscal, la TVA : à imprimer, par e-mail ou sur WhatsApp.", formules: { essentiel: true, pro: true } });
    expect(site.comparatif({ formules, droits: [] })).toEqual([]);
  });

  test("une famille inconnue de la page passe en dernier, sous son propre nom ; une famille vide n'apparaît pas", () => {
    const t = site.comparatif({ formules, droits: [{ code: "z", groupe: "nouveau", libelle: "Z", description: null }] });
    expect(t.slice(1)).toEqual([{ code: "nouveau", titre: "nouveau", lignes: [{ code: "z", libelle: "Z", description: null, formules: { essentiel: false, pro: false } }] }]);
    expect(site.GROUPES_DROITS.map((g) => g.code)).toEqual(["vendre", "fideliser", "modules", "mesurer"]);
  });
});

describe("une structure de vitrine, telle que la page la nomme", () => {
  test("connue : son nom et pour qui elle est faite", () => {
    const s = site.structureSite("bento");
    expect(s.nom).toBe("Bento");
    expect(s.pour).toContain("mosaïque");
  });

  test("inconnue : son code, sans description ; absente : « Vitrine »", () => {
    expect(site.structureSite("nouvelle")).toEqual({ nom: "nouvelle", pour: null });
    expect(site.structureSite(null)).toEqual({ nom: "Vitrine", pour: null });
  });
});

describe("la demande, lue champ par champ", () => {
  test("chaque champ : une chaîne, coupée à sa borne ; tout le reste vide", () => {
    const d = site.lireDemande({ commerce: "x".repeat(500), telephone: "20 123 456", email: 3, metier: null, ville: "Sfax", message: "Bonjour", modele: "Dar Alia" });
    expect(d.commerce).toHaveLength(site.LIMITES_DEMANDE.commerce);
    expect(d).toMatchObject({ contact: "", telephone: "20 123 456", email: "", metier: "", ville: "Sfax", message: "Bonjour", modele: "Dar Alia" });
  });

  test("pas d'objet : une demande vide (la base la refuse ensuite)", () => {
    expect(Object.values(site.lireDemande(null)).every((v) => v === "")).toBe(true);
    expect(Object.values(site.lireDemande("texte")).every((v) => v === "")).toBe(true);
  });

  test("un robot : le champ piège rempli, ou un envoi en moins de deux secondes", () => {
    expect(site.demandeDeRobot({ site: "http://spam" })).toBe(true);
    expect(site.demandeDeRobot({ duree: 800 })).toBe(true);
    expect(site.demandeDeRobot({ site: "  ", duree: 5000 })).toBe(false);
    expect(site.demandeDeRobot({ duree: "vite" })).toBe(false);
    expect(site.demandeDeRobot(null)).toBe(false);
  });

  test("les champs qu'une erreur de la base désigne", () => {
    expect([...site.CHAMPS_DEMANDE].sort()).toEqual(["commerce", "contact", "email", "message", "telephone", "ville"]);
  });
});

describe("l'e-mail qui prévient l'équipe", () => {
  const d = { commerce: " Chaussures   Ben Salah ", contact: "Nizar", telephone: " 20 123 456 ", email: "n@exemple.tn", metier: "mode", ville: "  Sfax ", message: " Je vends des chaussures. ", modele: "Dar Alia (modèle Bento)" };

  test("tout ce qui aide à le rappeler, et le lien du prospect", () => {
    const m = site.courrielEquipe(d, "https://console.skanecom.com", true);
    expect(m.sujet).toBe("Une demande depuis le site : Chaussures Ben Salah");
    expect(m.lignes).toEqual([
      "Chaussures Ben Salah (Nizar) veut sa boutique.", "Son numéro : 20 123 456", "Son e-mail : n@exemple.tn", "Sa ville : Sfax",
      "Le modèle qui lui plaît : Dar Alia (modèle Bento)", "", "Je vends des chaussures.", "", "Le prospect : https://console.skanecom.com/prospects",
    ]);
  });

  test("le même numéro qui redemande : dit ; sans console réglée ni champs facultatifs : l'essentiel", () => {
    const m = site.courrielEquipe({ ...d, contact: "", email: "", ville: "", message: "", modele: "" }, null, false);
    expect(m.sujet).toBe("Une nouvelle demande depuis le site : Chaussures Ben Salah");
    expect(m.lignes).toEqual([
      "Chaussures Ben Salah veut sa boutique.", "Son numéro : 20 123 456", "",
      "(Le même numéro avait déjà demandé aujourd'hui : son prospect est complété.)",
    ]);
  });
});

describe("le cache du site", () => {
  test("ce que la page lit est gardé dix minutes sous l'étiquette « site »", async () => {
    expect(await cache.contenuEnCache(async () => 42)).toBe(42);
    expect(gardes).toEqual([{ cle: ["site-contenu-2"], options: { tags: [cache.ETIQUETTE_SITE], revalidate: 600 } }]);
  });

  test("un geste de la console l'expire tout de suite", () => {
    cache.rafraichirSite();
    expect(expirees).toEqual([{ etiquette: "site", profil: { expire: 0 } }]);
  });

  test("un échec du cache n'empêche jamais le geste", () => {
    echec = new Error("cache injoignable");
    expect(() => cache.rafraichirSite()).not.toThrow();
  });
});
