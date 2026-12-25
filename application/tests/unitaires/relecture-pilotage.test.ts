import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { GROUPES_INFO, GROUPES_INFO_COURT, parBoutique, rangeVigilances } from "@/lib/console/accueil";
import { changementsJournal } from "@/lib/console/journal";
import { vigilances, type LignePilotage, type Sante, type Vigilance } from "@/lib/console/pilotage";
import { archive, toutExporter } from "@/lib/gestion/export-complet";
import { arriveDepuis, attendEncore, dansLeLot, phraseAvant, type AvantDePartir } from "@/lib/gestion/avant-de-partir";
import { versCsv } from "@/lib/gestion/export";
import { celleQuiLExplique, finDe, titreFait, type DemandeClose } from "@/lib/gestion/demandes-closes";
import { champDuRefus } from "@/lib/gestion/reglages";
import { SUITES_DITES, detailSuite, titreSuite, type CleSuite } from "@/lib/gestion/suites-du-jour";

/* Ce que quatre chantiers écrits chacun de leur côté se disaient de travers : les phrases d'Aujourd'hui, une demande
   close, les tableurs, le journal, « À surveiller ». */

const LE = new Date("2027-03-01T09:00:00Z");
const ilYaJ = (j: number) => new Date(LE.getTime() - j * 86_400_000).toISOString();
/** Les espaces insécables, remises en espaces : on lit la phrase. */
const n = (t: string) => t.replace(/[\u00a0\u202f]/g, " ");

describe("Aujourd'hui : une carte se lit d'un coup d'œil", () => {
  const cles = Object.keys(SUITES_DITES) as CleSuite[];
  test("le geste, puis la voie, puis l'âge", () => {
    expect(n(detailSuite("message", { nombre: 3, numero: "A-1", au_suivi: 2, depuis: ilYaJ(4) }, LE)))
      .toBe("À lire avant d'appeler ou d'envoyer le colis. Dont 2 écrits sans se connecter : à vérifier. Le plus ancien attend une réponse depuis 4 jours.");
    expect(n(detailSuite("retard", { nombre: 1, numero: "A-1", au_suivi: 1, depuis: ilYaJ(3) }, LE)))
      .toBe("Relancez le livreur, puis répondez. Écrit sans se connecter : à vérifier. Attend une réponse depuis 3 jours.");
    expect(n(detailSuite("message", { nombre: 3, numero: "A-1", au_suivi: 1 }, LE))).toContain("Dont 1 écrit sans se connecter");
    expect(n(detailSuite("echange", { nombre: 2, numero: "A-1", au_suivi: 2 }, LE))).toBe("Enregistrez l'échange, ou répondez. Tous écrits sans se connecter : à vérifier.");
  });
  test("les demandes à appliquer disent déjà la voie ; une facture à remettre n'attend pas de réponse", () => {
    expect(n(detailSuite("a_annuler", { nombre: 1, numero: "A-1", au_suivi: 1 }, LE))).toBe("Demandée sans se connecter : appelez avant d'annuler.");
    expect(detailSuite("facture", { nombre: 1, numero: "A-1", depuis: ilYaJ(9) }, LE)).not.toContain("jours");
  });
  test("une ou dix, les mêmes mots : ni « il », ni « lisez-le », et jamais plus de cent quatre-vingts signes", () => {
    for (const cle of cles) {
      const { geste } = SUITES_DITES[cle];
      expect({ cle, geste, seul: /\b(il|elle)\b|-(le|la|lui)\b/i.test(geste) }).toEqual({ cle, geste, seul: false });
      expect(detailSuite(cle, { nombre: 12, numero: "A-1", au_suivi: 11, depuis: ilYaJ(21) }, LE).length).toBeLessThanOrEqual(180);
    }
    expect([titreSuite("message", 1), titreSuite("message", 3)]).toEqual(["Message d'un client", "Messages de clients"]);
  });
});

