import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import * as React from "react";
import { cleSiteDeLaPage, useControleRobot } from "@/lib/turnstile-navigateur";

/* Turnstile dans le navigateur. Le navigateur est réduit à ce que le module
   touche : la balise <meta name="skanecom-turnstile">, la création de la
   balise <script>, window.turnstile (le widget de Cloudflare, simulé) et
   window.setTimeout (noté, déclenché à la main). Le crochet est appelé hors
   rendu : useRef, useEffect et useCallback sont captés en posant un
   répartiteur React le temps de l'appel ; l'effet est joué à la main. Le
   chargement du script est mémorisé par le module : les essais qui le
   touchent prennent chacun une instance neuve (adresse suivie d'une question). */

type Options = Record<string, unknown> & {
  sitekey: string;
  callback: (j: string) => void;
  "expired-callback": () => void;
  "error-callback": () => unknown;
};
type Widget = { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id: string) => void; remove: (id: string) => void };

function widget() {
  const rendus: { el: unknown; options: Options; id: string }[] = [];
  const resets: string[] = [];
  const retraits: string[] = [];
  const api: Widget = {
    render(el, options) {
      const id = `w${rendus.length + 1}`;
      rendus.push({ el, options: options as Options, id });
      return id;
    },
    reset: (id) => void resets.push(id),
    remove: (id) => void retraits.push(id),
  };
  return { api, rendus, resets, retraits };
}

type Script = { src?: string; async?: boolean; onload?: () => void; onerror?: () => void };
let meta: { content: string } | null = null;
let scripts: Script[] = [];
let minuteurs: { rappel: () => void; ms: number }[] = [];
const fenetre: { turnstile?: Widget; setTimeout: (f: () => void, ms: number) => number } = {
  setTimeout: (rappel, ms) => (minuteurs.push({ rappel, ms }), minuteurs.length),
};
const documentFactice = {
  querySelector: (sel: string) => (sel === 'meta[name="skanecom-turnstile"]' ? meta : null),
  createElement: (nom: string): Script => {
    if (nom !== "script") throw new Error(nom);
    return {};
  },
  head: { appendChild: (s: Script) => void scripts.push(s) },
};

const g = globalThis as unknown as { window?: unknown; document?: unknown };
const avant = {
  window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  document: Object.getOwnPropertyDescriptor(globalThis, "document"),
};
beforeAll(() => {
  g.window = fenetre;
  g.document = documentFactice;
});
afterAll(() => {
  for (const nom of ["window", "document"] as const) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
});
beforeEach(() => {
  meta = { content: "0x4AAAAAAA-cle" };
  scripts = [];
  minuteurs = [];
  delete fenetre.turnstile;
});

