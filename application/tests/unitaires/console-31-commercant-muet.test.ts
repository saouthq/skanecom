import { describe, expect, test } from "bun:test";
import { autresDits, compteAlertes, parBoutique, rangeVigilances } from "@/lib/console/accueil";
import { arretDeLEquipe, type Attente } from "@/lib/console/attente";
import { prochaineFactureDite } from "@/lib/console/payer";
import { parGravite, vigilances, type LignePilotage, type Vigilance } from "@/lib/console/pilotage";
import type { DemandeAEcrire } from "@/lib/courriels/equipe";
import type { Marque } from "@/lib/courriels/modele";
import { MARQUE_PLATEFORME } from "@/lib/courriels/messages";
import { enNombre } from "@/lib/gestion/mots";
import { lignesJournal, valeursDe } from "@/lib/gestion/reglages";
import { contenuNotification } from "@/lib/notifications";

/* Le commerçant qui n'appelle pas ses clients (alpha, console N121), et « À surveiller » : une ligne par boutique, les
   deux signaux qui manquaient (N111, N112, N125). */

// L'e-mail à l'équipe charge la base : une adresse d'essai, rendue aussitôt.
const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { courrielPourEquipe } = await import("@/lib/courriels/equipe");
for (const k of ENV) { if (envAvant[k] === undefined) delete process.env[k]; else process.env[k] = envAvant[k]; }

const LUNDI = Date.parse("2027-03-01T09:00:00Z");
const B = { id: "b1", slug: "dar-rim", nom: "Dar Rim" };
const MARQUE: Marque = { ...MARQUE_PLATEFORME, nom: "Dar Rim", site: "https://dar-rim.tn" };
const rappel = (x: Partial<{ nombre: number; montant_millimes: number; depuis: string; autres: number; jours: number }> = {}): DemandeAEcrire =>
  ({ id: 1, genre: "attente", a: ["rim@essai.tn"], boutique: B, demande: { nombre: 12, montant_millimes: 815900, depuis: "2027-02-08T10:00:00Z", autres: 0, jours: 2, ...x } });

describe("le rappel, par e-mail et sur le téléphone", () => {
  test("combien, pour combien, depuis quand, et le lien vers celles-là", () => {
    const c = courrielPourEquipe(MARQUE, rappel({ autres: 3 }), "https://app.skanecom.tn");
    expect(c.sujet).toBe("12 commandes attendent votre appel");
    for (const x of ["815,900", "lundi 8 février", "3 autres, plus récentes, sont aussi à confirmer", "depuis plus de 2 jours ouvrés", "https://app.skanecom.tn/gestion/dar-rim?etape=a_confirmer", "Rappeler les commandes qui attendent"]) expect(c.texte).toContain(x);
    expect(c.html).toContain("https://app.skanecom.tn/gestion/dar-rim?etape=a_confirmer");
  });
  test("une seule, depuis la veille ; le 1er se dit ; sans adresse réglée, pas de bouton", () => {
    const c = courrielPourEquipe(MARQUE, rappel({ nombre: 1, montant_millimes: 43000, depuis: "2027-02-01T10:00:00Z", autres: 1, jours: 1 }), null);
    expect(c.sujet).toBe("Une commande attend votre appel");
    for (const x of ["Passée le lundi 1er février", "depuis plus de 1 jour ouvré", "Une autre, plus récente, est aussi à confirmer"]) expect(c.texte).toContain(x);
    expect(c.html).not.toContain("/gestion/dar-rim");
  });
  test("la notification mène à la liste, sans nom ni téléphone", () => {
    expect(contenuNotification({ genre: "attente", boutique: B, faits: { nombre: 1200, montant_millimes: 815900, jours: 2 } })).toEqual({
      titre: `${enNombre(1200)} commandes attendent votre appel`, texte: expect.stringContaining("depuis plus de 2 jours ouvrés"), chemin: "/gestion/dar-rim?etape=a_confirmer", etiquette: "attente" });
    expect(contenuNotification({ genre: "attente", boutique: B, faits: {} }).titre).toBe("Une commande attend votre appel");
    expect(contenuNotification({ genre: "attente", boutique: B, faits: { nombre: 1 } }).texte).toContain("depuis plus de 1 jour ouvré");
  });
  test("le réglage : lu au formulaire, dit au journal", () => {
    const f = new FormData();
    f.set("commande.rappel_equipe_jours", "2");
    expect(valeursDe("commandes", f, () => true)).toEqual({ "commande.rappel_equipe_jours": "2" });
    const dit = (avant: string, apres: string) => lignesJournal({ le: "", action: "reglages.modifier", cible: null, auteur: null,
      avant: { "commande.rappel_equipe_jours": avant }, apres: { "commande.rappel_equipe_jours": apres } }, new Map(), new Map()).join();
    expect(dit("jamais", "2")).toContain("après 2 jours ouvrés");
    expect(dit("2", "1")).toContain("après 1 jour ouvré");
    expect(dit("2", "jamais")).toContain("jamais");
  });
});

