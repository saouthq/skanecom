import { describe, expect, test } from "bun:test";
import {
  SECTIONS, TITRES_SECTIONS, grammesSaisis, kilos, kilosChamp, libelleTranche, lignesJournal, messageReglages, montantChamp,
  numeroInternational, sansDelai, valeursDe, type EtatReglages,
} from "@/lib/gestion/reglages";

/* Les réglages de la boutique au backoffice : la lecture des formulaires
   (cases, nombres, montants en millimes, numéros tunisiens, balises de
   validation, pixels), les poids en kilos, le journal en phrases courtes et
   les mots des refus de la base. */

const INS = "\u00a0"; // l'espace insécable des milliers (lib/prix.ts)

const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.append(k, v);
  return f;
};
const tousActifs = () => true;

type Entree = EtatReglages["journal"][number];
const entree = (autres: Partial<Entree>): Entree => ({
  le: "2026-12-05T10:00:00Z", action: "reglages.modifier", cible: null, avant: null, apres: null, auteur: "Amira", ...autres,
});
const AUCUNE_ZONE = new Map<string, string>();
const AUCUN_GOUVERNORAT = new Map<string, string>();
const ligne = (cle: string, avant: unknown, apres: unknown) =>
  lignesJournal(entree({ avant: { [cle]: avant }, apres: { [cle]: apres } }), AUCUNE_ZONE, AUCUN_GOUVERNORAT);

describe("numeroInternational : le numéro tunisien en chiffres, indicatif compris", () => {
  test("8 chiffres avec espaces : l'indicatif 216 est ajouté", () => {
    expect(numeroInternational("21 612 345")).toBe("21621612345");
    expect(numeroInternational("98 123 456")).toBe("21698123456");
  });

  test("le « + » et les séparateurs sont retirés", () => {
    expect(numeroInternational("+216 98 123 456")).toBe("21698123456");
    expect(numeroInternational("98-123-456")).toBe("21698123456");
    expect(numeroInternational("(+216) 98.123.456")).toBe("21698123456");
  });

  test("le préfixe international « 00 » est retiré, pas doublé", () => {
    expect(numeroInternational("00216 98 123 456")).toBe("21698123456");
    expect(numeroInternational("0021698123456")).toBe("21698123456");
  });

  test("un numéro déjà international reste tel quel", () => {
    expect(numeroInternational("216 98 123 456")).toBe("21698123456");
    expect(numeroInternational("33612345678")).toBe("33612345678");
  });

  test("vide reste vide ; un numéro qui n'a pas 8 chiffres ne reçoit pas d'indicatif", () => {
    expect(numeroInternational("")).toBe("");
    expect(numeroInternational("   ")).toBe("");
    expect(numeroInternational("9812345")).toBe("9812345");
  });

  test("idempotent : relire un numéro déjà lu ne le change plus", () => {
    const une = numeroInternational("98 123 456");
    expect(numeroInternational(une)).toBe(une);
  });
});

