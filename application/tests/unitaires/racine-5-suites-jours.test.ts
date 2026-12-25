import { describe, expect, test } from "bun:test";
import { FERIES_FIXES, ecrisFermetures, estFerme, fermetureLe, jourHegire, lisFermetures, periodeClaire, prochainesFetes } from "@/lib/jours";
import { fenetreLivraison } from "@/lib/livraison";
import { motsDIci } from "@/lib/mots-dici";
import { arretDeLEquipe, relancesDites } from "@/lib/console/attente";
import { attendSonColis, boutiqueTarde, ditNonRecue, jourDit, momentDit, phraseAnnulee, phraseChangement, phraseConfirmation, phraseDemande, phraseEcartVersion, phraseFacture, phraseNonLivree, phraseRendu, type DemandeDite } from "@/lib/suites";

/* Ce que le client lit après sa commande (la facture, ce qui a changé, ce qu'il a dit) ; les jours où l'on ne livre
   pas ; et les mots d'ici que la recherche traduit. */

const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("les jours sans livraison", () => {
  test("une ligne par période ; ce qui ne se lit pas ne compte pas", () => {
    expect(lisFermetures("2027-03-10/2027-03-11 Aïd el-Fitr\n2027-08-01/2027-08-01\n2027-08-05/2027-08-01\nn'importe quoi")).toEqual([
      { du: "2027-03-10", au: "2027-03-11", nom: "Aïd el-Fitr" }, { du: "2027-08-01", au: "2027-08-01", nom: null }]);
    expect(lisFermetures(undefined)).toEqual([]);
  });
  test("et le chemin inverse : dans l'ordre, une fois, sans celles qui sont passées", () => {
    const l = lisFermetures("2027-08-01/2027-08-01\n2027-03-10/2027-03-11 Aïd el-Fitr\n2027-08-01/2027-08-01\n2026-01-01/2026-01-02 Passé\n2027-08-01/2027-08-15 Congés");
    expect(ecrisFermetures(l, "2026-12-28")).toBe("2027-03-10/2027-03-11 Aïd el-Fitr\n2027-08-01/2027-08-01\n2027-08-01/2027-08-15 Congés");
  });
  test("fermé : une fête fixe si la boutique les garde, ses propres jours toujours", () => {
    const j = { feries: true, fermetures: lisFermetures("2027-03-10/2027-03-11") };
    expect([estFerme(j, "2027-01-01"), estFerme(j, "2027-03-11"), estFerme(j, "2027-03-12"), estFerme({ ...j, feries: false }, "2027-01-01")]).toEqual([true, true, false, false]);
    expect(FERIES_FIXES.size).toBe(8);
  });
  test("et pourquoi : le nom donné, la fête fixe, ou rien de dit ; un jour ordinaire, null", () => {
    const j = { feries: true, fermetures: lisFermetures("2027-03-09/2027-03-10 Aïd el-Fitr\n2027-08-01/2027-08-15") };
    expect(["2027-03-09", "2027-03-10", "2027-08-02", "2027-03-11"].map((d) => fermetureLe(j, d))).toEqual(["Aïd el-Fitr", "Aïd el-Fitr", "", null]);
    expect(fermetureLe(j, "2027-01-01")).toBe(FERIES_FIXES.get("01-01")!);
    expect(fermetureLe({ ...j, feries: false }, "2027-01-01")).toBeNull();
  });
  test("la date promise saute le 1er janvier (alpha, nadia N054)", () => {
    const f = (feries: boolean) => fenetreLivraison(1, 2, new Date("2026-12-31T09:00:00Z"), { feries, fermetures: [] }).du.toISOString().slice(0, 10);
    expect([f(false), f(true)]).toEqual(["2027-01-01", "2027-01-04"]);
  });
  test("les fêtes de la lune, proposées : quatre dans l'année, à leur durée", () => {
    const fetes = prochainesFetes(new Date("2026-12-28T10:00:00Z"));
    expect(fetes.map((x) => x.nom)).toEqual(["Aïd el-Fitr", "Aïd el-Idha", "Nouvel An de l'hégire", "Mouled"]);
    expect(fetes[0].du.startsWith("2027-03")).toBe(true);
    expect(fetes[0].au > fetes[0].du && fetes[3].au === fetes[3].du).toBe(true);
    expect(prochainesFetes(new Date("2026-12-28T10:00:00Z"), 1)).toHaveLength(1);
    // Un serveur qui ne connaît pas ce calendrier ne propose rien, plutôt qu'une date fausse.
    expect(prochainesFetes(new Date(), 4, () => null)).toEqual([]);
  });
  test("le jour de l'hégire", () => {
    const h = jourHegire(new Date("2027-01-15T12:00:00Z"));
    expect(h && h.mois >= 1 && h.mois <= 12 && h.jour >= 1 && h.jour <= 30).toBe(true);
    const vrai = Intl.DateTimeFormat.prototype.resolvedOptions;
    Intl.DateTimeFormat.prototype.resolvedOptions = function () { return { ...vrai.call(this), calendar: "gregory" }; };
    try { expect(jourHegire(new Date())).toBeNull(); } finally { Intl.DateTimeFormat.prototype.resolvedOptions = vrai; }
  });
  test("dits en clair", () => {
    expect(periodeClaire({ du: "2027-03-10", au: "2027-03-10" })).toBe("mer. 10 mars 2027");
    expect(periodeClaire({ du: "2027-03-10", au: "2027-03-11" })).toBe("du mer. 10 mars 2027 au jeu. 11 mars 2027");
  });
});

