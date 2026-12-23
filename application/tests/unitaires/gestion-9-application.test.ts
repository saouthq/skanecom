import { describe, expect, test } from "bun:test";
import {
  PAGE_HORS_LIGNE, PAGE_HORS_LIGNE_CONSOLE, SERVICE_WORKER, SERVICE_WORKER_CONSOLE, manifeste, manifesteConsole,
} from "@/lib/gestion/application";

/* Le backoffice et la console installables : les manifestes, le service
   worker (exécuté ici dans un faux navigateur : il ne garde que la page
   « hors connexion ») et cette page. */

describe("manifeste du backoffice", () => {
  test("sans boutique : le backoffice générique, ouvert sur /gestion", () => {
    const m = manifeste(null);
    expect(m.id).toBe("/gestion");
    expect(m.name).toBe("Backoffice SkanEcom");
    expect(m.short_name).toBe("Backoffice");
    expect(m.start_url).toBe("/gestion");
  });

  test("pour un membre : le nom de sa boutique, et l'ouverture sur son entrée", () => {
    const m = manifeste({ slug: "dar-alia", nom: "Dar Alia" });
    expect(m.id).toBe("/gestion/dar-alia");
    expect(m.name).toBe("Dar Alia — gestion");
    expect(m.short_name).toBe("Dar Alia");
    expect(m.start_url).toBe("/gestion/dar-alia/entree");
  });

  test("le nom est débarrassé de ses espaces de bord et coupé à 45 caractères ; le nom court à 12, sans espace final", () => {
    const long = `  ${"Maroquinerie de la Médina de Tunis et de Sfax réunies"}  `;
    const m = manifeste({ slug: "maroquinerie", nom: long });
    expect(m.name).toBe(`${long.trim().slice(0, 45)} — gestion`);
    expect(m.short_name).toBe("Maroquinerie");
    expect(manifeste({ slug: "b", nom: "Comptoir Triphasé" }).short_name).toBe("Comptoir Tri");
    expect(manifeste({ slug: "b", nom: "Phone House Tunis" }).short_name).toBe("Phone House");
  });

  test("les accents et l'arabe passent tels quels", () => {
    expect(manifeste({ slug: "s", nom: "Épicerie Zaghouan" }).name).toBe("Épicerie Zaghouan — gestion");
    expect(manifeste({ slug: "s", nom: "دار علياء" }).short_name).toBe("دار علياء");
  });

  test("installé en plein écran, en français, avec trois icônes servies sous /gestion (dont une masquable)", () => {
    const m = manifeste({ slug: "x", nom: "X" });
    expect(m).toMatchObject({ lang: "fr", dir: "ltr", display: "standalone", scope: "/", theme_color: "#FFFFFF", background_color: "#F6F6F7" });
    expect(m.icons.map((i) => i.src)).toEqual(["/gestion/icone.png?t=192", "/gestion/icone.png?t=512", "/gestion/icone.png?t=masque"]);
    expect(m.icons.filter((i) => i.purpose === "maskable")).toHaveLength(1);
    expect(m.icons.every((i) => i.type === "image/png")).toBe(true);
  });
});

describe("manifeste de la console", () => {
  test("ses propres nom, adresse et icônes : on ne la confond pas avec le backoffice", () => {
    const c = manifesteConsole();
    const g = manifeste(null);
    expect(c.name).toBe("Console SkanEcom");
    expect(c.short_name).toBe("Console");
    expect(c.id).toBe("/");
    expect(c.start_url).toBe("/");
    expect(c.id).not.toBe(g.id);
    expect(c.icons.map((i) => i.src)).toEqual(["/icone.png?t=192", "/icone.png?t=512", "/icone.png?t=masque"]);
    expect(c.lang).toBe("fr");
  });
});

/* Un faux navigateur pour le service worker : ses écouteurs, son cache. */
type Evenement = { waitUntil?: (p: Promise<unknown>) => void; respondWith?: (p: Promise<unknown>) => void; request?: { mode: string } };
function executer(code: string, options: { cles?: string[]; enCache?: Record<string, unknown>; reseau?: () => Promise<unknown> } = {}) {
  const ecouteurs: Record<string, (e: Evenement) => void> = {};
  const journal: string[] = [];
  const caches = {
    open: async (nom: string) => {
      journal.push(`open:${nom}`);
      return { add: async (r: { url: string; init: { cache: string } }) => journal.push(`add:${r.url}:${r.init.cache}`) };
    },
    keys: async () => options.cles ?? [],
    delete: async (k: string) => { journal.push(`delete:${k}`); return true; },
    match: async (url: string) => { journal.push(`match:${url}`); return options.enCache?.[url]; },
  };
  const self = {
    addEventListener: (type: string, f: (e: Evenement) => void) => { ecouteurs[type] = f; },
    skipWaiting: () => journal.push("skipWaiting"),
    clients: { claim: () => journal.push("claim") },
  };
  class FausseRequete { constructor(public url: string, public init: { cache: string }) {} }
  const FausseReponse = { error: () => "ERREUR" };
  const fetchFaux = () => (options.reseau ? options.reseau() : Promise.resolve("RESEAU"));
  new Function("self", "caches", "fetch", "Request", "Response", code)(self, caches, fetchFaux, FausseRequete, FausseReponse);
  return { ecouteurs, journal };
}

