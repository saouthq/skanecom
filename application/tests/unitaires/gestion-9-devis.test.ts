import { describe, expect, test } from "bun:test";
import {
  CLASSES_STATUT_DEVIS, FILTRES_DEVIS, LIBELLES_STATUT_DEVIS, PEUT_CHIFFRER, PEUT_PREPARER, direJournal, fraisDuDevis, fraisHabituels, imprimeDevis, libelleStatutDevis, lienDevis, lisDevis, manqueDe, margeDevis,
  messageDevis, messageDevisPret, motAttente, ordreJournal, phraseEnvoi, phraseStock, prixRemise, rappelManque, vendeurDevis, type EntreeJournal, type FicheDevis, type StatutDevis,
} from "@/lib/gestion/devis";

/* Les devis au backoffice : filtres, libellés et pastilles des statuts, qui
   chiffre, et les mots des refus. */

const STATUTS: StatutDevis[] = ["demande", "envoye", "accepte", "refuse", "annule", "expire"];

describe("les filtres de l'écran des devis", () => {
  test("quatre filtres, dans l'ordre de la vie d'un devis", () => {
    expect(FILTRES_DEVIS.map((f) => f.cle)).toEqual(["a_chiffrer", "envoyes", "acceptes", "clos"]);
  });

  test("le filtre « À chiffrer » porte le même mot que le statut d'une demande", () => {
    expect(FILTRES_DEVIS[0].libelle).toBe(LIBELLES_STATUT_DEVIS.demande);
  });

  test("le filtre « clos » regroupe refusés, annulés et expirés, comme son libellé le dit", () => {
    expect(FILTRES_DEVIS[3].libelle).toBe("Refusés, annulés, expirés");
  });

  test("chaque filtre a sa phrase pour la liste vide ; celle des demandes dit d'où elles viennent", () => {
    for (const f of FILTRES_DEVIS) expect(f.vide.length).toBeGreaterThan(0);
    expect(FILTRES_DEVIS[0].vide).toContain("« Demander un devis »");
  });
});

describe("statuts : libellés et pastilles", () => {
  test("chaque statut a son libellé et sa pastille, ni plus ni moins", () => {
    expect(Object.keys(LIBELLES_STATUT_DEVIS).sort()).toEqual([...STATUTS].sort());
    expect(Object.keys(CLASSES_STATUT_DEVIS).sort()).toEqual([...STATUTS].sort());
    for (const s of STATUTS) expect(CLASSES_STATUT_DEVIS[s].startsWith("ui-etat")).toBe(true);
  });

  test("un refus vient du client, et le libellé le dit", () => {
    expect(LIBELLES_STATUT_DEVIS.refuse).toBe("Refusé par le client");
  });

  test("à chiffrer en ambre, envoyé en violet, accepté en vert, expiré en rouge", () => {
    expect(CLASSES_STATUT_DEVIS.demande).toContain("ui-etat-ambre");
    expect(CLASSES_STATUT_DEVIS.envoye).toContain("ui-etat-violet");
    expect(CLASSES_STATUT_DEVIS.accepte).toContain("ui-etat-vert");
    expect(CLASSES_STATUT_DEVIS.expire).toContain("ui-etat-rouge");
    expect(CLASSES_STATUT_DEVIS.refuse).toBe("ui-etat");
    expect(CLASSES_STATUT_DEVIS.annule).toBe("ui-etat");
  });
});

describe("qui chiffre un devis", () => {
  test("un devis engage un prix : le propriétaire et l'administrateur seulement", () => {
    expect(PEUT_CHIFFRER).toEqual(["proprietaire", "admin"]);
  });
});

describe("messageDevis : les mots des refus", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageDevis("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste : un devis engage un prix, il revient à la direction.");
    expect(messageDevis("change", "x")).toBe("Le devis a changé entre-temps (un collègue) : il est à jour ci-dessous, vérifiez avant de recommencer.");
    expect(messageDevis("module", "x")).toBe("Le module des devis n'est pas actif pour cette boutique.");
  });

  test("un indice inconnu ou absent rend le message brut", () => {
    expect(messageDevis(undefined, "Brut")).toBe("Brut");
    expect(messageDevis("autre", "Brut")).toBe("Brut");
  });
});

