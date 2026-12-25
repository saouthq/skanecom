import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import { gesteDePage, phraseFermee } from "@/lib/boutique-fermee";

/* La boutique est suspendue ou fermée pendant qu'une cliente valide son panier : la page restée ouverte lisait « La commande
   n'a pas pu être passée. Réessayez dans un instant » (alpha, console N126). Elle lit maintenant qu'aucune commande n'est
   partie, que son panier est gardé, et par où joindre la boutique. */

const vraiJoindre = { ...(await import("@/lib/console/joindre")) };
mock.module("@/lib/console/joindre", () => ({ ...vraiJoindre, contactSkanEcom: async () => ({ telephone: "+216 71 000 000", whatsapp: "21655000000", email: "bonjour@skanecom.tn" }) }));
const fetchAvant = globalThis.fetch;
const { boutiqueNonServie, joindreNonServie, refusFermee } = await import("@/lib/boutique-non-servie");
type NonServie = NonNullable<Awaited<ReturnType<typeof boutiqueNonServie>>>;

const b: NonServie = { id: "1", slug: "maymar", nom: "Maymar", statut: "suspendue", telephone: "20 555 666", whatsapp: "+216 55 310 882", email: "bonjour@maymar.tn", en_cours: true, fraude: false, comptes: true };
const base = (r: () => Response | Promise<Response>) => { globalThis.fetch = (async () => r()) as unknown as typeof fetch; };
const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
afterEach(() => { globalThis.fetch = fetchAvant; });
afterAll(() => { mock.module("@/lib/console/joindre", () => vraiJoindre); });

describe("ce que lit la page restée ouverte", () => {
  test("elle passait commande : rien n'est parti, le panier est gardé", () => {
    expect(clair(phraseFermee("suspendue", "Maymar", true))).toBe("Maymar ne prend plus de commandes pour l'instant. Rien n'a été commandé. Votre panier est gardé : vous le retrouverez ici quand elle rouvrira.");
    expect(clair(phraseFermee("pause", "Maymar", true))).toContain("fait une pause");
    // Fermée pour de bon : on ne promet pas une réouverture.
    expect(clair(phraseFermee("fermee", "Maymar", true))).toBe("Maymar a fermé et ne prend plus de commandes. Rien n'a été commandé, et rien ne vous sera demandé.");
  });
  test("un autre geste (contact, alerte, lettre) : sans parler de commande ; sans nom, « la boutique »", () => {
    expect(clair(phraseFermee("suspendue", "Maymar", false))).toBe("Maymar est fermée en ce moment. Votre demande n'est pas partie.");
    expect(clair(phraseFermee("suspendue", "  ", true))).toStartWith("La boutique ne prend plus de commandes");
  });
  test("suspendue pour fraude : ni « quand elle rouvrira », ni le numéro de SkanEcom sans dire que c'est lui", () => {
    const p = clair(phraseFermee("suspendue", "Maymar", true, "joignable"));
    expect(p).toBe("Maymar ne prend plus de commandes pour l'instant. Rien n'a été commandé, et rien ne vous sera demandé. Une question ? SkanEcom, qui héberge cette boutique, vous répond :");
    // Aucun contact de SkanEcom en ligne : on n'annonce pas de liens.
    expect(clair(phraseFermee("suspendue", "Maymar", true, "muet"))).toEndWith("rien ne vous sera demandé.");
  });
});

describe("par où la joindre", () => {
  test("son téléphone, WhatsApp, son e-mail", async () => {
    expect((await joindreNonServie(b)).map((l) => l.href)).toEqual(["tel:+21620555666", "https://wa.me/21655310882", "mailto:bonjour@maymar.tn"]);
    expect((await joindreNonServie({ ...b, telephone: "+33 6 12 34 56 78", whatsapp: null, email: null })).map((l) => l.href)).toEqual(["tel:+33612345678"]);
    expect((await joindreNonServie({ ...b, telephone: "21620555666", whatsapp: null, email: null })).map((l) => l.href)).toEqual(["tel:+21620555666"]);
    expect(await joindreNonServie({ ...b, telephone: null, whatsapp: null, email: null })).toEqual([]);
  });
  test("suspendue pour fraude : SkanEcom, jamais ses numéros", async () => {
    const liens = await joindreNonServie({ ...b, fraude: true });
    expect(liens.length).toBeGreaterThan(0);
    expect(JSON.stringify(liens)).not.toContain("20555666");
    expect(JSON.stringify(liens)).not.toContain("maymar");
  });
});

describe("refusFermee : la réponse du serveur", () => {
  test("la base dit laquelle, et pourquoi", async () => {
    base(() => Response.json(b));
    const r = await refusFermee("maymar", true);
    expect(r.raison).toBe("fermee");
    expect(r.message).toContain("Maymar");
    expect(r.joindre).toHaveLength(3);
    expect(r.message).toContain("Votre panier est gardé");
    base(() => Response.json({ ...b, fraude: true }));
    const f = await refusFermee("maymar", true);
    expect(clair(f.message)).toContain("SkanEcom, qui héberge cette boutique, vous répond :");
    expect(JSON.stringify(f.joindre)).not.toContain("20555666");
  });
  test("base muette, illisible, ou boutique qu'elle ne connaît pas : la phrase, sans numéro", async () => {
    for (const r of [() => Promise.reject(new Error("coupée")), () => new Response("non", { status: 500 }), () => new Response("<html>"), () => Response.json(null)]) {
      base(r as () => Response);
      expect(await boutiqueNonServie("maymar")).toBeNull();
      expect(await refusFermee("maymar", true)).toMatchObject({ ok: false, raison: "fermee", joindre: [] });
    }
  });
});

test("la façade ne répond en JSON qu'au code d'une page, jamais à un formulaire ni à une lecture", () => {
  expect(gesteDePage("POST", "application/json")).toBe(true);
  expect(gesteDePage("POST", "Application/JSON; charset=utf-8")).toBe(true);
  expect(gesteDePage("POST", "application/x-www-form-urlencoded")).toBe(false);
  expect(gesteDePage("POST", null)).toBe(false);
  expect(gesteDePage("GET", "application/json")).toBe(false);
});