describe("valeursDe : les valeurs d'une section lues dans son formulaire", () => {
  test("une section inconnue est refusée en mots", () => {
    expect(valeursDe("inexistante", new FormData(), tousActifs)).toBe("Section inconnue.");
  });

  test("un champ absent du formulaire (ni valeur ni marqueur) n'est pas touché", () => {
    expect(valeursDe("commandes", new FormData(), tousActifs)).toEqual({});
  });

  test("une case cochée vaut oui (« 1 ») ; décochée, seul le marqueur « champ.<clé> » la dit : non", () => {
    const f = formulaire({ "compte.obligatoire": "1", "champ.compte.mot_de_passe": "" });
    expect(valeursDe("commandes", f, tousActifs)).toEqual({ "compte.obligatoire": true, "compte.mot_de_passe": false });
  });

  test("une case dont la valeur n'est pas « 1 » vaut non", () => {
    expect(valeursDe("paiement", formulaire({ "paiement.cod_actif": "0" }), tousActifs)).toEqual({ "paiement.cod_actif": false });
  });

  test("un réglage dont le module n'est pas actif est ignoré, même envoyé", () => {
    const vus: string[] = [];
    const f = formulaire({ "fidelite.actif": "1", "compte.obligatoire": "1" });
    const v = valeursDe("commandes", f, (cle) => {
      vus.push(cle);
      return !cle.startsWith("fidelite.");
    });
    expect(v).toEqual({ "compte.obligatoire": true });
    // Seuls les champs présents sont soumis à la question du module.
    expect(vus.sort()).toEqual(["compte.obligatoire", "fidelite.actif"]);
  });

  test("un choix est gardé tel qu'envoyé, sans les espaces autour", () => {
    expect(valeursDe("commandes", formulaire({ "commande.mode_confirmation": " automatique " }), tousActifs))
      .toEqual({ "commande.mode_confirmation": "automatique" });
  });

  test("un nombre entier : lu en base 10, vide vaut 0", () => {
    expect(valeursDe("sav", formulaire({ "sav.garantie_mois": " 24 " }), tousActifs)).toEqual({ "sav.garantie_mois": 24 });
    expect(valeursDe("sav", formulaire({ "sav.garantie_mois": "" }), tousActifs)).toEqual({ "sav.garantie_mois": 0 });
    expect(valeursDe("sav", formulaire({ "sav.garantie_mois": "08" }), tousActifs)).toEqual({ "sav.garantie_mois": 8 });
  });

  test("un nombre négatif ou illisible est refusé : « Nombre illisible. »", () => {
    expect(valeursDe("sav", formulaire({ "sav.garantie_mois": "-1" }), tousActifs)).toBe("Nombre illisible.");
    expect(valeursDe("sav", formulaire({ "sav.garantie_mois": "douze" }), tousActifs)).toBe("Nombre illisible.");
  });

  test("un montant saisi en dinars devient des millimes : « 7,000 » → 7000", () => {
    const lu = valeursDe("livraison", formulaire({
      "livraison.frais_fixes_millimes": "7,000",
      "livraison.seuil_gratuite_millimes": "1 234,500 TND",
    }), tousActifs);
    expect(lu).toEqual({ "livraison.frais_fixes_millimes": 7000, "livraison.seuil_gratuite_millimes": 1234500 });
  });

  test("un montant sans décimales se lit en dinars ; vide vaut 0 (jamais)", () => {
    expect(valeursDe("livraison", formulaire({ "livraison.frais_fixes_millimes": "7" }), tousActifs))
      .toEqual({ "livraison.frais_fixes_millimes": 7000 });
    expect(valeursDe("livraison", formulaire({ "livraison.seuil_gratuite_millimes": "" }), tousActifs))
      .toEqual({ "livraison.seuil_gratuite_millimes": 0 });
  });

  test("un montant au millime près : « 7,5 » → 7500, « 0,001 » → 1", () => {
    expect(valeursDe("livraison", formulaire({ "livraison.frais_fixes_millimes": "7,5" }), tousActifs))
      .toEqual({ "livraison.frais_fixes_millimes": 7500 });
    expect(valeursDe("livraison", formulaire({ "livraison.frais_fixes_millimes": "0,001" }), tousActifs))
      .toEqual({ "livraison.frais_fixes_millimes": 1 });
  });

  test("un montant illisible est refusé avec un exemple : « 7,000 »", () => {
    expect(valeursDe("livraison", formulaire({ "livraison.frais_fixes_millimes": "sept dinars" }), tousActifs))
      .toBe("Montant illisible : écrivez par exemple 7,000.");
  });

  test("un numéro de contact est écrit en chiffres, indicatif tunisien compris", () => {
    expect(valeursDe("contact", formulaire({ "contact.whatsapp": "+216 98 123 456", "contact.telephone": "71 234 567" }), tousActifs))
      .toEqual({ "contact.whatsapp": "21698123456", "contact.telephone": "21671234567" });
  });

  test("un numéro de contact vidé reste vide (le réglage s'efface)", () => {
    expect(valeursDe("contact", formulaire({ "contact.whatsapp": "" }), tousActifs)).toEqual({ "contact.whatsapp": "" });
  });

  test("la balise de validation collée en entier : on n'en garde que le code", () => {
    const f = formulaire({
      "seo.google_verification": '<meta name="google-site-verification" content="AbC-123_xyz" />',
      "seo.bing_verification": "  4F2E9A0B  ",
    });
    expect(valeursDe("referencement", f, tousActifs)).toEqual({ "seo.google_verification": "AbC-123_xyz", "seo.bing_verification": "4F2E9A0B" });
  });

  test("un pixel publicitaire : sans espaces, en majuscules", () => {
    const f = formulaire({ "pub.pixel_meta": " 1234 5678 9012 ", "pub.pixel_tiktok": "c9ab cdef 12" });
    expect(valeursDe("publicite", f, tousActifs)).toEqual({ "pub.pixel_meta": "123456789012", "pub.pixel_tiktok": "C9ABCDEF12" });
  });

  test("un texte de plusieurs lignes garde des sauts « \\n », jamais « \\r\\n »", () => {
    const f = formulaire({ "vitrine.contact_sujets": "Une commande\r\nUn retour\rAutre", "contact.horaires": "  Du lundi au samedi  " });
    expect(valeursDe("contact", f, tousActifs)).toEqual({
      "vitrine.contact_sujets": "Une commande\nUn retour\nAutre",
      "contact.horaires": "Du lundi au samedi",
    });
  });

  test("les accents et l'arabe passent tels quels dans un texte", () => {
    expect(valeursDe("legal", formulaire({ "legal.raison_sociale": "Société Générale d'Équipement — الشركة" }), tousActifs))
      .toEqual({ "legal.raison_sociale": "Société Générale d'Équipement — الشركة" });
  });

  test("la première saisie illisible arrête la lecture : son message, pas un objet partiel", () => {
    const f = formulaire({ "compte.obligatoire": "1", "commande.max_en_attente": "-2", "fidelite.palier_millimes": "abc" });
    expect(valeursDe("commandes", f, tousActifs)).toBe("Nombre illisible.");
  });

  test("seuls les champs de la section demandée sont lus", () => {
    const f = formulaire({ "paiement.cod_actif": "1", "sav.garantie_mois": "12" });
    expect(valeursDe("sav", f, tousActifs)).toEqual({ "sav.garantie_mois": 12 });
  });
});

