import { afterAll, describe, expect, test } from "bun:test";
import { etatVitrineFermee } from "@/lib/boutique-fermee";
import type { CommandeSuivie } from "@/lib/commande";
import { fr } from "@/lib/i18n/fr";
import type { EtatPaiement } from "@/lib/page-de-fin";
import { aVerse, motifDit, phraseAnnulee, phraseArgent, phraseAvoir, phraseEtat, phraseNonLivree, phraseSIlArrive, statutDit, type AnnulationDite, type CommandeEnEtat } from "@/lib/suites";

/* Ce que lit le client une fois sa commande finie : annulée, revenue, perdue, remboursée. Une même commande se raconte
   de la même façon partout (relecture du 25/12/2026, quatorze constats) : l'argent déjà versé n'est jamais passé sous
   silence, un colis reçu par quelqu'un d'autre n'est pas annoncé à l'acheteur, et la page de fin ne contredit plus l'état. */

// lib/catalogue ouvre le client Supabase au chargement : aucune base n'est lue ici.
const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { pageDeFin } = await import("@/lib/page-de-fin");
afterAll(() => {
  for (const k of ENV) if (envAvant[k] === undefined) delete process.env[k];
});

const clair = (s: string | null | undefined) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");
const LE = "2026-12-25T09:00:00Z";
const annulee = (plus: Partial<AnnulationDite> = {}): AnnulationDite => ({ par: "boutique", motif: null, ...plus });

describe("l'argent déjà versé : une seule règle", () => {
  const voix = { payee: "PAYEE", regle: (m: string) => `REGLE ${m}`, reste: (tout: string, rendu: string) => `RESTE ${tout} ${rendu}` };
  const dit = (c: Parameters<typeof phraseArgent>[0], rien: string | null = "RIEN") => { const p = phraseArgent(c, voix, rien); return p === null ? null : clair(p); };
  test("payée en ligne, réglée d'avance, déjà rendue : chacune sa phrase", () => {
    expect(dit({ payee_en_ligne: true })).toBe("PAYEE");
    expect(dit({ reglement: { regle_millimes: 40_000 } })).toBe("REGLE 40,000 TND");
    expect(dit({ remboursee: true })).toBe("Votre paiement en ligne vous a été remboursé.");
    expect(dit({ avance_rendue_millimes: 40_000 })).toBe("Les 40,000 TND que vous aviez réglés vous ont été rendus.");
    expect(dit({ reglement: { regle_millimes: 30_000 }, avance_rendue_millimes: 10_000 })).toBe("RESTE 40,000 TND 10,000 TND");
  });
  test("« rien à payer » seulement à qui n'a rien versé, et quand on le sait", () => {
    expect(dit({})).toBe("RIEN");
    expect(dit({ reglement: { regle_millimes: 0 } })).toBe("RIEN");
    expect(dit({}, null)).toBeNull();
    expect(dit({ reglement: {} })).toBeNull();
    // Ses remboursements sont listés sous la commande.
    expect(dit({ payee_en_ligne: true, remboursements: [{}] })).toBeNull();
  });
  test("a-t-il versé quelque chose ?", () => {
    expect([{}, { reglement: { regle_millimes: 0 } }, { payee_en_ligne: true }, { remboursee: true }, { reglement: { regle_millimes: 1 } }, { avance_rendue_millimes: 1 }].map(aVerse)).toEqual([false, false, true, true, true, true]);
  });
});

describe("son avoir (constat 12)", () => {
  test("revenu dessus : combien, et lequel dans son compte ; sans le code au suivi", () => {
    expect(clair(phraseAvoir({ avoir_revenu_millimes: 107_000, code_promo: "AVOIR-7K2" }))).toBe("Les 107,000 TND de votre avoir AVOIR-7K2 sont revenus dessus : vous pouvez les dépenser à nouveau.");
    expect(clair(phraseAvoir({ avoir_revenu_millimes: 107_000 }))).toBe("Les 107,000 TND de votre avoir sont revenus dessus : vous pouvez les dépenser à nouveau.");
  });
  test("passé de date : on ne lui promet pas qu'il se dépense", () => {
    expect(clair(phraseAvoir({ avoir_revenu_millimes: 107_000, avoir_arrete: true }))).toBe("Les 107,000 TND de votre avoir sont revenus dessus, mais il n'est plus valable : demandez à la boutique.");
  });
  test("un code promo n'est pas un avoir : rien", () => {
    expect(phraseAvoir({ code_promo: "ETE10" })).toBeNull();
    expect(phraseAvoir({ avoir_revenu_millimes: 0, code_promo: "ETE10" })).toBeNull();
  });
  test("annulée ou perdue, la phrase est là", () => {
    const avoir = { avoir_revenu_millimes: 107_000, code_promo: "AVOIR-7K2" };
    expect(clair(phraseAnnulee(avoir, annulee()))).toContain("votre avoir AVOIR-7K2 sont revenus dessus");
    expect(clair(phraseNonLivree({ ...avoir, refus_origine: "livreur", colis_perdu: true }))).toContain("votre avoir AVOIR-7K2 sont revenus dessus");
    expect(clair(phraseNonLivree({ ...avoir, refus_origine: "livreur" }))).toContain("Vous ne devez rien. Les 107,000 TND de votre avoir AVOIR-7K2");
  });
});

