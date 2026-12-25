import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  FILTRES_CLIENTS, LIBELLES_CONFIANCE, NIVEAUX, PEUT_JUGER, lisClient, messageClients, nomOuNumero, numeroAAppeler, numeroDuClient, pastilleConfiance, prenomDe, societeACote, tauxRefus, verdictClient,
  type FicheClient,
} from "@/lib/gestion/clients";

/* Les clients au backoffice : ce qu'on dit d'un client avant de l'appeler
   (le verdict, son taux de refus), sa pastille de confiance, et les mots
   des refus. */

const fiche = (nb_refus: number, livrees: number, en_cours = 0): Pick<FicheClient, "nb_refus" | "chiffres"> => ({
  nb_refus,
  chiffres: { livrees, refusees: nb_refus, annulees: 0, en_cours, encaisse: 0 },
});

describe("verdictClient : la réponse d'abord", () => {
  describe("nouveau : aucune livraison tentée", () => {
    test("sans commande en cours", () => {
      expect(verdictClient(fiche(0, 0))).toEqual({ niveau: "neuf", texte: "Aucune livraison tentée pour l'instant." });
    });

    test("une commande en cours : « sa première commande est en cours »", () => {
      expect(verdictClient(fiche(0, 0, 1))).toEqual({ niveau: "neuf", texte: "Nouveau client : sa première commande est en cours, rien de livré encore." });
    });

    test("plusieurs en cours : leur nombre", () => {
      expect(verdictClient(fiche(0, 0, 3)).texte).toBe("Nouveau client : 3 commandes en cours, rien de livré encore.");
    });
  });

  describe("fiable : livré, jamais refusé", () => {
    test("une livraison, au singulier", () => {
      expect(verdictClient(fiche(0, 1))).toEqual({ niveau: "fiable", texte: "Fiable : 1 livraison, aucun refus." });
    });

    test("plusieurs livraisons, au pluriel", () => {
      expect(verdictClient(fiche(0, 12)).texte).toBe("Fiable : 12 livraisons, aucun refus.");
    });

    test("les commandes en cours ne changent rien au verdict d'un client déjà livré", () => {
      expect(verdictClient(fiche(0, 2, 5)).niveau).toBe("fiable");
    });
  });

  describe("prudence et risque", () => {
    test("un refus sur trois livraisons tentées (33 %) : prudence", () => {
      expect(verdictClient(fiche(1, 2))).toEqual({ niveau: "prudence", texte: "1 refus sur 3 livraisons tentées (33 %)." });
    });

    test("un refus sur quatre (25 %) : prudence", () => {
      expect(verdictClient(fiche(1, 3))).toEqual({ niveau: "prudence", texte: "1 refus sur 4 livraisons tentées (25 %)." });
    });

    test("la moitié des livraisons tentées refusée : à risque", () => {
      expect(verdictClient(fiche(1, 1))).toEqual({ niveau: "risque", texte: "1 refus sur 2 livraisons tentées (50 %)." });
    });

    test("un seul refus, sans aucune livraison : à risque, au singulier (100 %)", () => {
      expect(verdictClient(fiche(1, 0))).toEqual({ niveau: "risque", texte: "1 refus sur 1 livraison tentée (100 %)." });
    });

    test("deux refus suffisent, même noyés dans beaucoup de livraisons", () => {
      expect(verdictClient(fiche(2, 30))).toEqual({ niveau: "risque", texte: "2 refus sur 32 livraisons tentées (6 %)." });
    });

    test("le pourcentage est arrondi à l'unité", () => {
      expect(verdictClient(fiche(1, 5)).texte).toBe("1 refus sur 6 livraisons tentées (17 %).");
      expect(verdictClient(fiche(2, 1)).texte).toBe("2 refus sur 3 livraisons tentées (67 %).");
    });
  });

  test("le texte du verdict reprend celui du taux de refus", () => {
    for (const [r, l] of [[1, 2], [1, 0], [3, 7]]) {
      expect(verdictClient(fiche(r, l)).texte.startsWith(tauxRefus(r, l)!)).toBe(true);
    }
  });
});

