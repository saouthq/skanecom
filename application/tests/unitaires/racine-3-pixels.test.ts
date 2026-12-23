import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  CONSENTEMENT_CHOISI,
  CONSENTEMENT_OUVRIR,
  chargePixels,
  cleConsentement,
  ecrisConsentement,
  evenementPub,
  lignesPub,
  lisConsentement,
  pageVuePub,
  scriptPixels,
  type LignePub,
} from "@/lib/pixels";

/* Le navigateur, réduit à ce que les pixels touchent : localStorage (global),
   les événements de window, document.head où les scripts s'ajoutent. Les
   extraits officiels de Meta et TikTok sont exécutés pour de vrai, sur ce
   faux navigateur : on lit ce qu'ils posent (files fbq/ttq, scripts demandés). */

const donnees = new Map<string, string>();
let refuse = false;
const stockage = {
  getItem(k: string) {
    if (refuse) throw new Error("SecurityError");
    return donnees.has(k) ? donnees.get(k)! : null;
  },
  setItem(k: string, v: string) {
    if (refuse) throw new Error("QuotaExceededError");
    donnees.set(k, String(v));
  },
};

type Script = { text?: string; src?: string; async?: boolean; type?: string };
type Fenetre = EventTarget & Record<string, unknown>;
let tete: Script[] = [];
const faitDocument = () => ({
  createElement: (nom: string) => {
    expect(nom).toBe("script");
    return {} as Script;
  },
  head: { appendChild: (s: Script) => void tete.push(s) },
});
let fenetre: Fenetre;
let doc: ReturnType<typeof faitDocument>;