describe("SECTIONS et TITRES_SECTIONS : les champs de l'écran", () => {
  test("aucune clé n'appartient à deux sections (elle serait enregistrée deux fois)", () => {
    const cles = Object.values(SECTIONS).flatMap((s) => s.map((c) => c.cle));
    expect(new Set(cles).size).toBe(cles.length);
  });

  test("les paiements : à la livraison, en ligne (Konnect), à échéance pour les professionnels ; et le rappel de cette échéance", () => {
    expect(SECTIONS.paiement).toEqual([
      { cle: "paiement.cod_actif", genre: "booleen" },
      { cle: "paiement.konnect_actif", genre: "booleen" },
      { cle: "paiement.echeance", genre: "booleen" },
      { cle: "paiement.rappel_echeance_jours", genre: "entier" },
    ]);
  });

  test("chaque titre de section nomme une section qui existe", () => {
    for (const s of Object.keys(TITRES_SECTIONS)) expect(SECTIONS[s]).toBeDefined();
    expect(TITRES_SECTIONS.legal).toBe("Informations légales");
  });

  test("chaque réglage de l'écran a un nom court dans le journal, retrait en magasin compris", () => {
    const sansNom = Object.values(SECTIONS)
      .flatMap((champs) => champs.map((c) => c.cle))
      .filter((cle) => ligne(cle, "", "x")[0].startsWith(`${cle} :`));
    expect(sansNom).toEqual([]);
  });

  test("le retrait en magasin dans le journal : un nom, et le délai en heures", () => {
    expect(ligne("retrait.adresse", "", "Route de Tunis, km 3")).toEqual(["Adresse du magasin : vide → Route de Tunis, km 3"]);
    expect(ligne("retrait.ville", "Sfax", "Sousse")).toEqual(["Ville du magasin : Sfax → Sousse"]);
    expect(ligne("retrait.horaires", "", "Du lundi au samedi, de 8 h à 18 h")).toEqual(["Horaires du magasin : vide → Du lundi au samedi, de 8 h à 18 h"]);
    expect(ligne("retrait.delai_heures", 24, 48)).toEqual(["Délai de préparation du retrait : 24 heures → 48 heures"]);
    expect(ligne("retrait.delai_heures", 2, 1)).toEqual(["Délai de préparation du retrait : 2 heures → 1 heure"]);
  });
});