describe("tauxRefus : « 1 refus sur 3 livraisons tentées »", () => {
  test("rien de tenté : null", () => {
    expect(tauxRefus(0, 0)).toBeNull();
  });

  test("au singulier pour une seule livraison tentée", () => {
    expect(tauxRefus(1, 0)).toBe("1 refus sur 1 livraison tentée");
    expect(tauxRefus(0, 1)).toBe("0 refus sur 1 livraison tentée");
  });

  test("au pluriel au-delà", () => {
    expect(tauxRefus(1, 2)).toBe("1 refus sur 3 livraisons tentées");
    expect(tauxRefus(0, 10)).toBe("0 refus sur 10 livraisons tentées");
  });
});

describe("la confiance posée par l'équipe", () => {
  test("rien pour un client normal", () => {
    expect(pastilleConfiance("normal")).toBeNull();
  });

  test("surveillé en ambre, bloqué en rouge, avec le même mot que le libellé", () => {
    expect(pastilleConfiance("surveille")).toEqual({ texte: "Surveillé", classe: "ui-etat ui-etat-point ui-etat-ambre" });
    expect(pastilleConfiance("bloque")).toEqual({ texte: "Bloqué", classe: "ui-etat ui-etat-point ui-etat-rouge" });
    expect(pastilleConfiance("surveille")!.texte).toBe(LIBELLES_CONFIANCE.surveille);
    expect(pastilleConfiance("bloque")!.texte).toBe(LIBELLES_CONFIANCE.bloque);
  });

  test("les trois niveaux, dans l'ordre, avec les mêmes libellés et une aide chacun", () => {
    expect(NIVEAUX.map((n) => n.cle)).toEqual(["normal", "surveille", "bloque"]);
    for (const n of NIVEAUX) {
      expect(n.libelle).toBe(LIBELLES_CONFIANCE[n.cle]);
      expect(n.aide.length).toBeGreaterThan(0);
    }
  });

  test("la relation client juge : propriétaire, administrateur, confirmation — pas la préparation", () => {
    expect(PEUT_JUGER).toEqual(["proprietaire", "admin", "confirmateur"]);
    expect(PEUT_JUGER).not.toContain("preparateur");
  });
});

describe("les filtres de la liste des clients", () => {
  test("cinq filtres, chacun avec sa phrase pour la liste vide", () => {
    expect(FILTRES_CLIENTS.map((f) => f.cle)).toEqual(["tous", "fideles", "refus", "surveilles", "bloques"]);
    for (const f of FILTRES_CLIENTS) expect(f.vide.length).toBeGreaterThan(0);
  });

  test("les filtres « Surveillés » et « Bloqués » reprennent les libellés de confiance", () => {
    expect(FILTRES_CLIENTS.find((f) => f.cle === "surveilles")!.libelle).toBe(`${LIBELLES_CONFIANCE.surveille}s`);
    expect(FILTRES_CLIENTS.find((f) => f.cle === "bloques")!.libelle).toBe(`${LIBELLES_CONFIANCE.bloque}s`);
  });
});

describe("messageClients : les mots des refus", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageClients("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste : la confiance d'un client revient à la relation client.");
    expect(messageClients("client", "x")).toBe("Ce client n'existe pas dans cette boutique.");
  });

  test("un indice inconnu ou absent rend le message brut", () => {
    expect(messageClients(undefined, "Brut")).toBe("Brut");
    expect(messageClients("autre", "Brut")).toBe("Brut");
  });
});