const g = globalThis as unknown as Record<string, unknown>;
const NOMS = ["window", "document", "localStorage"] as const;
const avant = Object.fromEntries(NOMS.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const MAINTENANT = "2026-11-02T10:00:00.000Z";

beforeAll(() => setSystemTime(new Date(MAINTENANT)));
afterAll(() => {
  for (const nom of NOMS) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
  setSystemTime();
});
beforeEach(() => {
  donnees.clear();
  refuse = false;
  tete = [];
  fenetre = new EventTarget() as Fenetre;
  doc = faitDocument();
  g.window = fenetre;
  g.document = doc;
  g.localStorage = stockage;
});
afterEach(() => {
  delete fenetre.fbq;
  delete fenetre.ttq;
});

describe("le consentement du visiteur", () => {
  test("la clé porte la boutique et la version du texte : skanecom.consentement-pub.<boutique>.v1", () => {
    expect(cleConsentement("maymar")).toBe("skanecom.consentement-pub.maymar.v1");
    expect(cleConsentement("dar-alia")).not.toBe(cleConsentement("maymar"));
  });

  test("les deux événements du bandeau ont des noms distincts", () => {
    expect(CONSENTEMENT_CHOISI).toBe("skanecom:consentement-pub");
    expect(CONSENTEMENT_OUVRIR).not.toBe(CONSENTEMENT_CHOISI);
  });

  test("sans choix gardé : aucun choix (null)", () => {
    expect(lisConsentement("maymar")).toBeNull();
  });

  test("le choix écrit se relit, avec sa date", () => {
    ecrisConsentement("maymar", "accepte");
    expect(lisConsentement("maymar")).toBe("accepte");
    expect(JSON.parse(donnees.get(cleConsentement("maymar"))!)).toEqual({ choix: "accepte", le: MAINTENANT });
    ecrisConsentement("maymar", "refuse");
    expect(lisConsentement("maymar")).toBe("refuse");
  });

  test("le choix vaut pour une boutique, pas pour les autres", () => {
    ecrisConsentement("maymar", "accepte");
    expect(lisConsentement("dar-alia")).toBeNull();
  });

  test("le choix prévient la page (événement skanecom:consentement-pub, détail : le choix)", () => {
    const recus: unknown[] = [];
    fenetre.addEventListener(CONSENTEMENT_CHOISI, (e) => void recus.push((e as CustomEvent).detail));
    ecrisConsentement("maymar", "refuse");
    expect(recus).toEqual(["refuse"]);
  });

  test("un contenu illisible ou un choix inconnu ne vaut pas accord", () => {
    donnees.set(cleConsentement("maymar"), "{cassé");
    expect(lisConsentement("maymar")).toBeNull();
    donnees.set(cleConsentement("maymar"), JSON.stringify({ choix: "oui" }));
    expect(lisConsentement("maymar")).toBeNull();
    donnees.set(cleConsentement("maymar"), JSON.stringify("accepte"));
    expect(lisConsentement("maymar")).toBeNull();
  });

  test("stockage fermé (navigation privée stricte) : aucune exception, le choix vaut pour la page", () => {
    refuse = true;
    const recus: unknown[] = [];
    fenetre.addEventListener(CONSENTEMENT_CHOISI, (e) => void recus.push((e as CustomEvent).detail));
    expect(() => ecrisConsentement("maymar", "accepte")).not.toThrow();
    expect(recus).toEqual(["accepte"]);
    expect(lisConsentement("maymar")).toBeNull();
  });
});

/** Exécute un script en ligne sur le faux navigateur (window, document, localStorage). */
function execute(texte: string, w: Fenetre = fenetre) {
  new Function("window", "document", "localStorage", texte)(w, doc, stockage);
}

describe("chargePixels — après « Accepter »", () => {
  test("un seul script en ligne est ajouté à <head>", () => {
    chargePixels({ meta: "123456789", tiktok: null });
    expect(tete).toHaveLength(1);
    expect(tete[0].text).toContain('"123456789"');
  });

  test("le pixel Meta : la file fbq reçoit init puis PageView, fbevents.js est demandé", () => {
    chargePixels({ meta: "123456789", tiktok: null });
    execute(tete[0].text!);
    const fbq = fenetre.fbq as { queue: unknown[][]; version: string; loaded: boolean };
    expect(fbq.queue).toEqual([["init", "123456789"], ["track", "PageView"]]);
    expect(fbq.version).toBe("2.0");
    expect(fenetre._fbq).toBe(fenetre.fbq);
    expect(tete.slice(1)).toEqual([{ async: true, src: "https://connect.facebook.net/en_US/fbevents.js" }]);
    expect(fenetre.ttq).toBeUndefined();
  });

  test("le pixel TikTok : la file ttq reçoit la page vue, events.js est demandé avec l'identifiant", () => {
    chargePixels({ meta: null, tiktok: "C9ABC123" });
    execute(tete[0].text!);
    const ttq = fenetre.ttq as unknown[] & { _i: Record<string, unknown>; track: (...a: unknown[]) => void };
    expect(fenetre.TiktokAnalyticsObject).toBe("ttq");
    expect([...ttq]).toEqual([["page"]]);
    expect(Object.keys(ttq._i)).toEqual(["C9ABC123"]);
    expect(tete.slice(1)).toEqual([{ type: "text/javascript", async: true, src: "https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=C9ABC123&lib=ttq" }]);
    expect(fenetre.fbq).toBeUndefined();
    ttq.track("AddToCart", { value: 1 });
    expect([...ttq].at(-1)).toEqual(["track", "AddToCart", { value: 1 }]);
  });

  test("les deux pixels ensemble : deux scripts tiers demandés", () => {
    chargePixels({ meta: "1", tiktok: "T" });
    execute(tete[0].text!);
    expect(tete.slice(1).map((s) => s.src)).toEqual([
      "https://connect.facebook.net/en_US/fbevents.js",
      "https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=T&lib=ttq",
    ]);
  });

  test("déjà chargés : un second chargement ne redemande rien", () => {
    chargePixels({ meta: "1", tiktok: "T" });
    execute(tete[0].text!);
    const fbq = fenetre.fbq;
    chargePixels({ meta: "1", tiktok: "T" });
    execute(tete[3].text!);
    expect(tete).toHaveLength(4);
    expect(fenetre.fbq).toBe(fbq);
  });

  test("aucun pixel réglé : aucun script tiers", () => {
    chargePixels({ meta: null, tiktok: null });
    execute(tete[0].text!);
    expect(tete).toHaveLength(1);
  });

  test("un identifiant ne peut pas fermer la balise <script> (« < » échappé)", () => {
    chargePixels({ meta: "</script><script>alert(1)//", tiktok: null });
    expect(tete[0].text).not.toContain("</script>");
    expect(tete[0].text).toContain("\\u003c/script>");
  });
});

describe("le lien d'un devis (/devis/<jeton>) : son adresse est sa clé", () => {
  test("ni au chargement, ni après une navigation : les pixels n'en savent rien", () => {
    const pixels = { meta: "123456789", tiktok: "C9ABC123" };
    ecrisConsentement("maymar", "accepte");
    const w = Object.assign(new EventTarget() as Fenetre, { location: { pathname: "/devis/abc" } });
    Object.assign(w, { self: w, top: w });
    const avant = tete.length;
    execute(scriptPixels("maymar", pixels), w);
    expect(tete.length).toBe(avant);
    expect(w.fbq).toBeUndefined();
  });
});

describe("scriptPixels — le script du début de page", () => {
  const pixels = { meta: "123456789", tiktok: "C9ABC123" };

  test("sans accord gardé, rien n'est chargé", () => {
    execute(scriptPixels("maymar", pixels));
    expect(tete).toHaveLength(0);
    expect(fenetre.fbq).toBeUndefined();
  });

  test("refusé, rien n'est chargé", () => {
    ecrisConsentement("maymar", "refuse");
    execute(scriptPixels("maymar", pixels));
    expect(tete).toHaveLength(0);
  });

  test("déjà accepté dans ce navigateur : tout se charge dès le début du document", () => {
    ecrisConsentement("maymar", "accepte");
    const w = Object.assign(fenetre, { self: fenetre, top: fenetre });
    execute(scriptPixels("maymar", pixels), w);
    expect(tete.map((s) => s.src)).toEqual([
      "https://connect.facebook.net/en_US/fbevents.js",
      "https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=C9ABC123&lib=ttq",
    ]);
  });

  test("l'accord d'une autre boutique ne vaut pas pour celle-ci", () => {
    ecrisConsentement("dar-alia", "accepte");
    execute(scriptPixels("maymar", pixels), Object.assign(fenetre, { self: fenetre, top: fenetre }));
    expect(tete).toHaveLength(0);
  });

  test("jamais dans un cadre (l'éditeur, la galerie des modèles), même accepté", () => {
    ecrisConsentement("maymar", "accepte");
    execute(scriptPixels("maymar", pixels), Object.assign(fenetre, { self: fenetre, top: {} }));
    expect(tete).toHaveLength(0);
  });

  test("un stockage fermé ou abîmé ne fait jamais planter la page", () => {
    donnees.set(cleConsentement("maymar"), "{cassé");
    expect(() => execute(scriptPixels("maymar", pixels), Object.assign(fenetre, { self: fenetre, top: fenetre }))).not.toThrow();
    refuse = true;
    expect(() => execute(scriptPixels("maymar", pixels), Object.assign(fenetre, { self: fenetre, top: fenetre }))).not.toThrow();
    expect(tete).toHaveLength(0);
  });

  test("le nom de la boutique ne peut pas fermer la balise <script>", () => {
    expect(scriptPixels("</script><b>", pixels)).not.toContain("</script>");
  });
});

describe("lignesPub — les lignes chiffrées par la base, comme la plateforme les compte", () => {
  test("référence, nom, quantité et prix unitaire en millimes", () => {
    expect(lignesPub([{ sku: "VAL-55-N", produit_nom: "Valise rigide", quantite: 2, prix_unitaire_millimes: 189_000 }])).toEqual([
      { sku: "VAL-55-N", nom: "Valise rigide", quantite: 2, prixMillimes: 189_000 },
    ]);
  });

  test("sans nom de produit, le nom est absent (pas null)", () => {
    expect(lignesPub([{ sku: "A", produit_nom: null, quantite: 1, prix_unitaire_millimes: 1000 }])[0].nom).toBeUndefined();
  });

  test("une ligne sans référence, sans prix ou sans quantité n'est pas comptée", () => {
    expect(
      lignesPub([
        { sku: null, produit_nom: "x", quantite: 1, prix_unitaire_millimes: 1000 },
        { sku: "", produit_nom: "x", quantite: 1, prix_unitaire_millimes: 1000 },
        { sku: "A", produit_nom: "x", quantite: 1, prix_unitaire_millimes: null },
        { sku: "A", produit_nom: "x", quantite: 0, prix_unitaire_millimes: 1000 },
        { sku: "A", produit_nom: "x", quantite: -1, prix_unitaire_millimes: 1000 },
      ]),
    ).toEqual([]);
  });

  test("une pièce offerte (prix 0) est comptée", () => {
    expect(lignesPub([{ sku: "CADEAU", produit_nom: null, quantite: 1, prix_unitaire_millimes: 0 }])).toHaveLength(1);
  });
});

describe("evenementPub — les événements envoyés aux plateformes", () => {
  type Appel = unknown[];
  let fb: Appel[];
  let tt: Appel[];
  let pages: number;
  const branche = (meta = true, tiktok = true) => {
    fb = [];
    tt = [];
    pages = 0;
    if (meta) fenetre.fbq = (...a: unknown[]) => void fb.push(a);
    if (tiktok) fenetre.ttq = { track: (...a: unknown[]) => void tt.push(a), page: () => void pages++ };
  };
  const deux: LignePub[] = [
    { sku: "VAL-55-N", nom: "Valise rigide", quantite: 2, prixMillimes: 189_000 },
    { sku: "TROUSSE", quantite: 1, prixMillimes: 24_500 },
  ];

  test("ajout au panier vers Meta : références, contenus, valeur en dinars, devise TND", () => {
    branche();
    evenementPub("AddToCart", deux);
    expect(fb).toEqual([
      [
        "track",
        "AddToCart",
        {
          content_type: "product",
          content_ids: ["VAL-55-N", "TROUSSE"],
          contents: [
            { id: "VAL-55-N", quantity: 2, item_price: 189 },
            { id: "TROUSSE", quantity: 1, item_price: 24.5 },
          ],
          value: 402.5,
          currency: "TND",
        },
        undefined,
      ],
    ]);
  });

  test("ajout au panier vers TikTok : mêmes contenus, nom quand il est connu", () => {
    branche();
    evenementPub("AddToCart", deux);
    expect(tt).toEqual([
      [
        "AddToCart",
        {
          content_type: "product",
          contents: [
            { content_id: "VAL-55-N", quantity: 2, price: 189, content_name: "Valise rigide" },
            { content_id: "TROUSSE", quantity: 1, price: 24.5 },
          ],
          value: 402.5,
          currency: "TND",
        },
        undefined,
      ],
    ]);
  });

  test("la valeur additionne les millimes avant de passer en dinars : pas de dérive de flottant", () => {
    branche(true, false);
    evenementPub("AddToCart", [
      { sku: "A", quantite: 1, prixMillimes: 100 },
      { sku: "B", quantite: 1, prixMillimes: 200 },
    ]);
    expect((fb[0][2] as { value: number }).value).toBe(0.3);
  });

  test("une fiche regardée porte le nom du produit (content_name) chez Meta", () => {
    branche(true, false);
    evenementPub("ViewContent", [deux[0]]);
    expect(fb[0][2]).toMatchObject({ content_name: "Valise rigide" });
    expect(fb[0][2]).not.toHaveProperty("num_items");
  });

  test("une fiche sans nom connu n'envoie pas de content_name", () => {
    branche(true, false);
    evenementPub("ViewContent", [deux[1]]);
    expect(fb[0][2]).not.toHaveProperty("content_name");
  });

  test("commande ouverte et passée : le nombre de pièces (num_items) est envoyé", () => {
    branche(true, false);
    evenementPub("InitiateCheckout", deux);
    evenementPub("Purchase", deux);
    expect((fb[0][2] as { num_items: number }).num_items).toBe(3);
    expect((fb[1][2] as { num_items: number }).num_items).toBe(3);
  });

  test("un achat porte le numéro de commande pour ne pas être compté deux fois", () => {
    branche();
    evenementPub("Purchase", deux, { commande: "MAY-1042" });
    expect(fb[0][3]).toEqual({ eventID: "MAY-1042" });
    expect(tt[0][2]).toEqual({ event_id: "MAY-1042" });
  });

  test("TikTok nomme l'achat « CompletePayment »", () => {
    branche(false, true);
    evenementPub("Purchase", deux);
    expect(tt[0][0]).toBe("CompletePayment");
    evenementPub("InitiateCheckout", deux);
    expect(tt[1][0]).toBe("InitiateCheckout");
  });

  test("sans pixel chargé (pas d'accord), rien n'est envoyé et rien ne lève", () => {
    expect(() => evenementPub("AddToCart", deux)).not.toThrow();
  });

  test("sans ligne, aucun événement", () => {
    branche();
    evenementPub("Purchase", []);
    expect(fb).toEqual([]);
    expect(tt).toEqual([]);
  });

  test("hors navigateur (rendu serveur), rien ne se passe", () => {
    delete g.window;
    expect(() => evenementPub("AddToCart", deux)).not.toThrow();
    expect(() => pageVuePub()).not.toThrow();
  });
});

describe("pageVuePub — une page vue après une navigation", () => {
  test("Meta reçoit PageView, TikTok sa page vue", () => {
    const fb: unknown[][] = [];
    let pages = 0;
    fenetre.fbq = (...a: unknown[]) => void fb.push(a);
    fenetre.ttq = { track: () => {}, page: () => void pages++ };
    pageVuePub();
    expect(fb).toEqual([["track", "PageView"]]);
    expect(pages).toBe(1);
  });

  test("sans pixel chargé, rien ne lève", () => {
    expect(() => pageVuePub()).not.toThrow();
  });
});
