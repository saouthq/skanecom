import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Les gestionnaires POST de la console : redirections 303, messages dans
   l'adresse, l'IP de l'administrateur, les erreurs de la base en clair, et
   `ecriture()` qui revérifie l'origine et la session. La session est
   simulée (lib/console/session.ts lit les cookies de la requête). */

import * as sessionModule from "@/lib/console/session";

// Une copie : mock.module remplace les exports du module en place (l'espace de noms importé compris).
const vraieSession = { ...sessionModule };
type Acces = Awaited<ReturnType<typeof vraieSession.acces>>;
let acces: Acces = { etat: "anonyme" };
mock.module("@/lib/console/session", () => ({ ...vraieSession, acces: async () => acces }));

const { ecriture, ipDe, memeOrigine, messageBase, vers, versAvecErreur, versCarte } = await import("@/lib/console/http");

afterAll(() => {
  mock.module("@/lib/console/session", () => vraieSession);
});

const adresse = (r: Response) => r.headers.get("location")!;
const parametresDe = (r: Response) => new URL(adresse(r), "https://console.skanecom.com").searchParams;

describe("vers — une redirection 303 que rien ne garde en cache", () => {
  test("statut 303, l'adresse dite, no-store, sans corps", async () => {
    const r = vers("/boutiques/maymar");
    expect(r.status).toBe(303);
    expect(adresse(r)).toBe("/boutiques/maymar");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.text()).toBe("");
  });
});

describe("versAvecErreur — le message s'affiche sur la page de retour", () => {
  test("le message est encodé dans « erreur »", () => {
    const r = versAvecErreur("/formules", "Prix de « Pro » illisible : écrivez par exemple 49,000.");
    expect(adresse(r)).toStartWith("/formules?erreur=");
    expect(parametresDe(r).get("erreur")).toBe("Prix de « Pro » illisible : écrivez par exemple 49,000.");
  });

  test("une adresse qui a déjà ses paramètres garde les siens et ajoute « & »", () => {
    const r = versAvecErreur("/formules?nouvelle=1", "Déjà pris");
    expect(adresse(r)).toBe("/formules?nouvelle=1&erreur=D%C3%A9j%C3%A0+pris");
  });

  test("l'ancre reste à la fin : le message n'est jamais dans le fragment", () => {
    const r = versAvecErreur("/boutiques/maymar#t-noms", "Nom refusé");
    expect(adresse(r)).toBe("/boutiques/maymar?erreur=Nom+refus%C3%A9#t-noms");
  });

  test("les valeurs saisies reviennent avec le message (le formulaire se remplit à nouveau)", () => {
    const p = parametresDe(versAvecErreur("/boutiques/nouvelle", "Identifiant pris", { nom: "Dar Alia", slug: "dar-alia" }));
    expect([...p.keys()]).toEqual(["nom", "slug", "erreur"]);
    expect(p.get("nom")).toBe("Dar Alia");
  });

  test("une valeur nommée « erreur » ne peut pas remplacer le message", () => {
    expect(parametresDe(versAvecErreur("/x", "vrai message", { erreur: "faux" })).get("erreur")).toBe("vrai message");
  });
});

describe("versCarte — le message dans la carte du geste", () => {
  test("ok : le message, la carte, l'ancre en paramètre et en fragment", () => {
    const r = versCarte("/consommation", "forfait", { ok: "Forfait enregistré." });
    expect(adresse(r)).toBe("/consommation?ok=Forfait+enregistr%C3%A9.&carte=forfait&ancre=t-forfait#t-forfait");
  });

  test("erreur : même forme, le message dans « erreur »", () => {
    const p = parametresDe(versCarte("/boutiques/maymar", "notes", { erreur: "La date du rappel n'est pas lisible." }));
    expect(p.get("erreur")).toBe("La date du rappel n'est pas lisible.");
    expect(p.get("carte")).toBe("notes");
    expect(p.get("ancre")).toBe("t-notes");
    expect(p.get("ok")).toBeNull();
  });
});

describe("ipDe — l'IP de l'administrateur pour le journal d'audit", () => {
  const req = (h: Record<string, string>) => new Request("https://console.skanecom.com/x", { headers: h });

  test("celle que Cloudflare a vue d'abord", () => {
    expect(ipDe(req({ "cf-connecting-ip": "197.2.1.4", "x-forwarded-for": "10.0.0.1" }))).toBe("197.2.1.4");
  });
  test("à défaut, la première de x-forwarded-for, sans espaces", () => {
    expect(ipDe(req({ "x-forwarded-for": " 41.229.10.2 , 10.0.0.1" }))).toBe("41.229.10.2");
  });
  test("une adresse IPv6 passe telle quelle", () => {
    expect(ipDe(req({ "cf-connecting-ip": "2001:41d0::1" }))).toBe("2001:41d0::1");
  });
  test("aucune : null", () => {
    expect(ipDe(req({}))).toBeNull();
  });
});