describe("une société sans prénom (N039)", () => {
  test("où joindre un client : le dernier numéro donné, celui de sa fiche faute de mieux (alpha, Nadia N097)", () => {
    const ines = { telephone: "+21656937743", telephone_commande: { telephone: "+21656973743", numero: "CHE-2027-00024" } };
    expect(numeroAAppeler({ ...ines, telephone_appel: "+21656973743" })).toBe("+21656973743");
    // Elle a changé de numéro dans son compte après sa commande : la base le sait, l'écran la suit.
    expect(numeroAAppeler({ ...ines, telephone_appel: "+21656937743" })).toBe("+21656937743");
    // Une base d'avant ne le dit pas.
    expect(numeroAAppeler(ines)).toBe("+21656973743");
    expect(numeroAAppeler({ telephone: "+21620000001", telephone_commande: null })).toBe("+21620000001");
    expect(numeroAAppeler({ telephone: "+21620000001" })).toBe("+21620000001");
  });

  test("sa raison sociale tient lieu de nom ; sans rien, son numéro", () => {
    expect(nomOuNumero({ nom: "Bâtiplus SARL", telephone: "+21622333444" })).toBe("Bâtiplus SARL");
    expect(nomOuNumero({ nom: null, telephone: "+21622333444" })).toBe("+216 22 333 444");
  });
  test("« Bonjour Walid », jamais « Bonjour Bâtiplus »", () => {
    expect(prenomDe({ nom: "Walid Hamdi", raison_sociale: "Bâtiplus SARL" })).toBe("Walid");
    expect(prenomDe({ nom: "Bâtiplus SARL", raison_sociale: "Bâtiplus SARL" })).toBe("");
    expect(prenomDe({ nom: null })).toBe("");
  });
  test("la société à côté du nom, sauf si elle est déjà le nom", () => {
    expect(societeACote({ nom: "Walid Hamdi", raison_sociale: "Bâtiplus SARL" })).toBe("Bâtiplus SARL");
    expect(societeACote({ nom: "Bâtiplus SARL", raison_sociale: "Bâtiplus SARL" })).toBeNull();
    expect(societeACote({ nom: "Walid Hamdi" })).toBeNull();
  });
});

describe("lisClient : un client du fichier, ou créé sur place", () => {
  const f = (o: Record<string, string>) => ({ get: (c: string) => o[c] ?? null });
  test("sa fiche, et ce qu'on y ajoute", () => {
    expect(lisClient(f({ client_id: "u", client_email: " a@b.tn " }))).toEqual({ client: { id: "u", email: "a@b.tn" }, pro: false });
  });
  test("une nouvelle société, avec son compte professionnel", () => {
    expect(lisClient(f({ client_raison: "Bâtiplus", client_tel: "22 333 444", client_matricule: "1", client_nom: "Walid", client_pro: "on" })))
      .toEqual({ client: { telephone: "22 333 444", nom: "Walid", raison_sociale: "Bâtiplus", matricule_fiscal: "1" }, pro: true });
  });
  test("rien, ou une adresse seule : personne", () => {
    expect(lisClient(f({}))).toBeNull();
    expect(lisClient(f({ client_email: "a@b.tn" }))).toBeNull();
  });
});

describe("le numéro d'un client ne passe pas dans une adresse (N074)", () => {
  const ID = "3691d163-fb58-4651-bfea-3bfacde408b6";
  const base = (ligne: { telephone: string | null } | null, vus: unknown[][] = []) => {
    const q = { select: () => q, eq: (...a: unknown[]) => { vus.push(a); return q; }, maybeSingle: async () => ({ data: ligne }) };
    return { from: (t: string) => { vus.push([t]); return q; } } as unknown as SupabaseClient;
  };
  test("lu par sa fiche, dans cette boutique", async () => {
    const vus: unknown[][] = [];
    expect(await numeroDuClient(base({ telephone: "+21620111222" }, vus), "b", ID)).toBe("+21620111222");
    expect(vus).toEqual([["clients"], ["boutique_id", "b"], ["id", ID]]);
  });
  test("un inconnu, une fiche sans numéro, ou autre chose qu'une fiche : rien, sans même demander", async () => {
    const vus: unknown[][] = [];
    expect(await numeroDuClient(base(null), "b", ID)).toBeNull();
    expect(await numeroDuClient(base({ telephone: null }), "b", ID)).toBeNull();
    expect(await numeroDuClient(base({ telephone: "x" }, vus), "b", "20111222")).toBeNull();
    expect(await numeroDuClient(base({ telephone: "x" }, vus), "b", undefined)).toBeNull();
    expect(vus).toEqual([]);
  });
  test("aucun lien du backoffice n'en porte un", () => {
    const racine = join(import.meta.dir, "../../src/app/%5Fconsole/gestion");
    const fautifs = (readdirSync(racine, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx"))
      .filter((f) => /href=\{[^}\n]*\$\{[^\n]*[?&](tel|telephone|email)=/.test(readFileSync(join(racine, f), "utf8")));
    expect(fautifs).toEqual([]);
  });
});
