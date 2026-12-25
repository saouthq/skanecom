import { describe, expect, test } from "bun:test";
import { aRemettre, enChemin, etatPieceRendue, lireEchange, messageEchange, phraseEcart, piecesEnClair, type PieceRendue } from "@/lib/gestion/echange";
import { SIGNES, TITRE_SUJET, autruiDe, dejaPrevenu, messageAppelManque, messageAvoir, messageDeReprise, messageModifiee, messageNonLivree, messagePartie, messageReponse, messageRetard, pourquoiRien, recoitDesMessages, type EtatSujet, type Prevenir } from "@/lib/gestion/prevenir";
import { RAISONS_RETOUR } from "@/lib/gestion/retours";
import { dePassage, enTete, messagePrete, messageRefus, prenomDuClient } from "@/lib/gestion/libelles";
import { messageSav } from "@/lib/gestion/sav";

/* Ce qui suit la commande, au backoffice : les phrases de l'échange (l'écart de prix, la pièce rendue), ce que
   l'écran envoie à la base relu au serveur, et le client à prévenir — ce qui est parti, pourquoi rien, le bon geste. */

const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("l'écart de prix d'un échange", () => {
  const e = (x: Partial<Parameters<typeof phraseEcart>[0]> = {}) => clair(phraseEcart({
    a_encaisser_millimes: 0, frais_livraison_millimes: 0, offert_millimes: 0, rendu: null, statut: "confirmee", sur_place: false, mode_livraison: "domicile", ...x }));
  // (« Même prix » était faux quand le client laisse la différence)
  test("même prix, ou la différence laissée : rien ne bouge", () => expect(e()).toBe("Rien à encaisser, rien à rendre."));
  test("la nouvelle vaut plus : à encaisser, où et quand", () => {
    expect(e({ a_encaisser_millimes: 60_000 })).toBe("60,000 TND d'écart de prix, à encaisser à la livraison.");
    expect(e({ a_encaisser_millimes: 60_000, mode_livraison: "retrait" })).toBe("60,000 TND d'écart de prix, à encaisser au retrait.");
    expect(e({ a_encaisser_millimes: 60_000, statut: "livree" })).toBe("60,000 TND d'écart de prix, encaissés.");
    expect(e({ a_encaisser_millimes: 60_000, statut: "refusee" })).toBe("60,000 TND d'écart de prix, non encaissés.");
    expect(e({ a_encaisser_millimes: 60_000, statut: "annulee" })).toContain("non encaissés");
    // Remis sur place puis annulé : il avait payé, on le lui a rendu.
    expect(e({ a_encaisser_millimes: 20_800, statut: "annulee", sur_place: true, mode_livraison: "retrait" })).toBe("20,800 TND d'écart de prix, annulés : rien n'est gardé.");
  });
  test("la livraison, seule ou comprise", () => {
    expect(e({ a_encaisser_millimes: 7_000, frais_livraison_millimes: 7_000 })).toBe("7,000 TND de livraison, à encaisser à la livraison.");
    expect(e({ a_encaisser_millimes: 67_000, frais_livraison_millimes: 7_000 })).toBe("67,000 TND, livraison comprise (7,000 TND), à encaisser à la livraison.");
  });
  test("ce que le livreur remet à la porte : l'écart rendu en espèces, à domicile seulement", () => {
    const rendu = { montant_millimes: 20_000, mode: "especes", code: null };
    expect(aRemettre({ rendu, mode_livraison: "domicile" })).toBe(20_000);
    expect(aRemettre({ rendu, mode_livraison: "retrait" })).toBe(0);
    expect(aRemettre({ rendu: { ...rendu, mode: "avoir" }, mode_livraison: "domicile" })).toBe(0);
    expect([aRemettre({ rendu: null, mode_livraison: "domicile" }), aRemettre(undefined)]).toEqual([0, 0]);
    // Pas encore livré : la fiche ne dit pas « rendus au client ».
    const e = (statut: string, mode_livraison: "domicile" | "retrait" = "domicile") => ({ rendu, mode_livraison, statut });
    expect(enChemin([e("confirmee"), e("expediee"), e("livree"), e("annulee"), e("refusee"), e("expediee", "retrait")])).toBe(40_000);
    expect(enChemin(undefined)).toBe(0);
  });
  test("la nouvelle vaut moins : rendu, et comment ; ou l'écart offert", () => {
    const especes = { montant_millimes: 20_000, mode: "especes", code: null };
    expect(e({ rendu: especes, sur_place: true, mode_livraison: "retrait" })).toBe("20,000 TND d'écart rendus au client en espèces.");
    // À domicile, c'est le livreur qui remet l'argent (Slim S018).
    expect(e({ rendu: especes })).toBe("20,000 TND d'écart à rendre au client : le livreur les lui remet en livrant, en espèces.");
    expect(e({ rendu: especes, statut: "livree" })).toBe("20,000 TND d'écart rendus au client en espèces, par le livreur : il vous en doit d'autant moins.");
    expect(e({ rendu: { montant_millimes: 20_000, mode: "avoir", code: "AVOIR-1" } })).toBe("20,000 TND d'écart rendus au client en avoir (code AVOIR-1).");
    expect(e({ rendu: { montant_millimes: 20_000, mode: "autre", code: null } })).toBe("20,000 TND d'écart rendus au client .");
    expect(e({ offert_millimes: 15_000 })).toBe("L'écart de prix (15,000 TND) est offert : rien à encaisser.");
  });
  test("il règle plus tard : l'écart se déduit de ce qu'il doit", () => {
    expect(e({ rendu: { montant_millimes: 57_000, mode: "deduit", code: null }, statut: "livree", sur_place: true, mode_livraison: "retrait" }))
      .toBe("57,000 TND d'écart, déduits de ce qu'il devait.");
    // Il en avait réglé une partie : le reste seul lui est rendu.
    const mixte = { montant_millimes: 57_000, deduit_millimes: 27_000, mode: "especes", code: null };
    expect(e({ rendu: mixte, statut: "livree", sur_place: true, mode_livraison: "retrait" })).toBe("57,000 TND d'écart : 27,000 TND déduits de ce qu'il devait, 30,000 TND rendus au client en espèces.");
    expect(aRemettre({ rendu: mixte, mode_livraison: "domicile" })).toBe(30_000);
  });
  test("un compte professionnel : l'écart de plus suit ses conditions, jamais « encaissé »", () => {
    const plus = (regle: number, reste: number, x: object = {}) => e({ a_encaisser_millimes: 43_000, statut: "livree", reglement: { moyen: "virement", delai: 30, echeance_le: "2027-01-23", regle_millimes: regle, reste_millimes: reste }, ...x });
    expect(plus(0, 43_000)).toBe("43,000 TND d'écart de prix, à régler par virement, avant le 23 janvier 2027.");
    expect(plus(43_000, 0)).toBe("43,000 TND d'écart de prix, réglés par virement.");
    expect(plus(0, 0)).toBe("43,000 TND d'écart de prix, qu'il ne doit plus.");
    expect(plus(0, 43_000, { statut: "annulee" })).toBe("43,000 TND d'écart de prix, qu'il n'a plus à régler.");
  });
});