describe("montantChamp : le montant d'un réglage dans un champ", () => {
  test("7000 millimes s'écrivent « 7,000 » ; les milliers sont séparés par une espace insécable", () => {
    expect(montantChamp(7000)).toBe("7,000");
    expect(montantChamp(1234500)).toBe(`1${INS}234,500`);
    expect(montantChamp(1)).toBe("0,001");
  });

  test("une valeur lue en texte dans le JSON est acceptée", () => {
    expect(montantChamp("189000")).toBe("189,000");
  });

  test("0, rien ou un négatif : le champ reste vide (le texte d'aide parle)", () => {
    expect(montantChamp(0)).toBe("");
    expect(montantChamp(null)).toBe("");
    expect(montantChamp(undefined)).toBe("");
    expect(montantChamp(-500)).toBe("");
  });
});

describe("les poids : kilos à l'écran, grammes en base", () => {
  test("kilos : 5000 g → « 5 kg », 2500 g → « 2,5 kg » (virgule française)", () => {
    expect(kilos(5000)).toBe("5 kg");
    expect(kilos(2500)).toBe("2,5 kg");
    expect(kilos(1)).toBe("0,001 kg");
  });

  test("kilosChamp : sans unité, sans séparateur de milliers, au gramme près", () => {
    expect(kilosChamp(2500)).toBe("2,5");
    expect(kilosChamp(0)).toBe("0");
    expect(kilosChamp(1234567)).toBe("1234,567");
  });

  test("kilosChamp : sans poids, le champ est vide", () => {
    expect(kilosChamp(null)).toBe("");
    expect(kilosChamp(undefined)).toBe("");
  });

  test("libelleTranche : « jusqu'à 5 kg », et la dernière tranche « au-delà »", () => {
    expect(libelleTranche(5000)).toBe("jusqu'à 5 kg");
    expect(libelleTranche(2500)).toBe("jusqu'à 2,5 kg");
    expect(libelleTranche(null)).toBe("au-delà");
    expect(libelleTranche(undefined)).toBe("au-delà");
  });

  test("grammesSaisis : « 2,5 » ou « 2.5 » → 2500 g, l'unité « kg » tolérée", () => {
    expect(grammesSaisis("2,5")).toBe(2500);
    expect(grammesSaisis("2.5")).toBe(2500);
    expect(grammesSaisis(" 2,5 kg ")).toBe(2500);
    expect(grammesSaisis("2,5KG")).toBe(2500);
    expect(grammesSaisis("12")).toBe(12000);
    expect(grammesSaisis("0,001")).toBe(1);
  });

  test("grammesSaisis : les espaces des milliers sont ignorés", () => {
    expect(grammesSaisis("1 000")).toBe(1_000_000);
  });

  test("grammesSaisis : vide → null (la tranche « au-delà »)", () => {
    expect(grammesSaisis("")).toBeNull();
    expect(grammesSaisis("   ")).toBeNull();
    expect(grammesSaisis("kg")).toBeNull();
  });

  test("grammesSaisis : illisible → NaN (négatif, lettres, plus de trois décimales, deux virgules)", () => {
    for (const t of ["-1", "abc", "2,5555", "2,5,1", "1e3"]) expect(grammesSaisis(t)).toBeNaN();
  });

  test("aller-retour : un poids montré dans le champ se relit au gramme près", () => {
    for (const g of [1, 250, 2500, 5000, 12345, 1234567]) expect(grammesSaisis(kilosChamp(g))).toBe(g);
  });
});

