import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";

/* Le mode maintenance : l'état lu en base (gardé vingt secondes), le jeton
   d'aperçu, et la page d'attente (HTTP 503) que le proxy sert lui-même.
   La base est simulée par un faux fetch ; les variables d'environnement
   sont posées avant l'import (la base des fichiers est lue au chargement)
   et remises ensuite. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_FICHIERS_URL"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_FICHIERS_URL ??= "https://fichiers.skanecom.tn/";
const { MOT_OUVERTURE, apercuValide, attendOuverture, etatMaintenance, oublierMaintenance, pageMaintenance, pagePanne, pasEncoreOuverte } = await import("@/lib/maintenance");

type Appel = { url: string; init: RequestInit };
let appels: Appel[] = [];
let reponse: () => Promise<Response> = async () => Response.json({ plateforme: null, boutiques: {} });
const fetchAvant = globalThis.fetch;
let maintenant = Date.parse("2026-11-02T10:00:00.000Z");
const avance = (ms: number) => setSystemTime(new Date((maintenant += ms)));

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "cle-anon-de-test";
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    return reponse();
  }) as typeof fetch;
  setSystemTime(new Date(maintenant));
});
afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
  setSystemTime();
});
beforeEach(() => {
  oublierMaintenance();
  appels = [];
  reponse = async () => Response.json({ plateforme: null, boutiques: {} });
  avance(60_000);
});

const ETAT = {
  plateforme: null,
  boutiques: { maymar: { nom: "Maymar", message: "Inventaire", depuis: "2026-11-02T09:00:00Z" } },
};

describe("pasEncoreOuverte — ses visiteurs ne la voient pas encore", () => {
  test("en préparation, ou ouverte à son équipe seulement ; pas pour une simple pause, ni une boutique arrêtée", async () => {
    const pause = (message: string) => ({ plateforme: null, boutiques: { maymar: { nom: "Maymar", message, depuis: "2026-11-02T09:00:00Z" } } });
    reponse = async () => Response.json(pause(MOT_OUVERTURE));
    expect(await pasEncoreOuverte("en_preparation", "maymar")).toBe(true);
    expect(appels).toHaveLength(0);
    expect(await pasEncoreOuverte("active", "maymar")).toBe(true);
    expect(await pasEncoreOuverte("active", "une-autre")).toBe(false);
    expect(await pasEncoreOuverte("suspendue", "maymar")).toBe(false);
    oublierMaintenance();
    reponse = async () => Response.json(pause("Inventaire"));
    expect(await pasEncoreOuverte("active", "maymar")).toBe(false);
  });
});

describe("etatMaintenance — l'état lu en base, gardé vingt secondes", () => {
  test("l'état est demandé à la fonction maintenance_etat, avec la clé publique", async () => {
    reponse = async () => Response.json(ETAT);
    expect(await etatMaintenance()).toEqual(ETAT);
    expect(appels).toHaveLength(1);
    const { url, init } = appels[0];
    expect(url).toBe("http://127.0.0.1:54321/rest/v1/rpc/maintenance_etat");
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    expect(init.headers).toEqual({ apikey: "cle-anon-de-test", authorization: "Bearer cle-anon-de-test", "content-type": "application/json" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test("une seule lecture par tranche de vingt secondes", async () => {
    reponse = async () => Response.json(ETAT);
    await etatMaintenance();
    avance(19_999);
    expect(await etatMaintenance()).toEqual(ETAT);
    expect(appels).toHaveLength(1);
    avance(2);
    await etatMaintenance();
    expect(appels).toHaveLength(2);
  });

  test("oublier l'état (geste de la console) fait relire la base aussitôt", async () => {
    await etatMaintenance();
    oublierMaintenance();
    await etatMaintenance();
    expect(appels).toHaveLength(2);
  });

  test("un état incomplet est complété : pas de plateforme, aucune boutique fermée", async () => {
    reponse = async () => Response.json({});
    expect(await etatMaintenance()).toEqual({ plateforme: null, boutiques: {} });
    oublierMaintenance();
    reponse = async () => Response.json(null);
    expect(await etatMaintenance()).toEqual({ plateforme: null, boutiques: {} });
  });

  test("toute la plateforme en pause : les noms et les marques des boutiques suivent", async () => {
    const tout = {
      plateforme: { message: null, depuis: "2026-11-02T09:00:00Z" },
      boutiques: {},
      noms: { maymar: "Maymar" },
      marques: { maymar: { fond: "#FAF8F5", encre: "#141414", accent: "#7A5A3A" } },
    };
    reponse = async () => Response.json(tout);
    expect(await etatMaintenance()).toEqual(tout);
  });

  test("la base muette au premier appel : rien n'est fermé", async () => {
    reponse = async () => new Response("erreur", { status: 500 });
    expect(await etatMaintenance()).toEqual({ plateforme: null, boutiques: {} });
    oublierMaintenance();
    reponse = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await etatMaintenance()).toEqual({ plateforme: null, boutiques: {} });
  });

  test("la base muette ensuite : le dernier état connu vaut", async () => {
    reponse = async () => Response.json(ETAT);
    await etatMaintenance();
    avance(25_000);
    reponse = async () => new Response("erreur", { status: 503 });
    expect(await etatMaintenance()).toEqual(ETAT);
    reponse = async () => {
      throw new DOMException("délai dépassé", "TimeoutError");
    };
    expect(await etatMaintenance()).toEqual(ETAT);
  });

  test("une réponse illisible vaut une base muette", async () => {
    reponse = async () => new Response("pas du json", { status: 200 });
    expect(await etatMaintenance()).toEqual({ plateforme: null, boutiques: {} });
  });
});

describe("apercuValide — le jeton d'aperçu pendant une maintenance", () => {
  test("le jeton « <uuid>.<version> » est vérifié par son uuid seul, pour cette boutique", async () => {
    reponse = async () => Response.json(true);
    expect(await apercuValide("maymar", "3f2b1c9e-0000-4000-8000-1234567890ab.12")).toBe(true);
    expect(appels[0].url).toBe("http://127.0.0.1:54321/rest/v1/rpc/maintenance_apercu");
    expect(JSON.parse(String(appels[0].init.body))).toEqual({ p_slug: "maymar", p_jeton: "3f2b1c9e-0000-4000-8000-1234567890ab" });
    expect(appels[0].init.method).toBe("POST");
  });

  test("un jeton refusé par la base : la page d'attente reste", async () => {
    reponse = async () => Response.json(false);
    expect(await apercuValide("maymar", "x.1")).toBe(false);
  });

  test("seul le vrai « true » ouvre : ni « true » en texte, ni un objet", async () => {
    reponse = async () => Response.json("true");
    expect(await apercuValide("maymar", "x")).toBe(false);
    reponse = async () => Response.json({ ok: true });
    expect(await apercuValide("maymar", "x")).toBe(false);
  });

  test("sans réponse de la base, ou en erreur : non", async () => {
    reponse = async () => new Response("true", { status: 500 });
    expect(await apercuValide("maymar", "x")).toBe(false);
    reponse = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await apercuValide("maymar", "x")).toBe(false);
  });
});

describe("pageMaintenance — la réponse HTTP", () => {
  test("une page d'attente répond 503, sans cache, fermée aux moteurs, à réessayer dans dix minutes", () => {
    const r = pageMaintenance("Maymar", null);
    expect(r.status).toBe(503);
    expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("retry-after")).toBe("600");
    expect(r.headers.get("x-robots-tag")).toBe("noindex");
    expect(r.headers.get("x-skanecom-maintenance")).toBe("1");
    expect(r.headers.get("x-skanecom-panne")).toBeNull();
  });

  test("une panne répond 503 aussi, à réessayer dans trente secondes, marquée comme panne", () => {
    const r = pagePanne();
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("30");
    expect(r.headers.get("x-skanecom-panne")).toBe("1");
    expect(r.headers.get("x-skanecom-maintenance")).toBeNull();
  });
});

describe("pageMaintenance — les textes", () => {
  test("l'entretien : « Maymar revient très vite. », panier gardé, page qui se recharge", async () => {
    const html = await pageMaintenance("Maymar", null).text();
    expect(html).toContain("<title>Maymar — de retour très vite</title>");
    expect(html).toContain("<i></i>Pause entretien</span>");
    expect(html).toContain("<h1>Maymar revient très vite.</h1>");
    expect(html).toContain("Votre panier est gardé : cette page se rechargera d'elle-même dès le retour.");
    expect(html).toContain("<footer>Merci de votre patience.</footer>");
    expect(html).toContain('aria-label="Retour en cours"');
    expect(html).toContain('<html lang="fr">');
    expect(html).toContain('<meta name="robots" content="noindex">');
  });

  test("sans nom de boutique (toute la plateforme) : « La boutique revient très vite. »", async () => {
    const html = await pageMaintenance(null, null).text();
    expect(html).toContain("<h1>La boutique revient très vite.</h1>");
    expect(html).toContain('<span class="nom">La boutique</span>');
  });

  test("la page se recharge seule dès que la boutique ne répond plus 503 (toutes les 45 s)", async () => {
    const html = await pageMaintenance("Maymar", null).text();
    expect(html).toContain('if(r.status!==503)location.reload()');
    expect(html).toContain("},45000)</script>");
  });

  test("le mot de la boutique est affiché, échappé", async () => {
    const html = await pageMaintenance("Maymar", "Inventaire <annuel> & rangement").text();
    expect(html).toContain('<p class="mot"><b>Le mot de la boutique</b>Inventaire &#60;annuel&#62; &#38; rangement</p>');
  });

  test("sans mot, pas de bloc « Le mot de la boutique »", async () => {
    expect(await pageMaintenance("Maymar", null).text()).not.toContain("Le mot de la boutique");
    expect(await pageMaintenance("Maymar", "").text()).not.toContain("Le mot de la boutique");
  });

  test("le nom de la boutique est échappé partout", async () => {
    const html = await pageMaintenance(`<script>"Dar" & 'Alia'</script>`, null).text();
    expect(html).not.toContain("<script>\"Dar\"");
    expect(html).toContain("<h1>&#60;script&#62;&#34;Dar&#34; &#38; &#39;Alia&#39;&#60;/script&#62; revient très vite.</h1>");
  });

  test("une boutique qui n'a jamais ouvert ne « revient » pas : elle ouvre bientôt", async () => {
    const html = await pageMaintenance("Maymar", MOT_OUVERTURE).text();
    expect(html).toContain("<title>Maymar — ouverture prochaine</title>");
    expect(html).toContain("<i></i>Ouverture prochaine</span>");
    expect(html).toContain("<h1>Maymar ouvre bientôt.</h1>");
    expect(html).toContain("Cette page s'ouvrira d'elle-même le jour venu.");
    expect(html).toContain("<footer>À très bientôt.</footer>");
    expect(html).toContain('aria-label="Ouverture en préparation"');
    expect(html).not.toContain("Le mot de la boutique");
  });

  test("le mot d'ouverture est reconnu malgré des espaces autour", async () => {
    expect(await pageMaintenance("Maymar", `  ${MOT_OUVERTURE}\n`).text()).toContain("<h1>Maymar ouvre bientôt.</h1>");
  });

  test("le mot d'ouverture posé par la console est le texte attendu", () => {
    expect(MOT_OUVERTURE).toBe("Ouverture prochaine : la boutique se prépare.");
    expect([attendOuverture(` ${MOT_OUVERTURE}\n`), attendOuverture("Inventaire"), attendOuverture(null), attendOuverture(undefined)]).toEqual([true, false, false, false]);
  });

  test("la panne : « Un contretemps », Réessayer et l'accueil, recharge dès que ça repart (toutes les 20 s)", async () => {
    const html = await pagePanne().text();
    expect(html).toContain("<title>La boutique — un contretemps</title>");
    expect(html).toContain("<i></i>Un contretemps</span>");
    expect(html).toContain("<h1>Cette page n'a pas pu s'afficher.</h1>");
    expect(html).toContain("Un souci technique de notre côté, déjà signalé.");
    expect(html).toContain(">Réessayer maintenant</a>");
    expect(html).toContain('<a class="btn contour" href="/">Revenir à l\'accueil</a>');
    expect(html).toContain("<footer>Désolés pour l'attente.</footer>");
    expect(html).toContain("if(r.status<500)location.reload()");
    expect(html).toContain("},20000)</script>");
  });

  test("une panne n'est jamais une ouverture, même avec le mot d'ouverture", async () => {
    const html = await pageMaintenance("Maymar", MOT_OUVERTURE, null, "panne").text();
    expect(html).toContain("<h1>Cette page n'a pas pu s'afficher.</h1>");
    expect(html).not.toContain("ouvre bientôt");
  });

  test("l'entretien n'a pas de bouton Réessayer", async () => {
    expect(await pageMaintenance("Maymar", null).text()).not.toContain("Réessayer maintenant");
  });
});

describe("pageMaintenance — aux couleurs de la boutique", () => {
  const marque = { fond: "#FAF8F5", encre: "#141414", accent: "#7A5A3A" };

  test("sans marque connue : sobre, claire ou sombre selon l'appareil", async () => {
    const html = await pageMaintenance("Maymar", null).text();
    expect(html).toContain(":root{color-scheme:light dark;--fond:#f6f5f2;");
    expect(html).toContain("@media (prefers-color-scheme:dark)");
    expect(html).toContain('<meta name="theme-color" content="#f6f5f2">');
  });

  test("avec sa marque : son fond, son encre, son accent, en clair seulement", async () => {
    const html = await pageMaintenance("Maymar", null, marque).text();
    expect(html).toContain(":root{color-scheme:light;--fond:#FAF8F5;--encre:#141414;--accent:#7A5A3A;--sur-accent:#FFFFFF;--accent-texte:#7A5A3A}");
    expect(html).not.toContain("prefers-color-scheme:dark");
    expect(html).toContain('<meta name="theme-color" content="#FAF8F5">');
  });

  test("un accent clair (jaune) prend un texte sombre sur ses boutons, et cède le texte à l'encre", async () => {
    const html = await pageMaintenance("Comptoir", null, { fond: "#F3F3F1", encre: "#111214", accent: "#FFB800" }).text();
    expect(html).toContain("--sur-accent:#111111;--accent-texte:#111214}");
  });

  test("une couleur qui n'est pas un #RRGGBB fait retomber sur la page sobre", async () => {
    for (const faux of [{ ...marque, accent: "red" }, { ...marque, encre: "#141" }, { ...marque, fond: "url(x)" }, { fond: marque.fond }]) {
      expect(await pageMaintenance("Maymar", null, faux).text()).toContain("color-scheme:light dark");
    }
  });

  test("sans logo, le nom de la boutique tient lieu de logo", async () => {
    expect(await pageMaintenance("Maymar", null, marque).text()).toContain('<header><span class="nom">Maymar</span></header>');
  });

  test("le logo en image, à son format", async () => {
    const html = await pageMaintenance("Maymar", null, { ...marque, logo: "maymar/logo.png", logo_mode: "image", logo_ratio: 2.5 }).text();
    expect(html).toMatch(/<header><img class="logo" src="[^"]*\/maymar\/logo\.png" alt="Maymar" style="aspect-ratio:2\.5"><\/header>/);
  });

  test("le logo en masque (par défaut), teint de l'encre de la boutique", async () => {
    const html = await pageMaintenance("Maymar", null, { ...marque, logo: "maymar/logo.svg" }).text();
    expect(html).toMatch(/<span class="logo masque" role="img" aria-label="Maymar" style="aspect-ratio:3;-webkit-mask-image:url\('[^']*\/maymar\/logo\.svg'\);mask-image:url\('[^']*\/maymar\/logo\.svg'\)"><\/span>/);
  });

  test("un format de logo hors bornes (0, négatif, 12 et plus) revient à 3", async () => {
    for (const logo_ratio of [0, -1, 12, 40]) {
      expect(await pageMaintenance("Maymar", null, { ...marque, logo: "maymar/logo.svg", logo_ratio }).text()).toContain("aspect-ratio:3;");
    }
    expect(await pageMaintenance("Maymar", null, { ...marque, logo: "maymar/logo.svg", logo_ratio: 11.9 }).text()).toContain("aspect-ratio:11.9;");
  });

  test("un chemin de logo douteux est ignoré : le nom s'affiche à la place", async () => {
    for (const logo of ["../autre/logo.svg", "maymar/../../x.svg", "javascript:alert(1)", "/maymar/logo.svg", "Maymar/Logo.svg", "maymar/logo.svg\" onerror=\"x"]) {
      const html = await pageMaintenance("Maymar", null, { ...marque, logo }).text();
      expect(html).toContain('<header><span class="nom">Maymar</span></header>');
    }
  });
});

describe("pageMaintenance — les moyens de contact", () => {
  test("WhatsApp et téléphone : les numéros tunisiens sont nettoyés", async () => {
    const html = await pageMaintenance("Maymar", null, { whatsapp: "+216 20 123 456", telephone: "+216 71 000 000" }).text();
    expect(html).toContain('href="https://wa.me/21620123456"');
    expect(html).toContain('href="tel:+21671000000"');
    expect(html).toContain("Écrire sur WhatsApp</a>");
    expect(html).toContain("Appeler</a>");
    expect(html).toContain("<p>Une question, une commande en cours ? On vous répond.</p>");
  });

  test("un numéro de moins de huit chiffres n'est pas proposé", async () => {
    const html = await pageMaintenance("Maymar", null, { whatsapp: "2012345", telephone: "71 000" }).text();
    expect(html).not.toContain("wa.me");
    expect(html).not.toContain("tel:");
    expect(html).not.toContain('class="contact"');
  });

  test("le compte Instagram, avec ou sans @, nettoyé de ce qui n'est pas permis", async () => {
    const html = await pageMaintenance("Maymar", null, { instagram: "@maison.selma" }).text();
    expect(html).toContain('<a class="lien" href="https://instagram.com/maison.selma" rel="noopener">@maison.selma sur Instagram</a>');
    const sale = await pageMaintenance("Maymar", null, { instagram: "maison<b>selma" }).text();
    expect(sale).toContain("https://instagram.com/maisonbselma");
  });

  test("un compte Instagram d'un seul caractère n'est pas proposé", async () => {
    expect(await pageMaintenance("Maymar", null, { instagram: "@a" }).text()).not.toContain("instagram.com");
  });

  test("à l'ouverture, l'invitation dit « une commande dès maintenant »", async () => {
    const html = await pageMaintenance("Maymar", MOT_OUVERTURE, { whatsapp: "21620123456" }).text();
    expect(html).toContain("<p>Une question, une commande dès maintenant ? On vous répond.</p>");
  });

  test("sans aucun moyen de contact, pas de bloc de contact", async () => {
    expect(await pageMaintenance("Maymar", null, {}).text()).not.toContain('class="contact"');
  });

  test("un Instagram réglé en adresse de profil (« https://instagram.com/maison.selma », accepté par l'écran Apparence) donne le lien du compte", async () => {
    const lien = '<a class="lien" href="https://instagram.com/maison.selma" rel="noopener">@maison.selma sur Instagram</a>';
    expect(await pageMaintenance("Maymar", null, { instagram: "https://instagram.com/maison.selma" }).text()).toContain(lien);
    expect(await pageMaintenance("Maymar", null, { instagram: "https://www.instagram.com/maison.selma/" }).text()).toContain(lien);
    expect(await pageMaintenance("Maymar", null, { instagram: "https://instagram.com/maison.selma" }).text()).not.toContain("httpsinstagram");
  });

  test("une adresse d'un autre site dans le champ Instagram ne donne aucun lien", async () => {
    expect(await pageMaintenance("Maymar", null, { instagram: "https://evil.com/maison.selma" }).text()).not.toContain("sur Instagram");
  });
});