describe("ce que le client lit sous sa commande", () => {
  test("la boutique tarde : relancée, puis annulable par le client (…_relance_boutique)", () => {
    const relance: DemandeDite = { genre: "relance", message: null, cree_le: "2027-01-04T08:00:00Z", traitee_le: null, issue: null, reponse: null, piece: null, voulue: null, echange: null };
    expect(phraseDemande(relance, "2027-01-05T08:05:00Z")).toBe("Le 4 janvier, vous avez relancé la boutique. Sans réponse de sa part, vous pourrez annuler vous-même à partir du 5 janvier à 9 h 05.");
    expect(phraseDemande(relance, "ici")).toBe("Le 4 janvier, vous avez relancé la boutique. La boutique ne vous a pas répondu : vous pouvez l'annuler vous-même.");
    // Sans compte, il ne l'annule plus lui-même : il le demande (clients N062).
    expect(phraseDemande(relance, "ici", false)).toBe("Le 4 janvier, vous avez relancé la boutique. La boutique ne vous a pas répondu : vous pouvez demander l'annulation.");
    expect(phraseDemande(relance)).toBe("Le 4 janvier, vous avez relancé la boutique. La boutique ne vous a pas encore répondu.");
    expect(phraseDemande({ ...relance, traitee_le: "2027-01-04T12:00:00Z" }, null)).toBe("Le 4 janvier, vous avez relancé la boutique.");
    expect(momentDit("2027-01-01T08:00:00Z")).toBe("1er janvier à 9 h");
    expect(boutiqueTarde({ peut_dire: ["relance"] })).toBe(true);
    expect(boutiqueTarde({ peut_dire: [], demandes: [relance] })).toBe(true);
    expect(boutiqueTarde({ peut_dire: ["retard"], demandes: [{ ...relance, traitee_le: "2027-01-04T12:00:00Z" }] })).toBe(false);
    expect(boutiqueTarde({})).toBe(false);
  });
  test("notée livrée, dite non reçue : on ne le remercie pas de sa confiance (bêta, Hajer H023)", () => {
    const dite: DemandeDite = { genre: "non_recue", message: null, cree_le: "2027-01-06T08:00:00Z", traitee_le: null, issue: null, reponse: null, piece: null, voulue: null, echange: null };
    const livree = { statut: "livree", livree_le: "2027-01-05T10:00:00Z" };
    expect(ditNonRecue({ ...livree, demandes: [dite] })).toBe(true);
    expect(attendSonColis({ ...livree, demandes: [dite] })).toBe(true);
    // La boutique a répondu : les délais et l'avis reviennent, la phrase reste.
    const repondue = { ...dite, traitee_le: "2027-01-06T12:00:00Z" };
    expect(ditNonRecue({ ...livree, demandes: [repondue] })).toBe(true);
    expect(attendSonColis({ ...livree, demandes: [repondue] })).toBe(false);
    // Relivrée depuis, ou repartie : ce qu'il avait dit ne vaut plus.
    expect(ditNonRecue({ statut: "livree", livree_le: "2027-01-08T10:00:00Z", demandes: [dite] })).toBe(false);
    expect(ditNonRecue({ statut: "expediee", livree_le: null, demandes: [dite] })).toBe(false);
    expect(ditNonRecue(livree)).toBe(false);
  });
  test("la console dit combien de clients relancent", () => {
    expect(relancesDites({ relances: 1 })).toBe("1 client relance");
    expect(relancesDites({ relances: 3 })).toBe("3 clients relancent");
    expect(relancesDites({ relances: 0 })).toBeNull();
    expect(relancesDites({})).toBeNull();
    const maintenant = new Date("2027-01-04T10:00:00Z").getTime();
    expect(arretDeLEquipe({ a_confirmer: 4, attente_depuis: "2026-12-23T09:00:00Z", relances: 2 }, maintenant)).toBe("4 commandes à confirmer depuis 12 jours, 2 clients relancent. Son équipe n'a encore traité aucune commande");
  });
  test("la facture : demandée, faite, remise", () => {
    expect(phraseFacture({ societe: "Bâtiplus", numero: null, remise_le: null })).toBe("Facture demandée au nom de Bâtiplus : la boutique vous la remet.");
    expect(phraseFacture({ societe: "Bâtiplus", numero: "F-12", remise_le: null })).toBe("Facture n° F-12, au nom de Bâtiplus : la boutique vous la remet.");
    expect(phraseFacture({ societe: "Bâtiplus", numero: "F-12", remise_le: "2027-01-01T10:00:00Z" })).toBe("Facture n° F-12 au nom de Bâtiplus, remise le 1er janvier.");
    expect(phraseFacture({ societe: "Bâtiplus", numero: null, remise_le: "2026-12-28T10:00:00Z" })).toBe("Facture au nom de Bâtiplus, remise le 28 décembre.");
    expect(jourDit("2026-12-28T23:30:00Z")).toBe("29 décembre");
  });
  test("ce que la boutique a changé : quoi, quand, avant, et le total s'il a bougé", () => {
    const le = "2026-12-28T10:00:00Z";
    expect(clair(phraseChangement({ le, quoi: "adresse", avant: "12 rue de Marseille, Tunis", total_avant: 67_000, total_apres: 64_000 })))
      .toBe("La boutique a changé l'adresse le 28 décembre. Avant : 12 rue de Marseille, Tunis. Total : 67,000 TND, maintenant 64,000 TND.");
    expect(phraseChangement({ le, quoi: "magasin", total_avant: 1, total_apres: 1 })).toBe("La boutique a changé le magasin de retrait le 28 décembre.");
    expect(phraseChangement({ le, quoi: "articles" })).toBe("La boutique a changé les articles le 28 décembre.");
    expect(clair(phraseChangement({ le, quoi: "prix", avant: "livraison 8,000 TND", apres: "livraison offerte", total_avant: 98_000, total_apres: 90_000 })))
      .toBe("La boutique a changé le prix le 28 décembre. Avant : livraison 8,000 TND. Maintenant : livraison offerte. Total : 98,000 TND, maintenant 90,000 TND.");
  });
  test("ce qu'elle porte maintenant, et si c'est lui qui l'a corrigée (bêta, Hajer H021, H007)", () => {
    const le = "2026-12-28T10:00:00Z";
    expect(phraseChangement({ le, quoi: "adresse", par: "client", avant: "1 rue de Rome, Tunis", apres: "3 rue de Rome, Tunis" }))
      .toBe("L'adresse a été corrigée le 28 décembre, à votre demande. Avant : 1 rue de Rome, Tunis. Maintenant : 3 rue de Rome, Tunis.");
    expect(phraseChangement({ le, quoi: "contact", apres: "Hajer, +216 98 204 517" })).toBe("La boutique a corrigé le nom ou le téléphone le 28 décembre. Maintenant : Hajer, +216 98 204 517.");
    // Un genre que lui ne corrige pas : la phrase de la boutique, jamais un trou.
    // À retirer au magasin, finalement livrée (…_finalement_a_livrer) : ce qui l'attend.
    expect(clair(phraseChangement({ le, quoi: "livraison", par: "client", avant: "Retrait au magasin (Nabeul)", apres: "Hammam-Lif, Ben Arous", total_avant: 33_000, total_apres: 41_000 })))
      .toBe("Depuis le 28 décembre, elle vous sera livrée, à votre demande. Avant : Retrait au magasin (Nabeul). Maintenant : Hammam-Lif, Ben Arous. Total : 33,000 TND, maintenant 41,000 TND.");
    expect(phraseChangement({ le, quoi: "livraison" })).toBe("Depuis le 28 décembre, elle vous sera livrée.");
    expect(phraseChangement({ le, quoi: "articles", par: "client" })).toBe("La boutique a changé les articles le 28 décembre.");
  });
  test("l'écart d'un échange : combien, et par où il revient (bêta, Hajer H025)", () => {
    const r = (mode: string, code: string | null = null) => ({ montant_millimes: 20_000, mode, code });
    expect(clair(phraseRendu(r("especes"), false, false))).toBe("À vous rendre : 20,000 TND, en espèces, par le livreur.");
    expect(clair(phraseRendu(r("especes"), true, true))).toBe("Rendu : 20,000 TND, en espèces, au magasin.");
    expect(clair(phraseRendu(r("virement"), false, false))).toBe("À vous rendre : 20,000 TND, par virement.");
    expect(clair(phraseRendu(r("avoir", "AV-1"), false, true))).toBe("Rendu : 20,000 TND, en avoir (code AV-1).");
    expect(clair(phraseRendu(r("autre"), false, false))).toBe("À vous rendre : 20,000 TND.");
    expect(clair(phraseRendu(r("deduit"), false, true))).toBe("20,000 TND d'écart sont déduits de ce que vous deviez.");
    expect(clair(phraseRendu({ ...r("especes"), deduit_millimes: 5_000 }, false, true))).toBe("5,000 TND d'écart sont déduits de ce que vous deviez. Rendu : 15,000 TND, en espèces, par le livreur.");
  });
  test("ce qu'il a dit, et où ça en est", () => {
    const d = (x: Partial<DemandeDite>): string => phraseDemande({ genre: "retard", message: null, cree_le: "2026-12-28T10:00:00Z", traitee_le: null, issue: null, reponse: null, piece: null, voulue: null, echange: null, ...x });
    const fait = "2026-12-29T10:00:00Z";
    expect(d({})).toBe("Le 28 décembre, vous avez dit que ce colis tarde. La boutique ne vous a pas encore répondu.");
    expect(d({ genre: "message" })).toBe("Le 28 décembre, vous avez écrit à la boutique. Elle ne l'a pas encore lu.");
    expect(d({ genre: "message", traitee_le: fait })).toBe("Le 28 décembre, vous avez écrit à la boutique.");
    expect(d({ genre: "correction", traitee_le: fait })).toBe("Le 28 décembre, vous avez corrigé votre commande.");
    expect(d({ genre: "non_recue", traitee_le: fait })).toBe("Le 28 décembre, vous avez dit ne pas avoir reçu ce colis.");
    expect(d({ genre: "plus_voulue" })).toBe("Le 28 décembre, vous avez dit que vous n'en voulez plus. La boutique ne vous a pas encore répondu.");
    const e = { genre: "echange", piece: "Blazer · 40", voulue: "38" } as const;
    expect(d(e)).toBe("Le 28 décembre, vous avez demandé un échange : Blazer · 40, contre 38. La boutique ne vous a pas encore répondu.");
    expect(d({ ...e, traitee_le: fait, issue: "acceptee", echange: "SEL-9" })).toEndWith("C'est accepté : suivez-le sous le numéro SEL-9.");
    expect(d({ ...e, traitee_le: fait, issue: "acceptee" })).toEndWith("C'est accepté.");
    expect(d({ ...e, traitee_le: fait, issue: "refusee" })).toEndWith("La boutique n'a pas pu l'accepter.");
    expect(d({ genre: "echange", traitee_le: fait })).toBe("Le 28 décembre, vous avez demandé un échange : .");
  });
  test("confirmée comment, sans reproche (alpha, clients N072)", () => {
    const le = "2027-01-12T09:00:00Z";
    expect(phraseConfirmation({ par: "appel", le })).toBe("Confirmée par téléphone le 12 janvier.");
    expect(phraseConfirmation({ par: "whatsapp", le })).toBe("Confirmée sur WhatsApp le 12 janvier.");
    expect(phraseConfirmation({ par: "sms", le })).toBe("Confirmée par SMS le 12 janvier.");
    expect(phraseConfirmation({ par: null, le })).toBe("Expédiée sans appel, le 12 janvier.");
    expect(phraseConfirmation({ par: null, le }, true)).toBe("Préparée sans appel, le 12 janvier.");
    expect(phraseConfirmation({ par: "appel", le }, true)).toBe("Confirmée par téléphone le 12 janvier.");
    expect(phraseConfirmation({ par: "pigeon", le })).toBeNull();
  });
  test("pas livrée : ce qui s'est passé, où est le colis, ce qu'il doit (alpha, clients N066)", () => {
    expect(phraseNonLivree({ refus_origine: "client" })).toBe("Vous l'avez refusée à la remise. Le colis retourne à la boutique. Vous ne devez rien.");
    expect(phraseNonLivree({ refus_origine: "injoignable", colis_revenu: true })).toBe("Le livreur n'a pas pu vous joindre. Le colis est revenu à la boutique. Vous ne devez rien.");
    expect(phraseNonLivree({ refus_origine: "un mot de demain" })).toStartWith("Elle n'a pas été livrée.");
    expect(phraseNonLivree({ refus_origine: "livreur", colis_perdu: true })).toBe("Le livreur a perdu votre colis : vous n'avez rien à payer. La boutique vous propose la suite.");
    expect(phraseNonLivree({ refus_origine: "client", colis_perdu: true })).toBe("Vous l'avez refusée à la remise. Vous ne devez rien.");
    // Payée en ligne : ce que devient son argent, tant que rien n'est rendu.
    expect(phraseNonLivree({ refus_origine: "livreur", payee_en_ligne: true })).toEndWith("Elle est déjà payée : la boutique vous la renvoie, ou vous rembourse.");
    expect(phraseNonLivree({ refus_origine: "client", payee_en_ligne: true })).toEndWith("Elle est déjà payée : demandez à la boutique quand elle vous rembourse.");
    expect(phraseNonLivree({ refus_origine: "client", payee_en_ligne: true, remboursements: [{}] })).toBe("Vous l'avez refusée à la remise. Le colis retourne à la boutique.");
    // Un règlement noté (acompte, virement) : sa ligne le dit, on ne jure pas « rien ».
    expect(phraseNonLivree({ refus_origine: "client", reglement: {} })).not.toContain("Vous ne devez rien");
  });
  test("annulée : avant son départ, ou après", () => {
    const le = "2027-01-22T09:00:00Z";
    expect(phraseAnnulee({ annulee_le: le }, { par: "boutique", motif: "Rupture" })).toContain("22 janvier");
    expect(phraseAnnulee({ annulee_le: le }, { par: "client" })).toContain("22 janvier");
    expect(phraseAnnulee({ annulee_le: le, payee_en_ligne: true }, { par: "appel" })).toStartWith("Annulée le 22 janvier, comme convenu au téléphone");
    const partie = (cause: string | null, plus = {}, a = {}) => phraseAnnulee({ annulee_le: le, ...plus }, { par: "boutique", partie: true, cause, ...a });
    expect(partie("jamais_arrivee")).toBe("Annulée le 22 janvier : le colis n'est jamais arrivé. Vous ne devez rien. Si le colis arrive quand même, refusez-le.");
    expect(partie("perdue")).toBe("Annulée le 22 janvier : le colis s'est perdu ou abîmé en route. Vous ne devez rien.");
    expect(partie("plus_voulue")).toStartWith("Annulée le 22 janvier, comme vous l'avez demandé.");
    // La phrase dit déjà pourquoi : le motif de la boutique ne le répète pas.
    expect(partie("jamais_arrivee", {}, { motif: "Le colis n'est jamais arrivé" })).toBe(partie("jamais_arrivee"));
    expect(partie("plus_voulue", {}, { motif: "Annulée à la demande du client, avant la livraison" })).toBe(partie("plus_voulue"));
    expect(partie(null, {}, { motif: "Client injoignable." })).toBe("La boutique l'a annulée le 22 janvier, après son départ. Vous ne devez rien. Si le colis arrive quand même, refusez-le. Motif : Client injoignable.");
    expect(partie("un mot de demain", { annulee_le: null })).toStartWith("La boutique l'a annulée, après son départ.");
    expect(partie("perdue", { payee_en_ligne: true })).toEndWith("Elle est déjà payée : la boutique vous rembourse.");
    expect(partie("perdue", { payee_en_ligne: true, remboursements: [{}] })).toBe("Annulée le 22 janvier : le colis s'est perdu ou abîmé en route.");
    expect(partie("perdue", { reglement: {} })).toBe("Annulée le 22 janvier : le colis s'est perdu ou abîmé en route.");
    // Une avance déjà réglée lui revient, qu'elle soit partie ou non ; revenue à la boutique, rien n'arrivera plus.
    expect(partie("plus_voulue", { reglement: { regle_millimes: 20_000 } }, { par: "demande", revenu: true }).replace(/[\u00a0\u202f]/g, " ")).toBe("Annulée le 22 janvier, comme vous l'avez demandé. Vous aviez déjà réglé 20,000 TND : la boutique vous rend cet argent.");
    expect(partie("plus_voulue", { reglement: { regle_millimes: 0 } })).toContain("Vous ne devez rien.");
    expect(partie("perdue", {}, { motif: "Aramex ne le retrouve pas" })).toEndWith("Motif : Aramex ne le retrouve pas.");
    expect(partie("perdue", {}, { motif: "Le colis s'est perdu ou abîmé en route" })).toBe(partie("perdue"));
    expect(phraseAnnulee({ annulee_le: le, reglement: { regle_millimes: 20_000 } }, { par: "demande" }).replace(/[\u00a0\u202f]/g, " ")).toBe("Annulée le 22 janvier, à votre demande : elle ne vous sera pas livrée. Vous aviez déjà réglé 20,000 TND : la boutique vous rend cet argent.");
  });
  test("avant de demander un échange, ce que coûte l'autre version (bêta, Hajer H024)", () => {
    const e = (ecart: number | undefined, quantite = 1) => { const x = phraseEcartVersion(ecart, quantite); return x && clair(x); };
    expect(e(undefined)).toBeNull();
    expect(e(0, 3)).toBe("Même prix.");
    expect(e(15_000, 2)).toBe("30,000 TND de plus, à payer à la remise de la nouvelle pièce.");
    expect(e(-10_000, 2)).toBe("20,000 TND de moins : la boutique vous dit comment elle vous les rend.");
    // Il règle plus tard : rien ne se paie à la remise, et l'écart se déduit de ce qu'il doit (relecture de la facture simple).
    expect(clair(phraseEcartVersion(43_000, 1, 107_000)!)).toBe("43,000 TND de plus, à régler comme votre commande.");
    expect(clair(phraseEcartVersion(-57_000, 1, 107_000)!)).toBe("57,000 TND de moins, déduits de ce qui vous reste à régler.");
    expect(clair(phraseEcartVersion(-57_000, 1, 0)!)).toBe("57,000 TND de moins : la boutique vous dit comment elle vous les rend.");
  });
});

describe("les mots d'ici, quand la recherche n'a rien trouvé", () => {
  test("le mot des boutiques, du plus proche au moins proche (alpha, clients N011)", () => {
    expect(motsDIci("trolley")).toEqual(["valise"]);
    expect(motsDIci("Buisness")).toEqual(["business"]);
    expect(motsDIci("valise buisness noire")).toEqual(["valise business noire"]);
    expect(motsDIci("شنطة")).toEqual(["حقيبة", "valise", "sac"]);
    expect(motsDIci("الشنطه")).toEqual(["حقيبة", "valise", "sac"]);
  });
  test("un mot inconnu ne se devine pas", () => {
    expect(motsDIci("valise")).toEqual([]);
    expect(motsDIci("")).toEqual([]);
  });
});
