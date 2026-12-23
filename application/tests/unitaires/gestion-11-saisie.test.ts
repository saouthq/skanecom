import { describe, expect, test } from "bun:test";
import { CANAUX, PEUT_SAISIR, canal, lisLivraison, messageSaisie, ouAilleurs, saisieFermee, vueDuMagasin } from "@/lib/gestion/saisie";

/* Saisir une commande au backoffice : qui la saisit, d'où elle vient (le
   canal : téléphone, WhatsApp, réseaux, magasin) et les mots des refus de
   public.gestion_saisir_commande. */

describe("PEUT_SAISIR : qui saisit une commande", () => {
  test("le propriétaire, l'administrateur, l'employé des appels et le magasin", () => {
    expect(PEUT_SAISIR).toEqual(["proprietaire", "admin", "confirmateur", "vendeur"]);
  });

  test("ni la préparation ni la lecture seule", () => {
    expect(PEUT_SAISIR).not.toContain("preparateur");
    expect(PEUT_SAISIR).not.toContain("lecture");
  });
});

describe("CANAUX : d'où vient une commande saisie par l'équipe", () => {
  test("sept canaux, dans l'ordre de l'écran : le téléphone d'abord, « Autre » en dernier", () => {
    expect(CANAUX.map((c) => c.cle)).toEqual(["telephone", "whatsapp", "instagram", "facebook", "tiktok", "magasin", "autre"]);
  });

  test("chaque canal a une clé unique, un libellé et une tournure « par… / sur… »", () => {
    expect(new Set(CANAUX.map((c) => c.cle)).size).toBe(CANAUX.length);
    for (const c of CANAUX) {
      expect(c.libelle.trim()).not.toBe("");
      expect(c.par).toMatch(/^(par|sur|au|hors) /);
    }
  });

  test("les réseaux sociaux se disent « sur … », le magasin « au magasin »", () => {
    expect(canal("whatsapp")?.par).toBe("sur WhatsApp");
    expect(canal("instagram")?.par).toBe("sur Instagram");
    expect(canal("tiktok")?.par).toBe("sur TikTok");
    expect(canal("magasin")?.par).toBe("au magasin");
    expect(canal("telephone")?.par).toBe("par téléphone");
    expect(canal("autre")?.par).toBe("hors de la vitrine");
  });

  test("l'icône du canal : téléphone, message pour les réseaux, boutique pour le magasin", () => {
    expect(canal("telephone")?.icone).toBe("telephone");
    expect(canal("facebook")?.icone).toBe("message");
    expect(canal("magasin")?.icone).toBe("boutique");
  });
});

describe("canal : retrouver un canal par sa clé", () => {
  test("une clé connue rend le canal entier", () => {
    expect(canal("magasin")).toEqual({ cle: "magasin", libelle: "Au magasin", par: "au magasin", icone: "boutique" });
  });

  test("rien, vide ou inconnu : aucun canal (une commande de la vitrine)", () => {
    expect(canal(null)).toBeUndefined();
    expect(canal(undefined)).toBeUndefined();
    expect(canal("")).toBeUndefined();
    expect(canal("vitrine")).toBeUndefined();
    expect(canal("WhatsApp")).toBeUndefined();
  });
});

describe("messageSaisie : le refus de la base, en mots pour l'équipe", () => {
  test("le numéro du client : 8 chiffres, un numéro tunisien", () => {
    expect(messageSaisie("telephone", "check violation")).toBe("Le numéro du client : 8 chiffres, un numéro tunisien.");
  });

  test("le gouvernorat fait les frais de livraison", () => {
    expect(messageSaisie("gouvernorat", "x")).toBe("Choisissez le gouvernorat : il fait les frais de livraison.");
  });

  test("le code postal tunisien compte 4 chiffres", () => {
    expect(messageSaisie("code_postal", "x")).toBe("Le code postal compte 4 chiffres.");
  });

  test("chaque indice connu donne sa phrase, jamais le message technique", () => {
    const indices = ["role", "ajustement", "remise", "canal", "telephone", "nom", "email", "adresse", "ville", "gouvernorat",
      "code_postal", "retrait", "comptoir", "panier", "stock", "precommande", "total", "note", "cle", "suspendue", "fermee"];
    for (const i of indices) {
      const m = messageSaisie(i, "MESSAGE TECHNIQUE");
      expect(m).not.toBe("MESSAGE TECHNIQUE");
      expect(m).toMatch(/[.»…]$/);
    }
    expect(messageSaisie("role", "x")).toBe("Seuls le propriétaire, l'administrateur et l'employé des appels saisissent une commande.");
    expect(messageSaisie("note", "x")).toBe("La note compte 500 caractères au plus.");
    expect(messageSaisie("cle", "x")).toBe("La saisie a expiré : rechargez la page.");
  });

  test("un indice inconnu ou absent : le message de la base", () => {
    expect(messageSaisie("inconnu", "Le client est bloqué.")).toBe("Le client est bloqué.");
    expect(messageSaisie(undefined, "Le client est bloqué.")).toBe("Le client est bloqué.");
  });

  test("une boutique suspendue ou fermée : le refus le dit, jamais « Boutique introuvable »", () => {
    expect(messageSaisie("suspendue", "La boutique est suspendue")).toBe(
      "La boutique est suspendue : une nouvelle commande ne s'enregistre pas. Les commandes en cours restent à traiter.");
    expect(messageSaisie("fermee", "La boutique est fermée")).toBe("La boutique est fermée : une nouvelle commande ne s'enregistre plus.");
  });

  test("sans indice ni message : une phrase par défaut, jamais un écran vide", () => {
    expect(messageSaisie(undefined, "")).toBe("La commande n'a pas pu être enregistrée.");
    expect(messageSaisie("inconnu", "")).toBe("La commande n'a pas pu être enregistrée.");
    expect(messageSaisie("", "")).toBe("La commande n'a pas pu être enregistrée.");
  });
});