async function attendre(ecouteur: (e: Evenement) => void, e: Partial<Evenement> = {}) {
  let promesse: Promise<unknown> | undefined;
  ecouteur({ ...e, waitUntil: (p) => { promesse = p; }, respondWith: (p) => { promesse = p; } });
  return promesse === undefined ? "aucune réponse" : await promesse;
}

describe("les notifications reçues", () => {
  type Options = { data?: { chemin: string } };
  const poste = (fenetres: { url: string; navigate?: (u: string) => unknown }[] = []) => {
    const ecouteurs: Record<string, (e: never) => void> = {};
    const vues: { titre: string; o: Options & { body: string; tag: string } }[] = [];
    const alle: string[] = [];
    const self = {
      addEventListener: (type: string, f: (e: never) => void) => { ecouteurs[type] = f; },
      registration: { showNotification: async (titre: string, o: Options & { body: string; tag: string }) => { vues.push({ titre, o }); } },
      location: { origin: "https://gestion.skanecom.com" },
      clients: {
        matchAll: async () => fenetres.map((f) => ({ ...f, focus: async () => { alle.push(`focus:${f.url}`); return f; } })),
        openWindow: async (u: string) => { alle.push(`ouvre:${u}`); },
      },
    };
    new Function("self", "caches", "fetch", "Request", "Response", SERVICE_WORKER)(self, {}, () => undefined, class {}, {});
    const joue = async (type: string, e: Record<string, unknown>) => { let p: Promise<unknown> | undefined; ecouteurs[type]({ ...e, waitUntil: (x: Promise<unknown>) => { p = x; } } as never); await p; };
    return { joue, vues, alle };
  };
  test("elle s'affiche, avec sa page ; illisible, elle se dit quand même", async () => {
    const { joue, vues } = poste();
    await joue("push", { data: { json: () => ({ titre: "Nouvelle commande : 189,000 TND", texte: "Chez Nadia", etiquette: "commande-1", chemin: "/gestion/chez-nadia/commandes/1" }) } });
    await joue("push", { data: { json: () => { throw new Error("illisible"); } } });
    await joue("push", { data: { json: () => ({ chemin: "https://ailleurs.tn/x" }) } });
    expect(vues[0]).toMatchObject({ titre: "Nouvelle commande : 189,000 TND", o: { body: "Chez Nadia", tag: "commande-1", data: { chemin: "/gestion/chez-nadia/commandes/1" } } });
    expect(vues[1].titre).toBe("Du nouveau dans votre boutique");
    expect(vues[2].o.data).toEqual({ chemin: "/gestion" });
  });
  test("un appui : dans la fenêtre ouverte s'il y en a une, sinon une neuve", async () => {
    const clic = { notification: { close: () => undefined, data: { chemin: "/gestion/chez-nadia/commandes/1" } } };
    const va: string[] = [];
    const ouverte = poste([{ url: "https://gestion.skanecom.com/gestion/chez-nadia", navigate: (u) => va.push(u) }]);
    await ouverte.joue("notificationclick", clic);
    expect(va).toEqual(["https://gestion.skanecom.com/gestion/chez-nadia/commandes/1"]);
    const fermee = poste([{ url: "https://gestion.skanecom.com/connexion" }]);
    await fermee.joue("notificationclick", clic);
    expect(fermee.alle).toEqual(["ouvre:https://gestion.skanecom.com/gestion/chez-nadia/commandes/1"]);
  });
});