describe("messageBase — une erreur de la base, lisible", () => {
  test("pas d'erreur : « Erreur inconnue »", () => {
    expect(messageBase(null)).toBe("Erreur inconnue");
    expect(messageBase({})).toBe("Erreur inconnue");
  });
  test("une version dépassée : quelqu'un a enregistré entre-temps", () => {
    expect(messageBase({ code: "P0001", message: "x", hint: "version" })).toBe("Quelqu'un a enregistré entre-temps : rechargez la page avant de recommencer.");
  });
  test("un doublon : déjà pris ; un domaine pris : la phrase de la base, avec son point", () => {
    expect(messageBase({ code: "23505", message: "duplicate key" })).toBe("Déjà pris : cet identifiant ou ce domaine appartient à une autre boutique.");
    expect(messageBase({ code: "23505", message: "maymar.tn est déjà le domaine de Dar Alia", hint: "hote" })).toBe("maymar.tn est déjà le domaine de Dar Alia.");
    expect(messageBase({ code: "23505", hint: "hote" })).toBe("Déjà pris : cet identifiant ou ce domaine appartient à une autre boutique.");
  });
  test("une valeur refusée : la raison de la base, ou sa phrase telle quelle pour une formule", () => {
    expect(messageBase({ code: "23514", message: "prix négatif" })).toBe("Valeur refusée par la base : prix négatif");
    expect(messageBase({ code: "22P02", message: "invalid input syntax" })).toBe("Valeur refusée par la base : invalid input syntax");
    expect(messageBase({ code: "23514", message: "La formule Pro est utilisée par 3 boutiques.", hint: "utilisee" })).toBe("La formule Pro est utilisée par 3 boutiques.");
    expect(messageBase({ code: "22P02", message: "Formule inconnue.", hint: "formule" })).toBe("Formule inconnue.");
    expect(messageBase({ code: "23514" })).toBe("Valeur refusée par la base : ");
    expect(messageBase({ code: "23514", hint: "formule" })).toBe("");
  });
  test("un droit refusé : la phrase de la base si elle commence par « Seul », sinon un refus générique", () => {
    expect(messageBase({ code: "42501", message: "Seul un super-administrateur peut fermer une boutique." })).toBe("Seul un super-administrateur peut fermer une boutique.");
    expect(messageBase({ code: "42501", message: "permission denied" })).toBe("Action refusée : vous n'êtes pas administrateur de la plateforme.");
    expect(messageBase({ code: "42501" })).toBe("Action refusée : vous n'êtes pas administrateur de la plateforme.");
  });
  test("un autre code : le message de la base", () => {
    expect(messageBase({ code: "P0001", message: "Boutique introuvable" })).toBe("Boutique introuvable");
    expect(messageBase({ code: "P0001" })).toBe("Erreur inconnue");
  });
});

describe("ecriture — chaque écriture revérifie l'origine et la session", () => {
  const user = { id: "admin-1", email: "luna@skanecom.com" } as unknown as Extract<Acces, { etat: "ok" }>["user"];
  const poste = (h: Record<string, string> = { origin: "https://console.skanecom.com", host: "console.skanecom.com" }, corps = "nom=Dar+Alia") =>
    new Request("https://console.skanecom.com/boutiques/creer", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...h }, body: corps });
  let appelee: unknown = null;
  const action = async (c: unknown) => {
    appelee = c;
    return new Response("fait", { status: 200 });
  };

  beforeEach(() => {
    appelee = null;
    acces = { etat: "ok", user, role: "super_admin" };
  });

  test("memeOrigine est celle de lib/origine (réexportée)", () => {
    expect(memeOrigine(poste())).toBe(true);
  });

  test("un formulaire posté depuis un autre site est refusé (403), sans rien lire", async () => {
    const r = await ecriture(poste({ origin: "https://pirate.example", host: "console.skanecom.com" }), action);
    expect(r.status).toBe(403);
    expect(await r.text()).toBe("Origine refusée");
    expect(appelee).toBeNull();
  });

  test("sans en-tête Origin : refusé", async () => {
    expect((await ecriture(poste({ host: "console.skanecom.com" }), action)).status).toBe(403);
  });

  test("personne de connecté : vers la connexion", async () => {
    acces = { etat: "anonyme" };
    const r = await ecriture(poste(), action);
    expect([r.status, adresse(r)]).toEqual([303, "/connexion"]);
    expect(appelee).toBeNull();
  });

  test("un compte qui n'est pas de l'équipe : vers /refuse", async () => {
    acces = { etat: "refuse", user };
    expect(adresse(await ecriture(poste(), action))).toBe("/refuse");
  });

  test("un administrateur sans son second facteur : vers la double authentification", async () => {
    acces = { etat: "aal1", user, role: "support" };
    expect(adresse(await ecriture(poste(), action))).toBe("/double-authentification");
    expect(appelee).toBeNull();
  });

  test("un administrateur en double authentification : l'action reçoit l'utilisateur, le formulaire, l'IP et le rôle", async () => {
    const r = await ecriture(poste({ origin: "https://console.skanecom.com", host: "console.skanecom.com", "cf-connecting-ip": "197.2.1.4" }), action);
    expect(await r.text()).toBe("fait");
    const c = appelee as { user: unknown; formulaire: FormData; ip: string | null; roleAdmin: string };
    expect(c.user).toBe(user);
    expect(c.formulaire.get("nom")).toBe("Dar Alia");
    expect(c.ip).toBe("197.2.1.4");
    expect(c.roleAdmin).toBe("super_admin");
  });
});