describe("pas livrée (constats 2, 3, 8, 9)", () => {
  const lit = (c: Parameters<typeof phraseNonLivree>[0]) => clair(phraseNonLivree(c));
  const regle = { reglement: { regle_millimes: 40_000 } };
  test("perdue : payée en ligne, réglée d'avance ou remboursée, on ne dit pas « rien à payer »", () => {
    const perdu = { refus_origine: "livreur", colis_perdu: true };
    expect(lit(perdu)).toBe("Le livreur a perdu votre colis : vous n'avez rien à payer. La boutique vous propose la suite.");
    expect(lit({ ...perdu, payee_en_ligne: true })).toBe("Le livreur a perdu votre colis. Il est déjà payé : la boutique vous le remplace, ou vous rembourse.");
    expect(lit({ ...perdu, ...regle })).toBe("Le livreur a perdu votre colis. Vous aviez déjà réglé 40,000 TND : la boutique vous le remplace, ou vous rend cet argent.");
    expect(lit({ ...perdu, remboursee: true })).toBe("Le livreur a perdu votre colis. Votre paiement en ligne vous a été remboursé.");
    expect(lit({ ...perdu, avance_rendue_millimes: 40_000 })).toBe("Le livreur a perdu votre colis. Les 40,000 TND que vous aviez réglés vous ont été rendus.");
    expect(lit({ ...perdu, ...regle, avance_rendue_millimes: 60_000 })).toBe("Le livreur a perdu votre colis. Sur les 100,000 TND que vous aviez réglés, 60,000 TND vous ont été rendus : la boutique vous rend le reste.");
  });
  test("refusée par lui : son avance, et où est le colis", () => {
    expect(lit({ refus_origine: "client", ...regle })).toBe("Vous l'avez refusée à la remise. Le colis retourne à la boutique. Vous aviez déjà réglé 40,000 TND : demandez à la boutique quand elle vous rend cet argent.");
    expect(lit({ refus_origine: "client", payee_en_ligne: true, colis_revenu: true })).toBe("Vous l'avez refusée à la remise. Le colis est revenu à la boutique. Elle est déjà payée : demandez à la boutique quand elle vous rembourse.");
    expect(lit({ refus_origine: "client", colis_perdu: true, ...regle, avance_rendue_millimes: 10_000 })).toBe("Vous l'avez refusée à la remise. Sur les 50,000 TND que vous aviez réglés, 10,000 TND vous ont été rendus : demandez à la boutique quand elle vous rend le reste.");
  });
  test("pas remise : renvoyée, ou l'argent rendu", () => {
    expect(lit({ refus_origine: "injoignable", ...regle })).toEndWith("Vous aviez déjà réglé 40,000 TND : la boutique vous la renvoie, ou vous rend cet argent.");
    expect(lit({ refus_origine: "injoignable", payee_en_ligne: true })).toEndWith("Elle est déjà payée : la boutique vous la renvoie, ou vous rembourse.");
    expect(lit({ refus_origine: "injoignable", ...regle, avance_rendue_millimes: 10_000 })).toEndWith("10,000 TND vous ont été rendus : la boutique vous rend le reste.");
    expect(lit({ refus_origine: "motif d'ailleurs" })).toStartWith(fr.compte.etatRefus.autre!);
  });
  test("jamais retirée au magasin : ce que devient ce qu'il avait payé, et rien d'autre à qui n'a rien versé", () => {
    const retrait = { mode_livraison: "retrait", refus_origine: "client" };
    expect(lit(retrait)).toBe("Elle n'est plus réservée au magasin.");
    expect(lit({ ...retrait, payee_en_ligne: true })).toBe("Elle n'est plus réservée au magasin. Elle est déjà payée : la boutique vous la remet de côté, ou vous rembourse.");
    expect(lit({ ...retrait, ...regle })).toBe("Elle n'est plus réservée au magasin. Vous aviez déjà réglé 40,000 TND : la boutique vous la remet de côté, ou vous rend cet argent.");
    expect(lit({ ...retrait, ...regle, avance_rendue_millimes: 10_000 })).toEndWith("10,000 TND vous ont été rendus : la boutique vous rend le reste.");
    expect(lit({ ...retrait, avoir_revenu_millimes: 107_000 })).toContain("votre avoir sont revenus dessus");
  });
  test("quelqu'un d'autre recevait : ce n'est pas l'acheteur qui a refusé, ni lui qu'on a cherché", () => {
    expect(lit({ refus_origine: "client", autre_recoit: true })).toStartWith("Elle a été refusée à la remise.");
    expect(lit({ refus_origine: "client", colis_perdu: true, autre_recoit: true })).toStartWith("Elle a été refusée à la remise.");
    expect(lit({ refus_origine: "injoignable", autre_recoit: true, autre_appele: true })).toStartWith("Le livreur n'a pas pu joindre la personne qui reçoit.");
    // Sans son numéro, c'est bien l'acheteur que le livreur a appelé.
    expect(lit({ refus_origine: "injoignable", autre_recoit: true, autre_appele: false })).toStartWith("Le livreur n'a pas pu vous joindre.");
  });
});