describe("les pièces d'un échange", () => {
  const p = (x: Partial<PieceRendue> = {}): PieceRendue => ({ id: A, nom: "Blazer", libelle: "38", quantite: 1, attendue: false, remis_en_stock: false, en_catalogue: true, note: null, ...x });
  test("en clair", () => expect(piecesEnClair([p(), { nom: "Pull", libelle: null, quantite: 2 }])).toBe("1 × Blazer · 38, 2 × Pull"));
  test("où en est celle que le client rend", () => {
    expect(etatPieceRendue(p({ attendue: true }), "expediee")).toBe("le livreur la reprend en livrant");
    expect(etatPieceRendue(p({ attendue: true }), "livree")).toBe("le livreur doit vous la rapporter");
    // Au retrait, aucun livreur : le client la rapporte (mourad N080).
    expect(etatPieceRendue(p({ attendue: true }), "expediee", true)).toBe("le client la rapporte en venant");
    expect(etatPieceRendue(p({ attendue: true }), "livree", true)).toBe("le client doit vous la rapporter");
    expect(etatPieceRendue(p({ remis_en_stock: true }), "livree")).toBe("revenue, remise en vente");
    expect(etatPieceRendue(p(), "livree")).toBe("revenue, pas remise en vente");
    expect(etatPieceRendue(p({ note: "jamais revenue" }), "livree")).toBe("jamais revenue");
    expect(etatPieceRendue(p({ gardee: true }), "expediee")).toBe("le client la garde, rien à reprendre");
  });
  test("les mêmes raisons qu'un retour", () => expect(RAISONS_RETOUR.map(([c]) => c)).toEqual(["taille", "defaut", "erreur", "avis", "autre"]));
});

