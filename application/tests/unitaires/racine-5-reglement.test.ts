import { describe, expect, test } from "bun:test";
import { ECHEANCES, MOYENS, PAYE_PAR, aLaLivraison, choixDe, direReglement, ditPayePar, jourLong, libelleMoyen, lisReglement, ouEnEstLeReglement, ouEnEstSaCommande, parMoyen, resteDe } from "@/lib/reglement";
import { CLASSES_ECHEANCE, MOTIFS_ANNULATION, PEUT_ACCORDER, aLuiEcrire, ditDeTrop, ditEcheanceFermee, ditFerme, ditRappels, etatEcheance, messageRappel, messageReglement, parDate, quandPorter, type ClientQuiDoit, type CommandeDue } from "@/lib/gestion/reglements";
import { JETON_DEVIS, STATUTS_LIEN, finProche } from "@/lib/devis-lien";
import { cheminSansCle, pagePrivee } from "@/lib/page-privee";
import { t } from "@/lib/i18n";

/* Le règlement d'un client professionnel (réglage paiement.echeance), ce qu'il doit, et le lien d'un devis. */

describe("un règlement convenu, en mots", () => {
  test("les moyens et les échéances proposés", () => {
    expect(MOYENS.map((m) => m.cle)).toEqual(["especes", "cheque", "virement", "traite"]);
    expect(ECHEANCES.map((e) => e.cle)).toEqual(["0", "30", "60", "date"]);
    expect([libelleMoyen("cheque"), libelleMoyen(null)]).toEqual(["Chèque", "—"]);
    expect([parMoyen("virement"), parMoyen("x")]).toEqual(["par virement", ""]);
  });
  test("comptant, à trente jours, à une date", () => {
    expect(direReglement({ moyen: "especes", delai: 0 })).toBe("en espèces, à la livraison");
    expect(direReglement({ moyen: "cheque" })).toBe("par chèque, comptant à la livraison");
    expect(direReglement({ moyen: "cheque", delai: 30 })).toBe("par chèque, 30 jours après la livraison");
    expect(direReglement({ moyen: "virement", date: "2027-01-22" })).toBe("par virement, le 22 janvier 2027");
    // Ce que dit une commande : sa date n'est « convenue » que sans délai ; avec, elle découle de la livraison.
    expect(direReglement({ moyen: "virement", delai: null, echeance_le: "2027-01-22" })).toBe("par virement, le 22 janvier 2027");
    expect(direReglement({ moyen: "cheque", delai: 60, echeance_le: "2027-01-22" })).toBe("par chèque, 60 jours après la livraison");
    expect(jourLong("2027-01-22T10:00:00Z")).toBe("22 janvier 2027");
  });
  test("payé au magasin : rien de dit, en espèces ; sinon comment, et sa référence (alpha, Mourad N071)", () => {
    expect(PAYE_PAR.map((m) => m.cle)).toEqual(["especes", "carte", "cheque", "virement"]);
    expect([ditPayePar(null), ditPayePar("carte"), ditPayePar("cheque", "0012345, BIAT"), ditPayePar("troc")]).toEqual(["en espèces", "par carte", "par chèque (0012345, BIAT)", "en espèces"]);
  });
  test("le paiement à la livraison n'est pas une échéance", () => {
    expect(aLaLivraison({ moyen: "especes", delai: 0 })).toBe(true);
    expect(aLaLivraison({ moyen: "especes", delai: 30 })).toBe(false);
    expect(aLaLivraison({ moyen: "cheque", delai: 0 })).toBe(false);
    expect(aLaLivraison(null)).toBe(false);
  });
  test("ce que le client lit dans « Mes commandes »", () => {
    const prix = (m: number) => `${m / 1000} TND`;
    const r = { moyen: "cheque", delai: 30, echeance_le: null, regle_millimes: 0 } as const;
    expect(ouEnEstLeReglement(r, 100000, prix)).toEqual({ regle: false, texte: "à régler par chèque, 30 jours après la livraison" });
    expect(ouEnEstLeReglement({ ...r, echeance_le: "2027-01-22" }, 100000, prix).texte).toBe("à régler par chèque, avant le 22 janvier 2027");
    expect(ouEnEstLeReglement({ ...r, echeance_le: "2027-01-22", regle_millimes: 60000 }, 100000, prix).texte).toBe("reste 40 TND à régler par chèque, avant le 22 janvier 2027");
    expect(ouEnEstLeReglement({ ...r, regle_millimes: 100000 }, 100000, prix)).toEqual({ regle: true, texte: "réglée par chèque" });
    expect(ouEnEstLeReglement({ moyen: "cheque", delai: 30, echeance_le: null }, 0, prix).regle).toBe(false);
  });
  test("sur sa commande : ce qu'il doit vraiment, les pièces rapportées et les écarts déduits", () => {
    const c = { moyen: "cheque" as const, delai: 30, echeance_le: null };
    const prix = (m: number) => `${m / 1000} TND`;
    expect(ouEnEstSaCommande(c, 107000, prix)).toBe("à régler par chèque, 30 jours après la livraison");
    expect(ouEnEstSaCommande({ ...c, reste_millimes: 107000 }, 107000, prix)).toBe("à régler par chèque, 30 jours après la livraison");
    // 57 déduits, 20 réglés : il en doit 30, il lisait « reste 87 ».
    expect(ouEnEstSaCommande({ ...c, regle_millimes: 20000, reste_millimes: 30000 }, 107000, prix)).toBe("reste 30 TND à régler par chèque, 30 jours après la livraison");
    expect(ouEnEstSaCommande({ ...c, regle_millimes: 107000, reste_millimes: 0 }, 107000, prix)).toBe("réglée par chèque");
    // 50 réglés, 57 déduits : « réglée par chèque » laissait croire à 107 dinars de chèques.
    expect(ouEnEstSaCommande({ ...c, regle_millimes: 50000, reste_millimes: 0 }, 107000, prix)).toBe("50 TND réglés par chèque, le reste déduit");
    expect(ouEnEstSaCommande({ ...c, reste_millimes: 0 }, 107000, prix)).toBe("rien à régler");
    expect([resteDe({ ...c, regle_millimes: 20000 }, 107000), resteDe({ ...c, regle_millimes: 120000 }, 107000), resteDe({ ...c, reste_millimes: 5 }, 9)]).toEqual([87000, 0, 5]);
  });
  test("les champs d'un formulaire, aller et retour", () => {
    const f = (o: Record<string, string>) => ({ get: (c: string) => o[c] ?? null });
    expect(lisReglement(f({}))).toBeNull();
    expect(lisReglement(f({ reglement_moyen: "cheque", reglement_delai: "30" }))).toEqual({ moyen: "cheque", delai: 30 });
    expect(lisReglement(f({ reglement_moyen: "especes", reglement_delai: "" }))).toEqual({ moyen: "especes", delai: 0 });
    expect(lisReglement(f({ reglement_moyen: "virement", reglement_delai: "date", reglement_date: "2027-01-22" }))).toEqual({ moyen: "virement", date: "2027-01-22" });
    expect(lisReglement(f({ reglement_moyen: "virement", reglement_delai: "date" }))).toEqual({ moyen: "virement", date: "aucune" });
    expect(choixDe(null)).toEqual({ moyen: "especes", delai: "0", date: "" });
    expect(choixDe({ moyen: "virement", date: "2027-01-22" })).toEqual({ moyen: "virement", delai: "date", date: "2027-01-22" });
    expect(choixDe({ moyen: "cheque", delai: 30 })).toEqual({ moyen: "cheque", delai: "30", date: "" });
  });
});