describe("les prix : une remise, son arrondi, la marge", () => {
  test("arrondi à 100 millimes, et le prix exact pour le dire (N038 : 57,000 − 2,5 %)", () => {
    expect(prixRemise(57_000, 2.5, true)).toEqual({ prix: 55_600, exact: 55_575 });
    expect(prixRemise(57_000, 2.5, false)).toEqual({ prix: 55_575, exact: null });
    expect(prixRemise(20_000, 10, true)).toEqual({ prix: 18_000, exact: null });
  });
  test("hors taxe, sur les lignes au prix d'achat connu ; ce qui manque se compte", () => {
    const m = margeDevis([
      { prix: 119_000, quantite: 2, achat: 60_000, tva: 19 },
      { prix: 50_000, quantite: 1, achat: 30_000, tva: null },
      { prix: 10_000, quantite: 3, achat: null, tva: 19 },
    ]);
    expect(m).toEqual({ base: 250_000, cout: 150_000, marge: 100_000, sansAchat: 1, sansTva: 1, lignes: 3 });
  });
});

describe("le formulaire d'un devis", () => {
  const f = (o: Record<string, string>) => { const d = new FormData(); for (const [k, v] of Object.entries(o)) d.append(k, v); return d; };
  test("chaque version, sa quantité, son prix ; un prix vide reste au prix proposé", () => {
    expect(lisDevis(f({ "l:a": "60", "prix:a": "55,500", "l:b": "1 200", "prix:b": "", frais_mode: "montant", frais: "60", validite: "30", note: " Mardi ", envoyer: "1", version: "v1", reglement_moyen: "cheque", reglement_delai: "30" }))).toEqual({
      lignes: [{ variante_id: "a", quantite: 60, prix_millimes: 55_500 }, { variante_id: "b", quantite: 1200, prix_millimes: null }],
      options: { frais: 60_000, validite_jours: 30, note: "Mardi", reglement: { moyen: "cheque", delai: 30 } }, envoyer: true, version: "v1",
    });
  });
  test("les frais de la boutique, offerts, ou quinze jours sans rien dire", () => {
    expect(lisDevis(f({ "l:a": "1" }))).toMatchObject({ options: { frais: null, validite_jours: 15, note: null, reglement: null }, envoyer: false, version: null });
    expect(lisDevis(f({ "l:a": "1", frais_mode: "offerte" }))).toMatchObject({ options: { frais: 0 } });
  });
  test("ce qui se corrige est dit avec ses mots", () => {
    expect(lisDevis(f({}))).toEqual({ erreur: "Ajoutez au moins un article au devis." });
    expect(lisDevis(f({ "l:a": "zéro" }))).toEqual({ erreur: "Une quantité est illisible : un nombre de pièces, une au moins." });
    expect(lisDevis(f({ "l:a": "1", "prix:a": "cher" }))).toEqual({ erreur: "Un prix est illisible : écrivez par exemple 170,000." });
    expect(lisDevis(f({ "l:a": "1", frais_mode: "montant", frais: "" }))).toEqual({ erreur: "Le transport est illisible : écrivez par exemple 15,000, ou choisissez « Offert »." });
  });
});

describe("ce qui manque de stock (60 demandées, 10 en stock)", () => {
  const l = { quantite: 60, stock: 10, lieux: [{ nom: "Sfax", quantite: 6 }, { nom: "Gabès", quantite: 4 }], attendu: [{ nom: "Janvier", date_prevue: "2027-01-04", quantite: 50 }] };
  test("combien, où, et ce qui vient", () => {
    expect(manqueDe(l)).toBe(50);
    expect(manqueDe({ quantite: 3, stock: -2 })).toBe(3);
    expect(manqueDe({ quantite: 3, stock: 8 })).toBe(0);
    expect(phraseStock(l)).toBe("10 en stock (Sfax 6, Gabès 4). 50 attendues vers le 4 janvier.");
    expect(phraseStock({ quantite: 2, stock: 0, attendu: [{ nom: "J", date_prevue: "2027-01-04", quantite: 1 }] })).toBe("Rien en stock. 1 attendue vers le 4 janvier.");
    expect(phraseStock({ quantite: 2, stock: 1 })).toBe("1 en stock. Rien d'attendu.");
  });
  test("le rappel à l'envoi ne l'empêche pas", () => {
    expect(rappelManque([l, { quantite: 3, stock: 2 }, { quantite: 1, stock: 5 }])).toStartWith("Il manque 51 pièces sur 2 articles. Vous pouvez envoyer le devis");
    expect(rappelManque([{ quantite: 2, stock: 1 }])).toStartWith("Il manque 1 pièce sur 1 article.");
    expect(rappelManque([{ quantite: 1, stock: 5 }])).toBeNull();
  });
  test("de quoi le dire au client", () => {
    expect(motAttente({ ...l, nom: "Gaine 25 mm" })).toBe("50 × Gaine 25 mm : arrivée prévue vers le 4 janvier.");
    expect(motAttente({ ...l, attendu: [], nom: "Gaine" })).toBeNull();
    expect(motAttente({ ...l, stock: 60, nom: "Gaine" })).toBeNull();
  });
});

