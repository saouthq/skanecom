import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import http from "node:http";
import {
  EFFORT, MAX_JETONS, MODELE_PAR_DEFAUT, TARIFS, adresseIA, cleIA, compte, coutMicroUsd, dollars, modeleIA, parPaquets, proposer,
  raisonErreur, redactionOuverte, usageDe, type Resultat,
} from "@/lib/gestion/claude";
import { CONSIGNES, SCHEMAS, type Faits } from "@/lib/gestion/redaction";
import { PREFIXE, claudeDev } from "../../../outils/claude-dev.mjs";

/* L'appel à l'API Claude (lib/gestion/claude.ts), sans jamais la joindre :
   un faux fetch, donné au SDK, rend ce que l'API rendrait (une proposition,
   un refus, une erreur) et garde ce qui lui a été envoyé. La clé, le modèle
   et l'adresse se lisent dans l'environnement ; chaque test les remet. */

const ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_MODELE", "ANTHROPIC_ADRESSE"] as const;
const avant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
afterAll(() => {
  for (const k of ENV) {
    if (avant[k] === undefined) delete process.env[k];
    else process.env[k] = avant[k];
  }
});
let erreurs: ReturnType<typeof spyOn>;
beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  process.env.ANTHROPIC_API_KEY = "cle-essai";
  process.env.ANTHROPIC_ADRESSE = "http://api.essai/claude/";
  erreurs?.mockRestore();
  erreurs = spyOn(console, "error").mockImplementation(() => {});
});

const VALISE: Faits = {
  boutique: "Maymar", nom: "Valise cabine rigide 55 cm", marque: "Delsey", rayon: "Valises",
  caracteristiques: [{ libelle: "Matière", valeur: "Polycarbonate" }], declinaisons: [{ axe: "Couleur", valeurs: ["Noir", "Bleu nuit"] }],
  prix: { min: 189000, max: 189000 }, description: "Coque rigide.",
  vente: { cod: true, enLigne: false, livraison: null, delai: null, garantieMois: null },
};
const GOOGLE = {
  titre: "Valise cabine rigide 55 cm Delsey | Maymar",
  description: "Valise cabine rigide 55 cm Delsey, coque en polycarbonate, en Noir ou Bleu nuit. Paiement à la livraison partout en Tunisie.",
  conseil: "Ajoutez le poids et les dimensions.",
};
const USAGE = { input_tokens: 400, output_tokens: 300, cache_creation_input_tokens: 900, cache_read_input_tokens: 0 };

type Appel = { url: string; entetes: Headers; corps: Record<string, unknown> };
let appels: Appel[] = [];
/** Un faux fetch : chaque appel est gardé ; la réponse est celle donnée (ou une exception). */
function faux(rend: () => { statut?: number; corps: unknown } | Error): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), entetes: new Headers(init?.headers), corps: JSON.parse(String(init?.body ?? "{}")) });
    const r = rend();
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.corps), { status: r.statut ?? 200, headers: { "content-type": "application/json", "request-id": "req_essai" } });
  }) as typeof fetch;
}
const message = (texte: string, s: { stop_reason?: string; model?: string; usage?: Record<string, number> } = {}) => ({
  id: "msg_essai", type: "message", role: "assistant", model: s.model ?? MODELE_PAR_DEFAUT,
  content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: texte }],
  stop_reason: s.stop_reason ?? "end_turn", stop_sequence: null, usage: s.usage ?? USAGE,
});
const erreurApi = (statut: number, type: string) => ({ statut, corps: { type: "error", error: { type, message: `${type} essai` } } });
const essai = (genre: "google" | "fiche", rend: Parameters<typeof faux>[0], f: Faits = VALISE) => proposer(genre, f, { fetch: faux(rend), maxRetries: 0 });
beforeEach(() => { appels = []; });

