import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { LIBELLES_FOURNISSEUR, chronometre, configuration, hoteLocal, pagesRetenues, passageDit, phraseErreur, taille, verifierCertificat } from "@/lib/console/etat";

/* L'état technique de la plateforme : ce que le serveur sait de sa
   configuration (posé ou non, jamais la valeur d'un secret), la phrase
   d'une requête qui échoue, le certificat d'un domaine vérifié pour de vrai
   (ici un faux `fetch`), et les tailles « 22 Mo », « 1,4 Go ». */

const ENV = [
  "COURRIELS_ENVOI", "COURRIELS_CROCHET_SECRET", "SKANFACT_URL", "SKANFACT_ENTREPRISE", "SKANFACT_CLE",
  "SKANFACT_SECRET", "SKANFACT_CHIFFRE", "SKANFACT_AVIS_SECRET", "NEXT_PUBLIC_FICHIERS_URL",
] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const ESP = " ";
const CLE_32 = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

type Envoi = { url: string; init?: RequestInit };
let envois: Envoi[] = [];
let reponse: () => Response | Promise<Response> = () => new Response(null, { status: 301 });

beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  envois = [];
  reponse = () => new Response(null, { status: 301 });
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    envois.push({ url: String(url), init });
    return reponse();
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

describe("configuration — posé ou non, jamais la valeur d'un secret", () => {
  test("rien de posé : aucun fournisseur, rien de branché, fichiers sans dépôt", async () => {
    expect(await configuration()).toEqual({
      courriels: { fournisseur: "aucun", expediteur: null, crochet: false },
      skanfact: { hote: null, lecture: false, partenaire: false, chiffre: false, avis: false },
      fichiers: { mode: "manque", public: null },
    });
  });

  test("Resend posé : le fournisseur et l'adresse d'expédition (publique), jamais la clé", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_cle_secrete:Maymar <bonjour@skanecom.com>";
    process.env.COURRIELS_CROCHET_SECRET = "whsec_x";
    const c = await configuration();
    expect(c.courriels).toEqual({ fournisseur: "resend", expediteur: "Maymar <bonjour@skanecom.com>", crochet: true });
    expect(JSON.stringify(c)).not.toContain("re_cle_secrete");
  });

  test("une adresse d'expédition qui contient « : » est gardée entière", async () => {
    process.env.COURRIELS_ENVOI = "brevo:cle:SkanEcom : équipe <equipe@skanecom.com>";
    expect((await configuration()).courriels.expediteur).toBe("SkanEcom : équipe <equipe@skanecom.com>");
  });

  test("l'aperçu et le relais n'ont pas d'adresse d'expédition à montrer", async () => {
    process.env.COURRIELS_ENVOI = "apercu";
    expect((await configuration()).courriels).toEqual({ fournisseur: "apercu", expediteur: null, crochet: false });
    process.env.COURRIELS_ENVOI = "relais:x:ne-pas-montrer@local";
    expect((await configuration()).courriels.expediteur).toBeNull();
  });

  test("Resend sans adresse : null, pas une chaîne vide", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_cle";
    expect((await configuration()).courriels.expediteur).toBeNull();
  });

  test("un secret de crochet fait de blancs ne compte pas", async () => {
    process.env.COURRIELS_CROCHET_SECRET = "   ";
    expect((await configuration()).courriels.crochet).toBe(false);
  });

  test("SkanFact entièrement posé : l'hôte seul (ni chemin ni clé), lecture, partenaire, chiffrement, avis", async () => {
    process.env.SKANFACT_URL = "https://skanfact.tn:8443/api/";
    process.env.SKANFACT_ENTREPRISE = "skanecom";
    process.env.SKANFACT_CLE = "sk_cle_secrete";
    process.env.SKANFACT_SECRET = "s".repeat(32);
    process.env.SKANFACT_CHIFFRE = CLE_32;
    process.env.SKANFACT_AVIS_SECRET = "whsec_avis";
    const c = await configuration();
    expect(c.skanfact).toEqual({ hote: "skanfact.tn:8443", lecture: true, partenaire: true, chiffre: true, avis: true });
    expect(JSON.stringify(c)).not.toContain("sk_cle_secrete");
  });

  test("l'adresse de SkanFact seule : l'hôte est connu, la lecture non (pas de clé)", async () => {
    process.env.SKANFACT_URL = "https://skanfact.tn";
    expect((await configuration()).skanfact).toMatchObject({ hote: "skanfact.tn", lecture: false });
  });

  test("un secret partenaire trop court (moins de 32 caractères) ne compte pas", async () => {
    process.env.SKANFACT_SECRET = "s".repeat(31);
    expect((await configuration()).skanfact.partenaire).toBe(false);
  });

  test("une clé de chiffrement qui ne fait pas 32 octets, ou illisible, ne compte pas", async () => {
    process.env.SKANFACT_CHIFFRE = btoa("x".repeat(16));
    expect((await configuration()).skanfact.chiffre).toBe(false);
    process.env.SKANFACT_CHIFFRE = "%%% pas du base64 %%%";
    expect((await configuration()).skanfact.chiffre).toBe(false);
  });

  test("les fichiers en local : le relais, et l'hôte public avec son port", async () => {
    process.env.NEXT_PUBLIC_FICHIERS_URL = "http://127.0.0.1:54399/fichiers";
    expect((await configuration()).fichiers).toEqual({ mode: "local", public: "127.0.0.1:54399" });
  });

  test("les fichiers en ligne, sans liaison R2 sur ce serveur : « manque », l'hôte public dit", async () => {
    process.env.NEXT_PUBLIC_FICHIERS_URL = "https://fichiers.skanecom.com/public";
    expect((await configuration()).fichiers).toEqual({ mode: "manque", public: "fichiers.skanecom.com" });
  });

  test("une adresse de fichiers illisible ne fait pas échouer la configuration : l'hôte public manque, l'état technique s'affiche", async () => {
    for (const adresse of ["pas une adresse", "fichiers.skanecom.tn"]) {
      process.env.NEXT_PUBLIC_FICHIERS_URL = adresse;
      // Le code prévoit ce cas (« une adresse illisible : « — » ») ; sans liaison R2 sur ce serveur, « manque ».
      expect((await configuration()).fichiers).toEqual({ mode: "manque", public: null });
    }
  });
});