describe("le lien et les messages", () => {
  test("l'adresse du devis, sur la vitrine", () => {
    expect(lienDevis("https://khelil.tn/", "abc")).toBe("https://khelil.tn/devis/abc");
    expect(lienDevis(null, "abc")).toBeNull();
    expect(lienDevis("https://khelil.tn", null)).toBeNull();
  });
  test("le message WhatsApp : le total, la date, le lien ; sans lien, où le retrouver", () => {
    const d = { numero: "DEV-00001", articles: 3_330_000, frais: 60_000, valide: "2027-01-07" };
    expect(messageDevisPret(d, { prenom: "Walid", boutique: "Khelil" }, "https://k.tn/devis/x")).toBe("Bonjour Walid, ici Khelil. Votre devis DEV-00001 est prêt : 3\u00a0390,000 TND, livraison comprise, valable jusqu'au 7 janvier. Pour le lire, l'accepter ou le refuser, sans compte : https://k.tn/devis/x");
    expect(messageDevisPret({ ...d, frais: null }, { prenom: "", boutique: "Khelil" }, null)).toBe("Bonjour, ici Khelil. Votre devis DEV-00001 est prêt : 3\u00a0330,000 TND (plus la livraison), valable jusqu'au 7 janvier. Vous le retrouvez dans « Mes commandes » sur notre boutique en ligne.");
  });
  test("les frais habituels d'une liste : tout de suite au tarif unique, sinon le gouvernorat décide", () => {
    const tarif = { frais_millimes: 7000, seuil_millimes: 500_000 };
    expect(fraisHabituels(tarif, 28_500)).toBe(7000);
    expect(fraisHabituels(tarif, 500_000)).toBe(0);
    expect(fraisHabituels({ ...tarif, seuil_millimes: 0 }, 900_000)).toBe(7000);
    expect(fraisHabituels(tarif, 0)).toBeNull();
    expect(fraisHabituels(null, 28_500)).toBeNull();
    expect(fraisDuDevis({ frais_livraison_millimes: null, frais_prevus_millimes: 7000 })).toBe(7000);
    expect(fraisDuDevis({ frais_livraison_millimes: 0, frais_prevus_millimes: 7000 })).toBe(0);
    expect(fraisDuDevis({ frais_livraison_millimes: null })).toBeNull();
  });
  test("après l'envoi : par où il est parti, ce qui reste à faire", () => {
    expect(phraseEnvoi("parti", "a@b.tn")).toBe("Devis envoyé par e-mail à a@b.tn. Le message WhatsApp est prêt aussi, avec le lien.");
    expect(phraseEnvoi("echec", "a@b.tn")).toContain("l'e-mail à a@b.tn n'est pas parti");
    expect(phraseEnvoi("sans_adresse", null)).toContain("Pas d'adresse e-mail pour ce client");
    expect(phraseEnvoi("fermee", null)).toContain("pas encore ouverte");
  });
});