describe("annulée (constats 1, 3, 12)", () => {
  const lit = (c: Parameters<typeof phraseAnnulee>[0], a: Partial<AnnulationDite> = {}) => clair(phraseAnnulee({ annulee_le: LE, ...c }, annulee(a)));
  test("payée en ligne puis remboursée : c'est dit, avant comme après le départ", () => {
    expect(lit({ remboursee: true })).toBe("Annulée par la boutique le 25 décembre : elle ne vous sera pas livrée. Votre paiement en ligne vous a été remboursé.");
    expect(lit({ remboursee: true }, { partie: true, cause: "jamais_arrivee" })).toBe("Annulée le 25 décembre : le colis n'est jamais arrivé. Votre paiement en ligne vous a été remboursé. Si le colis arrive quand même, refusez-le.");
  });
  test("une part rendue, l'autre non", () => {
    expect(lit({ reglement: { regle_millimes: 30_000 }, avance_rendue_millimes: 10_000 }, { motif: "Rupture" })).toBe("Annulée par la boutique le 25 décembre : elle ne vous sera pas livrée. Sur les 40,000 TND que vous aviez réglés, 10,000 TND vous ont été rendus : la boutique vous rend le reste. Motif : Rupture.");
  });
  test("par qui : lui, au téléphone, à sa demande, la boutique ou le délai", () => {
    const paye = { payee_en_ligne: true };
    expect(lit(paye, { par: "client" })).toStartWith("Annulée par vous le 25 décembre : elle ne vous sera pas livrée. Vous l'aviez payée en ligne");
    expect(lit(paye, { par: "appel" })).toStartWith("Annulée le 25 décembre, comme convenu au téléphone :");
    expect(lit(paye, { par: "demande" })).toStartWith("Annulée le 25 décembre, à votre demande :");
    expect(lit(paye, { par: "delai" })).toStartWith("Annulée par la boutique le 25 décembre :");
  });
  test("s'il arrive quand même : à refuser, par qui ouvre la porte", () => {
    const route = annulee({ partie: true, cause: "jamais_arrivee" });
    expect(phraseSIlArrive({}, route)).toBe("Si le colis arrive quand même, refusez-le.");
    expect(phraseSIlArrive({ autre_recoit: true }, route)).toBe("Si le colis arrive quand même, la personne qui reçoit doit le refuser : prévenez-la.");
    expect(phraseSIlArrive({}, annulee())).toBeNull();
    expect(phraseSIlArrive({}, annulee({ partie: true, cause: "perdue" }))).toBeNull();
    expect(phraseSIlArrive({}, annulee({ partie: true, cause: "jamais_arrivee", revenu: true }))).toBeNull();
    expect(phraseSIlArrive({}, null)).toBeNull();
    // Dans un SMS : la même chose, plus court.
    expect(phraseSIlArrive({}, route, true)).toBe("Si le colis arrive quand même, refusez-le.");
    expect(phraseSIlArrive({ autre_recoit: true }, route, true)).toBe("Si le colis arrive quand même, faites-le refuser.");
  });
  test("annulée à sa demande, puis perdue par le livreur : elle n'arrivera plus, on ne lui dit plus de la refuser", () => {
    expect(lit({ colis_perdu: true }, { par: "demande", partie: true, cause: "plus_voulue" })).toBe("Annulée le 25 décembre, comme vous l'avez demandé. Vous ne devez rien.");
    expect(lit({ colis_perdu: true, payee_en_ligne: true }, { partie: true, cause: "jamais_arrivee", motif: "Le colis n'est jamais arrivé" })).toBe("Annulée le 25 décembre : le colis n'est jamais arrivé. Elle est déjà payée : la boutique vous rembourse.");
  });
  test("un échange annulé : « Échange annulé » n'est pas un motif, l'équipe n'en a pas donné", () => {
    expect(motifDit(annulee({ motif: "Échange annulé" }))).toBeNull();
    expect(motifDit(annulee({ motif: "Pièce tachée" }))).toBe("Pièce tachée");
    expect(lit({}, { motif: "Échange annulé" })).not.toContain("Motif");
    expect(lit({}, { partie: true, cause: null, motif: "Échange annulé" })).toBe("La boutique l'a annulée le 25 décembre, après son départ. Vous ne devez rien. Si le colis arrive quand même, refusez-le.");
  });
});