describe("la configuration : la clé, le modèle, l'adresse", () => {
  test("le modèle par défaut, remplaçable par ANTHROPIC_MODELE", () => {
    expect(MODELE_PAR_DEFAUT).toBe("claude-opus-5-5");
    expect(modeleIA()).toBe("claude-opus-5-5");
    process.env.ANTHROPIC_MODELE = "  claude-haiku-5-5 ";
    expect(modeleIA()).toBe("claude-haiku-5-5");
    process.env.ANTHROPIC_MODELE = "   ";
    expect(modeleIA()).toBe("claude-opus-5-5");
  });

  test("la clé : absente, vide ou « aucune » (posée par le déploiement) : pas de clé", () => {
    expect(cleIA()).toBe("cle-essai");
    for (const v of ["", "  ", "aucune", "AUCUN", " aucune "]) {
      process.env.ANTHROPIC_API_KEY = v;
      expect(cleIA()).toBeNull();
    }
    delete process.env.ANTHROPIC_API_KEY;
    expect(cleIA()).toBeNull();
  });

  test("l'adresse : sans barre finale ; absente, celle d'Anthropic (null)", () => {
    expect(adresseIA()).toBe("http://api.essai/claude");
    delete process.env.ANTHROPIC_ADRESSE;
    expect(adresseIA()).toBeNull();
  });

  test("les boutons paraissent avec le module, une limite non nulle et la clé ; sinon non", () => {
    expect(redactionOuverte({ actif: true, limite: 100 })).toBe(true);
    expect(redactionOuverte(null)).toBe(false);
    expect(redactionOuverte({ actif: false, limite: 100 })).toBe(false);
    expect(redactionOuverte({ actif: true, limite: 0 })).toBe(false);
    process.env.ANTHROPIC_API_KEY = "aucune";
    expect(redactionOuverte({ actif: true, limite: 100 })).toBe(false);
  });
});

describe("le coût", () => {
  test("au tarif du modèle, en millionièmes de dollar ; un modèle inconnu, au tarif par défaut", () => {
    expect(TARIFS[MODELE_PAR_DEFAUT]).toEqual({ entree: 4, sortie: 20, cacheLu: 0.2, cacheEcrit: 5 });
    expect(coutMicroUsd("claude-opus-5-5", { entree: 1000, sortie: 500, cacheLu: 900, cacheEcrit: 0 })).toBe(4000 + 10000 + 180);
    expect(coutMicroUsd("claude-haiku-5-5", { entree: 1000, sortie: 500, cacheLu: 0, cacheEcrit: 0 })).toBe(350);
    expect(coutMicroUsd("modele-inconnu", { entree: 1, sortie: 1, cacheLu: 0, cacheEcrit: 1 })).toBe(29);
  });

  test("usageDe : l'entrée compte la consigne mise en cache ; la consigne relue se compte à part", () => {
    expect(usageDe("claude-opus-5-5", USAGE)).toEqual({ modele: "claude-opus-5-5", entree: 1300, sortie: 300, cache: 0, coutMicroUsd: 1600 + 6000 + 4500 });
    expect(usageDe("claude-opus-5-5", { input_tokens: 400, output_tokens: 300, cache_read_input_tokens: 900, cache_creation_input_tokens: null }))
      .toEqual({ modele: "claude-opus-5-5", entree: 400, sortie: 300, cache: 900, coutMicroUsd: 1600 + 6000 + 180 });
    expect(usageDe("claude-opus-5-5", { input_tokens: 1, output_tokens: 1 }).cache).toBe(0);
  });

  test("dollars : lisible, au dix-millième sous le dollar", () => {
    expect(dollars(12_345)).toBe("0,0123 $");
    expect(dollars(4_210_000)).toBe("4,21 $");
    expect(dollars(0)).toBe("0,00 $");
  });

  test("compte : ce qu'une série d'appels a coûté, et les réponses payées mais écartées", () => {
    const u = usageDe("claude-opus-5-5", USAGE);
    const r: Resultat[] = [
      { ok: true, proposition: GOOGLE, usage: u },
      { ok: false, raison: "inventé", usage: { ...u, modele: "claude-opus-4-8" } },
      { ok: false, raison: "injoignable", usage: null },
    ];
    expect(compte(r)).toEqual({ refusees: 1, jetons_entree: 2600, jetons_sortie: 600, jetons_cache: 0, cout_micro_usd: 2 * u.coutMicroUsd, modele: "claude-opus-4-8" });
    expect(compte([{ ok: false, raison: "injoignable", usage: null }])).toEqual({ refusees: 0, jetons_entree: 0, jetons_sortie: 0, jetons_cache: 0, cout_micro_usd: 0 });
  });
});

