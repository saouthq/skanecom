import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Le nom des membres dans les historiques : la base rend l'adresse e-mail
   de qui a fait un geste ; si le membre a dit son nom, on lit son nom. La
   session Supabase (lib/console/session.ts) et la requête (next/headers)
   sont simulées ; les vrais modules sont remis en place après ce fichier. */

import * as sessionModule from "@/lib/console/session";

// Des copies : mock.module remplace les exports du module en place.
const vraieSession = { ...sessionModule };
const vraisEntetes = { ...(await import("next/headers")) };

let requete: object | null = null;
mock.module("next/headers", () => ({
  ...vraisEntetes,
  headers: async () => {
    if (!requete) throw new Error("`headers` was called outside a request scope");
    return requete;
  },
}));

type Rpc = { nom: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let reponse: () => unknown = () => ({ data: null, error: null });
let sessionEnPanne = false;
mock.module("@/lib/console/session", () => ({
  ...vraieSession,
  clientSession: async () => {
    if (sessionEnPanne) throw new Error("cookies illisibles");
    return {
      rpc: async (nom: string, args: Record<string, unknown>) => {
        rpcs.push({ nom, args });
        return reponse();
      },
    };
  },
}));

const { avecLesNoms, nomsEquipe } = await import("@/lib/gestion/noms");

afterAll(() => {
  mock.module("@/lib/console/session", () => vraieSession);
  mock.module("next/headers", () => vraisEntetes);
});
beforeEach(() => {
  requete = null;
  rpcs = [];
  reponse = () => ({ data: { "amel@maymar.tn": "Amel Ben Salah", "youssef@maymar.tn": "Youssef" }, error: null });
  sessionEnPanne = false;
});

describe("nomsEquipe — le nom d'un membre à la place de son adresse", () => {
  test("une lecture de public.gestion_noms_equipe pour la boutique", async () => {
    await nomsEquipe("b-1");
    expect(rpcs).toEqual([{ nom: "gestion_noms_equipe", args: { p_boutique_id: "b-1" } }]);
  });

  test("un membre qui a dit son nom : on lit son nom", async () => {
    const nom = await nomsEquipe("b-1");
    expect(nom("amel@maymar.tn")).toBe("Amel Ben Salah");
    expect(nom("youssef@maymar.tn")).toBe("Youssef");
  });

  test("l'adresse est reconnue quelle que soit sa casse", async () => {
    const nom = await nomsEquipe("b-1");
    expect(nom("Amel@Maymar.TN")).toBe("Amel Ben Salah");
  });

  test("un membre sans nom donné : l'adresse, comme avant", async () => {
    const nom = await nomsEquipe("b-1");
    expect(nom("sami@maymar.tn")).toBe("sami@maymar.tn");
  });

  test("personne (null, undefined) ou une adresse vide restent tels quels", async () => {
    const nom = await nomsEquipe("b-1");
    expect(nom(null)).toBeNull();
    expect(nom(undefined)).toBeUndefined();
    expect(nom("")).toBe("");
  });

  test("un nom vide en base ne remplace pas l'adresse", async () => {
    reponse = () => ({ data: { "amel@maymar.tn": "" }, error: null });
    const nom = await nomsEquipe("b-1");
    expect(nom("amel@maymar.tn")).toBe("amel@maymar.tn");
  });

  test("une lecture refusée (data null) : toutes les adresses restent", async () => {
    reponse = () => ({ data: null, error: { message: "permission denied" } });
    const nom = await nomsEquipe("b-1");
    expect(nom("amel@maymar.tn")).toBe("amel@maymar.tn");
  });

  test("une réponse qui n'est pas un objet est ignorée", async () => {
    reponse = () => ({ data: "Amel", error: null });
    const nom = await nomsEquipe("b-1");
    expect(nom("amel@maymar.tn")).toBe("amel@maymar.tn");
  });

  test("une session illisible ne casse pas l'historique : les adresses restent", async () => {
    sessionEnPanne = true;
    const nom = await nomsEquipe("b-1");
    expect(nom("amel@maymar.tn")).toBe("amel@maymar.tn");
    expect(rpcs).toEqual([]);
  });

  test("une lecture qui lève (réseau) ne casse pas non plus", async () => {
    reponse = () => { throw new Error("réseau"); };
    const nom = await nomsEquipe("b-1");
    expect(nom("youssef@maymar.tn")).toBe("youssef@maymar.tn");
  });

  test("dans une même requête, la base n'est lue qu'une fois par boutique", async () => {
    requete = {};
    await nomsEquipe("b-1");
    await nomsEquipe("b-1");
    await nomsEquipe("b-2");
    expect(rpcs.map((r) => r.args.p_boutique_id)).toEqual(["b-1", "b-2"]);
  });

  test("hors requête (un script), chaque appel relit", async () => {
    await nomsEquipe("b-1");
    await nomsEquipe("b-1");
    expect(rpcs).toHaveLength(2);
  });
});

describe("avecLesNoms : un refus de la base qui nomme un collègue (alpha, mourad N012)", () => {
  test("son nom à la place de son adresse, une ou plusieurs", async () => {
    expect(await avecLesNoms("b-1", "amel@maymar.tn vient de prendre cette commande : la fiche est à jour.")).toBe("Amel Ben Salah vient de prendre cette commande : la fiche est à jour.");
    expect(await avecLesNoms("b-1", "amel@maymar.tn, sami@maymar.tn ne travaille qu'à ce lieu : changez son lieu.")).toBe("Amel Ben Salah, sami@maymar.tn ne travaille qu'à ce lieu : changez son lieu.");
    // Le point qui finit la phrase n'est pas de l'adresse.
    expect(await avecLesNoms("b-1", "Prise par amel@maymar.tn. Rechargez.")).toBe("Prise par Amel Ben Salah. Rechargez.");
    expect(await avecLesNoms("b-1", "Prise par sami@maymar.tn.")).toBe("Prise par sami@maymar.tn.");
  });

  test("sans adresse, rien n'est lu", async () => {
    expect(await avecLesNoms("b-1", "Commande introuvable")).toBe("Commande introuvable");
    expect(rpcs).toEqual([]);
  });
});
