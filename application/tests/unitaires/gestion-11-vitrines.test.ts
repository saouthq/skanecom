import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* L'adresse de la vitrine de chaque boutique du membre connecté (« Voir la
   vitrine »), lue une fois par requête : la session (lib/console/session) et
   les en-têtes de la requête (next/headers) sont simulés, puis rendus à la
   fin. L'adresse elle-même vient de adresseVitrine (lib/console/libelles),
   réelle : https en ligne, http et le port de la requête en local. */

// Copiés avant de simuler : mock.module remplace les exports en place.
const vraisEntetes = { ...(await import("next/headers")) };
const vraieSession = { ...(await import("@/lib/console/session")) };

type Reponse = { data: unknown; error: unknown };
let entetes: Headers = new Headers();
let reponse: Reponse = { data: [], error: null };
let appels: string[] = [];

mock.module("next/headers", () => ({ ...vraisEntetes, headers: async () => entetes }));
mock.module("@/lib/console/session", () => ({
  ...vraieSession,
  clientSession: async () => ({
    rpc: async (f: string) => {
      appels.push(f);
      return reponse;
    },
  }),
}));

const { mesVitrines } = await import("@/lib/gestion/vitrines");

afterAll(() => {
  mock.module("next/headers", () => vraisEntetes);
  mock.module("@/lib/console/session", () => vraieSession);
});

// Une requête neuve à chaque test : la mémoire par requête (parRequete) ne déborde pas d'un test à l'autre.
const requete = (hote: string | null) => {
  entetes = new Headers(hote ? { host: hote } : {});
};

beforeEach(() => {
  requete("app.skanecom.com");
  reponse = { data: [], error: null };
  appels = [];
});

describe("mesVitrines : l'adresse de la vitrine de chaque boutique", () => {
  test("en ligne : https et le domaine principal, par identifiant de boutique", async () => {
    reponse = {
      data: [
        { boutique_id: "b-1", hote: "maymar.tn" },
        { boutique_id: "b-2", hote: "dar-alia.skanecom.com" },
      ],
      error: null,
    };
    const v = await mesVitrines();
    expect([...v.entries()]).toEqual([
      ["b-1", "https://maymar.tn"],
      ["b-2", "https://dar-alia.skanecom.com"],
    ]);
    expect(appels).toEqual(["mes_vitrines"]);
  });

  test("en local : http, et le port de la requête reporté sur l'hôte .localhost", async () => {
    requete("localhost:3000");
    reponse = { data: [{ boutique_id: "b-1", hote: "maymar.localhost" }, { boutique_id: "b-2", hote: "maymar.tn" }], error: null };
    const v = await mesVitrines();
    expect(v.get("b-1")).toBe("http://maymar.localhost:3000");
    // Un vrai domaine reste en https, sans le port local.
    expect(v.get("b-2")).toBe("https://maymar.tn");
  });

  test("sans hôte dans la requête : l'adresse, sans port", async () => {
    requete(null);
    reponse = { data: [{ boutique_id: "b-1", hote: "localhost" }], error: null };
    expect((await mesVitrines()).get("b-1")).toBe("http://localhost");
  });

  test("aucune boutique : une carte vide", async () => {
    expect((await mesVitrines()).size).toBe(0);
  });

  test("une erreur de la base : une carte vide (les liens ne paraissent pas)", async () => {
    reponse = { data: [{ boutique_id: "b-1", hote: "maymar.tn" }], error: { message: "permission denied" } };
    expect((await mesVitrines()).size).toBe(0);
  });

  test("une réponse vide : une carte vide", async () => {
    reponse = { data: null, error: null };
    expect((await mesVitrines()).size).toBe(0);
  });

  test("lu une seule fois par requête : la deuxième lecture reprend la première", async () => {
    reponse = { data: [{ boutique_id: "b-1", hote: "maymar.tn" }], error: null };
    const a = await mesVitrines();
    const b = await mesVitrines();
    expect(b).toBe(a);
    expect(appels).toEqual(["mes_vitrines"]);
  });

  test("une nouvelle requête relit la base", async () => {
    await mesVitrines();
    requete("app.skanecom.com");
    await mesVitrines();
    expect(appels).toEqual(["mes_vitrines", "mes_vitrines"]);
  });
});