describe("une demande close : le titre et la ligne disent la même chose", () => {
  const d = (x: Partial<DemandeClose>): DemandeClose => ({ id: "1", genre: "retard", message: null, cree_le: ilYaJ(3), traitee_le: ilYaJ(1), issue: null, reponse: null, voie: "compte", ...x });
  test("close toute seule à la livraison : personne n'a « répondu »", () => {
    for (const voie of ["compte", "suivi"] as const) {
      expect(finDe(d({ voie }))).toBe("classé");
      expect(n(titreFait(d({ voie }), []))).toEndWith(" : classé");
    }
    expect(finDe(d({ genre: "non_recue" }))).toBe("classé");
  });
  test("répondu seulement si quelqu'un a écrit", () => {
    expect(finDe(d({ reponse: "Demain matin." }))).toBe("répondu");
    expect(titreFait(d({ reponse: "Demain matin." }), [])).toBe("Colis dit en retard : vous avez répondu");
  });
  test("chaque fin a son mot, accordé", () => {
    const titre = (x: Partial<DemandeClose>) => [finDe(d(x)), titreFait(d(x), [])];
    expect(titre({ genre: "message" })).toEqual(["vu", "Message du client : vu"]);
    expect(titre({ genre: "correction" })).toEqual(["vu", "Correction faite par le client : vue"]);
    expect(titre({ genre: "relance", voie: "suivi" })).toEqual(["réglé", "Relance faite au suivi, sans se connecter : réglée"]);
    expect(titre({ genre: "a_corriger", issue: "acceptee" })).toEqual(["appliqué", "Correction demandée au suivi : appliquée"]);
    expect(titre({ genre: "a_annuler", issue: "acceptee" })).toEqual(["fait", "Annulation demandée au suivi : faite"]);
    expect(titre({ genre: "a_annuler" })).toEqual(["classé", "Annulation demandée au suivi : classée"]);
    expect(titre({ genre: "echange", issue: "acceptee" })).toEqual(["accepté", "Échange demandé : accepté"]);
    expect(titre({ genre: "echange", issue: "refusee", voie: "suivi" })).toEqual(["refusé", "Échange demandé au suivi, sans se connecter : refusé"]);
    expect(titre({ genre: "boutique" })[1]).toBe("Vous lui avez écrit");
  });
  test("retirée, et redemandée depuis", () => {
    const retiree = d({ genre: "a_annuler", issue: "retiree" });
    expect([finDe(retiree), titreFait(retiree, [retiree])]).toEqual(["retiré", "Annulation demandée, puis retirée : il garde sa commande"]);
    expect(titreFait(retiree, [retiree, d({ id: "2", genre: "a_annuler", cree_le: ilYaJ(1), traitee_le: null })])).toBe("Annulation demandée, puis retirée, puis redemandée");
    expect(titreFait(d({ genre: "message", issue: "retiree" }), [])).toBe("Demande retirée");
  });
  test("« rien ne prouve que c'était lui » : en entier une seule fois, là où il reste à faire", () => {
    const fiche = [d({ id: "close", voie: "suivi" }), d({ id: "ouverte", genre: "message", voie: "suivi", traitee_le: null }), d({ id: "compte", genre: "message", traitee_le: null })];
    expect(celleQuiLExplique(fiche)).toBe("ouverte");
    expect(celleQuiLExplique(fiche.slice(0, 1))).toBe("close");
    expect(celleQuiLExplique(fiche.slice(2))).toBeNull();
    // (« appelez avant de l'appliquer » le dit déjà)
    expect(celleQuiLExplique([d({ genre: "a_corriger", voie: "suivi", traitee_le: null })])).toBeNull();
  });
});

test("« C'est moi qui paie », rien de reçu : dit avant de remettre au livreur, seul ou en lot, sans être un message neuf", () => {
  const x: AvantDePartir = { numero: "A-3", nom: "Mongi Ferchichi", cle: "cadeau:A-3", genre: "cadeau", message: "C'est moi qui paie", le: ilYaJ(1), appele_le: null, repondu_le: null, au_livreur: false, montant_millimes: 40_000, autre_recoit: true };
  expect(n(phraseAvant(x, LE))).toBe("Mongi veut payer ce cadeau avant l'envoi, et aucun paiement n'est noté. Le livreur demandera 40,000 TND à la personne qui reçoit.");
  expect(attendEncore(x)).toBe(true);
  expect(dansLeLot([x], LE).map((d) => [d.numero, d.attend])).toEqual([["A-3", true]]);
  expect(arriveDepuis([x], [])).toBeNull();
});