describe("ce que l'écran d'échange envoie, relu", () => {
  test("rien d'utilisable : une simulation, remise au magasin", () => {
    for (const x of [null, "x", []]) {
      expect(lireEchange(x)).toEqual({ p_cle: null, p_lignes: [], p_contre: [], p_raison: null, p_note: null,
        p_remise: { mode: "place", piece: "la", frais: false }, p_ecart: { cadeau: false, mode: null }, p_simuler: true, p_encaisser_attendu: null, p_rendre_attendu: null });
    }
  });
  test("remis sur place : comment il paie l'écart (mourad N086)", () => {
    expect(lireEchange({ ecart: { paye_par: "carte", paye_reference: " ticket 0412 " } }).p_ecart).toEqual({ cadeau: false, mode: null, paye_par: "carte", paye_reference: "ticket 0412" });
    expect(lireEchange({ ecart: { paye_reference: "seule" } }).p_ecart).toEqual({ cadeau: false, mode: null });
  });
  test("un échange complet", () => {
    expect(lireEchange({ cle: " c-1 ", rendues: [{ ligne_id: A, quantite: "2", remettre: true }, { ligne_id: "x", quantite: 1 }, { ligne_id: B, quantite: 0 }, null],
      contre: [{ variante_id: B, quantite: 1, remettre: true }], raison: "taille", note: "  ", remise: { mode: "envoi", piece: "livreur", frais: true, lieu: A },
      ecart: { cadeau: true, mode: "especes" }, simuler: false, a_encaisser: 7000, a_rendre: -1 })).toEqual({
      p_cle: "c-1", p_lignes: [{ ligne_id: A, quantite: 2, remettre: true }], p_contre: [{ variante_id: B, quantite: 1 }], p_raison: "taille", p_note: null,
      p_remise: { mode: "envoi", piece: "livreur", frais: true, lieu: A }, p_ecart: { cadeau: true, mode: "especes" }, p_simuler: false, p_encaisser_attendu: 7000, p_rendre_attendu: null });
  });
  test("à retirer, sans numéro sur la commande : qui prévenir, ou « il n'en donne pas » (mourad N104)", () => {
    expect(lireEchange({ remise: { mode: "retrait", telephone: "22 333 444", nom: "  Sana " } }).p_remise)
      .toEqual({ mode: "retrait", piece: "la", frais: false, telephone: "22 333 444", nom: "Sana", sans_numero: false });
    expect(lireEchange({ remise: { mode: "retrait", telephone: "", nom: "", sans_numero: true } }).p_remise)
      .toEqual({ mode: "retrait", piece: "la", frais: false, telephone: "", nom: "", sans_numero: true });
    expect(messageEchange("telephone", "")).toBe("Ce numéro n'est pas un numéro tunisien : huit chiffres.");
    expect(messageEchange("nom", "")).toBe("Dites à quel nom garder la pièce : 2 à 80 caractères.");
  });
  test("le client garde l'ancienne (une assiette cassée) : « garde » passe, un mot inconnu non", () => {
    expect(lireEchange({ remise: { mode: "envoi", piece: "garde" } }).p_remise).toEqual({ mode: "envoi", piece: "garde", frais: false });
    expect(lireEchange({ remise: { mode: "envoi", piece: "jetee" } }).p_remise.piece).toBe("la");
  });
  test("un refus : notre phrase, celle de la base, ou la nôtre par défaut", () => {
    expect(messageEchange("contre", "x")).toBe("Choisissez la pièce donnée à la place.");
    expect(messageEchange("stock", "Il reste 1 Blazer")).toBe("Il reste 1 Blazer");
    expect(messageEchange(undefined, "")).toContain("Réessayez");
    // Le moyen refusé : la base dit pourquoi, et quoi faire.
    expect(messageEchange("mode", "Il n'a encore rien réglé : déduisez-le de ce qu'il doit")).toContain("déduisez-le");
  });
});