describe("lignesJournal : ce qui a changé, en phrases courtes", () => {
  test("compte client : « Compte client : obligatoire → invité possible »", () => {
    expect(ligne("compte.obligatoire", true, false)).toEqual(["Compte client : obligatoire → invité possible"]);
  });

  test("code de connexion : par SMS, par e-mail, ou au choix", () => {
    expect(ligne("compte.verification", "sms", "email")).toEqual(["Code de connexion : par SMS → par e-mail"]);
    expect(ligne("compte.verification", "les_deux", "sms")).toEqual(["Code de connexion : SMS ou e-mail, au choix → par SMS"]);
  });

  test("page d'arrivée, confirmation, frais de livraison : les choix en mots", () => {
    expect(ligne("backoffice.accueil", "commandes", "aujourdhui")).toEqual(["Page d'arrivée du backoffice : les commandes → Aujourd'hui"]);
    expect(ligne("commande.mode_confirmation", "telephone", "automatique")).toEqual(["Confirmation : par téléphone → automatique"]);
    expect(ligne("livraison.mode_frais", "fixe", "zone")).toEqual(["Frais de livraison : même tarif partout → par zone"]);
  });

  test("livraison offerte : « jamais » à 0, sinon le seuil en TND", () => {
    expect(ligne("livraison.seuil_gratuite_millimes", 0, 150000)).toEqual(["Livraison offerte dès : jamais → 150,000 TND"]);
  });

  test("un montant en millimes s'écrit en TND (« 7,000 TND ») ; absent, 0,000 TND", () => {
    expect(ligne("livraison.frais_fixes_millimes", 7000, 8500)).toEqual(["Tarif de livraison : 7,000 TND → 8,500 TND"]);
    expect(ligne("fidelite.palier_millimes", undefined, 1250000)).toEqual([`Palier de fidélité : 0,000 TND → 1${INS}250,000 TND`]);
  });

  test("commandes en attente : 0 se dit « sans limite »", () => {
    expect(ligne("commande.max_en_attente", 3, 0)).toEqual(["Commandes en attente par numéro : 3 → sans limite"]);
  });

  test("rétractation en jours ouvrables, garantie en mois (0 : aucune durée)", () => {
    expect(ligne("legal.retractation_jours", 10, 14)).toEqual(["Rétractation : 10 jours ouvrables → 14 jours ouvrables"]);
    expect(ligne("sav.garantie_mois", 0, 24)).toEqual(["Garantie annoncée : aucune durée → 24 mois"]);
  });

  test("frais de retour : offerts par la boutique ou à la charge du client", () => {
    expect(ligne("legal.retour_frais", "client", "boutique")).toEqual(["Frais de retour : à la charge du client → offerts par la boutique"]);
  });

  test("une case : oui / non ; un texte vide : « vide »", () => {
    expect(ligne("paiement.konnect_actif", false, true)).toEqual(["Paiement en ligne : non → oui"]);
    expect(ligne("vitrine.annonce", "", "Livraison offerte ce week-end")).toEqual(["Annonce : vide → Livraison offerte ce week-end"]);
    expect(ligne("contact.instagram", null, undefined)).toEqual(["Instagram : vide → vide"]);
  });

  test("une clé inconnue garde son nom technique (rien n'est perdu)", () => {
    expect(ligne("module.futur", "a", "b")).toEqual(["module.futur : a → b"]);
  });

  test("plusieurs réglages changés d'un coup : une phrase chacun, dans l'ordre", () => {
    const e = entree({
      avant: { "paiement.cod_actif": true, "paiement.konnect_actif": false },
      apres: { "paiement.cod_actif": false, "paiement.konnect_actif": true },
    });
    expect(lignesJournal(e, AUCUNE_ZONE, AUCUN_GOUVERNORAT)).toEqual([
      "Paiement à la livraison : oui → non",
      "Paiement en ligne : non → oui",
    ]);
  });

  test("sans « après », aucune phrase", () => {
    expect(lignesJournal(entree({ apres: null }), AUCUNE_ZONE, AUCUN_GOUVERNORAT)).toEqual([]);
  });

  test("une zone créée dit ses frais ; modifiée, son nom seul ; supprimée aussi", () => {
    expect(lignesJournal(entree({ action: "reglages.zone", cible: "Grand Tunis", apres: { frais: 7000 } }), AUCUNE_ZONE, AUCUN_GOUVERNORAT))
      .toEqual(["Zone « Grand Tunis » créée, 7,000 TND"]);
    expect(lignesJournal(entree({ action: "reglages.zone", cible: "Sud", avant: { frais: 7000 }, apres: { frais: 9000 } }), AUCUNE_ZONE, AUCUN_GOUVERNORAT))
      .toEqual(["Zone « Sud » modifiée"]);
    expect(lignesJournal(entree({ action: "reglages.zone_supprimee", cible: "Sud" }), AUCUNE_ZONE, AUCUN_GOUVERNORAT))
      .toEqual(["Zone « Sud » supprimée"]);
  });

  test("une zone créée sans frais lus : 0,000 TND", () => {
    expect(lignesJournal(entree({ action: "reglages.zone", cible: "Nord" }), AUCUNE_ZONE, AUCUN_GOUVERNORAT))
      .toEqual(["Zone « Nord » créée, 0,000 TND"]);
  });

  test("une tranche de poids ajoutée, modifiée, supprimée", () => {
    expect(lignesJournal(entree({ action: "reglages.tranche_poids", apres: { jusqu_a_grammes: 5000, supplement: 2000 } }), AUCUNE_ZONE, AUCUN_GOUVERNORAT))
      .toEqual(["Tranche ajoutée : jusqu'à 5 kg, + 2,000 TND"]);
    expect(lignesJournal(entree({ action: "reglages.tranche_poids", avant: { jusqu_a_grammes: 5000 }, apres: { jusqu_a_grammes: null, supplement: 4500 } }), AUCUNE_ZONE, AUCUN_GOUVERNORAT))
      .toEqual(["Tranche modifiée : au-delà, + 4,500 TND"]);
    expect(lignesJournal(entree({ action: "reglages.tranche_poids_supprimee", avant: { jusqu_a_grammes: 2500 } }), AUCUNE_ZONE, AUCUN_GOUVERNORAT))
      .toEqual(["Tranche supprimée : jusqu'à 2,5 kg"]);
  });

  test("les gouvernorats rangés : nom du gouvernorat → nom de la zone, ou tarif fixe", () => {
    const zones = new Map([["z1", "Grand Tunis"]]);
    const gouvernorats = new Map([["11", "Tunis"], ["12", "Ariana"], ["61", "Sfax"]]);
    const e = entree({ action: "reglages.gouvernorats", apres: { "11": "z1", "12": null, "61": "z-disparue", "99": "z1" } });
    expect(lignesJournal(e, zones, gouvernorats)).toEqual([
      "Tunis → Grand Tunis",
      "Ariana → tarif fixe",
      "Sfax → une zone supprimée",
      "99 → Grand Tunis",
    ]);
  });

  test("une action inconnue est rendue telle quelle", () => {
    expect(lignesJournal(entree({ action: "reglages.autre" }), AUCUNE_ZONE, AUCUN_GOUVERNORAT)).toEqual(["reglages.autre"]);
  });
});