const internes = (React as unknown as Record<string, { H: unknown } | undefined>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
const CHEMIN = new URL("../../src/lib/turnstile-navigateur.ts", import.meta.url).pathname;
let instance = 0;
const moduleNeuf = async () => (await import(`${CHEMIN}?instance=${++instance}`)) as typeof import("@/lib/turnstile-navigateur");
const attendre = () => new Promise((r) => setTimeout(r, 0));

/** Le crochet monté hors rendu : sa zone, `jeton()`, et son effet à jouer. */
function monte(crochet: typeof useControleRobot, actif?: boolean | string) {
  const effets: (() => void | (() => void))[] = [];
  const avantH = internes!.H;
  internes!.H = {
    useRef: <T>(v: T) => ({ current: v }),
    useEffect: (f: () => void | (() => void)) => void effets.push(f),
    useCallback: <F>(f: F) => f,
  };
  try {
    const { zone, jeton } = actif === undefined ? crochet() : crochet(actif);
    const el = { id: "zone" } as unknown as HTMLDivElement;
    (zone as { current: HTMLDivElement | null }).current = el;
    return { zone, el, jeton, effet: () => effets[0]() };
  } finally {
    internes!.H = avantH;
  }
}

describe("cleSiteDeLaPage : la clé publique posée par le layout", () => {
  test("lue dans <meta name=\"skanecom-turnstile\">", () => {
    expect(cleSiteDeLaPage()).toBe("0x4AAAAAAA-cle");
  });

  test("balise absente ou vide : null (pas de vérification)", () => {
    meta = null;
    expect(cleSiteDeLaPage()).toBeNull();
    meta = { content: "" };
    expect(cleSiteDeLaPage()).toBeNull();
  });

  test("hors navigateur (rendu serveur, pas de document) : null", () => {
    delete g.document;
    try {
      expect(cleSiteDeLaPage()).toBeNull();
    } finally {
      g.document = documentFactice;
    }
  });
});

describe.skipIf(!internes)("useControleRobot : le widget déjà chargé", () => {
  test("sans clé sur la page : aucun widget, et jeton() rend null tout de suite", async () => {
    meta = null;
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    expect(r.effet()).toBeUndefined();
    await attendre();
    expect(w.rendus).toEqual([]);
    expect(await r.jeton()).toBeNull();
    expect(minuteurs).toEqual([]);
  });

  test("inactif (formulaire remplacé par son remerciement) : aucun widget", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot, false);
    expect(r.effet()).toBeUndefined();
    await attendre();
    expect(w.rendus).toEqual([]);
    expect(scripts).toEqual([]);
  });

  test("le widget est posé dans la zone, invisible pour un visiteur ordinaire, en français", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    r.effet();
    await attendre();
    expect(scripts).toEqual([]);
    expect(w.rendus).toHaveLength(1);
    expect(w.rendus[0].el).toBe(r.el);
    expect(w.rendus[0].options).toMatchObject({ sitekey: "0x4AAAAAAA-cle", appearance: "interaction-only", language: "fr", theme: "light" });
  });

  test("le jeton déjà prêt est rendu sans attendre ; servi une fois, le widget repart", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    r.effet();
    await attendre();
    w.rendus[0].options.callback("jeton-1");
    expect(await r.jeton()).toBe("jeton-1");
    expect(w.resets).toEqual(["w1"]);
    expect(minuteurs).toEqual([]);
    // Le même jeton n'est pas resservi : le suivant est attendu.
    const second = r.jeton();
    await attendre();
    expect(minuteurs.map((m) => m.ms)).toEqual([8000]);
    w.rendus[0].options.callback("jeton-2");
    expect(await second).toBe("jeton-2");
  });

  test("le jeton demandé avant d'être prêt est attendu, puis rendu dès qu'il arrive", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    r.effet();
    await attendre();
    const attendu = r.jeton();
    await attendre();
    w.rendus[0].options.callback("jeton-tardif");
    expect(await attendu).toBe("jeton-tardif");
  });

  test("au bout de huit secondes sans jeton : null", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    r.effet();
    await attendre();
    const attendu = r.jeton();
    await attendre();
    expect(minuteurs).toHaveLength(1);
    expect(minuteurs[0].ms).toBe(8000);
    minuteurs[0].rappel();
    expect(await attendu).toBeNull();
  });

  test("le widget en erreur : l'attente se termine sur null, et l'erreur est dite traitée", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    r.effet();
    await attendre();
    const attendu = r.jeton();
    await attendre();
    expect(w.rendus[0].options["error-callback"]()).toBe(true);
    expect(await attendu).toBeNull();
  });

  test("un jeton expiré n'est pas servi : le suivant est attendu", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    r.effet();
    await attendre();
    w.rendus[0].options.callback("jeton-perime");
    w.rendus[0].options["expired-callback"]();
    const attendu = r.jeton();
    await attendre();
    w.rendus[0].options.callback("jeton-frais");
    expect(await attendu).toBe("jeton-frais");
  });

  test("le formulaire démonté retire le widget, et oublie le jeton", async () => {
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    const nettoie = r.effet() as () => void;
    await attendre();
    w.rendus[0].options.callback("jeton-1");
    nettoie();
    expect(w.retraits).toEqual(["w1"]);
    const attendu = r.jeton();
    await attendre();
    minuteurs[0].rappel();
    expect(await attendu).toBeNull();
    // Sans widget, rien à faire repartir.
    expect(w.resets).toEqual([]);
  });

  test("le nettoyage avant tout widget ne retire rien", () => {
    meta = { content: "cle" };
    const w = widget();
    fenetre.turnstile = w.api;
    const r = monte(useControleRobot);
    const nettoie = r.effet() as () => void;
    nettoie();
    expect(w.retraits).toEqual([]);
  });
});

describe.skipIf(!internes)("useControleRobot : le script de Cloudflare", () => {
  test("chargé une seule fois, en asynchrone, même pour deux formulaires", async () => {
    const m = await moduleNeuf();
    const a = monte(m.useControleRobot);
    const b = monte(m.useControleRobot);
    a.effet();
    b.effet();
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
    expect(scripts[0].async).toBe(true);
    const w = widget();
    fenetre.turnstile = w.api;
    scripts[0].onload!();
    await attendre();
    expect(w.rendus.map((x) => x.el)).toEqual([a.el, b.el]);
  });

  test("Cloudflare injoignable : le jeton attendu est null, et un formulaire suivant retente le chargement", async () => {
    const m = await moduleNeuf();
    const a = monte(m.useControleRobot);
    a.effet();
    const attendu = a.jeton();
    scripts[0].onerror!();
    expect(await attendu).toBeNull();
    const b = monte(m.useControleRobot);
    b.effet();
    expect(scripts).toHaveLength(2);
  });

  test("un script chargé sans le widget : le jeton attendu est null", async () => {
    const m = await moduleNeuf();
    const a = monte(m.useControleRobot);
    a.effet();
    const attendu = a.jeton();
    scripts[0].onload!();
    expect(await attendu).toBeNull();
  });

  test("le formulaire démonté avant la fin du chargement : aucun widget n'est posé", async () => {
    const m = await moduleNeuf();
    const a = monte(m.useControleRobot);
    const nettoie = a.effet() as () => void;
    nettoie();
    const w = widget();
    fenetre.turnstile = w.api;
    scripts[0].onload!();
    await attendre();
    expect(w.rendus).toEqual([]);
  });
});