describe("prévenir le client", () => {
  const maintenant = new Date("2026-12-28T10:00:00Z");
  const s = (x: Partial<EtatSujet> = {}): EtatSujet => ({ sujet: "prete", depuis: "2026-12-28T08:00:00Z", courriel: null, message: null, note: null, reste: true, ...x });
  const p = (x: Partial<Prevenir> = {}): Prevenir => ({ courriels: true, adresse: true, messages: "aucun", sujets: [], changements: [], ...x });
  const nom = (q: string | null) => (q === "nadia@boutique.tn" ? "Nadia" : q);
  const le = "2026-12-28T09:12:00Z";
  test("un mobile tunisien reçoit des messages, un fixe non", () => {
    for (const n of ["+21698123456", "20 123 456", "0021655123456", "+33612345678"]) expect(recoitDesMessages(n)).toBe(true);
    for (const n of ["+21671123456", "73 123 456", "123"]) expect(recoitDesMessages(n)).toBe(false);
  });
  test("prévenu par l'équipe : comment, par qui, quand", () => {
    expect(dejaPrevenu(s({ note: { canal: "whatsapp", le, auteur: "nadia@boutique.tn" } }), nom, maintenant)).toBe("Commande prête : client prévenu sur WhatsApp par Nadia, aujourd'hui à 10:12.");
    expect(dejaPrevenu(s({ sujet: "modifiee", note: { canal: "autre", le, auteur: null } }), nom, maintenant)).toBe("Commande changée : client prévenu , aujourd'hui à 10:12.");
  });
  test("parti tout seul, ou en route", () => {
    expect(dejaPrevenu(s({ courriel: { etat: "fait", le } }), nom, maintenant)).toBe("Commande prête : e-mail envoyé aujourd'hui à 10:12.");
    expect(dejaPrevenu(s({ sujet: "reponse", courriel: { etat: "a_envoyer", le } }), nom, maintenant)).toBe("Votre message : e-mail en cours d'envoi.");
    expect(dejaPrevenu(s({ message: { etat: "fait", canal: "sms", le } }), nom, maintenant)).toContain("SMS envoyé");
    expect(dejaPrevenu(s({ message: { etat: "fait", canal: "whatsapp", le } }), nom, maintenant)).toContain("WhatsApp envoyé");
  });
  test("rien n'est parti : null, et pourquoi", () => {
    expect(dejaPrevenu(s({ courriel: { etat: "refuse", le } }), nom, maintenant)).toBeNull();
    expect(pourquoiRien(p(), s({ courriel: { etat: "refuse", le } }))).toContain("e-mail n'est pas parti");
    expect(pourquoiRien(p(), s({ message: { etat: "refuse", canal: "sms", le } }))).toContain("message n'est pas parti");
    expect(pourquoiRien(p({ adresse: false }), s())).toContain("n'a pas donné d'adresse e-mail");
    expect(pourquoiRien(p({ courriels: false }), s())).toContain("n'envoie pas d'e-mail aux clients");
    expect(pourquoiRien(p(), s())).toBe("Aucun message n'est parti : c'est à vous de le lui dire.");
  });
  test("chaque sujet a son titre, chaque signe de la liste son mot", () => {
    expect(TITRE_SUJET.prete("Ines")).toBe("Prévenir Ines : sa commande est prête");
    expect(TITRE_SUJET.modifiee("Ines")).toContain("a changé");
    expect(TITRE_SUJET.reponse("Ines")).toContain("vous lui avez écrit");
    expect([TITRE_SUJET.partie("Ines"), TITRE_SUJET.appel("Ines"), TITRE_SUJET.retard("Ines"), TITRE_SUJET.refusee("Ines")])
      .toEqual(["Prévenir Ines : son colis est parti", "Écrire à Ines : vous l'avez appelé sans le joindre", "Prévenir Ines : son colis est en retard", "Prévenir Ines : son colis n'a pas été livré"]);
    expect(Object.values(SIGNES).every((x) => x.texte && x.classe && x.icone)).toBe(true);
  });
  test("au moment du geste, le message tout prêt (alpha, clients N063)", () => {
    const c = { prenom: "Moncef", boutique: "Dar Alia", numero: "DAR-9" };
    const partie = (x = {}) => clair(messagePartie({ ...c, transporteur: "Aramex", suivi: "TN123", jour: "22 janvier", aPayerMillimes: 43_000, ...x }));
    expect(partie()).toBe("Bonjour Moncef, ici Dar Alia. Votre commande DAR-9 est partie avec Aramex (suivi TN123). Vous l'aurez au plus tard le 22 janvier. À préparer pour le livreur : 43,000 TND. Gardez votre téléphone près de vous.");
    expect(partie({ transporteur: null, suivi: null, jour: null, aPayerMillimes: 0, aRendre: true })).toBe("Bonjour Moncef, ici Dar Alia. Votre commande DAR-9 est partie. Rien à payer au livreur. Rendez-lui l'autre pièce. Gardez votre téléphone près de vous.");
    expect(messageAppelManque(c)).toContain("Nous venons de vous appeler pour confirmer votre commande DAR-9, sans vous joindre.");
    expect(messageRetard({ ...c, jour: "22 janvier" })).toContain("devait arriver le 22 janvier : elle est en retard");
    expect(messageNonLivree({ ...c, perdu: false, payee: false })).toEndWith("Voulez-vous que nous vous la renvoyions ?");
    expect(messageNonLivree({ ...c, perdu: true, payee: false })).toEndWith("ou préférez-vous en rester là ?");
    expect(messageNonLivree({ ...c, perdu: true, payee: true })).toEndWith("ou préférez-vous être remboursé ?");
  });
  test("quelqu'un d'autre reçoit le colis : c'est lui qui paie à la porte (relecture du 25/12, constat 10)", () => {
    const c = { prenom: "Sana", boutique: "Dar Alia", numero: "DAR-9" };
    const partie = (x = {}) => clair(messagePartie({ ...c, transporteur: "Slah", suivi: null, jour: "lundi 28 décembre", aPayerMillimes: 107_000, autrui: { recoit: true, appele: true }, ...x }));
    expect(partie()).toBe("Bonjour Sana, ici Dar Alia. Votre commande DAR-9 est partie avec Slah. Elle arrivera au plus tard le lundi 28 décembre. La personne qui reçoit réglera 107,000 TND au livreur. Il l'appellera avant de passer.");
    expect(partie({ autrui: { recoit: true, appele: false } })).toEndWith("Gardez votre téléphone près de vous : c'est vous qu'il appelle avant de passer.");
    expect(partie({ aPayerMillimes: 0, jour: null, aRendre: true })).toBe("Bonjour Sana, ici Dar Alia. Votre commande DAR-9 est partie avec Slah. Rien à payer au livreur. L'autre pièce est à lui rendre. Il appellera la personne qui reçoit avant de passer.");
    // Rien à payer : « il l'appellera » ne dirait pas qui.
    expect(partie({ aPayerMillimes: 0 })).toEndWith("Rien à payer au livreur. Il appellera la personne qui reçoit avant de passer.");
  });
  test("un autre numéro, sans autre nom : le livreur l'appelle, comme le dit l'e-mail, et l'acheteur règle", () => {
    const c = { prenom: "Sana", boutique: "Dar Alia", numero: "DAR-9" };
    const autrui = { recoit: false, appele: true };
    expect(clair(messagePartie({ ...c, transporteur: null, suivi: null, jour: "lundi 28 décembre", aPayerMillimes: 107_000, autrui })))
      .toBe("Bonjour Sana, ici Dar Alia. Votre commande DAR-9 est partie. Vous l'aurez au plus tard le lundi 28 décembre. À préparer pour le livreur : 107,000 TND. Il appellera la personne qui reçoit avant de passer.");
    expect(messageNonLivree({ ...c, perdu: false, payee: false, autrui })).toBe(messageNonLivree({ ...c, perdu: false, payee: false }));
  });
  test("qui reçoit, et qui le livreur appelle : la règle de la base (private.dit_a_l_acheteur)", () => {
    const contact = { telephone: "+21620000001" };
    expect(autruiDe(contact, {}, false)).toBeNull();
    expect(autruiDe(contact, { nom: null, telephone: "+21620000001" }, false)).toBeNull();
    expect(autruiDe(contact, { nom: "Zohra", telephone: "+21698765432" }, false)).toEqual({ recoit: true, appele: true });
    for (const telephone of [null, "+21620000001"]) expect(autruiDe(contact, { nom: "Zohra", telephone }, false)).toEqual({ recoit: true, appele: false });
    expect(autruiDe(contact, { nom: null, telephone: "+21698765432" }, false)).toEqual({ recoit: false, appele: true });
    expect(autruiDe(contact, { nom: "Zohra", telephone: "+21698765432" }, true)).toBeNull();
  });
  test("pas livrée : ce qu'il a versé, en ligne ou d'avance, se rembourse ; son avoir est revenu (constats 2 et 12)", () => {
    const c = { prenom: "Sana", boutique: "Dar Alia", numero: "DAR-9" };
    const lit = (x = {}) => clair(messageNonLivree({ ...c, perdu: false, payee: false, ...x }));
    expect(lit({ payee: true })).toEndWith("Voulez-vous que nous vous la renvoyions, ou préférez-vous être remboursé ?");
    expect(lit({ perdu: true, avoirMillimes: 107_000 })).toContain("nous nous en excusons. Les 107,000 TND de votre avoir sont revenus dessus. Voulez-vous que nous vous en envoyions un autre");
    // Sa date est passée : on ne lui laisse pas croire qu'il se dépense encore.
    expect(lit({ avoirMillimes: 107_000, avoirArrete: true })).toContain("Les 107,000 TND de votre avoir sont revenus dessus, mais il n'est plus valable. Voulez-vous");
    expect(lit({ autrui: { recoit: true, appele: true } })).toBe("Bonjour Sana, ici Dar Alia. Le livreur n'a pas pu remettre votre commande DAR-9 : elle revient chez nous. Voulez-vous que nous la renvoyions ?");
  });
  test("le message écrit : ce qui a changé, le total s'il a bougé", () => {
    const base = { prenom: "Sana", boutique: "Chez Nadia", numero: "CHE-7", totalMillimes: 64_000 };
    expect(clair(messageModifiee({ ...base, changement: { le, quoi: "adresse", apres: "3 rue du Lac, Sfax", total_avant: 67_000, total_apres: 64_000 } })))
      .toBe("Bonjour Sana, ici Chez Nadia. Nous avons changé l'adresse de livraison de votre commande CHE-7 : 3 rue du Lac, Sfax. Nouveau total : 64,000 TND, au lieu de 67,000 TND. Est-ce que cela vous convient ?");
    expect(clair(messageModifiee({ ...base, changement: { le, quoi: "articles" } }))).toContain("les articles de votre commande CHE-7. Le total ne change pas : 64,000 TND.");
    // Un numéro corrigé : seulement ce qui a bougé (bêta, Slim S018).
    expect(clair(messageModifiee({ ...base, changement: { le, quoi: "contact", avant: "Sana, +216 20 111 222", apres: "Sana, +216 20 111 222 (reçoit : Zohra, +216 55 310 882)" } })))
      .toBe("Bonjour Sana, ici Chez Nadia. Nous avons changé le nom ou le téléphone de votre commande CHE-7 : Zohra, +216 55 310 882 reçoit le colis. Le total ne change pas : 64,000 TND. Est-ce que cela vous convient ?");
    expect(clair(messageModifiee({ ...base, changement: { le, quoi: "livraison", avant: "Retrait au magasin (Nabeul)", apres: "8 rue Ibn Khaldoun, Hammam-Lif", total_avant: 56_000, total_apres: 64_000 } })))
      .toContain("Votre commande CHE-7 vous sera livrée, au lieu du retrait au magasin : 8 rue Ibn Khaldoun, Hammam-Lif. Nouveau total : 64,000 TND, au lieu de 56,000 TND.");
    // La livraison offerte après coup (alpha, Nadia N099).
    expect(clair(messageModifiee({ ...base, changement: { le, quoi: "prix", avant: "livraison 8,000 TND", apres: "livraison offerte", total_avant: 72_000, total_apres: 64_000 } })))
      .toBe("Bonjour Sana, ici Chez Nadia. Nous avons changé le prix de votre commande CHE-7 : livraison offerte. Nouveau total : 64,000 TND, au lieu de 72,000 TND. Est-ce que cela vous convient ?");
    expect(messageModifiee({ ...base, changement: null })).toContain("Nous avons changé votre commande CHE-7.");
    expect(messageReponse({ ...base, reponse: "Il passe demain." })).toBe("Bonjour Sana, ici Chez Nadia, au sujet de votre commande CHE-7. Il passe demain.");
  });
  test("prête, mais rien à régler : on ne réclame pas d'argent", () => {
    const c = { prenom: "Sana", boutique: "Chez Nadia", numero: "CHE-7", totalMillimes: 0, magasin: { adresse: "Rue 1", ville: "Tunis", horaires: null } };
    expect(messagePrete(c)).toContain("Rien à régler en la retirant.");
    expect(messagePrete({ ...c, totalMillimes: 5000, payee: true })).toContain("Rien à régler en la retirant.");
    expect(messageRefus("deja", "x")).toContain("déjà répondu");
  });
  test("service après-vente : des photos déjà jointes ne se redemandent pas", () => {
    expect(messageSav({ prenom: "Ali", boutique: "Q", numero: "SAV-1", produit: "Disjoncteur", photos: true })).toContain("Merci pour vos photos.");
  });
});

