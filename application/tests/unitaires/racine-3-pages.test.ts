import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

/* Le client Supabase est le vrai (créé sans réseau) ; sa porte `rpc` est
   remplacée le temps de ce fichier par un double qui note chaque appel et
   rend la réponse préparée par le test. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { supabase } = await import("@/lib/supabase");
const { chargePage, resumePage } = await import("@/lib/pages");

type Reponse = { data: unknown; error: { message: string } | null };
const rpcs: { nom: string; args: Record<string, unknown> }[] = [];
let repond: (nom: string) => Reponse = () => ({ data: null, error: null });
const porte = supabase.rpc;

beforeAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = (nom: string, args: Record<string, unknown>) => {
    rpcs.push({ nom, args });
    return Promise.resolve(repond(nom));
  };
});
afterAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = porte;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  rpcs.length = 0;
  repond = () => ({ data: null, error: null });
});

const PAGE = {
  slug: "a-propos",
  genre: "texte",
  titre_fr: "À propos",
  titre_ar: null,
  corps_fr: "Fondée à Sfax en 1990.",
  corps_ar: null,
  modifiee_le: "2026-11-01T09:00:00Z",
};
const JETON = "3f2b1c9e-0000-4000-8000-1234567890ab";

describe("chargePage — une page de la boutique à son adresse", () => {
  test("la page publiée est lue pour la boutique et l'adresse demandées", async () => {
    repond = () => ({ data: PAGE, error: null });
    expect(await chargePage("b-1", "a-propos")).toEqual(PAGE);
    expect(rpcs).toEqual([{ nom: "page_publique", args: { p_boutique_id: "b-1", p_slug: "a-propos" } }]);
  });

  test("une adresse sans page : rien (la vitrine répond « introuvable »)", async () => {
    expect(await chargePage("b-1", "inconnue")).toBeNull();
    repond = () => ({ data: undefined, error: null });
    expect(await chargePage("b-1", "inconnue")).toBeNull();
  });

  test("une adresse qui n'a pas la forme d'une page ne coûte pas de requête", async () => {
    for (const slug of ["A-Propos", "a_propos", "favicon.ico", "-a", "a--b", "", "été", "a".repeat(61)]) {
      expect(await chargePage("b-1", slug)).toBeNull();
    }
    expect(rpcs).toEqual([]);
  });

  test("soixante caractères, c'est encore une adresse de page", async () => {
    await chargePage("b-1", "a".repeat(60));
    expect(rpcs).toHaveLength(1);
  });

  test("dans l'aperçu de l'éditeur (<boutique>~<jeton>.<version>), la page se lit avec son brouillon", async () => {
    repond = () => ({ data: PAGE, error: null });
    expect(await chargePage("b-1", "a-propos", `maymar~${JETON}.7`)).toEqual(PAGE);
    expect(rpcs).toEqual([{ nom: "apercu_page", args: { p_slug: "maymar", p_jeton: JETON, p_page: "a-propos" } }]);
  });

  test("un jeton en majuscules est un jeton", async () => {
    await chargePage("b-1", "a-propos", `maymar~${JETON.toUpperCase()}.7`);
    expect(rpcs[0].nom).toBe("apercu_page");
  });

  test("un segment sans jeton valable lit la page publiée", async () => {
    for (const segment of ["maymar", "maymar~pas-un-jeton.7", "maymar~", `maymar~${JETON.slice(0, -1)}.7`]) {
      rpcs.length = 0;
      await chargePage("b-1", "a-propos", segment);
      expect(rpcs[0].nom).toBe("page_publique");
    }
  });

  test("une base en erreur se dit : « Page illisible : … »", async () => {
    repond = () => ({ data: null, error: { message: "délai dépassé" } });
    await expect(chargePage("b-1", "a-propos")).rejects.toThrow("Page illisible : délai dépassé");
  });
});

describe("resumePage — la description de la page (SEO)", () => {
  test("le premier paragraphe", () => {
    expect(resumePage("Fondée à Sfax en 1990.\n\nDeuxième paragraphe.")).toBe("Fondée à Sfax en 1990.");
  });

  test("les intertitres « ## » et « ### » seuls sur leur bloc sont passés", () => {
    expect(resumePage("## Notre histoire\n\n### Les débuts\n\nFondée à Sfax.")).toBe("Fondée à Sfax.");
  });

  test("le gras, l'italique et les liens perdent leurs marques, le texte du lien reste", () => {
    expect(resumePage("Des **valises** *solides*, voir [le catalogue](/catalogue).")).toBe("Des valises solides, voir le catalogue.");
  });

  test("les retours à la ligne d'un paragraphe et les espaces répétés font une seule espace", () => {
    expect(resumePage("Fondée   à Sfax\nen 1990,\r\n  à deux pas\tdu port.")).toBe("Fondée à Sfax en 1990, à deux pas du port.");
  });

  test("les fins de ligne Windows séparent aussi les paragraphes", () => {
    expect(resumePage("Premier.\r\n\r\nSecond.")).toBe("Premier.");
    expect(resumePage("Premier.\r\rSecond.")).toBe("Premier.");
  });

  test("une ligne faite d'espaces sépare aussi deux paragraphes", () => {
    expect(resumePage("Premier.\n   \nSecond.")).toBe("Premier.");
  });

  test("180 signes au plus", () => {
    const long = "a".repeat(300);
    expect(resumePage(long)).toHaveLength(180);
  });

  test("un texte vide, ou fait seulement d'intertitres : aucune description", () => {
    expect(resumePage("")).toBe("");
    expect(resumePage("## Titre\n\n### Sous-titre")).toBe("");
    expect(resumePage("\n\n  \n")).toBe("");
  });

  test("un intertitre suivi de son texte sans ligne vide (« h2 » puis « p » à l'écran) : le texte compte", () => {
    expect(resumePage("## Notre histoire\nFondée à Sfax en 1990.")).toBe("Fondée à Sfax en 1990.");
    expect(resumePage("### Comment payer ?\nÀ la livraison, en espèces.\n\n### Quels délais ?\n2 à 4 jours.")).toBe("À la livraison, en espèces.");
  });

  test("un intertitre au milieu d'un bloc le coupe en deux paragraphes, comme à l'écran", () => {
    expect(resumePage("Fondée à Sfax.\n## Nos matières\nDu lin.")).toBe("Fondée à Sfax.");
  });

  test("« ## » sans texte, ou « #### », n'est pas un intertitre : la ligne reste du texte", () => {
    expect(resumePage("##\nSuite.")).toBe("## Suite.");
    expect(resumePage("#### Quatre\nSuite.")).toBe("#### Quatre Suite.");
  });
});