describe("le journal d'un devis", () => {
  test("le vrai total, transport compris (N038) ; une trace d'avant se complète", () => {
    expect(direJournal({ action: "devis.envoyer", apres: { articles: 3_330_000, frais: 60_000, total: 3_390_000 } })).toBe("Envoyé : 3\u00a0390,000 TND, dont 60,000 de livraison");
    expect(direJournal({ action: "devis.envoyer", apres: { frais: 60_000, total: 3_330_000 } })).toBe("Envoyé : 3\u00a0390,000 TND, dont 60,000 de livraison");
    expect(direJournal({ action: "devis.envoyer", apres: { articles: 1000, frais: null, total: 1000 } })).toBe("Envoyé : 1,000 TND, plus la livraison");
    expect(direJournal({ action: "devis.envoyer", apres: null })).toBe("Envoyé : 0,000 TND");
  });
  test("chaque geste a sa phrase", () => {
    expect(direJournal({ action: "devis.creer", apres: null })).toBe("Devis commencé");
    expect(direJournal({ action: "devis.accord", apres: { par: "client", commande: "KHE-1" } })).toBe("Accepté par le client : commande KHE-1");
    expect(direJournal({ action: "devis.accord", apres: { par: "equipe" } })).toBe("Accord du client noté");
    expect(direJournal({ action: "devis.refus", apres: { motif: "Trop cher" } })).toBe("Refusé par le client : Trop cher");
    expect(direJournal({ action: "devis.refus", apres: {} })).toBe("Refusé par le client");
    expect(direJournal({ action: "devis.annuler", apres: { motif: "Plus fabriqué" } })).toBe("Annulé : Plus fabriqué");
    expect(direJournal({ action: "devis.annuler", apres: null })).toBe("Annulé");
  });
  test("le plus récent d'abord ; commencé et envoyé du même geste, « commencé » dessous", () => {
    const j = (le: string, action: string): EntreeJournal => ({ le, action, auteur: null, apres: null });
    expect(ordreJournal([j("1", "devis.creer"), j("1", "devis.envoyer"), j("2", "devis.accord")]).map((x) => x.action)).toEqual(["devis.accord", "devis.envoyer", "devis.creer"]);
  });
});

describe("la feuille du devis", () => {
  test("l'identité de la boutique, et le devis tel qu'il a été envoyé", () => {
    const id = { nom: "Khelil", raisonSociale: "Khelil Matériaux SARL", forme: null, adresse: "Sfax", rne: null, matriculeFiscal: "1", email: "a@b.tn", telephone: "+216", whatsapp: null, retractationJours: 10, retourOffert: false };
    expect(vendeurDevis(id as never, "Khelil Matériaux SARL")).toEqual({ nom: "Khelil", raison: "Khelil Matériaux SARL", adresse: "Sfax", telephone: "+216", email: "a@b.tn", matricule: "1", logo: null });
    const d = { numero: "DEV-1", cree_le: "2026-12-20", envoye_le: "2026-12-23", valide_jusqu_au: "2027-01-07", note: null, frais_livraison_millimes: 0, tva_livraison: 19, reglement: null,
      client: { nom: null, raison_sociale: "Bâtiplus", matricule_fiscal: null, telephone: "+21622333444", email: null, reglement: { moyen: "cheque", delai: 30 } },
      lignes: [{ id: "l", produit_nom: "Gaine", variante_libelle: null, sku: "G", quantite: 60, prix_devis_millimes: null, tva: 19 }] } as unknown as FicheDevis;
    expect(imprimeDevis(d)).toMatchObject({ date: "2026-12-23", frais: 0, reglement: { moyen: "cheque", delai: 30 }, lignes: [{ nom: "Gaine", prix: 0, quantite: 60 }] });
    expect(imprimeDevis({ ...d, envoye_le: null, reglement: { moyen: "virement" } } as FicheDevis)).toMatchObject({ date: "2026-12-20", reglement: { moyen: "virement" } });
  });
});

describe("qui prépare, et comment un brouillon se nomme", () => {
  test("la personne aux appels prépare aussi", () => expect(PEUT_PREPARER).toEqual(["proprietaire", "admin", "confirmateur"]));
  test("un devis de l'équipe pas encore envoyé est un brouillon, pas une demande", () => {
    expect(libelleStatutDevis({ statut: "demande", origine: "equipe" })).toBe("Brouillon");
    expect(libelleStatutDevis({ statut: "demande", origine: "client" })).toBe("À chiffrer");
    expect(libelleStatutDevis({ statut: "envoye", origine: "equipe" })).toBe("Envoyé");
  });
  test("les refus propres au devis fait à la main", () => {
    expect(messageDevis("panier", "Un article n'est plus en vente : Gaine")).toBe("Un article n'est plus en vente : Gaine.");
    expect(messageDevis("reglement_pro", "x")).toContain("ouvrez le sien d'abord");
  });
});
