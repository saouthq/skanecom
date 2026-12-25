import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { DemandeAEcrire } from "@/lib/courriels/equipe";
import type { Marque } from "@/lib/courriels/modele";

/* Une demande de compte pro ou de devis, à l'équipe de la boutique : de quoi
   rappeler (la société, le numéro), ce qui est demandé, le bouton vers la
   demande au backoffice. Puis la file : ce qui part, ce qui est retenté.
   La base, le cadre de la boutique, l'envoi et l'adresse du backoffice sont
   simulés, et rendus à la fin : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraiService = { ...(await import("@/lib/console/service")) };
const vraieBoutique = { ...(await import("@/lib/boutique")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
const vraiesPortes = { ...(await import("@/lib/console/portes")) };
const { themeDeLaBoutique } = await import("@/lib/theme");

let file: { data: unknown; error: { message: string } | null } = { data: [], error: null };
let rpcs: { nom: string; args: Record<string, unknown> }[] = [];
let cadresLus: string[] = [];
let cadreCasse = false;
let envoyes: { a: string; sujet: string; nature?: string }[] = [];
let refuses: Record<string, string> = {};

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpcs.push({ nom, args });
      return nom === "courriels_equipe_file" ? file : { data: null, error: null };
    },
  }),
}));
mock.module("@/lib/boutique", () => ({
  ...vraieBoutique,
  cadre: async (slug: string) => {
    cadresLus.push(slug);
    if (cadreCasse) throw new Error("cadre illisible");
    return { boutique: { id: `id-${slug}`, slug, nom: "Khelil Matériaux", hote_principal: `${slug}.tn` }, reglages: {}, whatsapp: null, theme: themeDeLaBoutique({ code: "editorial" }) } as unknown as Cadre;
  },
}));
mock.module("@/lib/courriels/envoi", () => ({
  ...vraiEnvoi,
  envoyer: async (e: { a: string; sujet: string; nature?: string }) => {
    envoyes.push(e);
    return refuses[e.a] ? { ok: false, raison: refuses[e.a] } : { ok: true };
  },
}));
mock.module("@/lib/console/portes", () => ({ ...vraiesPortes, adresseGestion: () => "https://app.skanecom.tn" }));

const { courrielPourEquipe, tourCourrielsEquipe } = await import("@/lib/courriels/equipe");

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/boutique", () => vraieBoutique);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  mock.module("@/lib/console/portes", () => vraiesPortes);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  file = { data: [], error: null };
  rpcs = [];
  cadresLus = [];
  cadreCasse = false;
  envoyes = [];
  refuses = {};
});

const { MARQUE_PLATEFORME } = await import("@/lib/courriels/messages");
const marque: Marque = { ...MARQUE_PLATEFORME, nom: "Khelil Matériaux", site: "https://khelil.tn" };
const pro = (d: Partial<DemandeAEcrire["demande"]> = {}, p: Partial<DemandeAEcrire> = {}): DemandeAEcrire => ({
  id: 7, genre: "compte_pro", a: ["mourad@exemple.tn"], boutique: { id: "id-khelil", slug: "khelil", nom: "Khelil Matériaux" },
  demande: { client_id: "c-1", nom: "Bâtiplus SARL", contact: "Walid Hamdi", telephone: "+21698330412", metier: "Entreprise générale", matricule: "1234567A/M/000", message: "Compte à 30 jours ?\n\nMerci", ...d },
  ...p,
});
const devis = (n: number): DemandeAEcrire => pro(
  { numero: "DEV-2026-00003", lignes: Array.from({ length: n }, (_, i) => ({ nom: `Gaine ICTA ${i + 1}`, detail: i ? null : "Couronne 100 m", quantite: 60 })), message: null, contact: null },
  { id: 8, genre: "devis" },
);

describe("Un compte professionnel est demandé", () => {
  test("le sujet nomme la société, le bouton mène à la fiche du client", () => {
    const c = courrielPourEquipe(marque, pro(), "https://app.skanecom.tn");
    expect(c.sujet).toBe("Bâtiplus SARL demande un compte professionnel");
    expect(c.html).toContain("https://app.skanecom.tn/gestion/khelil/clients/c-1");
  });
  test("la société, qui rappeler et à quel numéro, puis son message ligne par ligne", () => {
    const { texte } = courrielPourEquipe(marque, pro(), null);
    expect(texte).toContain("La société :\nBâtiplus SARL\nEntreprise générale\nMatricule fiscal : 1234567A/M/000\n");
    expect(texte).toContain("Pour répondre :\nWalid Hamdi\n+216 98 330 412\n");
    expect(texte).toContain("Son message :\nCompte à 30 jours ?\nMerci\n");
  });
  test("relancée, ou complétée : l'e-mail dit depuis quand il attend (alpha, clients N033)", () => {
    const c = courrielPourEquipe(marque, pro({ attend_depuis: "2027-01-04T09:00:00Z" }), "https://app.skanecom.tn");
    expect(c.sujet).toBe("Bâtiplus SARL attend votre réponse pour son compte professionnel");
    expect(c.texte).toContain("a demandé un compte professionnel le 4 janvier, et attend toujours votre réponse");
    expect(c.texte).toContain("Matricule fiscal : 1234567A/M/000");
    expect(c.html).toContain("https://app.skanecom.tn/gestion/khelil/clients/c-1");
  });
  test("rien d'autre que le nom : ni encart vide, ni bouton sans adresse", () => {
    const { texte } = courrielPourEquipe(marque, pro({ contact: "Bâtiplus SARL", telephone: null, metier: null, matricule: null, message: null }), null);
    expect(texte).toContain("La société :\nBâtiplus SARL\n");
    expect(texte).not.toContain("Pour répondre");
    expect(texte).not.toContain("Son message");
    expect(texte).not.toContain("Voir la demande");
  });
});

describe("Un devis est demandé", () => {
  test("son numéro et son nom au sujet, la liste, et le bouton vers la demande", () => {
    const c = courrielPourEquipe(marque, devis(1), "https://app.skanecom.tn");
    expect(c.sujet).toBe("Demande de devis DEV-2026-00003 de Bâtiplus SARL");
    expect(c.texte).toContain("Sa liste :\n60 × Gaine ICTA 1 · Couronne 100 m\n");
    expect(c.html).toContain("Un article à chiffrer.");
    expect(c.html).toContain("/gestion/khelil/devis/DEV-2026-00003");
  });
  test("une longue liste s'arrête à vingt lignes et dit le reste", () => {
    const { texte, html } = courrielPourEquipe(marque, devis(22), null);
    expect(html).toContain("22 articles à chiffrer.");
    expect(texte).toContain("60 × Gaine ICTA 20\net 2 autres\n");
    expect(courrielPourEquipe(marque, devis(21), null).texte).toContain("et 1 autre\n");
  });
  test("sans numéro ni ligne lisible, l'e-mail part quand même", () => {
    const { sujet, texte } = courrielPourEquipe(marque, pro({ message: null }, { genre: "devis" }), "https://app.skanecom.tn");
    expect(sujet).toBe("Demande de devis  de Bâtiplus SARL");
    expect(texte).not.toContain("Sa liste");
  });
});

describe("Un client signale un problème (bêta, Slim S011)", () => {
  const sav = (d: Partial<DemandeAEcrire["demande"]> = {}) => pro(
    { numero: "SAV-00001", commande: "KHE-2026-00012", photos: 2, message: "Le bord est ébréché.", contact: null, lignes: [{ nom: "Assiette creuse", detail: "Bleu", quantite: 1 }], ...d },
    { id: 10, genre: "sav" },
  );
  test("ce qu'il dit, sur quel article, qui rappeler ; le bouton mène à la demande", () => {
    const c = courrielPourEquipe(marque, sav(), "https://app.skanecom.tn");
    expect(c.sujet).toBe("Service après-vente SAV-00001 : Bâtiplus SARL signale un problème");
    expect(c.texte).toContain("sa commande KHE-2026-00012");
    expect(c.texte).toContain("Son message :\nLe bord est ébréché.\n");
    expect(c.texte).toContain("L'article :\n1 × Assiette creuse · Bleu\n");
    expect(c.texte).toContain("+216 98 330 412");
    expect(c.texte).toContain("Avec 2 photos");
    expect(c.html).toContain("/gestion/khelil/sav/SAV-00001");
  });
  test("ce que le client souhaite, juste après son message ; rien s'il n'a rien dit (alpha, clients N078)", () => {
    expect(courrielPourEquipe(marque, sav({ souhait: "echange" }), null).texte).toContain("Ce que le client souhaite :\nUn échange\n");
    expect(courrielPourEquipe(marque, sav({ souhait: null }), null).texte).not.toContain("souhaite");
    expect(courrielPourEquipe(marque, sav({ souhait: "autre_chose" }), null).texte).not.toContain("souhaite");
  });
  test("sans photo ni article lisible, il part quand même", () => {
    const { texte } = courrielPourEquipe(marque, sav({ photos: 0, lignes: undefined, numero: undefined, commande: undefined }), null);
    expect(texte).not.toContain("photo");
    expect(texte).not.toContain("L'article :");
    expect(courrielPourEquipe(marque, sav({ photos: 1, numero: undefined }), "https://app.skanecom.tn").texte).toContain("Avec une photo");
  });
});

describe("Un devis est refusé par le client", () => {
  test("son numéro, sa raison, et le bouton vers le devis ; sans adresse, pas de bouton", () => {
    const refus = pro({ numero: "DEV-00003", message: "Trouvé moins cher", contact: null }, { id: 9, genre: "devis_reponse" });
    const c = courrielPourEquipe(marque, refus, "https://app.skanecom.tn");
    expect(c.sujet).toBe("Bâtiplus SARL refuse le devis DEV-00003");
    expect(c.texte).toContain("Son message :\nTrouvé moins cher\n");
    expect(c.html).toContain("/gestion/khelil/devis/DEV-00003");
    expect(courrielPourEquipe(marque, { ...refus, demande: { ...refus.demande, numero: undefined } }, null).texte).not.toContain("Voir le devis");
    expect(courrielPourEquipe(marque, { ...refus, demande: { ...refus.demande, numero: undefined } }, "https://app.skanecom.tn").html).toContain("/gestion/khelil/devis/");
  });
});

describe("La file", () => {
  const notes = () => rpcs.filter((r) => r.nom === "courriels_equipe_noter").map((r) => r.args);

  test("chaque destinataire reçoit l'e-mail, et la base l'apprend ; la boutique n'est lue qu'une fois", async () => {
    file = { data: [pro({}, { a: ["mourad@exemple.tn", "sonia@exemple.tn"] }), devis(2)], error: null };
    expect(await tourCourrielsEquipe("id-khelil")).toEqual({ partis: 2, essayes: 2, raison: null, erreur: null });
    expect(rpcs[0]).toEqual({ nom: "courriels_equipe_file", args: { p_boutique_id: "id-khelil", p_limite: 10 } });
    expect(envoyes.map((e) => e.a)).toEqual(["mourad@exemple.tn", "sonia@exemple.tn", "mourad@exemple.tn"]);
    expect(envoyes[0].nature).toBe("equipe");
    expect(cadresLus).toEqual(["khelil"]);
    expect(notes()).toEqual([{ p_id: 7, p_ok: true, p_erreur: null }, { p_id: 8, p_ok: true, p_erreur: null }]);
  });
  test("un envoi refusé est noté avec sa raison : il sera retenté", async () => {
    file = { data: [pro()], error: null };
    refuses = { "mourad@exemple.tn": "Boîte pleine" };
    expect(await tourCourrielsEquipe()).toEqual({ partis: 0, essayes: 1, raison: "Boîte pleine", erreur: null });
    expect(notes()).toEqual([{ p_id: 7, p_ok: false, p_erreur: "Boîte pleine" }]);
  });
  test("une boutique illisible n'arrête pas le tour", async () => {
    file = { data: [pro()], error: null };
    cadreCasse = true;
    expect((await tourCourrielsEquipe()).raison).toBe("Error: cadre illisible");
  });
  test("une file illisible le dit ; vide ou absente, il n'y a rien à faire", async () => {
    file = { data: null, error: { message: "injoignable" } };
    expect((await tourCourrielsEquipe()).erreur).toBe("La file ne se lit pas : injoignable");
    file = { data: null, error: null };
    expect(await tourCourrielsEquipe()).toEqual({ partis: 0, essayes: 0, raison: null, erreur: null });
  });
});