describe("chronometre — ce que rend un appel, et le temps qu'il a pris", () => {
  test("le résultat est rendu tel quel, avec une durée en millisecondes", async () => {
    const [r, ms] = await chronometre(async () => {
      await new Promise((ok) => setTimeout(ok, 20));
      return { data: 42 };
    });
    expect(r).toEqual({ data: 42 });
    expect(ms).toBeGreaterThanOrEqual(15);
    expect(ms).toBeLessThan(2000);
  });

  test("un « thenable » (la requête de Supabase) est attendu comme une promesse", async () => {
    const [r] = await chronometre(() => ({ then: (ok: (v: string) => void) => ok("lu") }) as PromiseLike<string>);
    expect(r).toBe("lu");
  });

  test("une erreur de l'appel remonte (rien n'est avalé)", async () => {
    await expect(chronometre(async () => { throw new Error("base en panne"); })).rejects.toThrow("base en panne");
  });
});

describe("hoteLocal", () => {
  test("localhost et les .localhost sont locaux ; le reste non", () => {
    expect(hoteLocal("localhost")).toBe(true);
    expect(hoteLocal("maymar.localhost")).toBe(true);
    expect(hoteLocal("maymar.tn")).toBe(false);
    expect(hoteLocal("localhost.tn")).toBe(false);
    expect(hoteLocal("monlocalhost")).toBe(false);
  });
});

describe("phraseErreur — une requête qui n'aboutit pas, dite à l'équipe", () => {
  const avecCode = (code: string, message = "x") => Object.assign(new TypeError("fetch failed"), { cause: { code, message } });

  test("une requête coupée (délai dépassé ou annulée) : pas de réponse en 8 secondes", () => {
    expect(phraseErreur(new DOMException("timeout", "TimeoutError"))).toBe("Pas de réponse en 8 secondes");
    expect(phraseErreur(new DOMException("aborted", "AbortError"))).toBe("Pas de réponse en 8 secondes");
  });

  test("les codes réseau connus ont leur phrase", () => {
    expect(phraseErreur(avecCode("ENOTFOUND"))).toBe("Nom de domaine introuvable (DNS)");
    expect(phraseErreur(avecCode("EAI_AGAIN"))).toBe("Nom de domaine introuvable (DNS)");
    expect(phraseErreur(avecCode("CERT_HAS_EXPIRED"))).toBe("Certificat expiré");
    expect(phraseErreur(avecCode("ERR_TLS_CERT_ALTNAME_INVALID"))).toBe("Certificat d'un autre domaine");
    expect(phraseErreur(avecCode("DEPTH_ZERO_SELF_SIGNED_CERT"))).toBe("Certificat non reconnu");
    expect(phraseErreur(avecCode("SELF_SIGNED_CERT_IN_CHAIN"))).toBe("Certificat non reconnu");
    expect(phraseErreur(avecCode("UNABLE_TO_VERIFY_LEAF_SIGNATURE"))).toBe("Certificat non reconnu");
    expect(phraseErreur(avecCode("ECONNREFUSED"))).toBe("Connexion refusée");
  });

  test("l'erreur muette du Worker (« internal error; reference = … ») : injoignable", () => {
    expect(phraseErreur(new Error("internal error; reference = 8kq2"))).toBe("Injoignable : le nom ne répond pas (DNS) ou le serveur est éteint");
    expect(phraseErreur(new Error("Network connection lost."))).toBe("Injoignable : le nom ne répond pas (DNS) ou le serveur est éteint");
    expect(phraseErreur(avecCode("EXYZ", "DNS lookup failed"))).toBe("Injoignable : le nom ne répond pas (DNS) ou le serveur est éteint");
  });

  test("un refus de certificat non codé : « Certificat refusé »", () => {
    expect(phraseErreur(new Error("TLS handshake failed"))).toBe("Certificat refusé");
    expect(phraseErreur(new Error("unable to get local issuer certificate"))).toBe("Certificat refusé");
  });

  test("le message de la cause l'emporte sur celui de l'erreur", () => {
    expect(phraseErreur(avecCode("EAUTRE", "socket hang up"))).toBe("socket hang up");
  });

  test("le reste : le message brut, coupé à 200 caractères", () => {
    expect(phraseErreur(new Error("Réponse inattendue"))).toBe("Réponse inattendue");
    expect(phraseErreur(new Error("x".repeat(500)))).toHaveLength(200);
  });

  test("une valeur qui n'est pas une erreur est dite telle quelle", () => {
    expect(phraseErreur("coupure")).toBe("coupure");
    expect(phraseErreur(null)).toBe("null");
    expect(phraseErreur(undefined)).toBe("undefined");
  });
});