const commande = (statut: string, plus: Partial<CommandeEnEtat> = {}): CommandeEnEtat => ({ statut, mode_livraison: "domicile", annulee_le: LE, ...plus });

describe("où en est la commande, la même phrase partout", () => {
  test("en route : le livreur appelle la personne dont il a le numéro (constat 9)", () => {
    expect(phraseEtat(commande("expediee"))).toBe("En route : le livreur vous appelle avant de passer.");
    expect(phraseEtat(commande("expediee", { autre_recoit: true }))).toBe("En route : le livreur vous appelle avant de passer.");
    expect(phraseEtat(commande("expediee", { autre_recoit: true, autre_appele: true }))).toBe("En route : le livreur appelle la personne qui reçoit avant de passer.");
  });
  test("chaque état a la sienne", () => {
    expect(phraseEtat(commande("livree"))).toBe(fr.compte.etat.livree!);
    expect(phraseEtat(commande("livree", { livree_le: LE, demandes: [{ genre: "non_recue", cree_le: "2026-12-26T09:00:00Z" }] as unknown as CommandeEnEtat["demandes"] }))).toBe(fr.compte.etatNonRecue);
    // Dit au suivi, sans se connecter : ce n'est pas forcément lui (clients N079).
    expect(phraseEtat(commande("livree", { livree_le: LE, demandes: [{ genre: "non_recue", voie: "suivi", cree_le: "2026-12-26T09:00:00Z" }] as unknown as CommandeEnEtat["demandes"] }))).toBe("La boutique l'a notée livrée ; au suivi, ce colis a été dit non reçu.");
    expect(phraseEtat(commande("recue", { peut_dire: ["relance"] as unknown as CommandeEnEtat["peut_dire"] }))).toBe(fr.compte.etatTarde.recue!);
    expect(phraseEtat(commande("refusee", { refus_origine: "injoignable" }))).toStartWith("Le livreur n'a pas pu vous joindre.");
    expect(phraseEtat(commande("annulee", { annulation: annulee() }))).toStartWith("Annulée par la boutique le 25 décembre");
    expect(phraseEtat(commande("annulee"))).toBe(fr.compte.etat.annulee!);
    expect(phraseEtat(commande("expediee", { mode_livraison: "retrait" }))).toBe(fr.compte.etatRetrait.expediee!);
    expect(phraseEtat(commande("statut d'ailleurs"))).toBe("");
  });
  test("la boutique a fermé : l'acompte aussi se rend, et le livreur appelle qui reçoit", () => {
    expect(clair(phraseEtat(commande("confirmee", { reglement: { regle_millimes: 40_000 } }), "fermee"))).toEndWith("Vous avez déjà réglé 40,000 TND : si elle ne part pas, la boutique doit vous rendre cet argent.");
    expect(etatVitrineFermee(commande("confirmee", { reglement: { regle_millimes: 0 } }), "fermee")).not.toContain("réglé");
    expect(etatVitrineFermee(commande("expediee", { reglement: { regle_millimes: 40_000 } }), "fermee")).not.toContain("réglé");
    for (const etat of ["fermee", "suspendue"] as const) {
      expect(etatVitrineFermee(commande("expediee", { autre_appele: true }), etat)).toEndWith("Le livreur appelle la personne qui reçoit avant de passer.");
    }
  });
  test("le mot de la pastille", () => {
    expect(statutDit({ statut: "refusee", refus_origine: "client" })).toBe(fr.commande.statut.refusee!);
    expect(statutDit({ statut: "refusee", refus_origine: "injoignable" })).toBe("Non livrée");
    expect(statutDit({ statut: "refusee", mode_livraison: "retrait", refus_origine: "client" })).toBe(fr.commande.statutRetrait.refusee ?? fr.commande.statut.refusee!);
    expect(statutDit({ statut: "expediee", mode_livraison: "retrait" })).toBe(fr.commande.statutRetrait.expediee!);
    expect(statutDit({ statut: "livree" })).toBe("Livrée");
    expect(statutDit({ statut: "statut d'ailleurs" })).toBe("statut d'ailleurs");
  });
});