describe("à porter à la banque (alpha, Mourad N062)", () => {
  const jour = "2026-12-23";
  const dit = (moyen: "cheque" | "traite", a_encaisser_le: string) => { const e = quandPorter({ moyen, a_encaisser_le }, jour); return `${e.ton} ${e.texte}`; };
  test("un chèque part tout de suite", () => {
    expect([dit("cheque", "2026-12-23"), dit("cheque", "2026-12-22"), dit("cheque", "2026-12-18")]).toEqual(["bientot Reçu aujourd'hui", "bientot Reçu hier", "bientot Reçu il y a 5 jours"]);
  });
  test("une traite, à son échéance", () => {
    expect([dit("traite", "2027-01-22"), dit("traite", "2026-12-28"), dit("traite", "2026-12-24"), dit("traite", "2026-12-23"), dit("traite", "2026-12-22")])
      .toEqual(["loin Échéance le 22 janvier 2027", "bientot Échéance dans 5 jours", "bientot Échéance demain", "bientot Échéance aujourd'hui", "retard Échue depuis 1 jour"]);
  });
});

describe("ce que doivent les clients", () => {
  const c = (o: Partial<CommandeDue> = {}): CommandeDue => ({ numero: "K-1", statut: "livree", total_millimes: 100, regle_millimes: 0, reste_millimes: 100, moyen: "cheque", delai: 30, echeance_le: "2026-12-23", livree_le: null, cree_le: "2026-11-01", mode_livraison: "domicile", retard_jours: null, ...o });
  const jour = "2026-12-23";
  test("l'échéance : ce qui presse d'abord", () => {
    expect(etatEcheance(c(), jour)).toEqual({ ton: "bientot", texte: "Due aujourd'hui" });
    expect(etatEcheance(c({ echeance_le: "2026-12-24" }), jour).texte).toBe("Due demain");
    expect(etatEcheance(c({ echeance_le: "2026-12-28" }), jour).texte).toBe("Due dans 5 jours");
    expect(etatEcheance(c({ echeance_le: "2027-01-22" }), jour)).toEqual({ ton: "loin", texte: "Due le 22 janvier 2027" });
    expect(etatEcheance(c({ echeance_le: "2026-12-22" }), jour)).toEqual({ ton: "retard", texte: "En retard de 1 jour" });
    expect(etatEcheance(c({ echeance_le: "2026-12-10" }), jour).texte).toBe("En retard de 13 jours");
    expect(etatEcheance(c({ echeance_le: null }), jour)).toEqual({ ton: "bientot", texte: "À régler" });
  });
  test("elle tombe un jour sans livraison : dit, avec son nom (mourad N106)", () => {
    const fermes = { feries: true, fermes: "2027-03-09/2027-03-10 Aïd el-Fitr\n2027-03-15/2027-03-15" };
    const le = (echeance_le: string | null, j = "2027-03-01", o: Partial<CommandeDue> = {}, f = fermes) => etatEcheance(c({ echeance_le, ...o }), j, f);
    expect(le("2027-03-10")).toEqual({ ton: "loin", texte: "Due le 10 mars 2027", ferme: "Aïd el-Fitr" });
    expect(le("2027-03-10", "2027-03-10").ferme).toBe("Aïd el-Fitr");
    expect(le("2027-03-15").ferme).toBe("");
    expect(le("2027-03-20").ferme).toBe("la fête de l'Indépendance");
    expect(le("2027-03-10", "2027-03-01", { statut: "confirmee", delai: null }).ferme).toBe("Aïd el-Fitr");
    // Un jour ordinaire, une échéance passée ou sans date, une base d'avant : rien.
    for (const e of [le("2027-03-11"), le("2027-03-10", "2027-03-11"), le(null), etatEcheance(c({ echeance_le: "2027-03-10" }), "2027-03-01"), le("2027-03-20", "2027-03-01", {}, { feries: false, fermes: "" })]) expect(e).not.toHaveProperty("ferme");
    expect([ditFerme("Aïd el-Fitr"), ditFerme("")]).toEqual(["jour sans livraison : Aïd el-Fitr", "jour sans livraison"]);
    expect(ditEcheanceFermee("2027-03-10", "Aïd el-Fitr")).toBe("Le 10 mars 2027 est un de vos jours sans livraison (Aïd el-Fitr). S'il passe vous régler, convenez d'un autre jour.");
    expect(ditEcheanceFermee("2027-03-15", "")).toStartWith("Le 15 mars 2027 est un de vos jours sans livraison. ");
  });
  test("pas encore livrée : les jours ne courent pas", () => {
    expect(etatEcheance(c({ statut: "expediee" }), jour)).toEqual({ ton: "attente", texte: "Pas encore livrée · due 30 jours après" });
    expect(etatEcheance(c({ statut: "confirmee", delai: 0, echeance_le: null }), jour).texte).toBe("Pas encore livrée · due à la livraison");
    expect(etatEcheance(c({ statut: "confirmee", delai: null, echeance_le: "2027-01-22" }), jour).texte).toBe("Pas encore livrée · due le 22 janvier 2027");
    for (const t of ["retard", "bientot", "loin", "attente"] as const) expect(CLASSES_ECHEANCE[t]).toStartWith("ui-etat");
  });
  test("par date : en retard, la semaine, le mois, plus tard, pas livrées ; les vides ne s'affichent pas", () => {
    const client = (nom: string, commandes: CommandeDue[]): ClientQuiDoit => ({ client_id: nom, nom, raison_sociale: null, telephone: "", du_millimes: 0, retard_millimes: 0, commandes });
    const t = parDate([
      client("Bâtiplus", [c({ numero: "A", echeance_le: "2026-12-20" }), c({ numero: "B", echeance_le: "2026-12-10" }), c({ numero: "C", echeance_le: "2027-06-01" })]),
      client("Moez", [c({ numero: "D", echeance_le: null, reste_millimes: 50 }), c({ numero: "E", statut: "confirmee", echeance_le: null }), c({ numero: "F", echeance_le: "2027-01-10" })]),
    ], jour);
    expect(t.map((x) => [x.cle, x.total, x.commandes.map((y) => y.numero).join()])).toEqual([["retard", 200, "B,A"], ["maintenant", 50, "D"], ["mois", 100, "F"], ["loin", 100, "C"], ["attente", 100, "E"]]);
    expect(t[1].commandes[0].client.nom).toBe("Moez");
    // Livrée, sans date convenue : juste après ce qui est en retard, pas « Dans les 7 jours ».
    expect(t.map((x) => x.titre).slice(0, 2)).toEqual(["En retard", "À régler maintenant"]);
    expect(parDate([client("X", [c({ numero: "G", echeance_le: "2027-06-01" }), c({ numero: "H", echeance_le: "2027-05-01" }), c({ numero: "I", statut: "confirmee", echeance_le: null }), c({ numero: "J", statut: "confirmee", echeance_le: null })])], jour).map((x) => x.commandes.map((y) => y.numero).join())).toEqual(["H,G", "I,J"]);
  });
  const m = (x: number) => String(x);
  const fin = "Si c'est déjà fait, dites-nous la date et le numéro du chèque ou du virement. Merci.";
  test("ce qui est en retard se rappelle, le reste non (alpha, Mourad N089)", () => {
    const tard = c({ retard_jours: 6, echeance_le: "2027-02-02" }), loin = c({ numero: "K-2", reste_millimes: 972, echeance_le: "2027-03-10" });
    expect(aLuiEcrire([tard, loin, c({ numero: "K-3", statut: "expediee" })])).toEqual({ retard: true, bouton: "Lui rappeler ce qui est en retard", commandes: [tard] });
    expect(messageRappel("Khelil", "Walid", [tard], m)).toBe(`Bonjour Walid, ici Khelil. Sauf erreur de notre part, il reste 100 TND à régler pour la commande K-1, attendus le 2 février 2027. ${fin}`);
    expect(messageRappel("Khelil", "", [tard, c({ numero: "K-4", reste_millimes: 50, echeance_le: "2027-02-05", retard_jours: 3 })], m))
      .toBe(`Bonjour, ici Khelil. Sauf erreur de notre part, il reste 150 TND à régler, dont la date est passée : 100 TND attendus le 2 février 2027 (commande K-1) ; 50 TND attendus le 5 février 2027 (commande K-4). ${fin}`);
  });
  test("rien en retard : chaque montant avec sa date, et on le dit ; Walid ne lit plus « il reste 4 362 »", () => {
    const deux = [c({ numero: "KHE-6", reste_millimes: 3390, echeance_le: "2027-02-17" }), c({ numero: "KHE-12", reste_millimes: 972, echeance_le: "2027-03-10" })];
    expect(aLuiEcrire(deux)).toEqual({ retard: false, bouton: "Lui écrire ses échéances", commandes: deux });
    expect(messageRappel("Khelil", "Walid", deux, m)).toBe("Bonjour Walid, ici Khelil. Pour information, vos prochaines échéances : 3390 TND le 17 février 2027 (commande KHE-6) ; 972 TND le 10 mars 2027 (commande KHE-12). Rien n'est en retard. Merci.");
    expect(aLuiEcrire([c()])?.bouton).toBe("Lui écrire son échéance");
    // Payée d'avance, et le paiement n'est jamais arrivé : aucune date n'a été convenue, ce n'est pas une échéance.
    const sans = [c({ echeance_le: null }), c({ numero: "K-9", echeance_le: null, reste_millimes: 40 })];
    expect(aLuiEcrire(sans)?.bouton).toBe("Lui écrire ce qui reste à régler");
    expect(messageRappel("Khelil", "Nizar", sans.slice(0, 1), m)).toBe("Bonjour Nizar, ici Khelil. Il reste 100 TND à régler pour la commande K-1. Si c'est déjà fait, dites-nous la date. Merci.");
    expect(messageRappel("Khelil", "Nizar", sans, m)).toContain("Il reste 100 TND à régler pour la commande K-1 ; 40 TND à régler pour la commande K-9.");
    expect(messageRappel("Khelil", "Nizar", [c({ echeance_le: "2027-02-17" }), sans[1]], m)).toContain("vos prochaines échéances : 100 TND le 17 février 2027 (commande K-1) ; 40 TND à régler (commande K-9).");
  });
  test("rien de livré : rien à lui écrire", () => {
    expect(aLuiEcrire([c({ statut: "confirmee" })])).toBeNull();
  });
  test("qui accorde, pourquoi on annule, et les mots des refus", () => {
    expect(PEUT_ACCORDER).toEqual(["proprietaire", "admin"]);
    expect(MOTIFS_ANNULATION.map((x) => x.cle)).toEqual(["impaye", "erreur", "rendu"]);
    expect(messageReglement("montant", "x")).toBe("Le montant reçu est illisible : écrivez par exemple 1 250,000.");
    expect(messageReglement("trop", "Il ne doit que 100,000 TND")).toBe("Il ne doit que 100,000 TND.");
    expect(messageReglement(undefined, "")).toBe("L'enregistrement a échoué.");
  });
});