describe("messageReglages : le refus de la base, pour l'équipe", () => {
  test("le rôle, le module, les tranches : une phrase claire", () => {
    expect(messageReglages("role", "x")).toBe("Seuls le propriétaire et l'administrateur changent les réglages.");
    expect(messageReglages("module", "x")).toBe("Ce réglage dépend d'un module que la boutique n'a pas encore : demandez-le à SkanEcom.");
    expect(messageReglages("trop", "x")).toBe("Douze tranches au plus : regroupez-en.");
  });

  test("le référencement et l'inconnu : le message de la base, tel quel", () => {
    expect(messageReglages("seo", "Le titre compte 70 caractères au plus.")).toBe("Le titre compte 70 caractères au plus.");
    expect(messageReglages(undefined, "Erreur inattendue")).toBe("Erreur inattendue");
    expect(messageReglages("autre", "")).toBe("");
  });
});

describe("le délai de partout ailleurs (N039)", () => {
  const formulaire = (min: string, max: string) => {
    const f = new FormData();
    f.set("champ.livraison.delai_ailleurs", "1");
    f.set("livraison.delai_ailleurs.min", min);
    f.set("livraison.delai_ailleurs.max", max);
    return valeursDe("livraison", f, () => true);
  };
  test("deux nombres, un seul, aucun", () => {
    expect(formulaire("2", "4")).toEqual({ "livraison.delai_ailleurs": "2-4" });
    expect(formulaire("", "3")).toEqual({ "livraison.delai_ailleurs": "3-3" });
    expect(formulaire("02", "")).toEqual({ "livraison.delai_ailleurs": "2-2" });
    expect(formulaire("", "")).toEqual({ "livraison.delai_ailleurs": "" });
  });
  test("à l'envers, ou autre chose que des jours : on le dit", () => {
    expect(formulaire("4", "2")).toBe("Délai : le plus tôt d'abord, puis le plus tard, par exemple de 2 à 4.");
    expect(formulaire("deux", "4")).toBe("Délai illisible : un nombre de jours, de 0 à 60.");
  });
  test("les gouvernorats sans délai : ni leur zone, ni partout ailleurs n'en a un", () => {
    const z = (id: string, min: number | null, actif = true) => ({ id, nom: id, frais: 0, delai_min: min, delai_max: min, actif, gouvernorats: 1 });
    const e = {
      zones: [z("sahel", 1), z("sud", null), z("close", 2, false)],
      gouvernorats: [["Sousse", "sahel"], ["Tozeur", "sud"], ["Sfax", "close"], ["Tunis", null]].map(([nom, zone_id]) => ({ code: String(nom), nom: String(nom), zone_id })),
    };
    expect(sansDelai(e, "")).toEqual(["Tozeur", "Sfax", "Tunis"]);
    expect(sansDelai(e, "2-4")).toEqual([]);
  });
  test("au journal, en mots", () => {
    const dit = (cle: string, avant: unknown, apres: unknown) => lignesJournal(entree({ avant: { [cle]: avant }, apres: { [cle]: apres } }), AUCUNE_ZONE, AUCUN_GOUVERNORAT)[0];
    expect(dit("livraison.delai_ailleurs", "", "2-4")).toBe("Délai partout ailleurs : non annoncé → 2 à 4 jours ouvrés");
    expect(dit("legal.echanges", null, "")).toBe("Échanges et retours : le texte de l'apparence → vide");
    expect(dit("contact.adresse_visite", true, false)).toBe("Venir à l'adresse : oui → non");
  });
});