describe("la page de fin, rouverte trente jours (constats 6, 7, 14)", () => {
  const x = { rappel: true, telephone: "+216 20 000 001", delai: "2 à 4 jours", pret: "Prête sous 24 heures.", colis: null, auCompte: true };
  const suivie = (plus: Partial<CommandeSuivie> = {}): CommandeSuivie => ({
    numero: "MAY-1", statut: "recue", cree_le: LE, mode_paiement: "cod", mode_livraison: "domicile", retrait: null,
    contact: { nom: "Sana Trabelsi", telephone: "+21620000001", email: null },
    livraison: { ligne1: "1 rue de Rome", ligne2: null, ville: "Tunis", code_postal: null, gouvernorat: "Tunis", zone: "Tunis" },
    note_client: null, sous_total_millimes: 100_000, frais_livraison_millimes: 7_000, remise_millimes: 0, code_promo: null, total_millimes: 107_000, lignes: [], ...plus,
  });
  const konnect = (statut_paiement: string, plus: Partial<EtatPaiement> = {}): EtatPaiement => ({ mode_paiement: "konnect", statut_paiement, total_millimes: 107_000, cod_actif: true, konnect_pret: true, paiement: null, ...plus });
  const suite = (f: ReturnType<typeof pageDeFin>) => f.suite.map((e) => e.titre);
  const mots = (f: ReturnType<typeof pageDeFin>) => clair(JSON.stringify(f));

  test("reçue : l'appel, le départ, le livreur à régler", () => {
    const f = pageDeFin(suivie(), null, x);
    expect([f.etiquette, f.coche, f.titre, f.chapo, f.finie, f.etat, f.paiement]).toEqual(["Commande reçue", true, "Merci, Sana.", "Votre commande MAY-1 est enregistrée.", false, null, null]);
    expect(suite(f)).toEqual(["Reçue", "Appel de confirmation", "Expédition", "Livraison et paiement"]);
    expect(suite(pageDeFin(suivie(), null, { ...x, rappel: false }))).toEqual(["Reçue", "Expédition", "Livraison et paiement"]);
    expect(pageDeFin(suivie({ statut: "a_arbitrer" }), null, x).etiquette).toBe("Commande reçue");
    expect(pageDeFin(suivie({ statut: "confirmee" }), null, x).etiquette).toBe("Commande confirmée");
  });
  test("livrée, revenue ou annulée : son état, où la relire, et plus rien à attendre", () => {
    const faits = (etat: CommandeEnEtat, p: EtatPaiement | null = null) => pageDeFin(suivie({ statut: etat.statut, mode_livraison: etat.mode_livraison as CommandeSuivie["mode_livraison"], etat }), p, x);
    const a = faits(commande("annulee", { annulation: annulee() }));
    expect([a.etiquette, a.coche, a.titre, a.chapo, a.finie, a.relire]).toEqual(["Annulée", false, "Votre commande est annulée", "Commande MAY-1, passée le 25 décembre.", true, "/compte#commandes"]);
    expect(a.etat).toBe("Annulée par la boutique le 25 décembre : elle ne vous sera pas livrée, et vous n'avez rien à payer.");
    expect(mots(a)).not.toMatch(/prépare|Vous réglez/);
    const r = faits(commande("refusee", { refus_origine: "injoignable" }));
    expect([r.etiquette, r.coche, r.titre]).toEqual(["Non livrée", false, "Votre commande n'a pas été livrée"]);
    expect(r.etat).toStartWith("Le livreur n'a pas pu vous joindre.");
    expect(faits(commande("refusee", { mode_livraison: "retrait" })).titre).toBe("Votre commande n'a pas été retirée");
    const l = faits(commande("livree"));
    expect([l.etiquette, l.coche, l.titre, l.etat]).toEqual(["Livrée", true, "Merci, Sana.", fr.compte.etat.livree!]);
    for (const f of [a, r, l]) expect([f.suite, f.paiement]).toEqual([[], null]);
  });
  test("où la relire : son compte s'il en a un, sinon le suivi", () => {
    const relire = (compte: boolean | undefined, auCompte: boolean) => pageDeFin(suivie({ statut: "livree", etat: commande("livree", { compte } as Partial<CommandeEnEtat>) }), null, { ...x, auCompte }).relire;
    expect([relire(true, false), relire(false, true), relire(undefined, true), relire(undefined, false)]).toEqual(["/compte#commandes", "/suivi", "/compte#commandes", "/suivi"]);
  });
  test("en retard : elle le dit comme le compte et le suivi, plus seulement « En route » (clients N082)", () => {
    const prevue = { min: 2, max: 4, depuis: "2026-12-01T09:00:00Z", feries: false, fermes: null };
    const texte = (f: ReturnType<typeof pageDeFin>, titre: string) => clair(f.suite.find((e) => e.titre === titre)!.texte);
    const partie = pageDeFin(suivie({ statut: "expediee", prevue, etat: commande("expediee") }), null, x);
    expect(texte(partie, fr.commande.statut.expediee!)).toBe(clair(`Ce colis devait arriver le 7 décembre : il est en retard. ${fr.compte.etat.expediee}`));
    expect(texte(pageDeFin(suivie({ statut: "confirmee", prevue }), null, x), "Expédition")).toBe("Cette commande devait arriver le 7 décembre : elle est en retard, et pas encore partie.");
    // Dans les temps, ou une base d'avant : rien de plus.
    for (const p of [{ ...prevue, depuis: "2099-01-01T09:00:00Z" }, null, undefined]) {
      expect(texte(pageDeFin(suivie({ statut: "expediee", prevue: p, etat: commande("expediee") }), null, x), fr.commande.statut.expediee!)).toBe(clair(fr.compte.etat.expediee!));
    }
    // Livrée en retard : c'est fini, on n'y revient pas.
    expect(mots(pageDeFin(suivie({ statut: "livree", prevue, etat: commande("livree") }), null, x))).not.toContain("retard");
  });
  test("une base d'avant n'envoie pas l'état : ni erreur, ni phrase inventée", () => {
    const f = pageDeFin(suivie({ statut: "annulee" }), null, x);
    expect([f.etiquette, f.etat, f.suite]).toEqual(["Annulée", null, []]);
    expect(pageDeFin(suivie({ statut: "annulee" }), konnect("rembourse"), x).etat).toBe("Votre paiement en ligne vous a été remboursé.");
  });
  test("remboursée : on ne lui propose pas de repayer", () => {
    const f = pageDeFin(suivie({ statut: "annulee", mode_paiement: "konnect", etat: commande("annulee", { annulation: annulee(), remboursee: true }) }), konnect("rembourse"), x);
    expect(f.etat).toBe("Annulée par la boutique le 25 décembre : elle ne vous sera pas livrée. Votre paiement en ligne vous a été remboursé.");
    expect(f.paiement).toBeNull();
    // Remboursée avant même d'être annulée.
    const g = pageDeFin(suivie({ mode_paiement: "konnect" }), konnect("rembourse"), x);
    expect(g.paiement).toEqual({ texte: "Votre paiement en ligne vous a été remboursé.", ok: true, gestes: null });
    expect(suite(g)).toEqual(["Reçue", "Appel de confirmation", "Expédition"]);
    expect(mots(g)).not.toContain("prélevé");
  });
  test("en route : partie, et le paiement tel qu'il est", () => {
    const f = pageDeFin(suivie({ statut: "expediee", etat: commande("expediee") }), null, x);
    expect(f.suite[1]).toEqual({ titre: "Expédiée", texte: "En route : le livreur vous appelle avant de passer.", fait: true });
    expect(mots(f)).not.toContain("prépare");
    // Une base d'avant : la phrase habituelle de cet état, à domicile comme au magasin.
    expect(pageDeFin(suivie({ statut: "expediee" }), null, x).suite[1]!.texte).toBe(fr.compte.etat.expediee!);
    expect(pageDeFin(suivie({ statut: "expediee", mode_livraison: "retrait" }), null, x).suite[1]!.texte).toBe(fr.compte.etatRetrait.expediee!);
    expect(pageDeFin(suivie({ statut: "statut d'ailleurs" }), null, x).suite[1]!.texte).toBe("");
    // Le paiement n'est jamais arrivé : plus rien à réessayer d'ici.
    expect(pageDeFin(suivie({ statut: "expediee", mode_paiement: "konnect" }), konnect("echoue"), x).paiement)
      .toEqual({ texte: "Le paiement en ligne n'a pas abouti. La boutique vous dit comment régler votre commande.", ok: false, gestes: null });
  });
  test("payée en ligne : reçu, et rien à la remise", () => {
    const f = pageDeFin(suivie({ mode_paiement: "konnect" }), konnect("paye"), x);
    expect([f.paiement!.ok, clair(f.paiement!.texte)]).toEqual([true, "Votre paiement de 107,000 TND est reçu. Rien à régler à la livraison."]);
    expect(suite(f)).toEqual(["Reçue", "Payée en ligne", "Appel de confirmation", "Expédition", "Livraison"]);
    const r = pageDeFin(suivie({ mode_paiement: "konnect", mode_livraison: "retrait" }), konnect("paye"), x);
    expect(clair(r.paiement!.texte)).toBe(clair(fr.commande.paiementRecuRetrait("107,000 TND")));
    expect(r.suite.at(-1)!.texte).toBe(fr.commande.suitePayeeTexteRetrait);
  });
  test("le paiement attend, ou a échoué : le reprendre, ou payer à la remise", () => {
    const attend = pageDeFin(suivie({ mode_paiement: "konnect" }), konnect("en_attente", { paiement: { reference: "r", adresse: "https://konnect/x", statut: "en_attente" } }), x);
    expect(attend.paiement).toEqual({ texte: fr.commande.paiementAttente, ok: false, gestes: { payer: "https://konnect/x", autrement: fr.commande.payerALaLivraison } });
    expect(suite(attend)).toEqual(["Reçue", "Appel de confirmation", "Le paiement en ligne", "Expédition"]);
    const sansPage = pageDeFin(suivie({ mode_paiement: "konnect" }), konnect("en_attente", { cod_actif: false, paiement: { reference: "r", adresse: null, statut: "en_attente" } }), x);
    expect(sansPage.paiement!.gestes).toEqual({ payer: null, autrement: null });
    const rate = pageDeFin(suivie({ mode_paiement: "konnect", mode_livraison: "retrait" }), konnect("echoue"), x);
    expect(rate.paiement).toEqual({ texte: fr.commande.paiementEchoue, ok: false, gestes: { payer: null, autrement: fr.commande.payerAuRetrait } });
    expect(pageDeFin(suivie({ mode_paiement: "konnect" }), konnect("echoue"), { ...x, retour: "indisponible" }).paiement!.texte).toBe(fr.commande.paiementIndisponibleSeul);
  });
  test("le paiement en ligne n'a pas répondu : où elle se règle, et par qui", () => {
    const texte = (plus: Partial<CommandeSuivie>, retour = "indisponible") => clair(pageDeFin(suivie(plus), null, { ...x, retour }).paiement?.texte);
    expect(texte({})).toBe(fr.commande.paiementIndisponible);
    expect(texte({ mode_livraison: "retrait" })).toBe("Le paiement en ligne n'a pas répondu : votre commande est bien passée, à payer au magasin en la retirant.");
    const cadeau = { livraison: { ...suivie().livraison, nom: "Ines" } };
    expect(texte(cadeau)).toBe("Le paiement en ligne n'a pas répondu : votre commande est bien passée, et la personne qui reçoit le colis la réglera au livreur.");
    expect(texte(cadeau, "livraison")).toBe(clair(fr.recoit.paieNote("107,000 TND")));
    expect(texte({}, "livraison")).toBe(clair(fr.commande.paiementALaLivraisonNote("107,000 TND")));
    expect(texte({ mode_livraison: "retrait" }, "livraison")).toBe(clair(fr.commande.paiementAuRetraitNote("107,000 TND")));
    expect(texte({}, "autre chose")).toBe("");
    // Partie, ou réglée plus tard : cette note du jour de l'achat ne vaut plus.
    expect(texte({ statut: "expediee" })).toBe("");
  });
  test("à la remise : le livreur, le comptoir, ou quelqu'un d'autre ; un avoir couvre tout", () => {
    const fin = (plus: Partial<CommandeSuivie>) => clair(pageDeFin(suivie(plus), null, x).suite.at(-1)!.texte);
    expect(fin({})).toContain("Vous réglez 107,000 TND en espèces au livreur.");
    expect(fin({ livraison: { ...suivie().livraison, nom: "Ines" } })).toStartWith("La personne qui reçoit le colis règle 107,000 TND");
    expect(fin({ total_millimes: 0 })).toBe(fr.commande.suiteLivraisonRien);
    expect(fin({ mode_livraison: "retrait" })).toContain("vous réglez 107,000 TND en espèces en la retirant");
    expect(fin({ mode_livraison: "retrait", total_millimes: 0 })).toBe(fr.commande.suiteRetraitRien);
  });
  test("rien à payer, et quelqu'un d'autre ouvre la porte : ce n'est ni « il vous remet », ni « vous pouvez refuser »", () => {
    const cadeau = { livraison: { ...suivie().livraison, nom: "Ines" } };
    const fin = (plus: Partial<CommandeSuivie>, p: EtatPaiement | null = null) => pageDeFin(suivie({ ...cadeau, ...plus }), p, x).suite.at(-1)!.texte;
    expect(fin({ mode_paiement: "konnect" }, konnect("paye"))).toBe("Rien à régler au livreur : il remet simplement le colis à la personne qui le reçoit.");
    expect(fin({ total_millimes: 0 })).toBe("Rien à payer au livreur, tout est réglé. La personne qui reçoit le colis peut le refuser à la remise.");
    // Au magasin, c'est l'acheteur qui vient, même si un nom reste noté.
    expect(fin({ mode_paiement: "konnect", mode_livraison: "retrait" }, konnect("paye"))).toBe(fr.commande.suitePayeeTexteRetrait);
  });
  test("une précommande : l'arrivage d'abord, tant qu'elle n'est pas partie", () => {
    const f = pageDeFin(suivie({ attend_pieces: true, arrivage_prevu: "2027-01-12" }), null, x);
    expect(suite(f)).toEqual(["Reçue", "Appel de confirmation", fr.precommande.suiteTitre, "Expédition", "Livraison et paiement"]);
    expect(f.suite[3]!.texte).toBe(fr.commande.suiteExpeditionTexteArrivage(x.delai));
    const r = pageDeFin(suivie({ attend_pieces: true, mode_livraison: "retrait", statut: "confirmee" }), null, x);
    expect(r.suite.at(-2)!.texte).toBe(fr.commande.suitePreparationTexteArrivage(x.pret));
    expect(suite(pageDeFin(suivie({ attend_pieces: true, statut: "expediee" }), null, x))).not.toContain(fr.precommande.suiteTitre);
  });
  test("convenu avec un client professionnel : ce qui reste, et rien au livreur", () => {
    const reglement = { mode: "virement", delai_jours: 30, regle_millimes: 0 } as unknown as NonNullable<CommandeSuivie["reglement"]>;
    const f = pageDeFin(suivie({ mode_paiement: "echeance", reglement }), null, { ...x, retour: "indisponible" });
    expect(f.paiement).toBeNull();
    expect(suite(f)).toEqual(["Reçue", "Appel de confirmation", "Expédition", "Livraison", "Règlement"]);
    expect(clair(f.suite.at(-1)!.texte)).toContain("107,000 TND à la boutique");
    const acompte = pageDeFin(suivie({ mode_paiement: "echeance", reglement: { ...reglement, regle_millimes: 40_000 } }), null, x).suite.at(-1)!;
    expect(clair(acompte.texte)).toContain("67,000 TND");
    expect(acompte.fait).toBe(false);
    expect(pageDeFin(suivie({ mode_paiement: "echeance", reglement: { ...reglement, regle_millimes: 107_000 } }), null, x).suite.at(-1)!.fait).toBe(true);
  });
});