describe("le lien d'un devis", () => {
  test("soixante-quatre signes, rien d'autre", () => {
    expect(JETON_DEVIS.test("a".repeat(64))).toBe(true);
    expect(JETON_DEVIS.test("DEV-00001")).toBe(false);
    expect(STATUTS_LIEN.expire).toBe(410);
  });
  test("un devis qui finit le dit, avec le même mot des deux côtés", () => {
    const le = new Date("2026-12-23T23:30:00Z"); // (le 24 à Tunis)
    expect(finProche("2026-12-24", le)).toBe("aujourd'hui");
    expect(finProche("2026-12-25", le)).toBe("demain");
    expect(finProche("2026-12-26", le)).toBe("après-demain");
    expect(finProche("2026-12-27", le)).toBeNull();
    expect(finProche("2026-12-20", le)).toBeNull();
    expect(finProche(null)).toBeNull();
    expect(finProche("2020-01-01")).toBeNull();
  });
  test("son adresse est sa clé : elle ne part ni aux mesures ni au journal des erreurs", () => {
    expect(pagePrivee("/devis/abc")).toBe(true);
    expect(pagePrivee("/devis")).toBe(false);
    expect(pagePrivee("/devis/")).toBe(false);
    expect(pagePrivee("/produit/devis/abc")).toBe(false);
    expect(cheminSansCle("/devis/abc")).toBe("/devis/…");
    expect(cheminSansCle("/_b/khelil/devis/abc/accepter")).toBe("/_b/khelil/devis/…/accepter");
    expect(cheminSansCle("/catalogue?x=1")).toBe("/catalogue?x=1");
  });
});