describe("la boutique muette, dès le deuxième jour ouvré", () => {
  const a: Attente = { a_confirmer: 12, attente_depuis: "2027-02-25T08:00:00Z", dernier_geste: "2027-02-08T08:00:00Z", limite_muette: "2027-02-25T09:00:00Z" };
  test("la base donne la limite : une commande de jeudi matin, lundi matin", () => {
    expect(arretDeLEquipe(a, LUNDI)).toStartWith("12 commandes à confirmer depuis 4 jours. Dernier geste de son équipe le 8 février");
    expect(arretDeLEquipe({ ...a, attente_depuis: "2027-02-25T09:30:00Z" }, LUNDI)).toBeNull();
    expect(arretDeLEquipe({ ...a, dernier_geste: "2027-02-25T09:30:00Z" }, LUNDI)).toBeNull();
    expect(arretDeLEquipe({ a_confirmer: 0, attente_depuis: null, a_preparer: 2, preparer_depuis: a.attente_depuis, limite_muette: a.limite_muette }, LUNDI)).toStartWith("2 commandes à préparer depuis 4 jours");
  });
  test("une base d'avant, sans limite : trois jours", () => {
    expect(arretDeLEquipe({ ...a, limite_muette: undefined }, LUNDI)).not.toBeNull();
    expect(arretDeLEquipe({ ...a, limite_muette: undefined, attente_depuis: "2027-02-27T08:00:00Z" }, LUNDI)).toBeNull();
  });
  test("déjà rappelée : on l'appelle", () => {
    expect(arretDeLEquipe({ ...a, equipe: { vu_le: "2027-02-08T08:00:00Z", prevenue: true, numero: true, rappel: "2", rappele_le: "2027-03-01T08:05:00Z" } }, LUNDI)).toEndWith(". Rappel envoyé le 1er mars");
  });
});

const boutique = (id: string, x: Partial<LignePilotage> = {}): LignePilotage => ({
  id, slug: id, nom: id, statut: "active", demonstration: false, creee_le: "2026-12-01T09:00:00Z", hote: null,
  marque: { code: null, couleurs: {}, logo_chemin: null, logo_mode: null, logo_ratio: null, monogramme_chemin: null, image: null },
  mise_en_place: { faites: 10, total: 10, prochaine: null }, commandes: { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 },
  jours: [], produits: 1, publies: 1, equipe: 1, support: null, facturation: null, ...x });

describe("« À surveiller » : les deux signaux qui manquaient", () => {
  const chute = { n: 11, total: 40, le: "2027-03-01T08:00:00Z", import: { id: "i", fichier: "prix-mars.csv" }, commandes: 2 };
  test("onze prix tombés après un import : urgent, vers le diagnostic", () => {
    const v = vigilances([boutique("rim", { chute })], LUNDI);
    expect(v.map((x) => [x.cle, x.niveau, x.href, x.texte])).toEqual([["rim:chute", "urgent", "/boutiques/rim/diagnostic",
      "11 prix tombés de moitié ou plus sur 40, après l'import « prix-mars.csv » ; 2 commandes déjà passées à ce prix : une erreur, probablement"]]);
    expect(vigilances([boutique("rim", { chute: { ...chute, import: null, commandes: 1 } })], LUNDI)[0].texte).toBe("11 prix tombés de moitié ou plus sur 40 ; 1 commande déjà passée à ce prix : une erreur, probablement");
    expect(vigilances([boutique("rim", { chute: { ...chute, n: 2, commandes: 0 } }), boutique("demo", { demonstration: true, chute })], LUNDI)).toEqual([]);
  });
  test("la première facture convenue : le jour même et trois jours avant, sans attendre le lendemain", () => {
    const dit = (x: Partial<LignePilotage>) => vigilances([boutique("nadia", x)], LUNDI).map((v) => [v.texte, v.court]);
    expect(dit({ premiere_due: "2027-03-01" })).toEqual([["sa première facture est convenue pour aujourd'hui, le 1er mars 2027, et aucun abonnement n'est créé : rien ne partira seul", "première facture aujourd'hui"]]);
    expect(dit({ premiere_due: "2027-03-02" })[0][0]).toContain("convenue pour demain");
    expect(dit({ premiere_due: "2027-03-04" })[0][0]).toContain("convenue pour dans 3 jours, le jeudi 4 mars".replace("jeudi ", ""));
    expect(dit({ premiere_due: "2027-02-01", premiere_passee: "2027-02-01" })[0]).toEqual(["sa première facture était convenue pour le 1er février 2027, et rien n'est parti : créez son abonnement, ou convenez d'une autre date", "première facture passée"]);
    expect(dit({ demonstration: true, premiere_due: "2027-03-01" })).toEqual([]);
  });
  test("le commerçant le lit aussi, le jour même", () => {
    expect(prochaineFactureDite({ prochaine_le: "2027-03-01", convenue: true, premiere_passee: null }, "2027-03-01")).toBe("Votre première facture est prévue pour aujourd'hui : SkanEcom vous écrit dès qu'elle part.");
    expect(prochaineFactureDite({ prochaine_le: "2027-03-02", convenue: true, premiere_passee: null }, "2027-03-01")).toStartWith("Première facture le");
  });
});