describe("proposer — la demande, telle qu'elle part", () => {
  test("le modèle, le plafond, la consigne en cache, la sortie JSON imposée, l'effort bas, le repli du serveur, la fiche", async () => {
    const r = await essai("google", () => ({ corps: message(JSON.stringify(GOOGLE)) }));
    expect(r).toEqual({ ok: true, proposition: GOOGLE, usage: usageDe(MODELE_PAR_DEFAUT, USAGE) });
    expect(appels).toHaveLength(1);
    const { url, entetes, corps } = appels[0];
    expect(url).toBe("http://api.essai/claude/v1/messages");
    // Le SDK présente la clé en « Authorization: Bearer » (ou x-api-key) : le simulateur accepte les deux.
    expect(entetes.get("authorization") ?? `Bearer ${entetes.get("x-api-key")}`).toBe("Bearer cle-essai");
    expect(entetes.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(corps).toMatchObject({
      model: "claude-opus-5-5",
      max_tokens: MAX_JETONS,
      fallbacks: "default",
      output_config: { effort: EFFORT, format: { type: "json_schema", schema: SCHEMAS.google } },
      system: [{ type: "text", text: CONSIGNES.google, cache_control: { type: "ephemeral" } }],
    });
    expect(EFFORT).toBe("low");
    expect(corps).not.toHaveProperty("temperature");
    const contenu = (corps.messages as { role: string; content: string }[])[0];
    expect(contenu.role).toBe("user");
    expect(contenu.content).toContain("<fiche>\nBoutique : Maymar\nProduit : Valise cabine rigide 55 cm");
  });

  test("la description de la fiche : sa consigne, son schéma, la proposition nettoyée", async () => {
    const texte = "Valise cabine rigide 55 cm, de Delsey. Coque rigide en polycarbonate !\n\nVous payez à la livraison, en espèces.\n\n- Couleur : Noir, Bleu nuit";
    const r = await essai("fiche", () => ({ corps: message(JSON.stringify({ description: texte, conseil: "" })) }));
    expect(r.ok && r.proposition).toEqual({ description: texte.replace(" !", "."), conseil: "" });
    expect(appels[0].corps).toMatchObject({ output_config: { format: { schema: SCHEMAS.fiche } }, system: [{ text: CONSIGNES.fiche }] });
  });

  test("un modèle sans repli côté serveur (ANTHROPIC_MODELE) : ni l'en-tête ni le paramètre ; son tarif pour le coût", async () => {
    process.env.ANTHROPIC_MODELE = "claude-haiku-5-5";
    const r = await essai("google", () => ({ corps: message(JSON.stringify(GOOGLE), { model: "claude-haiku-5-5" }) }));
    expect(appels[0].corps.model).toBe("claude-haiku-5-5");
    expect(appels[0].corps).not.toHaveProperty("fallbacks");
    expect(appels[0].entetes.get("anthropic-beta")).toBeNull();
    expect(r.ok && r.usage.modele).toBe("claude-haiku-5-5");
  });

  test("sans adresse posée : l'API d'Anthropic, même si l'environnement en dit une autre au SDK (ANTHROPIC_BASE_URL)", async () => {
    delete process.env.ANTHROPIC_ADRESSE;
    const autre = process.env.ANTHROPIC_BASE_URL;
    process.env.ANTHROPIC_BASE_URL = "http://ailleurs.essai";
    try {
      await essai("google", () => ({ corps: message(JSON.stringify(GOOGLE)) }));
      expect(appels[0].url).toBe("https://api.anthropic.com/v1/messages");
    } finally {
      if (autre === undefined) delete process.env.ANTHROPIC_BASE_URL;
      else process.env.ANTHROPIC_BASE_URL = autre;
    }
  });

  test("sans clé : rien ne part, et l'on dit pourquoi", async () => {
    process.env.ANTHROPIC_API_KEY = "aucune";
    expect(await essai("google", () => ({ corps: message("{}") }))).toEqual({ ok: false, raison: "La rédaction par l'IA n'est pas branchée sur la plateforme.", usage: null });
    expect(appels).toHaveLength(0);
  });
});

describe("proposer — ce qui revient, refusé proprement", () => {
  test("le modèle décline (stop_reason refusal) : dit, et compté (l'appel est payé)", async () => {
    const r = await essai("google", () => ({ corps: message("", { stop_reason: "refusal" }) }));
    expect(r).toEqual({ ok: false, raison: "Le modèle a refusé d'écrire pour cette fiche. Votre fiche n'a pas changé.", usage: usageDe(MODELE_PAR_DEFAUT, USAGE) });
  });

  test("une réponse coupée (max_tokens)", async () => {
    const r = await essai("google", () => ({ corps: message('{"titre": "Val', { stop_reason: "max_tokens" }) }));
    expect(!r.ok && r.raison).toBe("La réponse a été coupée avant la fin : demandez une autre proposition.");
  });

  test("une réponse illisible, ou incomplète", async () => {
    let r = await essai("google", () => ({ corps: message("Voici une proposition") }));
    expect(!r.ok && r.raison).toBe("Réponse inutilisable (réponse illisible) : demandez une autre proposition.");
    r = await essai("google", () => ({ corps: message('{"titre":"T","description":"D"}') }));
    expect(!r.ok && r.raison).toBe("Réponse inutilisable (réponse incomplète : « conseil » manque) : demandez une autre proposition.");
  });

  test("une proposition qui invente est refusée, avec ses raisons ; son coût reste compté", async () => {
    const r = await essai("google", () => ({ corps: message(JSON.stringify({ ...GOOGLE, description: `${GOOGLE.description.slice(0, 80)}. Garantie 3 ans.` })) }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.raison).toStartWith("Proposition écartée, rien ne doit être inventé : ");
    expect(!r.ok && r.raison).toContain("le mot « garantie »");
    expect(!r.ok && r.usage).toEqual(usageDe(MODELE_PAR_DEFAUT, USAGE));
  });
});

describe("proposer — les erreurs de l'API, dites au commerçant (la plus précise d'abord)", () => {
  const cas: [string, () => { statut?: number; corps: unknown } | Error, string][] = [
    ["une clé refusée (401)", () => erreurApi(401, "authentication_error"), "Le service de rédaction refuse la clé de la plateforme : SkanEcom doit la renouveler. Votre fiche n'a pas changé."],
    ["un accès refusé (403)", () => erreurApi(403, "permission_error"), "Le service de rédaction refuse la clé de la plateforme : SkanEcom doit la renouveler. Votre fiche n'a pas changé."],
    ["trop de demandes (429)", () => erreurApi(429, "rate_limit_error"), "Trop de demandes en ce moment : réessayez dans une minute. Votre fiche n'a pas changé."],
    ["une demande refusée (400)", () => erreurApi(400, "invalid_request_error"), "Le service de rédaction a refusé la demande. Votre fiche n'a pas changé."],
    ["un service surchargé (529)", () => erreurApi(529, "overloaded_error"), "Le service de rédaction ne répond pas (erreur 529) : réessayez dans un instant. Votre fiche n'a pas changé."],
    ["une panne (500)", () => erreurApi(500, "api_error"), "Le service de rédaction ne répond pas (erreur 500) : réessayez dans un instant. Votre fiche n'a pas changé."],
    ["un réseau coupé", () => new TypeError("fetch failed"), "Le service de rédaction est injoignable : réessayez dans un instant. Votre fiche n'a pas changé."],
  ];
  for (const [nom, rend, attendu] of cas) {
    test(nom, async () => {
      expect(await essai("google", rend)).toEqual({ ok: false, raison: attendu, usage: null });
    });
  }

  test("une erreur qui ne vient pas de l'API : dite simplement, et notée au journal du serveur", () => {
    expect(raisonErreur(new Error("imprévu"))).toBe("La rédaction n'a pas abouti. Réessayez dans un instant ; votre fiche n'a pas changé.");
    expect(erreurs).toHaveBeenCalled();
  });
});

describe("parPaquets — quelques fiches à la fois, l'ordre gardé", () => {
  test("jamais plus que le nombre demandé en même temps ; les résultats dans l'ordre", async () => {
    let enCours = 0, auPlus = 0;
    const r = await parPaquets([5, 1, 4, 2, 3, 0], 3, async (n) => {
      enCours++;
      auPlus = Math.max(auPlus, enCours);
      await new Promise((ok) => setTimeout(ok, n));
      enCours--;
      return n * 10;
    });
    expect(r).toEqual([50, 10, 40, 20, 30, 0]);
    expect(auPlus).toBe(3);
  });

  test("une liste vide : rien ; un ensemble nul ou démesuré reste raisonnable", async () => {
    expect(await parPaquets([], 4, async (x: number) => x)).toEqual([]);
    expect(await parPaquets([1, 2], 0, async (x) => x + 1)).toEqual([2, 3]);
    expect(await parPaquets([1, 2], 10, async (x) => x + 1)).toEqual([2, 3]);
  });
});

describe("de bout en bout contre le simulateur local (outils/claude-dev.mjs), comme les parcours", () => {
  // Le simulateur, servi sur un port libre du poste le temps de ces tests ; le SDK lui parle comme à l'API.
  const serveur = http.createServer((req, res) => {
    if (req.url?.startsWith(PREFIXE)) return claudeDev(req, res);
    res.writeHead(404).end();
  });
  const adresse = new Promise<string>((ok) => serveur.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(serveur.address() as { port: number }).port}${PREFIXE}`)));
  afterAll(() => { serveur.close(); });
  const contre = async (genre: "google" | "fiche", f: Faits = VALISE) => {
    process.env.ANTHROPIC_ADRESSE = await adresse;
    return proposer(genre, f, { maxRetries: 0 });
  };

  test("une proposition pour Google et une pour la fiche, tirées des seules données, passent la vérification", async () => {
    const g = await contre("google");
    expect(g.ok && g.proposition.titre).toBe("Valise cabine rigide 55 cm Delsey | Maymar");
    expect(g.ok && g.proposition.description).toContain("Paiement à la livraison partout en Tunisie.");
    expect(g.ok && g.usage.entree).toBeGreaterThan(0);
    const f = await contre("fiche");
    expect(f.ok && f.proposition.description).toContain("- Couleur : Noir, Bleu nuit");
  });

  test("la consigne est mise en cache au premier appel, relue ensuite (le coût le montre)", async () => {
    const premier = await contre("google", { ...VALISE, nom: "Valise cabine souple 55 cm" });
    const second = await contre("google", { ...VALISE, nom: "Valise cabine souple 55 cm" });
    expect(premier.ok && second.ok && second.usage.cache).toBeGreaterThan(0);
  });

  test("une fiche marquée INVENTE : le simulateur invente, la vérification refuse", async () => {
    const r = await contre("google", { ...VALISE, description: "INVENTE" });
    expect(!r.ok && r.raison).toContain("« fabriqué »");
  });

  test("une clé refusée, un service surchargé : dits", async () => {
    process.env.ANTHROPIC_API_KEY = "cle-refusee";
    expect(await contre("google")).toMatchObject({ ok: false, raison: expect.stringContaining("refuse la clé") });
    process.env.ANTHROPIC_API_KEY = "cle-en-panne";
    expect(await contre("google")).toMatchObject({ ok: false, raison: expect.stringContaining("erreur 529") });
  });
});