describe("les tableurs", () => {
  const NOMS: Record<string, string> = { "sonia@essai.tn": "Sonia Trabelsi" };
  const nomDe = (qui: string) => NOMS[qui] ?? qui;
  const colonne = (csv: string, titre: string) => { const [tete, ...lignes] = csv.trim().split("\r\n").map((l) => l.replace("\uFEFF", "").split(";")); return lignes.map((l) => l[tete.indexOf(titre)]); };
  test("qui a fait le geste : son nom, dans chaque tableur ; sans nom connu, son adresse", () => {
    for (const [quoi, cle, titre] of [["commandes", "saisie_par", "Saisie par"], ["stock", "auteur", "Auteur"], ["versements", "auteur", "Saisi par"], ["reglements", "auteur", "Saisi par"], ["reglements", "annule_par", "Annulé par"], ["inventaire", "compte_par", "Compté par"]] as const) {
      expect({ quoi, lu: colonne(versCsv(quoi, [{ [cle]: "sonia@essai.tn" }, { [cle]: "parti@essai.tn" }, { [cle]: null }], nomDe), titre) }).toEqual({ quoi, lu: ["Sonia Trabelsi", "parti@essai.tn", ""] });
    }
  });
  test("un paiement d'avance, rendu autrement ; le jour d'un refus : des colonnes qui ne paraissent que remplies", () => {
    const vide = versCsv("reglements", [{ recu_le: "2027-02-01", moyen: "especes" }]);
    for (const titre of ["Payé avant la remise", "Reçu au magasin", "Écrit sur le chèque", "Rendu;", "Annulé par;"]) expect(vide).not.toContain(titre);
    const plein = versCsv("reglements", [{ recu_le: "2027-02-01", moyen: "cheque", avance: true, lieu: "Sfax", papier: 90000, montant: 80000, rendu_par: "especes", annule_par: "sonia@essai.tn" }], nomDe);
    expect(["Payé avant la remise", "Reçu au magasin", "Écrit sur le chèque", "Rendu", "Annulé par"].map((t) => colonne(plein, t)[0])).toEqual(["oui", "Sfax", "90,000", "En espèces", "Sonia Trabelsi"]);
    expect(versCsv("commandes", [{ numero: "A-1", statut: "livree" }])).not.toContain("Refusée ou annulée le");
    expect(colonne(versCsv("commandes", [{ numero: "A-1", statut: "refusee", close_le: "2027-02-10T11:00:00Z" }]), "Refusée ou annulée le")[0]).toBe("10/02/2027 12:00");
  });
  test("l'archive entière porte les mêmes noms", async () => {
    const rpc = async (nom: string, args: Record<string, unknown>) => ({
      error: null, data: nom === "gestion_noms_equipe" ? NOMS : nom === "gestion_export_photos" ? { total: 0, photos: [] } : nom === "gestion_export_tables" ? { tables: {}, suite: false }
        : nom === "gestion_export_catalogue" ? { lieux: [], axes: [], attributs: [], pros: false, achats: false, lignes: [] }
        : nom === "gestion_export" && args.p_quoi === "stock" ? [{ reference: "R-1", auteur: "Sonia@essai.tn" }] : null,
    });
    const morceaux = await new Response(archive((ajoute) => toutExporter(ajoute, { rpc, boutiqueId: "b1", nom: "Essai", le: "ce jour", adressePhoto: (c) => c }))).arrayBuffer();
    const z = unzipSync(new Uint8Array(morceaux));
    expect(strFromU8(z["Journal du stock.csv"])).toContain("Sonia Trabelsi");
  });
});

describe("le journal dit ce qui a changé", () => {
  const dit = (action: string, cible: string | null, avant: Record<string, unknown> | null, apres: Record<string, unknown> | null) => n(changementsJournal({ action, cible, avant, apres }).join(", "));
  test("le prix d'un bon corrigé : le bon, et chaque prix avant et après", () => {
    expect(dit("arrivage.prix", "3f2b8c1e-9a4d-4e7f-8b21-0c5d6e7f8a9b", null, { nom: "Bon 12", prix: [{ avant: 12500, apres: 13000 }, { avant: null, apres: 8000 }] }))
      .toBe("Bon 12, 12,500 TND HT → 13,000 TND HT, sans prix → 8,000 TND HT");
    expect(dit("arrivage.prix", null, null, null)).toBe("");
  });
  test("le nom donné à un employé", () => {
    expect(dit("equipe.nommer", "rim@essai.tn", { nom: null }, { nom: "Rim Gharbi" })).toBe("rim@essai.tn · sans nom → Rim Gharbi");
    expect(dit("equipe.nommer", null, { nom: "Rim" }, { nom: null })).toBe("Rim → sans nom");
  });
  test("le jour de livraison corrigé, et l'échéance qui le suit", () => {
    expect(dit("commande.jour_livraison", "A-7", { livree_le: "2027-02-25", echeance_le: "2027-03-27" }, { livree_le: "2027-02-15", echeance_le: "2027-03-17" }))
      .toBe("A-7 · 25 févr. 2027 → 15 févr. 2027, échéance 27 mars 2027 → 17 mars 2027");
    expect(dit("commande.jour_livraison", null, { livree_le: "2027-02-25" }, { livree_le: "2027-02-15" })).toBe("25 févr. 2027 → 15 févr. 2027");
    expect(dit("commande.jour_livraison", "A-7", null, null)).toBe("");
  });
});