describe("le service worker du backoffice : seulement l'écran « hors connexion »", () => {
  test("il écoute l'installation, l'activation, les requêtes et les notifications ; la console, sans notification", () => {
    expect(Object.keys(executer(SERVICE_WORKER).ecouteurs).sort()).toEqual(["activate", "fetch", "install", "notificationclick", "push"]);
    expect(Object.keys(executer(SERVICE_WORKER_CONSOLE).ecouteurs).sort()).toEqual(["activate", "fetch", "install"]);
  });

  test("à l'installation, il garde la page hors connexion (relue du réseau) puis prend la main", async () => {
    const { ecouteurs, journal } = executer(SERVICE_WORKER);
    await attendre(ecouteurs.install);
    expect(journal).toEqual(["open:skanecom-gestion-1", "add:/gestion/hors-ligne.html:reload", "skipWaiting"]);
  });

  test("à l'activation, il efface ses anciens caches, jamais ceux de la console ni des autres", async () => {
    const { ecouteurs, journal } = executer(SERVICE_WORKER, { cles: ["skanecom-gestion-0", "skanecom-gestion-1", "skanecom-console-0", "vitrine-1"] });
    await attendre(ecouteurs.activate);
    expect(journal).toEqual(["delete:skanecom-gestion-0", "claim"]);
  });

  test("une requête qui n'est pas une navigation (image, données) n'est pas interceptée", async () => {
    const { ecouteurs } = executer(SERVICE_WORKER);
    expect(await attendre(ecouteurs.fetch, { request: { mode: "cors" } })).toBe("aucune réponse");
    expect(await attendre(ecouteurs.fetch, { request: { mode: "no-cors" } })).toBe("aucune réponse");
  });

  test("une navigation passe toujours par le réseau : jamais d'écran périmé", async () => {
    const { ecouteurs, journal } = executer(SERVICE_WORKER, { enCache: { "/gestion/hors-ligne.html": "PAGE" } });
    expect(await attendre(ecouteurs.fetch, { request: { mode: "navigate" } })).toBe("RESEAU");
    expect(journal).toEqual([]);
  });

  test("sans réseau, une navigation montre la page hors connexion gardée", async () => {
    const { ecouteurs, journal } = executer(SERVICE_WORKER, { enCache: { "/gestion/hors-ligne.html": "PAGE" }, reseau: () => Promise.reject(new Error("hors ligne")) });
    expect(await attendre(ecouteurs.fetch, { request: { mode: "navigate" } })).toBe("PAGE");
    expect(journal).toEqual(["match:/gestion/hors-ligne.html"]);
  });

  test("sans réseau ni page gardée : une erreur de réseau, pas une page vide", async () => {
    const { ecouteurs } = executer(SERVICE_WORKER, { reseau: () => Promise.reject(new Error("hors ligne")) });
    expect(await attendre(ecouteurs.fetch, { request: { mode: "navigate" } })).toBe("ERREUR");
  });
});

describe("le service worker de la console", () => {
  test("son propre cache et sa propre page, à la racine", async () => {
    const { ecouteurs, journal } = executer(SERVICE_WORKER_CONSOLE, { cles: ["skanecom-console-0", "skanecom-gestion-0"] });
    await attendre(ecouteurs.install);
    await attendre(ecouteurs.activate);
    expect(journal).toEqual(["open:skanecom-console-1", "add:/hors-ligne.html:reload", "skipWaiting", "delete:skanecom-console-0", "claim"]);
  });

  test("les deux textes diffèrent : chacun se met à jour seul", () => {
    expect(SERVICE_WORKER).not.toBe(SERVICE_WORKER_CONSOLE);
    expect(SERVICE_WORKER.startsWith("/* Backoffice SkanEcom")).toBe(true);
    expect(SERVICE_WORKER_CONSOLE.startsWith("/* Console SkanEcom")).toBe(true);
  });
});

describe("la page hors connexion", () => {
  test("une page complète en français, non indexée, qui se recharge au retour du réseau", () => {
    for (const page of [PAGE_HORS_LIGNE, PAGE_HORS_LIGNE_CONSOLE]) {
      expect(page.startsWith("<!doctype html>")).toBe(true);
      expect(page).toContain('<html lang="fr">');
      expect(page).toContain('<meta name="robots" content="noindex">');
      expect(page).toContain("<h1>Pas de connexion</h1>");
      expect(page).toContain("Réessayer");
      expect(page).toContain('addEventListener("online"');
      expect(page).toContain("prefers-color-scheme:dark");
    }
  });

  test("le backoffice et la console disent chacun ce qui leur manque", () => {
    expect(PAGE_HORS_LIGNE).toContain("<p>Le backoffice a besoin d'Internet : vos commandes et votre stock se lisent toujours en direct. Rien de ce que vous aviez enregistré n'est perdu.</p>");
    expect(PAGE_HORS_LIGNE_CONSOLE).toContain("<p>La console a besoin d'Internet : les boutiques se lisent toujours en direct.");
    expect(PAGE_HORS_LIGNE_CONSOLE).not.toContain("backoffice");
  });
});
