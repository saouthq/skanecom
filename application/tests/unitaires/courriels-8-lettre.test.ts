import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { Marque } from "@/lib/courriels/modele";

/* La lettre qu'une boutique écrit à ses inscrits : un paragraphe par ligne
   vide, un bouton vers une page de sa vitrine (jamais un autre site), le
   lien de désinscription propre à chaque inscrit. Puis la file : un tour,
   boutique par boutique. La base, le cadre et l'envoi par lot sont simulés,
   et rendus à la fin : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraiService = { ...(await import("@/lib/console/service")) };
const vraieBoutique = { ...(await import("@/lib/boutique")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
const { themeDeLaBoutique } = await import("@/lib/theme");
type Envoi = Parameters<typeof vraiEnvoi.envoyerLot>[1][number];
type Lot = Awaited<ReturnType<typeof vraiEnvoi.envoyerLot>>;

type Rpc = { nom: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let repondRpc: (nom: string, args: Record<string, unknown>) => { data: unknown; error: { message: string } | null } = () => ({ data: null, error: null });
let cadreRendu: (slug: string) => Promise<Cadre> = async (slug) => cadreDe(slug);
let lots: { boutique: string; envois: Envoi[] }[] = [];
let reponseLot: (boutique: string, envois: Envoi[]) => Promise<Lot> = async (_b, envois) =>
  ({ resultats: envois.map(() => ({ ok: true as const })), expediteur: "Maymar <lettre@maymar.tn>", fournisseur: "resend", lot: false });

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpcs.push({ nom, args });
      return repondRpc(nom, args);
    },
  }),
}));
mock.module("@/lib/boutique", () => ({ ...vraieBoutique, cadre: (slug: string) => cadreRendu(slug) }));
mock.module("@/lib/courriels/envoi", () => ({
  ...vraiEnvoi,
  envoyerLot: (boutique: string, envois: Envoi[]) => {
    lots.push({ boutique, envois });
    return reponseLot(boutique, envois);
  },
}));

const { courrielCampagne, lienDesinscription, tourLettres } = await import("@/lib/courriels/lettre");

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/boutique", () => vraieBoutique);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

function cadreDe(slug: string, hote: string | null = `${slug}.tn`): Cadre {
  return {
    boutique: { id: `id-${slug}`, slug, nom: slug === "maymar" ? "Maymar" : "Dar Alia", hote_principal: hote },
    reglages: {},
    whatsapp: null,
    theme: themeDeLaBoutique({ code: "editorial" }),
  } as unknown as Cadre;
}

beforeEach(() => {
  rpcs = [];
  repondRpc = () => ({ data: null, error: null });
  cadreRendu = async (slug) => cadreDe(slug);
  lots = [];
  reponseLot = async (_b, envois) => ({ resultats: envois.map(() => ({ ok: true as const })), expediteur: "Maymar <lettre@maymar.tn>", fournisseur: "resend", lot: false });
});

const maymar: Marque = {
  nom: "Maymar", site: "https://maymar.tn", logo: null,
  couleurs: { fond: "#FAF8F5", surface: "#FFFFFF", surface2: "#F2EEE8", filet: "#E7E2DA", encre: "#141414", encreDoux: "#5F5A53", accent: "#7A5A3A" },
  bouton: { fond: "#141414", texte: "#FFFFFF" }, angle: 0, titres: "serif", capitales: false, contact: null,
};
const lettre = { sujet: "Les soldes d'hiver", texte: "Bonjour,\n\nNos valises sont à -30 %.\n\n\nÀ bientôt,\nL'équipe Maymar", lien: "/categorie/soldes", lien_libelle: "Voir les soldes" };

describe("lienDesinscription — le lien propre à chaque inscrit", () => {
  test("la page « lettre » de la vitrine, avec le jeton et le geste", () => {
    expect(lienDesinscription("https://maymar.tn", "jeton-123")).toBe("https://maymar.tn/lettre?j=jeton-123&a=desinscrire");
  });
  test("les barres finales du site sont retirées", () => {
    expect(lienDesinscription("https://maymar.tn//", "abc")).toBe("https://maymar.tn/lettre?j=abc&a=desinscrire");
  });
  test("le jeton est encodé", () => {
    expect(lienDesinscription("https://maymar.tn", "a b&c=d")).toBe("https://maymar.tn/lettre?j=a+b%26c%3Dd&a=desinscrire");
  });
  test("sans site : pas de lien", () => {
    expect(lienDesinscription(null, "abc")).toBeNull();
  });
});

describe("courrielCampagne — la lettre, aux couleurs de la boutique", () => {
  test("le sujet est aussi le titre", () => {
    const c = courrielCampagne(maymar, lettre, "https://maymar.tn", null);
    expect(c.sujet).toBe("Les soldes d'hiver");
    expect(c.texte).toContain("Maymar\n\nLes soldes d'hiver\n\n");
  });
  test("un paragraphe par ligne vide ; un simple retour à la ligne reste dans le paragraphe (la signature)", () => {
    const { texte, html } = courrielCampagne(maymar, lettre, "https://maymar.tn", null);
    expect(texte).toContain("Bonjour,\n\nNos valises sont à -30 %.\n\nÀ bientôt,\nL'équipe Maymar\n\n");
    expect(html).toContain("À bientôt,<br>L&#39;équipe Maymar</p>");
  });
  test("les espaces autour des paragraphes tombent, et les paragraphes vides aussi", () => {
    const { texte } = courrielCampagne(maymar, { ...lettre, texte: "  Un  \n\n   \n\n  Deux  " }, null, null);
    expect(texte).toContain("Les soldes d'hiver\n\nUn\n\nDeux\n\n");
  });
  test("l'aperçu : le premier paragraphe sur une ligne, 110 caractères au plus", () => {
    const long = `${"Une très longue phrase qui annonce les soldes. ".repeat(5)}\n\nSuite`;
    const { html } = courrielCampagne(maymar, { ...lettre, texte: long }, null, null);
    const apercu = /color:transparent;">([^&]*)&#847;/.exec(html)?.[1] ?? "";
    expect(apercu.length).toBe(110);
    expect(apercu.startsWith("Une très longue phrase")).toBe(true);
    const deux = courrielCampagne(maymar, { ...lettre, texte: "Ligne un\nligne deux" }, null, null).html;
    expect(deux).toContain('color:transparent;">Ligne un ligne deux&#847;');
  });
  test("le bouton mène à une page de la vitrine : « Voir les soldes »", () => {
    expect(courrielCampagne(maymar, lettre, "https://maymar.tn/", null).texte).toContain("Voir les soldes : https://maymar.tn/categorie/soldes\n");
  });
  test("jamais vers un autre site : ni « //autre.tn », ni une adresse complète, ni un chemin relatif", () => {
    for (const lien of ["//pirate.tn/x", "https://pirate.tn/", "categorie/soldes", "javascript:alert(1)"]) {
      const { texte } = courrielCampagne(maymar, { ...lettre, lien }, "https://maymar.tn", null);
      expect(texte).not.toContain("Voir les soldes");
    }
  });
  test("pas de bouton sans site, sans lien ou sans libellé", () => {
    expect(courrielCampagne(maymar, lettre, null, null).texte).not.toContain("Voir les soldes");
    expect(courrielCampagne(maymar, { ...lettre, lien: null }, "https://maymar.tn", null).texte).not.toContain(" : https://maymar.tn/categorie");
    expect(courrielCampagne(maymar, { ...lettre, lien_libelle: null }, "https://maymar.tn", null).texte).not.toContain("https://maymar.tn/categorie/soldes");
  });
  test("la raison nomme la boutique ; le lien de désinscription est en pied, il dit que l'adresse sera effacée", () => {
    const lien = "https://maymar.tn/lettre?j=abc&a=desinscrire";
    const { texte, html } = courrielCampagne(maymar, lettre, "https://maymar.tn", lien);
    expect(texte).toContain("Vous recevez cet e-mail parce que vous vous êtes inscrit à la lettre de Maymar.");
    expect(texte).toContain(`Ne plus recevoir cette lettre (votre adresse sera effacée) : ${lien}`);
    expect(html).toContain('href="https://maymar.tn/lettre?j=abc&amp;a=desinscrire"');
  });
  test("sans lien de désinscription, pas de ligne de désinscription", () => {
    expect(courrielCampagne(maymar, lettre, "https://maymar.tn", null).texte).not.toContain("Ne plus recevoir");
  });
  test("un texte vide : un aperçu vide, aucun paragraphe, l'e-mail se rend quand même", () => {
    const c = courrielCampagne(maymar, { ...lettre, texte: "" }, null, null);
    expect(c.texte.startsWith("Maymar\n\nLes soldes d'hiver\n\n—")).toBe(true);
  });
});

type Du = {
  boutique: { id: string; slug: string; nom: string };
  campagne: { id: string; sujet: string; texte: string; lien: string | null; lien_libelle: string | null };
  abonne: string; a: string; jeton: string;
};
const du = (n: number, slug = "maymar"): Du => ({
  boutique: { id: `id-${slug}`, slug, nom: slug === "maymar" ? "Maymar" : "Dar Alia" },
  campagne: { id: `camp-${slug}`, ...lettre },
  abonne: `abonne-${n}`, a: `inscrit${n}@exemple.tn`, jeton: `jeton-${n}`,
});

describe("tourLettres — un tour de la file des lettres", () => {
  test("la file illisible : rien ne part, l'erreur de la base est dite", async () => {
    repondRpc = () => ({ data: null, error: { message: "permission refusée" } });
    expect(await tourLettres("id-maymar")).toEqual({ partis: 0, essayes: 0, restants: 0, raison: null, erreur: "La file des lettres ne se lit pas : permission refusée" });
    expect(rpcs[0]).toEqual({ nom: "lettre_file_prendre", args: { p_limite: 100, p_boutique_id: "id-maymar" } });
  });
  test("une file vide : rien, sans erreur ; sans boutique, toute la file, la limite donnée", async () => {
    repondRpc = () => ({ data: [], error: null });
    expect(await tourLettres(null, 25)).toEqual({ partis: 0, essayes: 0, restants: 0, raison: null, erreur: null });
    expect(rpcs[0].args).toEqual({ p_limite: 25, p_boutique_id: null });
    expect(lots).toHaveLength(0);
  });
  test("une réponse qui n'est pas une liste : rien, sans erreur", async () => {
    repondRpc = () => ({ data: "rien", error: null });
    expect((await tourLettres()).erreur).toBeNull();
  });
  test("un lot d'une boutique : un e-mail par inscrit, chacun avec son lien de désinscription, nature « lettre »", async () => {
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1), du(2)], error: null } : { data: { partis: 2, refuses: 0, restants: 0 }, error: null });
    const r = await tourLettres();
    expect(r).toEqual({ partis: 2, essayes: 2, restants: 0, raison: null, erreur: null });
    expect(lots).toHaveLength(1);
    expect(lots[0].boutique).toBe("id-maymar");
    const [a, b] = lots[0].envois;
    expect(a).toMatchObject({ a: "inscrit1@exemple.tn", nom: "Maymar", boutique: "id-maymar", nature: "lettre", sujet: "Les soldes d'hiver", desinscription: "https://maymar.tn/lettre?j=jeton-1&a=desinscrire" });
    expect(b.desinscription).toBe("https://maymar.tn/lettre?j=jeton-2&a=desinscrire");
    expect(a.texte).toContain("Ne plus recevoir cette lettre (votre adresse sera effacée) : https://maymar.tn/lettre?j=jeton-1&a=desinscrire");
    expect(a.texte).toContain("Voir les soldes : https://maymar.tn/categorie/soldes");
  });
  test("chaque résultat est noté en une écriture, avec le fournisseur et l'expéditeur du lot", async () => {
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1), du(2)], error: null } : { data: { partis: 1, refuses: 1, restants: 1 }, error: null });
    reponseLot = async () => ({ resultats: [{ ok: true }, { ok: false, raison: "Adresse refusée" }], expediteur: "Maymar", fournisseur: "brevo", lot: false });
    const r = await tourLettres();
    expect(r).toEqual({ partis: 1, essayes: 2, restants: 1, raison: "Adresse refusée", erreur: null });
    const note = rpcs.find((x) => x.nom === "lettre_file_noter");
    expect(note?.args).toEqual({
      p_resultats: [
        { boutique: "id-maymar", campagne: "camp-maymar", abonne: "abonne-1", ok: true, raison: null, lot: false },
        { boutique: "id-maymar", campagne: "camp-maymar", abonne: "abonne-2", ok: false, raison: "Adresse refusée", lot: false },
      ],
      p_fournisseur: "brevo",
      p_expediteur: "Maymar",
    });
  });
  test("deux boutiques : un lot chacune, les partis s'additionnent, les restants sont ceux de la dernière note", async () => {
    let note = 0;
    repondRpc = (nom) => {
      if (nom === "lettre_file_prendre") return { data: [du(1), du(2, "dar-alia"), du(3)], error: null };
      note += 1;
      return { data: note === 1 ? { partis: 2, refuses: 0, restants: 5 } : { partis: 1, refuses: 0, restants: 3 }, error: null };
    };
    const r = await tourLettres();
    expect(lots.map((l) => [l.boutique, l.envois.map((e) => e.a)])).toEqual([
      ["id-maymar", ["inscrit1@exemple.tn", "inscrit3@exemple.tn"]],
      ["id-dar-alia", ["inscrit2@exemple.tn"]],
    ]);
    expect(r).toEqual({ partis: 3, essayes: 3, restants: 3, raison: null, erreur: null });
  });
  test("le lot entier refusé par le fournisseur : noté « lot », la raison remontée", async () => {
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1)], error: null } : { data: { partis: 0, refuses: 1, restants: 1 }, error: null });
    reponseLot = async () => ({ resultats: [{ ok: false, raison: "Resend : HTTP 500" }], expediteur: "Maymar", fournisseur: "resend", lot: true });
    const r = await tourLettres();
    expect(r.raison).toBe("Resend : HTTP 500");
    const p = rpcs.find((x) => x.nom === "lettre_file_noter")?.args.p_resultats as { lot: boolean }[];
    expect(p[0].lot).toBe(true);
  });
  test("une boutique dont le cadre ne se lit pas : tout son lot est noté refusé, sans lever", async () => {
    cadreRendu = async () => { throw new Error("Boutique maymar introuvable ou inactive"); };
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1), du(2)], error: null } : { data: { partis: 0, refuses: 2, restants: 2 }, error: null });
    const r = await tourLettres();
    expect(lots).toHaveLength(0);
    expect(r).toEqual({ partis: 0, essayes: 2, restants: 2, raison: "Boutique maymar introuvable ou inactive", erreur: null });
    const note = rpcs.find((x) => x.nom === "lettre_file_noter")?.args;
    expect(note?.p_fournisseur).toBe("aucun");
    expect(note?.p_expediteur).toBe("Maymar");
    expect((note?.p_resultats as { ok: boolean; lot: boolean }[]).every((x) => !x.ok && x.lot)).toBe(true);
  });
  test("une raison d'échec trop longue est coupée à 300 caractères", async () => {
    cadreRendu = async () => { throw new Error("x".repeat(500)); };
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1)], error: null } : { data: null, error: null });
    expect((await tourLettres()).raison).toHaveLength(300);
  });
  test("une note illisible (null) : rien de compté parti, les restants inchangés", async () => {
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1)], error: null } : { data: null, error: null });
    expect(await tourLettres()).toEqual({ partis: 0, essayes: 1, restants: 0, raison: null, erreur: null });
  });
  test("moins de résultats que d'inscrits : les manquants sont notés refusés", async () => {
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1), du(2)], error: null } : { data: null, error: null });
    reponseLot = async () => ({ resultats: [{ ok: true }], expediteur: "Maymar", fournisseur: "resend", lot: false });
    await tourLettres();
    const p = rpcs.find((x) => x.nom === "lettre_file_noter")?.args.p_resultats as { ok: boolean; raison: string | null }[];
    expect(p.map((x) => x.ok)).toEqual([true, false]);
    expect(p[1].raison).toBeNull();
  });
  test("une boutique sans domaine : ni lien de désinscription, ni bouton", async () => {
    cadreRendu = async (slug) => cadreDe(slug, null);
    repondRpc = (nom) => (nom === "lettre_file_prendre" ? { data: [du(1)], error: null } : { data: null, error: null });
    await tourLettres();
    expect(lots[0].envois[0].desinscription).toBeNull();
    expect(lots[0].envois[0].texte).not.toContain("Ne plus recevoir");
  });
});