test("le refus de la base sur le rappel d'échéance montre son champ", () => {
  expect(champDuRefus("Rappel de l'échéance : de 0 à 30 jours avant", { "paiement.rappel_echeance_jours": "40" }, [])).toBe("paiement.rappel_echeance_jours");
});

describe("À surveiller : une boutique, une seule fois", () => {
  const ligne = (b: Partial<LignePilotage>): LignePilotage => ({
    id: "b1", slug: "essai", nom: "Essai", statut: "active", demonstration: false, creee_le: ilYaJ(200), hote: "essai.tn",
    marque: { code: null, couleurs: {}, logo_chemin: null, logo_mode: null, logo_ratio: null, monogramme_chemin: null, image: null },
    mise_en_place: { faites: 11, total: 11, prochaine: null }, commandes: { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 },
    jours: [0, 0, 0, 0, 0, 0, 0], produits: 10, publies: 10, equipe: 2, support: null, facturation: null, ...b,
  });
  const sante: Sante = { id: "b1", livrees_30j: 0, refusees_30j: 0, derniere_commande: ilYaJ(60), sav: { n: 0, depuis: null }, devis: { n: 0, depuis: null }, avis: { n: 0, depuis: null },
    certificats_erreur: [], epuises: 0, publies: 10, formule: null, google: { valide: false, depuis: ilYaJ(200) } };
  test("chaque genre d'information a son titre, le long et le court", () => {
    const source = readFileSync(new URL("../../src/lib/console/pilotage.ts", import.meta.url), "utf8");
    const genres = [...source.matchAll(/cle: (?:`\$\{[bd]\.id\}:([a-z-]+)`|"plateforme:([a-z-]+)"), niveau: ([^,]*(?:"info"))/g)].map((m) => m[1] ?? m[2]);
    expect(genres).toContain("fermeture");
    for (const g of [...genres, "formule", "avis", "quota-email", "quota-sms"]) expect({ g, long: Boolean(GROUPES_INFO[g]), court: Boolean(GROUPES_INFO_COURT[g]) }).toEqual({ g, long: true, court: true });
  });
  test("suspendue avec des commandes qui attendent : son état se lit sous sa ligne, pas une seconde fois plus bas", () => {
    const b = ligne({ statut: "suspendue" });
    const v = (cle: string, niveau: Vigilance["niveau"]): Vigilance => ({ cle: `b1:${cle}`, type: cle, niveau, boutique: b, texte: cle, href: "/" });
    const r = rangeVigilances([v("arret", "urgent"), v("suspendue", "info")], []);
    expect(r.infos).toEqual([]);
    expect(parBoutique(r.pressants).map((l) => [l.premier.type, l.autres.map((x) => x.type)])).toEqual([["arret", ["suspendue"]]]);
    // Rien ne presse chez elle : elle reste avec les autres suspendues.
    const autre = { ...v("suspendue", "info"), cle: "b2:suspendue", boutique: { ...b, id: "b2" } };
    expect(rangeVigilances([v("arret", "urgent"), v("suspendue", "info"), autre], []).infos).toEqual([{ type: "suspendue", titre: GROUPES_INFO.suspendue, signaux: [autre] }]);
  });
  test("elle ne traite plus ses commandes, et elle est suspendue : la ligne le dit", () => {
    const commandes = { a_confirmer: 1, attente_depuis: ilYaJ(6), semaine: 0, encaisse_semaine: 0 } as LignePilotage["commandes"];
    const texte = (statut: LignePilotage["statut"]) => vigilances([ligne({ statut, commandes })], LE.getTime()).find((x) => x.type === "arret")?.texte ?? "";
    expect(texte("suspendue")).toStartWith("suspendue, et ne traite plus ses commandes");
    expect(texte("active")).toStartWith("ne traite plus ses commandes");
  });
  test("son dernier jour est fixé : plus rien sur ses ventes, Google ou sa formule", () => {
    const types = (b: Partial<LignePilotage>) => vigilances([ligne(b)], LE.getTime(), { skanfact: true, sante: [sante] }).map((x) => x.type).sort();
    expect(types({})).toEqual(["formule", "google", "sans-client", "silence"]);
    expect(types({ ferme_le: "2027-03-31" })).toEqual(["fermeture"]);
  });
});