describe("les messages d'une reprise et d'un avoir", () => {
  const c = { prenom: "Sana", boutique: "Chez Nadia", numero: "NAD-7" };
  test("le livreur passe : ce qu'il reprend, et l'argent qu'il remet, s'il y en a", () => {
    expect(clair(messageDeReprise({ ...c, pieces: "2 × Bol bleu", rendreMillimes: 95_000 })))
      .toBe("Bonjour Sana, ici Chez Nadia. Notre livreur passe chez vous reprendre 2 × Bol bleu (commande NAD-7). Il vous remet 95,000 TND en espèces.");
    expect(messageDeReprise({ ...c, pieces: "Bol bleu", rendreMillimes: 0 })).not.toContain("remet");
    // Un autre a reçu la commande : le livreur passe chez lui, et c'est à lui qu'il remet l'argent.
    expect(clair(messageDeReprise({ ...c, pieces: "2 × Bol bleu", rendreMillimes: 95_000, autrui: { recoit: true, appele: false } })))
      .toBe("Bonjour Sana, ici Chez Nadia. Notre livreur passe reprendre 2 × Bol bleu (commande NAD-7), chez la personne qui a reçu le colis. Il lui remet 95,000 TND en espèces.");
    expect(messageDeReprise({ ...c, pieces: "Bol bleu", rendreMillimes: 0, autrui: { recoit: false, appele: true } })).toContain("passe chez vous reprendre Bol bleu");
  });
  test("l'avoir : le code, ce qu'il vaut, où le dépenser, jusqu'à quand", () => {
    const m = clair(messageAvoir({ ...c, soldeMillimes: 45_000, code: "AVOIR-7", jusquau: "31 mars 2027" }));
    expect(m).toContain("votre avoir de 45,000 TND : AVOIR-7.");
    expect(m).toContain("Il est valable jusqu'au 31 mars 2027.");
    expect(messageAvoir({ ...c, soldeMillimes: 45_000, code: "AVOIR-7", jusquau: null })).not.toContain("valable");
  });
});

describe("un client de passage, sans nom ni numéro (alpha, Mourad N104 : « Prévenir Client »)", () => {
  test("il n'a pas de prénom : « le client »", () => {
    expect(prenomDuClient({ nom: "Client comptoir", telephone: "" })).toBe("le client");
    expect(prenomDuClient({ nom: " Sana  Mrad ", telephone: "" })).toBe("Sana");
    expect(dePassage({ nom: "Client comptoir", telephone: "+21622333444" })).toBe(false);
    expect(TITRE_SUJET.prete(prenomDuClient({ nom: "Client comptoir", telephone: "" }))).toBe("Prévenir le client : sa commande est prête");
  });
  test("en tête de phrase, une majuscule", () => expect([enTete("le client"), enTete("Sana")]).toEqual(["Le client", "Sana"]));
});