describe("saisieFermee : l'écran de saisie selon l'état de la boutique", () => {
  test("ouverte ou en préparation : la saisie marche (seule la vitrine attend l'ouverture)", () => {
    expect(saisieFermee("active")).toBeNull();
    expect(saisieFermee("en_preparation")).toBeNull();
  });

  test("suspendue ou fermée : la phrase du refus de la base, à la place du formulaire", () => {
    expect(saisieFermee("suspendue")).toBe(messageSaisie("suspendue", ""));
    expect(saisieFermee("fermee")).toBe(messageSaisie("fermee", ""));
  });

  test("un état inconnu ne ferme pas l'écran : la base tranche", () => {
    expect(saisieFermee("")).toBeNull();
    expect(saisieFermee("autre")).toBeNull();
  });
});

describe("lisLivraison : comment la commande part", () => {
  const f = (o: Record<string, string>) => ({ get: (c: string) => o[c] ?? null });
  test("chez le client : une adresse, ce qui est vide reste vide", () => {
    expect(lisLivraison(f({ mode: "domicile", ligne1: " 1 rue ", ville: "Sfax", gouvernorat: "sfax" }))).toEqual({ mode: "domicile", ligne1: "1 rue", ligne2: null, ville: "Sfax", gouvernorat: "sfax", code_postal: null });
    expect(lisLivraison(f({ ligne2: "2e", code_postal: "3000" }))).toEqual({ mode: "domicile", ligne1: "", ligne2: "2e", ville: "", gouvernorat: null, code_postal: "3000" });
  });
  test("au retrait, au comptoir : le magasin, ou le lieu de la vente", () => {
    expect(lisLivraison(f({ mode: "retrait", magasin: "m" }))).toEqual({ mode: "retrait", magasin: "m" });
    expect(lisLivraison(f({ mode: "comptoir", lieu: "l" }))).toEqual({ mode: "comptoir", lieu: "l" });
    expect(lisLivraison(f({ mode: "retrait" }))).toEqual({ mode: "retrait" });
  });
});

describe("vueDuMagasin : une version, vue du comptoir où l'on vend", () => {
  const LIEUX = [{ id: "sfax", nom: "Magasin Sfax" }, { id: "gabes", nom: "Magasin Gabès" }, { id: "depot", nom: "Dépôt" }];
  test("ce qu'il en a, et où sont les autres (alpha, Mourad N049 : K5003, 20 à Sfax, aucune à Gabès)", () => {
    const vue = vueDuMagasin(LIEUX, [20, 0, 1204], "gabes");
    expect(vue).toEqual({ ici: 0, ailleurs: [{ nom: "Magasin Sfax", n: 20 }, { nom: "Dépôt", n: 1204 }] });
    expect(ouAilleurs(vue.ailleurs)).toBe("20 à Magasin Sfax, 1\u202f204 à Dépôt");
  });
  test("rien ailleurs : rien à dire ; sans le détail de la base, ou d'un lieu inconnu : zéro", () => {
    expect(vueDuMagasin(LIEUX, [3, 0, 0], "sfax")).toEqual({ ici: 3, ailleurs: [] });
    expect(ouAilleurs([])).toBe("");
    expect(vueDuMagasin(LIEUX, undefined, "sfax")).toEqual({ ici: 0, ailleurs: [] });
    expect(vueDuMagasin(LIEUX, [5, 0, 0], "ferme")).toEqual({ ici: 0, ailleurs: [{ nom: "Magasin Sfax", n: 5 }] });
  });
});