describe("les jours sans livraison, tapés en lignes (alpha, nadia N054)", () => {
  const f = (lignes: [string, string, string][], fetes: string[] = []) => {
    const x = new FormData();
    x.append("champ.livraison.jours_fermes", "1");
    for (const [du, au, nom] of lignes) { x.append("livraison.jours_fermes.du", du); x.append("livraison.jours_fermes.au", au); x.append("livraison.jours_fermes.nom", nom); }
    for (const v of fetes) x.append("livraison.jours_fermes.fete", v);
    return valeursDe("livraison", x, tousActifs);
  };
  test("un seul jour rempli vaut pour les deux ; les fêtes cochées s'ajoutent ; les lignes vides s'oublient", () => {
    expect(f([["2099-08-01", "", "Congés"], ["", "2099-08-20", ""], ["", "", ""]], ["2099-03-10/2099-03-11 Aïd el-Fitr"])).toEqual({
      "livraison.jours_fermes": "2099-03-10/2099-03-11 Aïd el-Fitr\n2099-08-01/2099-08-01 Congés\n2099-08-20/2099-08-20" });
    expect(f([])).toEqual({ "livraison.jours_fermes": "" });
  });
  test("à l'envers, ou un nom sans date : la phrase le dit", () => {
    expect(f([["2099-08-20", "2099-08-01", ""]])).toContain("Jours sans livraison");
    expect(f([["", "", "Congés"]])).toContain("Jours sans livraison");
  });
});

test("le journal nomme les jours sans livraison ajoutés", () => {
  expect(ligne("livraison.jours_fermes", "", "2027-03-10/2027-03-11 Aïd el-Fitr\n2027-08-01/2027-08-01")[0]).toContain("Aïd el-Fitr, 2027-08-01");
  expect(ligne("livraison.jours_fermes", "2027-08-01/2027-08-01", "")[0]).toContain("aucun");
});