describe("ce que le client lit de son devis et de son règlement", () => {
  test("une date de fin, une pièce à recevoir, une échéance : dites quand on les connaît", () => {
    expect(t.commande.reglementConvenuTexte("par chèque, 30 jours après la livraison", false)).toBe("Vous réglez par chèque, 30 jours après la livraison. Rien à payer au livreur.");
    expect(t.commande.reglementConvenuTexte("par virement, le 22 janvier 2027", true)).toBe("Vous réglez par virement, le 22 janvier 2027. Rien à payer au comptoir.");
    expect(t.commande.suiteReglementTexte("106,000 TND", "par chèque, 30 jours après la livraison")).toBe("Vous réglez 106,000 TND à la boutique, par chèque, 30 jours après la livraison.");
    expect(t.lienDevis.fin("demain")).toBe("Il expire demain.");
    expect(t.lienDevis.aVenir("5 janvier")).toContain("vers le 5 janvier : vous pouvez accepter dès maintenant");
    expect(t.lienDevis.aVenir(null)).toContain("Une partie des articles est à recevoir : vous pouvez accepter");
    expect(t.lienDevis.expireTexte("22 décembre 2026")).toBe("Ses prix valaient jusqu'au 22 décembre 2026. Demandez à la boutique de vous le renvoyer.");
    expect(t.lienDevis.accepteTexte("K-1")).toContain("C'est la commande K-1.");
    expect(t.lienDevis.regleComment("par chèque")).toBe("Vous réglez par chèque.");
    expect(t.lienDevis.titre("Khelil")).toBe("Votre devis de Khelil");
    expect([t.devis.faitLe("22 décembre"), t.devis.expire("demain")]).toEqual(["Fait par la boutique le 22 décembre", "expire demain"]);
    const f = t.feuilleDevis;
    expect([f.titreNumero("DEV-1"), f.le("22 décembre"), f.valable("7 janvier"), f.matricule("1234567/A/M/000"), f.reglement("par chèque, 30 jours après la livraison")])
      .toEqual(["Devis DEV-1", "Le 22 décembre", "Valable jusqu'au 7 janvier", "Matricule fiscal : 1234567/A/M/000", "Règlement par chèque, 30 jours après la livraison."]);
    expect(t.precommande.aRecevoir(3, "5 janvier")).toBe("3 à recevoir, vers le 5 janvier");
    expect(t.precommande.aRecevoir(3, null)).toBe("3 à recevoir");
    expect(t.courrielPro.smsOuvert("Khelil")).toContain("Khelil vous ouvre un compte professionnel.");
    expect(t.lienDevis.chapo("22 décembre")).toContain("valables jusqu'au 22 décembre");
    expect(t.lienDevis.messageWhatsapp("DEV-1")).toContain("DEV-1");
  });
});