describe("il dit avoir payé (alpha, console N123)", () => {
  const facturation = (le: string) => ({ client: "c", raison_sociale: "Khelil", situation: null, lue_le: null, echeance: null, numero: null, dite_payee: { numero: "FAC-2027-006", reste: "237.810", le, moyen: "virement" as const } });
  test("deux jours laissés au virement, puis le relevé est à lire : sinon plus rien ne la réclame", () => {
    expect(vigilances([boutique("khelil", { facturation: facturation("2027-02-27") })], LUNDI)).toEqual([]);
    expect(vigilances([boutique("khelil", { facturation: facturation("2027-02-08") })], LUNDI)).toMatchObject([{ cle: "khelil:dite-payee", niveau: "attention", argent: 237810, court: "dit avoir payé FAC-2027-006",
      texte: "dit avoir payé la facture FAC-2027-006, 237,810 TND, le 8 février 2027 : vérifiez votre relevé, puis saisissez le règlement dans SkanFact" }]);
    expect(vigilances([boutique("demo", { demonstration: true, facturation: facturation("2027-02-08") })], LUNDI)).toEqual([]);
  });
});

describe("ce qu'une facture échue pèse dans la liste (alpha, console N125)", () => {
  test("le montant échu en dinars, pas celui d'une autre devise, range la ligne", () => {
    const echue = (soldes: { devise: string; echu: string }[]) => boutique("khelil", { facturation: {
      client: "c", raison_sociale: "Khelil", situation: { soldes }, lue_le: null, echeance: "2027-01-07", numero: "FAC-2027-001" } as unknown as LignePilotage["facturation"] });
    const argent = (soldes: { devise: string; echu: string }[]) => vigilances([echue(soldes)], LUNDI).find((v) => v.type === "facturation")?.argent;
    expect(argent([{ devise: "EUR", echu: "90.00" }, { devise: "TND", echu: "773.190" }])).toBe(773190);
    expect(argent([{ devise: "EUR", echu: "90.00" }])).toBe(0);
  });
});

describe("« À surveiller » : une ligne par boutique", () => {
  const s = (cle: string, niveau: Vigilance["niveau"], b: LignePilotage | null, argent?: number, depuis?: string): Vigilance => ({ cle, niveau, type: cle.split(":")[1], boutique: b, texte: cle, href: "/", argent, depuis });
  const m = boutique("maymar"), r = boutique("rim"), k = boutique("khelil");
  const SIGNAUX = [
    s("maymar:google", "attention", m), s("maymar:colis", "attention", m, 156000, "2027-01-18T10:00:00Z"), s("maymar:attente", "urgent", m, 900000, "2027-02-20T10:00:00Z"),
    s("rim:arret", "urgent", r, 815900, "2027-02-08T10:00:00Z"), s("rim:chute", "urgent", r, undefined, "2027-03-01T08:00:00Z"), s("khelil:facturation", "attention", k, 773190, "2026-12-07"),
    s("khelil:vieux", "attention", k, 773190, "2026-11-07"), s("plateforme:envois", "attention", null), s("maymar:formule", "info", m),
  ];
  test("la gravité, puis l'argent, puis l'âge ; le reste replié sous la même boutique", () => {
    const { pressants } = rangeVigilances(SIGNAUX, []);
    const l = parBoutique(pressants);
    expect(l.map((x) => [x.cle, x.premier.cle, x.autres.map((v) => v.cle)])).toEqual([
      ["maymar", "maymar:attente", ["maymar:colis", "maymar:google"]], ["rim", "rim:arret", ["rim:chute"]],
      ["khelil", "khelil:vieux", ["khelil:facturation"]], ["plateforme", "plateforme:envois", []]]);
    expect(compteAlertes(pressants)).toEqual({ n: 4, urgent: true });
    expect([...SIGNAUX].sort(parGravite)[0].cle).toBe("maymar:attente");
  });
  test("« et 5 autres » dit s'il y a de l'urgent dessous", () => {
    const u = s("a:x", "urgent", m), a = s("a:y", "attention", m);
    expect([[a], [u], [a, a], [u, u], [u, a, a], [u, u, a]].map(autresDits)).toEqual(["et 1 autre", "et 1 autre, urgent aussi", "et 2 autres", "et 2 autres, urgents aussi", "et 3 autres, dont 1 urgent", "et 3 autres, dont 2 urgents"]);
  });
});