describe("verifierCertificat — un HEAD en HTTPS : une réponse prouve un certificat valable", () => {
  test("un HEAD sur https://<hôte>/, sans suivre de redirection, avec un délai", async () => {
    const r = await verifierCertificat("maymar.tn");
    expect(r).toEqual({ hote: "maymar.tn", statut: "actif", erreur: null });
    expect(envois[0].url).toBe("https://maymar.tn/");
    expect(envois[0].init?.method).toBe("HEAD");
    expect(envois[0].init?.redirect).toBe("manual");
    expect(envois[0].init?.signal).toBeInstanceOf(AbortSignal);
  });

  test("même une erreur HTTP (500) prouve le certificat : le serveur a répondu", async () => {
    reponse = () => new Response(null, { status: 500 });
    expect((await verifierCertificat("maymar.tn")).statut).toBe("actif");
  });

  test("une erreur de la requête : « erreur », avec sa phrase", async () => {
    reponse = () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "CERT_HAS_EXPIRED" } }); };
    expect(await verifierCertificat("maymar.tn")).toEqual({ hote: "maymar.tn", statut: "erreur", erreur: "Certificat expiré" });
  });
});

describe("taille — « 22 Mo », « 1,4 Go »", () => {
  const MO = 1024 * 1024;
  test("en mégaoctets arrondis, jamais moins de 1 Mo", () => {
    expect(taille(22 * MO)).toBe("22 Mo");
    expect(taille(22.6 * MO)).toBe("23 Mo");
    expect(taille(0)).toBe("1 Mo");
    expect(taille(1000)).toBe("1 Mo");
  });
  test("les centaines de mégaoctets s'écrivent à la française", () => {
    expect(taille(512 * MO)).toBe("512 Mo");
  });
  test("à partir d'un gigaoctet : en Go, une décimale à la virgule", () => {
    expect(taille(1024 * MO)).toBe("1 Go");
    expect(taille(1.4 * 1024 * MO)).toBe("1,4 Go");
    expect(taille(1.46 * 1024 * MO)).toBe("1,5 Go");
    expect(taille(1500 * 1024 * MO)).toBe(`1${ESP}500 Go`);
  });
});

describe("LIBELLES_FOURNISSEUR", () => {
  test("chaque fournisseur d'e-mails a son nom lisible ; l'aperçu dit que rien ne part", () => {
    expect(LIBELLES_FOURNISSEUR).toEqual({ resend: "Resend", brevo: "Brevo", apercu: "Aperçu (rien ne part)", relais: "Relais local", aucun: "Aucun" });
  });
});

describe("l'écran ne se contredit plus (alpha, console N128)", () => {
  test("une réponse lente n'est pas un défaut, en haut comme en bas de la page", () => {
    expect(passageDit({ verifies: 15, defauts: 0, lents: 6 })).toEqual({ points: "15 points vérifiés", defauts: null, lents: "6 réponses lentes" });
    expect(passageDit({ verifies: 1, defauts: 1, lents: 0 })).toEqual({ points: "1 point vérifié", defauts: "1 défaut", lents: null });
  });
  test("Bing : ce qui attend l'ouverture ou le domaine d'une boutique n'est pas une file bloquée", () => {
    expect(pagesRetenues({ en_file: 3230, dus: 0 }, false)).toEqual({ n: 3230, dit: `3${ESP}230 pages de boutiques pas encore ouvertes ou sans leur vrai domaine : rien à annoncer d'ici là` });
    expect(pagesRetenues({ en_file: 12, dus: 11 }, false)!.dit).toStartWith("1 page de");
    expect(pagesRetenues({ en_file: 12, dus: 12 }, false)).toBeNull();
    expect(pagesRetenues({ en_file: 12, dus: 12 }, true)).toEqual({ n: 12, dit: "12 pages notées, qui ne partiront pas d'ici : cette adresse d'essai ne se montre à aucun moteur" });
    expect(pagesRetenues({ en_file: 1, dus: 1 }, true)!.dit).toStartWith("1 page notée, qui ne partira pas d'ici");
  });
});