// Les e-mails partis seuls se lisent sur la fiche (…_rappel_echeance ; alpha, clients N080).
test("les rappels envoyés, dans l'ordre", () => {
  const r = { evenement: "echeance_bientot" as const, echeance: "2027-03-10", le: "2027-03-05T09:10:00Z" };
  expect(ditRappels([r])).toBe("Échéance rappelée au client par e-mail le 5 mars 2027.");
  expect(ditRappels([r, { ...r, evenement: "echeance_passee", le: "2027-03-11T09:10:00Z" }])).toBe("Échéance rappelée au client par e-mail le 5 mars 2027, puis le 11 mars 2027.");
});

test("un chèque du montant de sa facture, timbre compris : d'où vient le dinar de trop (alpha, Mourad N099, dernier tour)", () => {
  const dit = (...x: Parameters<typeof ditDeTrop>) => ditDeTrop(...x).replace(/[\u00a0\u202f]/g, " ");
  expect(dit(1_000, 972_000, 1_000)).toBe("1,000 TND de trop : le timbre écrit sur sa facture, qui est à votre charge. Notez 972,000.");
  // Deux factures d'avant dans le même chèque ; pas de timbre en plus ; une autre somme.
  expect(dit(2_000, 4_362_000, 2_000)).toContain("Notez 4 362,000.");
  expect(dit(1_000, 972_000, 0)).toBe("1,000 TND de trop");
  expect(dit(28_000, 972_000, 1_000)).toBe("28,000 TND de trop");
});
