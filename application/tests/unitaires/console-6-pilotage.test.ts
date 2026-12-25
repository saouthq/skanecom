import { describe, expect, test } from "bun:test";
import {
  SEUILS,
  couleursDe,
  depuis,
  evolution,
  ilYa,
  titreEtape,
  vigilances,
  type LignePilotage,
  type Quotas,
  type Sante,
  type SurveillanceLue,
  type Vigilance,
} from "@/lib/console/pilotage";
import { MOT_OUVERTURE } from "@/lib/maintenance";
import { themeDeLaBoutique } from "@/lib/theme";

/* Le poste de pilotage (lib/console/pilotage.ts) : la couleur de chaque
   boutique, et « À surveiller » — ce qui attend, le plus pressant d'abord. */

const NBSP = " ";
const FINE = " "; // l'espace des milliers de toLocaleString("fr-FR")
const MAINTENANT = Date.parse("2026-12-05T12:00:00Z");
const ilYaH = (h: number) => new Date(MAINTENANT - h * 3_600_000).toISOString();
const ilYaJ = (j: number) => ilYaH(j * 24);

const ligne = (b: Partial<LignePilotage> = {}): LignePilotage => ({
  id: "b1", slug: "maymar", nom: "Maymar", statut: "active", demonstration: false, creee_le: ilYaJ(60), hote: null,
  marque: { code: null, couleurs: {}, logo_chemin: null, logo_mode: null, logo_ratio: null, monogramme_chemin: null, image: null },
  mise_en_place: { faites: 11, total: 11, prochaine: null },
  commandes: { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 },
  jours: [0, 0, 0, 0, 0, 0, 0], produits: 10, publies: 10, equipe: 2, support: null, facturation: null, ...b,
});

const sante = (s: Partial<Sante> = {}): Sante => ({
  id: "b1", livrees_30j: 0, refusees_30j: 0, derniere_commande: ilYaH(5),
  sav: { n: 0, depuis: null }, devis: { n: 0, depuis: null }, avis: { n: 0, depuis: null },
  certificats_erreur: [], epuises: 0, publies: 10, formule: "pro", ...s,
});

const quotas = (q: Partial<Quotas> = {}): Quotas => ({
  boutiques: [], forfaits: { email: null, sms: null }, mois: { email: 0, sms: 0 }, jour: { email: 0, sms: 0 }, ...q,
});

const seul = (v: Vigilance[], type: string) => {
  const t = v.filter((x) => x.type === type);
  expect(t).toHaveLength(1);
  return t[0];
};
const types = (v: Vigilance[]) => v.map((x) => x.type);

describe("couleursDe", () => {
  test("l'accent choisi par la boutique, le fond et l'encre de son gabarit", () => {
    const defaut = themeDeLaBoutique({ code: "technique" }).couleurs;
    const c = couleursDe(ligne({ marque: { ...ligne().marque, code: "technique", couleurs: { accent: "#C0FFEE" } } }));
    expect(c).toEqual({ accent: "#C0FFEE", fond: defaut.fond, encre: defaut.encre });
  });
  test("une couleur qui n'est pas un code hexadécimal est ignorée : le défaut du gabarit reste", () => {
    const defaut = themeDeLaBoutique({ code: null }).couleurs;
    const c = couleursDe(ligne({ marque: { ...ligne().marque, couleurs: { accent: "rouge;}", fond: "url(x)" } } }));
    expect(c).toEqual({ accent: defaut.accent, fond: defaut.fond, encre: defaut.encre });
  });
  test("deux gabarits, deux palettes", () => {
    const editorial = couleursDe(ligne());
    const technique = couleursDe(ligne({ marque: { ...ligne().marque, code: "technique" } }));
    expect(editorial).not.toEqual(technique);
  });
});

describe("depuis", () => {
  test("le nombre et son unité liés par une espace insécable", () => {
    expect(depuis(ilYaH(5), MAINTENANT)).toBe(`5${NBSP}h`);
    expect(depuis(ilYaH(5), MAINTENANT)).not.toContain(" ");
  });
  test("en minutes sous l'heure", () => {
    expect(depuis(ilYaH(0), MAINTENANT)).toBe(`0${NBSP}min`);
    expect(depuis(ilYaH(20 / 60), MAINTENANT)).toBe(`20${NBSP}min`);
    expect(depuis(ilYaH(59 / 60), MAINTENANT)).toBe(`59${NBSP}min`);
  });
  test("59 min 40 s : 59 min, pas « 60 min » ni une heure qui n'est pas passée", () => {
    expect(depuis(new Date(MAINTENANT - (59 * 60 + 40) * 1000).toISOString(), MAINTENANT)).toBe(`59${NBSP}min`);
  });
  test("en heures jusqu'à 47 h, celles qui sont passées", () => {
    expect(depuis(ilYaH(1.4), MAINTENANT)).toBe(`1${NBSP}h`);
    expect(depuis(ilYaH(1.5), MAINTENANT)).toBe(`1${NBSP}h`);
    expect(depuis(ilYaH(47), MAINTENANT)).toBe(`47${NBSP}h`);
  });
  test("en jours à partir de 48 h", () => {
    expect(depuis(ilYaH(47.6), MAINTENANT)).toBe(`47${NBSP}h`);
    expect(depuis(ilYaH(48), MAINTENANT)).toBe(`2${NBSP}j`);
    // 26 jours et 14 heures : l'alerte disait 26, la tuile 27 (alpha, console N103).
    expect(depuis(ilYaJ(26.6), MAINTENANT)).toBe(`26${NBSP}j`);
    expect(depuis(ilYaJ(3), MAINTENANT)).toBe(`3${NBSP}j`);
    expect(depuis(ilYaJ(400), MAINTENANT)).toBe(`400${NBSP}j`);
  });
  test("une date à venir (horloges décalées) : 0 min, jamais négatif", () => {
    expect(depuis(ilYaH(-3), MAINTENANT)).toBe(`0${NBSP}min`);
  });
});

describe("ilYa", () => {
  test("sous la minute : « à l'instant »", () => {
    expect(ilYa(ilYaH(0), MAINTENANT)).toBe("à l'instant");
    expect(ilYa(new Date(MAINTENANT - 59_999).toISOString(), MAINTENANT)).toBe("à l'instant");
    expect(ilYa(ilYaH(-1), MAINTENANT)).toBe("à l'instant");
  });
  test("ensuite : « il y a 1 min », « il y a 2 h », « il y a 3 j »", () => {
    expect(ilYa(new Date(MAINTENANT - 60_000).toISOString(), MAINTENANT)).toBe(`il y a 1${NBSP}min`);
    expect(ilYa(ilYaH(2), MAINTENANT)).toBe(`il y a 2${NBSP}h`);
    expect(ilYa(ilYaJ(3), MAINTENANT)).toBe(`il y a 3${NBSP}j`);
  });
});

describe("titreEtape", () => {
  test("le titre de l'étape, la clé à défaut, rien sans étape", () => {
    expect(titreEtape("commande_test")).toBe("Commande test");
    expect(titreEtape("inconnue" as never)).toBe("inconnue");
    expect(titreEtape(null)).toBeNull();
  });
});

describe("vigilances — rien à dire", () => {
  test("sans boutique ni option : rien", () => {
    expect(vigilances([], MAINTENANT)).toEqual([]);
  });
  test("une boutique ouverte, en ordre, reliée à SkanFact : rien", () => {
    const facturation = { client: "c1", raison_sociale: "Maymar SARL", situation: null, lue_le: null, echeance: null, numero: null };
    expect(vigilances([ligne({ facturation })], MAINTENANT, { sante: [sante()], skanfact: true, quotas: quotas() })).toEqual([]);
  });
});

describe("vigilances — commandes à confirmer", () => {
  test("aucun numéro pour joindre SkanEcom : rappelé dès qu'une cliente est ouverte, tu une fois réglé", () => {
    const lu = (contact: { telephone: string | null; whatsapp: string | null } | null, l = [ligne({})]) => vigilances(l, MAINTENANT, { contact }).filter((v) => v.cle === "plateforme:contact");
    expect(lu({ telephone: null, whatsapp: null })[0]).toMatchObject({ niveau: "attention", href: "/courriels/envoi", boutique: null });
    expect(lu({ telephone: null, whatsapp: "+21620000000" })).toEqual([]);
    expect(lu(null)).toEqual([]);
    expect(lu({ telephone: null, whatsapp: null }, [ligne({ demonstration: true })])).toEqual([]);
  });

  test("des clients facturés et aucun RIB à leur montrer : rappelé ; sans client relié, rien", () => {
    const facturation = { client: "c1", raison_sociale: "Maymar SARL", situation: null, lue_le: null, echeance: null, numero: null };
    const lu = (paiement: boolean | undefined, l = [ligne({ facturation })]) => vigilances(l, MAINTENANT, { paiement }).filter((v) => v.cle === "plateforme:paiement");
    expect(lu(false)[0]).toMatchObject({ niveau: "attention", href: "/revenus/factures#t-paiement", boutique: null });
    for (const v of [lu(true), lu(undefined), lu(false, [ligne({})]), lu(false, [ligne({ facturation, demonstration: true })])]) expect(v).toEqual([]);
  });

  test("trois jours sans qu'une commande avance : urgent, un seul signal, avec le dernier geste de l'équipe", () => {
    const c = { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 };
    const lu = (x: object, b: Partial<LignePilotage> = {}) => vigilances([ligne({ commandes: { ...c, ...x }, ...b })], MAINTENANT);
    const arret = lu({ a_confirmer: 5, attente_depuis: ilYaJ(5), a_preparer: 2, preparer_depuis: ilYaJ(4), dernier_geste: null });
    expect(arret).toHaveLength(1);
    expect(arret[0]).toMatchObject({ niveau: "urgent", type: "arret" });
    expect(arret[0].texte).toBe("ne traite plus ses commandes : 5 commandes à confirmer depuis 5 jours, 2 à préparer depuis 4 jours. Son équipe n'a encore traité aucune commande");
    // Une seule à préparer, et personne n'y touche plus.
    expect(lu({ a_preparer: 1, preparer_depuis: ilYaJ(4), dernier_geste: ilYaJ(4) })[0].texte).toContain("1 commande à préparer depuis 4 jours");
    // Une fabrication qui dure, l'équipe au travail : pas un arrêt. Une démonstration : jamais.
    expect(lu({ a_preparer: 2, preparer_depuis: ilYaJ(6), dernier_geste: ilYaH(3) })).toEqual([]);
    expect(lu({ a_confirmer: 5, attente_depuis: ilYaJ(5) }, { demonstration: true })).toEqual([]);
    expect(lu({ a_confirmer: 1, attente_depuis: ilYaJ(4), a_preparer: 1, preparer_depuis: ilYaH(2) })[0].texte).toContain("1 commande à confirmer depuis 4 jours, 1 à préparer.");
  });

  test("fermée, elle ne « traite plus » rien : ce qu'il lui reste à finir, ou rien (alpha, console N102)", () => {
    const c = { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 };
    const fermee = (x: object, b: Partial<LignePilotage> = {}) => vigilances([ligne({ statut: "fermee", commandes: { ...c, ...x }, ...b })], MAINTENANT);
    expect(fermee({ a_confirmer: 2, attente_depuis: ilYaJ(30), a_preparer: 1, preparer_depuis: ilYaJ(30) })).toMatchObject([{
      cle: "b1:reste", type: "reste", niveau: "attention", boutique: expect.anything(), href: "/boutiques/maymar#client",
      texte: "fermée, avec 2 commandes à confirmer et 1 à préparer : son équipe doit les finir",
    }]);
    expect(fermee({ a_preparer: 2, preparer_depuis: ilYaH(1) })[0].texte).toBe("fermée, avec 2 commandes à préparer : son équipe doit les finir");
    expect(fermee({ a_confirmer: 1, attente_depuis: ilYaJ(5) })[0].texte).toBe("fermée, avec 1 commande à confirmer : son équipe doit les finir");
    expect(fermee({})).toEqual([]);
    expect(fermee({ a_confirmer: 2, attente_depuis: ilYaJ(30) }, { demonstration: true })).toEqual([]);
  });

  test("elle demande l'ouverture au public : à faire, tant qu'elle n'est pas ouverte (alpha, console N098)", () => {
    const demandee = { ouverture_demandee: { numero: 14, le: ilYaH(3) } };
    expect(seul(vigilances([ligne({ statut: "en_preparation", ...demandee })], MAINTENANT), "ouverture")).toMatchObject({
      niveau: "attention", href: "/assistance/14", texte: `demande l'ouverture au public depuis 3${NBSP}h`,
    });
    const pause = (message: string) => ({ maintenance: { plateforme: null, boutiques: [{ id: "b1", message, depuis: ilYaJ(2) }] } });
    seul(vigilances([ligne(demandee)], MAINTENANT, pause(MOT_OUVERTURE)), "ouverture");
    // Déjà ouverte à tous (le ticket traîne) : plus rien à ouvrir.
    expect(types(vigilances([ligne(demandee)], MAINTENANT))).not.toContain("ouverture");
    expect(types(vigilances([ligne(demandee)], MAINTENANT, pause("Inventaire")))).not.toContain("ouverture");
    expect(types(vigilances([ligne({ statut: "en_preparation", ouverture_demandee: null })], MAINTENANT))).not.toContain("ouverture");
  });

  const attente = (a_confirmer: number, heures: number, b: Partial<LignePilotage> = {}) =>
    vigilances([ligne({ commandes: { a_confirmer, attente_depuis: ilYaH(heures), semaine: 0, encaisse_semaine: 0 }, ...b })], MAINTENANT);

  test("plus de 2 h : à surveiller, avec le compte et l'ancienneté", () => {
    expect(attente(2, 3)).toMatchObject([{
      cle: "b1:attente", niveau: "attention", type: "attente", boutique: expect.objectContaining({ id: "b1" }),
      href: "/boutiques/maymar/support?motif=Aider+%C3%A0+confirmer+2+commandes+en+attente#ouvrir", texte: `2 commandes à confirmer, la plus ancienne depuis 3${NBSP}h`,
    }]);
  });
  test("au singulier : « 1 commande à confirmer »", () => {
    expect(attente(1, 2)[0].href).toContain("confirmer+1+commande+en+attente");
    expect(attente(1, 2)[0].texte).toBe(`1 commande à confirmer, la plus ancienne depuis 2${NBSP}h`);
  });
  test("moins de 2 h : rien encore", () => {
    expect(attente(4, 1.99)).toEqual([]);
  });
  test("un jour ou plus : urgent", () => {
    expect(attente(1, 24)[0].niveau).toBe("urgent");
    expect(attente(1, 23.9)[0].niveau).toBe("attention");
  });
  test("jamais pour une boutique de démonstration, que personne n'a à confirmer", () => {
    expect(attente(5, 72, { demonstration: true })).toEqual([]);
  });
  test("aucune commande à confirmer, ou sans date : rien", () => {
    expect(attente(0, 72)).toEqual([]);
    expect(vigilances([ligne({ commandes: { a_confirmer: 3, attente_depuis: null, semaine: 0, encaisse_semaine: 0 } })], MAINTENANT)).toEqual([]);
  });
});

describe("vigilances — préparation, support, suspension, maintenance", () => {
  test("en préparation : l'étape où l'on en est et la prochaine, en info", () => {
    const v = vigilances([ligne({ statut: "en_preparation", mise_en_place: { faites: 3, total: 11, prochaine: "catalogue" } })], MAINTENANT);
    expect(v).toEqual([{
      cle: "b1:preparation", niveau: "info", type: "preparation", boutique: expect.anything(), href: "/boutiques/maymar#t-mise-en-place",
      texte: "en préparation, 3 étapes sur 11 · prochaine : catalogue", court: "3/11 · catalogue",
    }]);
  });
  test("une étape ou aucune : singulier ; pas de prochaine connue : on n'en parle pas", () => {
    const un = vigilances([ligne({ statut: "en_preparation", mise_en_place: { faites: 1, total: 11, prochaine: "commande_test" } })], MAINTENANT)[0];
    expect(un.texte).toBe("en préparation, 1 étape sur 11 · prochaine : commande test");
    const zero = vigilances([ligne({ statut: "en_preparation", mise_en_place: { faites: 0, total: 11, prochaine: null } })], MAINTENANT)[0];
    expect(zero.texte).toBe("en préparation, 0 étape sur 11");
    expect(zero.court).toBe("0/11");
  });
  test("un accès support ouvert : regarder ou agir, jusqu'à l'heure de Tunis", () => {
    const lecture = vigilances([ligne({ support: { jusqua: "2026-12-05T14:30:00Z", role: "lecture" } })], MAINTENANT)[0];
    expect(lecture).toMatchObject({ cle: "b1:support", niveau: "attention", href: "/boutiques/maymar/support", texte: "accès support ouvert (regarder) jusqu'à 15:30" });
    const admin = vigilances([ligne({ support: { jusqua: "2026-12-05T23:05:00Z", role: "admin" } })], MAINTENANT)[0];
    expect(admin.texte).toBe("accès support ouvert (agir) jusqu'à 00:05");
  });
  test("une boutique suspendue : sa vitrine est fermée (info)", () => {
    expect(vigilances([ligne({ statut: "suspendue" })], MAINTENANT)).toEqual([
      { cle: "b1:suspendue", niveau: "info", type: "suspendue", boutique: expect.anything(), href: "/boutiques/maymar", texte: "suspendue : sa vitrine est fermée" },
    ]);
  });
  test("ouverte pour son équipe seulement (« Ouverture prochaine ») : un rappel, pas une alerte", () => {
    const v = vigilances([ligne()], MAINTENANT, { maintenance: { plateforme: null, boutiques: [{ id: "b1", depuis: ilYaH(2), message: `  ${MOT_OUVERTURE} ` }] } });
    expect(v).toEqual([{
      cle: "b1:maintenance", niveau: "info", type: "maintenance", boutique: expect.anything(), href: "/boutiques/maymar", court: "pour l'équipe",
      texte: `ouverte pour son équipe seulement depuis 2${NBSP}h : ses visiteurs voient « Ouverture prochaine »`,
    }]);
  });
  test("une vitrine en maintenance (autre message, ou aucun) : à surveiller", () => {
    for (const message of ["Inventaire en cours", null]) {
      const v = vigilances([ligne()], MAINTENANT, { maintenance: { plateforme: null, boutiques: [{ id: "b1", depuis: ilYaJ(3), message }] } });
      expect(v).toEqual([{
        cle: "b1:maintenance", niveau: "attention", type: "maintenance", boutique: expect.anything(), href: "/boutiques/maymar#t-depannage", court: "en maintenance",
        texte: `vitrine en maintenance depuis 3${NBSP}j : ses clients voient la page d'attente`,
      }]);
    }
  });
  test("toute la plateforme en maintenance : urgent, sans boutique", () => {
    const v = vigilances([], MAINTENANT, { maintenance: { plateforme: { message: null, depuis: ilYaH(1 / 3) }, boutiques: [] } });
    expect(v).toEqual([{
      cle: "plateforme:maintenance", niveau: "urgent", type: "maintenance", boutique: null, href: "/etat#t-depannage",
      texte: `toute la plateforme est en maintenance depuis 20${NBSP}min : chaque vitrine montre la page d'attente`,
    }]);
  });
});

describe("vigilances — erreurs de l'application", () => {
  test("une seule erreur de la plateforme : « une erreur du serveur ces 24 heures, il y a 5 min »", () => {
    const v = vigilances([], MAINTENANT, { erreurs: [{ boutique_id: null, erreurs: 1, fois: 1, derniere_le: ilYaH(5 / 60), surface: "serveur" }] });
    expect(v).toEqual([{
      cle: "plateforme:erreurs", niveau: "attention", type: "erreurs", boutique: null, href: "/etat#t-erreurs",
      texte: `une erreur du serveur ces 24 heures, il y a 5${NBSP}min`,
    }]);
  });
  test("beaucoup d'erreurs d'une vitrine : le compte en français, les différentes, la dernière", () => {
    const v = vigilances([ligne()], MAINTENANT, { erreurs: [{ boutique_id: "b1", erreurs: 3, fois: 1234, derniere_le: ilYaH(2), surface: "vitrine" }] });
    expect(v[0]).toMatchObject({
      cle: "b1:erreurs", niveau: "attention", href: "/etat?erreurs=maymar#t-erreurs", court: `1${FINE}234 erreurs en 24 h`,
      texte: `1${FINE}234 erreurs de la vitrine ces 24 heures (3 différentes), la dernière il y a 2${NBSP}h`,
    });
  });
  test("la même erreur répétée, ou autant de fois que d'erreurs : pas de « différentes »", () => {
    const meme = vigilances([ligne()], MAINTENANT, { erreurs: [{ boutique_id: "b1", erreurs: 1, fois: 4, derniere_le: ilYaH(1), surface: "backoffice" }] })[0];
    expect(meme.texte).toBe(`4 erreurs du backoffice ces 24 heures, la dernière il y a 1${NBSP}h`);
    const autant = vigilances([ligne()], MAINTENANT, { erreurs: [{ boutique_id: "b1", erreurs: 2, fois: 2, derniere_le: ilYaH(1), surface: "console" }] })[0];
    expect(autant.texte).toBe(`2 erreurs de la console ces 24 heures, la dernière il y a 1${NBSP}h`);
  });
  test("une erreur unique d'une boutique : « 1 erreur en 24 h » à côté de son nom", () => {
    const v = vigilances([ligne()], MAINTENANT, { erreurs: [{ boutique_id: "b1", erreurs: 1, fois: 1, derniere_le: ilYaH(0), surface: "application" }] })[0];
    expect(v.court).toBe("1 erreur en 24 h");
    expect(v.texte).toBe("une erreur de l'application ces 24 heures, à l'instant");
  });
  test("les démonstrations comprises : elles se montrent", () => {
    const v = vigilances([ligne({ demonstration: true })], MAINTENANT, { erreurs: [{ boutique_id: "b1", erreurs: 1, fois: 1, derniere_le: ilYaH(1), surface: "vitrine" }] });
    expect(types(v)).toEqual(["erreurs"]);
  });
});

describe("vigilances — conditions de service", () => {
  test("aucune version publiée alors qu'une cliente est ouverte : info pour la plateforme", () => {
    const v = vigilances([ligne()], MAINTENANT, { conditions: { en_vigueur: null, brouillon: true, manquantes: [] } });
    expect(v).toEqual([{
      cle: "plateforme:conditions", niveau: "info", type: "conditions", boutique: null, href: "/conditions",
      texte: "conditions de service pas encore publiées (un brouillon attend) : rien n'est encore accepté par les commerçants",
    }]);
    const sans = vigilances([ligne()], MAINTENANT, { conditions: { en_vigueur: null, brouillon: false, manquantes: [] } });
    expect(sans[0].texte).toBe("conditions de service pas encore publiées : rien n'est encore accepté par les commerçants");
  });
  test("seulement des démonstrations ou des boutiques en préparation : rien à dire", () => {
    const v = vigilances([ligne({ demonstration: true }), ligne({ id: "b2", statut: "en_preparation" })], MAINTENANT, {
      conditions: { en_vigueur: null, brouillon: false, manquantes: [] },
    });
    expect(types(v)).toEqual(["preparation"]);
  });
  test("une boutique ouverte qui n'a pas accepté la version en vigueur", () => {
    const v = vigilances([ligne(), ligne({ id: "b2", slug: "atlas" })], MAINTENANT, { conditions: { en_vigueur: 3, brouillon: false, manquantes: ["b2"] } });
    expect(v).toEqual([{
      cle: "b2:conditions", niveau: "attention", type: "conditions", boutique: expect.objectContaining({ id: "b2" }), href: "/conditions",
      texte: "ouverte sans avoir accepté les conditions de service (version 3) : son propriétaire les trouve dans son backoffice",
      court: "version 3 à accepter",
    }]);
  });
});

describe("vigilances — e-mails refusés et rappels", () => {
  test("des e-mails refusés sur la semaine : « 1 e-mail refusé », « 3 e-mails refusés »", () => {
    expect(vigilances([], MAINTENANT, { envoisRefuses: 1 })).toEqual([{
      cle: "plateforme:envois", niveau: "attention", type: "envois", boutique: null, href: "/journal?vue=envois&echecs=1",
      texte: "1 e-mail refusé sur 7 jours : codes de connexion ou confirmations qui ne sont pas partis",
    }]);
    expect(vigilances([], MAINTENANT, { envoisRefuses: 3 })[0].texte).toStartWith("3 e-mails refusés sur 7 jours");
    expect(vigilances([], MAINTENANT, { envoisRefuses: 0 })).toEqual([]);
  });

  const rappel = (texte: string, jour: string, boutique = "b1") => ({ id: 7, texte, rappel: jour, boutique: { id: boutique, slug: "maymar", nom: "Maymar" }, auteur: "Skander" });

  test("un rappel venu aujourd'hui : « rappel du jour »", () => {
    expect(vigilances([ligne()], MAINTENANT, { rappels: [rappel("Rappeler pour la formation", "2026-12-05")] })).toEqual([{
      cle: "b1:rappel:7", niveau: "attention", type: "rappel", boutique: expect.anything(), href: "/boutiques/maymar#t-notes",
      texte: "rappel du jour — « Rappeler pour la formation »",
    }]);
  });
  test("un rappel en retard dit son jour : « rappel du 3 déc. »", () => {
    expect(vigilances([ligne()], MAINTENANT, { rappels: [rappel("Relancer", "2026-12-03")] })[0].texte).toBe("rappel du 3 déc. — « Relancer »");
  });
  test("le jour se lit à Tunis : à 23 h 30 UTC le 5, un rappel du 6 est « du jour »", () => {
    const tard = Date.parse("2026-12-05T23:30:00Z");
    expect(vigilances([ligne()], tard, { rappels: [rappel("x", "2026-12-06")] })[0].texte).toBe("rappel du jour — « x »");
    expect(vigilances([ligne()], tard, { rappels: [rappel("x", "2026-12-05")] })[0].texte).toBe("rappel du 5 déc. — « x »");
  });
  test("un long texte est coupé à 88 caractères, sans espace avant les points de suspension", () => {
    const texte = `${"a".repeat(87)} ${"b".repeat(20)}`;
    expect(vigilances([ligne()], MAINTENANT, { rappels: [rappel(texte, "2026-12-05")] })[0].texte).toBe(`rappel du jour — « ${"a".repeat(87)}… »`);
    const juste = "c".repeat(90);
    expect(vigilances([ligne()], MAINTENANT, { rappels: [rappel(juste, "2026-12-05")] })[0].texte).toBe(`rappel du jour — « ${juste} »`);
  });
  test("le rappel d'une boutique absente de la liste est laissé", () => {
    expect(vigilances([ligne()], MAINTENANT, { rappels: [rappel("x", "2026-12-05", "b9")] })).toEqual([]);
  });
});

describe("vigilances — facturation SkanFact", () => {
  const facturation = (echeance: string | null, numero: string | null = "F-2026-001") =>
    ({ client: "c1", raison_sociale: "Maymar SARL", situation: null, lue_le: null, echeance, numero });

  test("une facture échue depuis plus de 15 jours, non réglée", () => {
    const v = vigilances([ligne({ facturation: facturation("2026-11-15") })], MAINTENANT);
    expect(v).toMatchObject([{
      cle: "b1:facturation", niveau: "attention", type: "facturation", boutique: expect.anything(), href: "/boutiques/maymar/facturation#relancer",
      texte: "facture F-2026-001 échue depuis 20 jours, non réglée dans SkanFact. Personne ne l'a encore relancée",
    }]);
  });
  test("sans numéro connu : « facture échue depuis … »", () => {
    expect(vigilances([ligne({ facturation: facturation("2026-11-15", null) })], MAINTENANT)[0].texte).toBe("facture échue depuis 20 jours, non réglée dans SkanFact. Personne ne l'a encore relancée");
  });
  test("la dernière relance se lit ; sans personne à joindre, elle le dit (alpha, console N108)", () => {
    const dit = (x: object) => vigilances([ligne({ facturation: { ...facturation("2026-11-15"), ...x } })], MAINTENANT)[0].texte;
    expect(dit({ relance: { le: "2026-12-03T10:00:00Z", canal: "whatsapp", par: "Skander" } })).toBe("facture F-2026-001 échue depuis 20 jours, non réglée dans SkanFact. Relancée le 3 décembre par WhatsApp (Skander)");
    expect(dit({ joignable: false })).toEndWith("Personne ne l'a encore relancée ; sa fiche n'a ni propriétaire, ni téléphone, ni e-mail : trouvez-en un d'abord");
  });
  test("première facture passée, colis qui dorment, fermeture prévue, arrêt demandé (alpha, console N112, N116, N117)", () => {
    const vu = (x: Partial<LignePilotage>) => vigilances([ligne(x)], MAINTENANT).map((v) => [v.type, v.niveau, v.texte]);
    expect(vu({ premiere_passee: "2026-12-01" })).toEqual([["premiere-facture", "attention", "sa première facture était convenue pour le 1er décembre 2026, et rien n'est parti : créez son abonnement, ou convenez d'une autre date"]]);
    expect(vu({ premiere_passee: "2026-12-01", demonstration: true })).toEqual([]);
    const commandes = { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0, colis_en_retard: 12, colis_en_retard_millimes: 405700, colis_depuis: ilYaJ(21), en_route_millimes: 405700 };
    expect(vu({ commandes })).toEqual([["colis", "attention", "12 colis partis depuis plus de 5 jours, le plus ancien depuis 21 jours, 405,700 TND à encaisser : un appel au transporteur"]]);
    expect(vu({ commandes, demonstration: true })).toEqual([]);
    expect(vu({ commandes: { ...commandes, colis_en_retard: 0 }, ferme_le: "2026-12-10" })).toEqual([["fermeture", "attention", "ferme le 10 décembre 2026 au soir, dans 5 jours, avec 405,700 TND encore en route"]]);
    expect(vu({ ferme_le: "2027-01-31" })).toEqual([["fermeture", "info", "ferme le 31 janvier 2027 au soir, dans 57 jours"]]);
    expect(vu({ arret_demande: { numero: 4, le: ilYaJ(3) } })).toEqual([["arret-demande", "attention", "demande à arrêter son abonnement depuis 3\u00a0j"]]);
  });
  test(`${15} jours tout juste : pas encore`, () => {
    expect(vigilances([ligne({ facturation: facturation("2026-11-20") })], MAINTENANT)).toEqual([]);
    expect(types(vigilances([ligne({ facturation: facturation("2026-11-19") })], MAINTENANT))).toEqual(["facturation"]);
  });
  test("le nombre de jours se règle sur Revenus : cinq, ou dès le premier (alpha, console N095)", () => {
    const apres = (seuil_retard: number, echeance: string) => types(vigilances([ligne({ facturation: { ...facturation(echeance), seuil_retard } })], MAINTENANT));
    expect(apres(5, "2026-11-29")).toEqual(["facturation"]);
    expect(apres(5, "2026-11-30")).toEqual([]);
    expect(apres(0, "2026-12-04")).toEqual(["facturation"]);
    expect(apres(0, "2026-12-05")).toEqual([]);
  });
  test("jamais pour une démonstration", () => {
    expect(vigilances([ligne({ demonstration: true, facturation: facturation("2026-01-01") })], MAINTENANT, { skanfact: true })).toEqual([]);
  });
  test("SkanFact branché, une cliente ouverte sans client SkanFact : info", () => {
    expect(vigilances([ligne()], MAINTENANT, { skanfact: true })).toEqual([{
      cle: "b1:sans-client", niveau: "info", type: "sans-client", boutique: expect.anything(), href: "/boutiques/maymar/facturation",
      texte: "ouverte sans client SkanFact : ses factures ne se suivent pas ici",
    }]);
  });
  test("pas de « sans client » sans SkanFact, pour une démonstration, ou une boutique pas encore ouverte", () => {
    expect(vigilances([ligne()], MAINTENANT)).toEqual([]);
    expect(vigilances([ligne({ demonstration: true })], MAINTENANT, { skanfact: true })).toEqual([]);
    expect(types(vigilances([ligne({ statut: "en_preparation" })], MAINTENANT, { skanfact: true }))).toEqual(["preparation"]);
  });
  test("une cliente reliée, sans facture échue : rien", () => {
    expect(vigilances([ligne({ facturation: facturation(null) })], MAINTENANT, { skanfact: true })).toEqual([]);
  });
});

describe("vigilances — santé d'une boutique ouverte", () => {
  const avec = (s: Partial<Sante>, b: Partial<LignePilotage> = {}) => vigilances([ligne(b)], MAINTENANT, { sante: [sante(s)] });

  test("un refus sur quatre à la livraison : à surveiller, en pourcentage", () => {
    expect(avec({ livrees_30j: 6, refusees_30j: 2 })).toEqual([{
      cle: "b1:refus", niveau: "attention", type: "refus", boutique: expect.anything(), href: "/tableau?boutique=maymar",
      texte: "25 % de refus à la livraison sur 30 jours (2 sur 8 colis)", court: undefined,
    }]);
  });
  test("40 % de refus ou plus : urgent", () => {
    expect(avec({ livrees_30j: 6, refusees_30j: 4 })[0]).toMatchObject({ niveau: "urgent", texte: "40 % de refus à la livraison sur 30 jours (4 sur 10 colis)" });
  });
  test("sous 25 %, ou moins de cinq colis clos : on ne crie pas", () => {
    expect(avec({ livrees_30j: 7, refusees_30j: 2 })).toEqual([]);
    expect(avec({ livrees_30j: 0, refusees_30j: SEUILS.refusMinimum - 1 })).toEqual([]);
  });
  test("aucune commande depuis 14 jours", () => {
    expect(avec({ derniere_commande: ilYaJ(14) })[0]).toMatchObject({ cle: "b1:silence", niveau: "attention", texte: "aucune commande depuis 14 jours" });
    expect(avec({ derniere_commande: ilYaJ(13.9) })).toEqual([]);
  });
  test("jamais de commande, ouverte depuis 14 jours ou plus", () => {
    expect(avec({ derniere_commande: null }, { creee_le: ilYaJ(20) })[0].texte).toBe("ouverte depuis 20 jours, aucune commande encore");
    expect(avec({ derniere_commande: null }, { creee_le: ilYaJ(10) })).toEqual([]);
  });
  test("« ouverte depuis N jours » compte depuis l'ouverture, pas depuis la création", () => {
    // Préparée trois semaines, ouverte ce matin : rien à signaler.
    expect(avec({ derniere_commande: null, ouverte_le: ilYaJ(0.2) }, { creee_le: ilYaJ(21) })).toEqual([]);
    // Ouverte il y a quinze jours (créée il y a quarante) : c'est l'ouverture qui compte.
    expect(avec({ derniere_commande: null, ouverte_le: ilYaJ(15) }, { creee_le: ilYaJ(40) })[0].texte).toBe("ouverte depuis 15 jours, aucune commande encore");
  });
  test("ouverte sans formule : tout lui est ouvert (info)", () => {
    expect(avec({ formule: null })).toEqual([{
      cle: "b1:formule", niveau: "info", type: "formule", boutique: expect.anything(), href: "/boutiques/maymar#t-formule",
      texte: "ouverte sans formule : tout lui est ouvert", court: undefined,
    }]);
  });
  test("des demandes de SAV sans réponse depuis 48 h", () => {
    expect(avec({ sav: { n: 2, depuis: ilYaH(50) } })[0]).toMatchObject({
      cle: "b1:sav", niveau: "attention", href: "/boutiques/maymar", texte: `2 demandes de SAV sans réponse, la plus ancienne depuis 2${NBSP}j`,
    });
    expect(avec({ sav: { n: 1, depuis: ilYaH(48) } })[0].texte).toBe(`1 demande de SAV sans réponse, la plus ancienne depuis 2${NBSP}j`);
    expect(avec({ sav: { n: 1, depuis: ilYaH(47) } })).toEqual([]);
    expect(avec({ sav: { n: 0, depuis: ilYaH(100) } })).toEqual([]);
    expect(avec({ sav: { n: 3, depuis: null } })).toEqual([]);
  });
  test("des devis à chiffrer depuis 24 h", () => {
    expect(avec({ devis: { n: 1, depuis: ilYaH(24) } })[0]).toMatchObject({ cle: "b1:devis", texte: `1 devis à chiffrer, le plus ancien depuis 24${NBSP}h` });
    expect(avec({ devis: { n: 1, depuis: ilYaH(23) } })).toEqual([]);
  });
  test("des avis à relire depuis 3 jours (info, le compte à côté du nom)", () => {
    expect(avec({ avis: { n: 3, depuis: ilYaJ(3) } })[0]).toMatchObject({
      cle: "b1:avis", niveau: "info", texte: `3 avis à relire avant publication, le plus ancien depuis 3${NBSP}j`, court: `3 avis, depuis 3${NBSP}j`,
    });
    expect(avec({ avis: { n: 3, depuis: ilYaJ(2.9) } })).toEqual([]);
  });
  test("un certificat en erreur : urgent, un signal par domaine", () => {
    const v = avec({ certificats_erreur: ["maymar.tn", "www.maymar.tn"] });
    expect(v.map((x) => [x.cle, x.niveau, x.type, x.href])).toEqual([
      ["b1:certificat:maymar.tn", "urgent", "certificat", "/boutiques/maymar#t-domaines"],
      ["b1:certificat:www.maymar.tn", "urgent", "certificat", "/boutiques/maymar#t-domaines"],
    ]);
    expect(v[0].texte).toBe("certificat en erreur sur maymar.tn : les visiteurs voient un avertissement");
  });
  test("la moitié de la vitrine épuisée", () => {
    expect(avec({ epuises: 5, publies: 10 })[0]).toMatchObject({ cle: "b1:epuises", texte: "5 produits épuisés sur 10 en vitrine" });
    expect(avec({ epuises: 1, publies: 2 })[0].texte).toBe("1 produit épuisé sur 2 en vitrine");
    expect(avec({ epuises: 4, publies: 10 })).toEqual([]);
    expect(avec({ epuises: 3, publies: 0 })).toEqual([]);
    // Un droit prêté qui finit dans la semaine : on le voit venir (alpha, console N075).
    expect(avec({ prets: [{ libelle: "Codes promo", jusqu_au: "2027-01-31" }, { libelle: "Avis clients", jusqu_au: "2027-02-02" }] })[0])
      .toMatchObject({ cle: "b1:pret", niveau: "attention", texte: "prêt bientôt fini : Codes promo, jusqu'au 31 janv. 2027. À lui dire, à prolonger ou à lui vendre" });
    expect(avec({ prets: [] })).toEqual([]);
  });
  test("une boutique suspendue, fermée ou en préparation ne vend pas : pas de signal d'activité", () => {
    const pire = { livrees_30j: 0, refusees_30j: 10, derniere_commande: null, formule: null, epuises: 10, publies: 10 };
    expect(types(avec(pire, { statut: "suspendue" }))).toEqual(["suspendue"]);
    expect(avec(pire, { statut: "fermee" })).toEqual([]);
    expect(types(avec(pire, { statut: "en_preparation" }))).toEqual(["preparation"]);
  });
  test("une démonstration n'a pas de signal de santé", () => {
    expect(avec({ refusees_30j: 10, formule: null }, { demonstration: true })).toEqual([]);
  });
  test("une santé sans boutique correspondante est ignorée", () => {
    expect(vigilances([ligne()], MAINTENANT, { sante: [sante({ id: "b9", formule: null })] })).toEqual([]);
  });
});

describe("vigilances — surveillance horaire", () => {
  const releve = (r: Partial<NonNullable<SurveillanceLue["dernier"]>["releves"][number]>) => ({
    boutique_id: "b1", genre: "page", cible: "maymar.tn", ok: true, lent: false, detail: null, ...r,
  });
  const sv = (releves: ReturnType<typeof releve>[], derniere_heure: string | null = ilYaH(0.5)): SurveillanceLue => ({
    dernier: { debut: ilYaH(0.5), releves }, derniere_heure,
  });

  test("une vitrine lente : à surveiller, détail en minuscule", () => {
    const v = vigilances([ligne()], MAINTENANT, { surveillance: sv([releve({ lent: true, detail: "4,2 s pour l'accueil" })]) });
    expect(v).toEqual([{
      cle: "b1:lente:maymar.tn", niveau: "attention", type: "lente", boutique: expect.anything(), href: "/etat#t-surveillance",
      texte: "vitrine lente sur maymar.tn — 4,2 s pour l'accueil",
    }]);
  });
  test("une vitrine qui ne s'ouvre pas : urgent ; « Injoignable : » n'est pas répété", () => {
    const v = vigilances([ligne()], MAINTENANT, { surveillance: sv([releve({ ok: false, detail: "Injoignable : Le nom ne répond pas" })]) });
    expect(v[0]).toMatchObject({ cle: "b1:panne:maymar.tn", niveau: "urgent", texte: "la vitrine ne s'ouvre pas sur maymar.tn — le nom ne répond pas" });
    const nu = vigilances([ligne()], MAINTENANT, { surveillance: sv([releve({ ok: false, lent: true })]) });
    expect(nu[0].texte).toBe("la vitrine ne s'ouvre pas sur maymar.tn");
    const seulementTitre = vigilances([ligne()], MAINTENANT, { surveillance: sv([releve({ ok: false, detail: "injoignable:" })]) });
    expect(seulementTitre[0].texte).toBe("la vitrine ne s'ouvre pas sur maymar.tn");
  });
  test("une vitrine en erreur de certificat a déjà son signal : pas de « ne s'ouvre pas » en plus", () => {
    const v = vigilances([ligne()], MAINTENANT, {
      sante: [sante({ certificats_erreur: ["maymar.tn"] })], surveillance: sv([releve({ ok: false, detail: "Certificat refusé" })]),
    });
    expect(types(v)).toEqual(["certificat"]);
  });
  test("les files coincées : e-mails de commande, factures SkanFact", () => {
    const v = vigilances([ligne()], MAINTENANT, {
      surveillance: sv([releve({ genre: "courriels", ok: false, detail: "12 en attente" }), releve({ genre: "skanfact", ok: false })]),
    });
    expect(v.map((x) => [x.cle, x.texte])).toEqual([
      ["b1:courriels-coinces", "e-mails de commande qui ne partent pas — 12 en attente"],
      ["b1:skanfact-coince", "factures qui n'arrivent pas dans SkanFact"],
    ]);
  });
  test("un domaine d'envoi éteint : ses e-mails repartent de l'adresse de la plateforme", () => {
    const v = vigilances([ligne()], MAINTENANT, { surveillance: sv([releve({ genre: "domaine_envoi", cible: "mail.maymar.tn", ok: false, detail: "DKIM absent" })]) });
    expect(v[0]).toMatchObject({
      cle: "b1:domaine-envoi", niveau: "attention", href: "/boutiques/maymar/courriels",
      texte: "domaine d'envoi mail.maymar.tn éteint — dKIM absent : ses e-mails repartent de l'adresse de la plateforme",
    });
  });
  test("un relevé en ordre, sans boutique connue ou d'un genre inconnu : rien", () => {
    const v = vigilances([ligne()], MAINTENANT, {
      surveillance: sv([releve({}), releve({ boutique_id: null, ok: false }), releve({ boutique_id: "b9", ok: false }), releve({ genre: "autre", ok: false })]),
    });
    expect(v).toEqual([]);
  });
  test("la surveillance elle-même : plus de passage depuis plus de 2 h", () => {
    expect(vigilances([], MAINTENANT, { surveillance: { dernier: null, derniere_heure: ilYaH(3) } })).toEqual([{
      cle: "plateforme:surveillance", niveau: "attention", type: "surveillance", boutique: null, href: "/etat#t-surveillance",
      texte: `la surveillance horaire ne tourne plus : dernier passage il y a 3${NBSP}h`,
    }]);
    expect(vigilances([], MAINTENANT, { surveillance: { dernier: null, derniere_heure: ilYaH(2) } })).toEqual([]);
    expect(vigilances([], MAINTENANT, { surveillance: { dernier: null, derniere_heure: null } })).toEqual([]);
  });
});

describe("vigilances — quotas et forfaits d'envoi", () => {
  test("le forfait du mois à 80 % : à surveiller, avec son pourcentage", () => {
    const v = vigilances([], MAINTENANT, { quotas: quotas({ forfaits: { email: { fournisseur: "Brevo", mois: 10_000, jour: null }, sms: null }, mois: { email: 8_500, sms: 0 } }) });
    expect(v).toEqual([{
      cle: "plateforme:forfait-email", niveau: "attention", type: "forfait-email", boutique: null, href: "/consommation#t-forfait",
      texte: `Brevo : 8${FINE}500 e-mails sur 10${FINE}000 ce mois (85 %)`,
    }]);
  });
  test("le forfait du mois plein : urgent, le fournisseur refuse au-delà", () => {
    const v = vigilances([], MAINTENANT, { quotas: quotas({ forfaits: { email: null, sms: { fournisseur: null, mois: 1000, jour: null } }, mois: { email: 0, sms: 1000 } }) });
    expect(v[0]).toMatchObject({ niveau: "urgent", texte: `Forfait du fournisseur : 1${FINE}000 SMS sur 1${FINE}000 ce mois — le fournisseur refuse au-delà` });
  });
  test("sous 80 %, ou sans forfait du mois : rien", () => {
    expect(vigilances([], MAINTENANT, { quotas: quotas({ forfaits: { email: { fournisseur: "Brevo", mois: 10_000, jour: null }, sms: null }, mois: { email: 7_999, sms: 0 } }) })).toEqual([]);
    expect(vigilances([], MAINTENANT, { quotas: quotas({ forfaits: { email: { fournisseur: "Brevo", mois: null, jour: null }, sms: null }, mois: { email: 99_999, sms: 0 } }) })).toEqual([]);
  });
  test("le forfait du jour : à surveiller à 80 %, urgent plein", () => {
    const q = (n: number) => quotas({ forfaits: { email: null, sms: { fournisseur: "Twilio", mois: null, jour: 300 } }, jour: { email: 0, sms: n } });
    expect(vigilances([], MAINTENANT, { quotas: q(250) })).toEqual([{
      cle: "plateforme:forfait-sms:jour", niveau: "attention", type: "forfait-sms", boutique: null, href: "/consommation#t-forfait",
      texte: "Twilio : 250 SMS sur 300 aujourd'hui",
    }]);
    expect(vigilances([], MAINTENANT, { quotas: q(300) })[0].niveau).toBe("urgent");
    expect(vigilances([], MAINTENANT, { quotas: q(239) })).toEqual([]);
  });
  test("une boutique à 80 % de son quota : info, en pourcentage", () => {
    const v = vigilances([ligne()], MAINTENANT, { quotas: quotas({ boutiques: [{ id: "b1", canal: "email", envoyes: 80, quota: 100 }] }) });
    expect(v).toEqual([{
      cle: "b1:quota-email", niveau: "info", type: "quota-email", boutique: expect.anything(), href: "/consommation#t-b-maymar",
      texte: "80 % de son quota d'e-mails (80 sur 100)", court: "80/100",
    }]);
  });
  test("pile à son quota : 100 %, encore une info", () => {
    expect(vigilances([ligne()], MAINTENANT, { quotas: quotas({ boutiques: [{ id: "b1", canal: "sms", envoyes: 100, quota: 100 }] }) })[0])
      .toMatchObject({ niveau: "info", texte: "100 % de son quota de SMS (100 sur 100)" });
  });
  test("au-delà de son quota : à surveiller", () => {
    expect(vigilances([ligne()], MAINTENANT, { quotas: quotas({ boutiques: [{ id: "b1", canal: "sms", envoyes: 1_200, quota: 1_000 }] }) })[0]).toMatchObject({
      niveau: "attention", texte: `au-delà de son quota de SMS : 1${FINE}200 sur 1${FINE}000 ce mois`, court: `1${FINE}200/1${FINE}000`,
    });
  });
  test("un quota nul : rien tant que rien n'est envoyé, au-delà dès le premier envoi", () => {
    expect(vigilances([ligne()], MAINTENANT, { quotas: quotas({ boutiques: [{ id: "b1", canal: "email", envoyes: 0, quota: 0 }] }) })).toEqual([]);
    expect(vigilances([ligne()], MAINTENANT, { quotas: quotas({ boutiques: [{ id: "b1", canal: "email", envoyes: 3, quota: 0 }] }) })[0].texte)
      .toBe("au-delà de son quota d'e-mails : 3 sur 0 ce mois");
  });
  test("sous 80 %, ou une boutique absente de la liste : rien", () => {
    expect(vigilances([ligne()], MAINTENANT, { quotas: quotas({ boutiques: [{ id: "b1", canal: "email", envoyes: 79, quota: 100 }] }) })).toEqual([]);
    expect(vigilances([ligne()], MAINTENANT, { quotas: quotas({ boutiques: [{ id: "b9", canal: "email", envoyes: 500, quota: 100 }] }) })).toEqual([]);
  });
});

describe("vigilances — l'ordre", () => {
  test("le plus pressant d'abord : urgent, puis à surveiller, puis info — à gravité égale, la plateforme en panne, l'argent, puis l'ancienneté", () => {
    const v = vigilances(
      [
        ligne({ statut: "en_preparation", id: "b0", slug: "prep", mise_en_place: { faites: 2, total: 11, prochaine: "marque" } }),
        ligne({ commandes: { a_confirmer: 1, attente_depuis: ilYaH(3), semaine: 0, encaisse_semaine: 0 }, support: { jusqua: ilYaH(-2), role: "admin" } }),
        ligne({ id: "b2", slug: "atlas", commandes: { a_confirmer: 9, attente_depuis: ilYaJ(2), semaine: 0, encaisse_semaine: 0 } }),
      ],
      MAINTENANT,
      { envoisRefuses: 2, maintenance: { plateforme: { message: null, depuis: ilYaH(1) }, boutiques: [] } },
    );
    expect(v.map((x) => x.cle)).toEqual([
      "plateforme:maintenance", "b2:attente",
      "b1:attente", "plateforme:envois", "b1:support",
      "b0:preparation",
    ]);
    expect(v.map((x) => x.niveau)).toEqual(["urgent", "urgent", "attention", "attention", "attention", "info"]);
  });

  test("le genre de chaque signal se lit dans sa clé", () => {
    const v = vigilances([ligne()], MAINTENANT, { sante: [sante({ certificats_erreur: ["a.tn"] })], rappels: [{ id: 1, texte: "x", rappel: "2026-12-05", boutique: { id: "b1", slug: "maymar", nom: "Maymar" }, auteur: null }] });
    expect(v.map((x) => [x.cle, x.type])).toEqual([["b1:certificat:a.tn", "certificat"], ["b1:rappel:1", "rappel"]]);
  });
});

describe("evolution : une période comparée à celle d'avant", () => {
  test("le pourcentage tant qu'il se lit, le nombre de fois ensuite", () => {
    expect(evolution(0, 0).texte).toBe("—");
    expect(evolution(4, 0)).toEqual({ texte: "nouveau", sens: "haut" });
    expect(evolution(100, 100)).toEqual({ texte: "stable", sens: "egal" });
    expect(evolution(112, 100)).toEqual({ texte: "+12 %", sens: "haut" });
    expect(evolution(70, 100)).toEqual({ texte: "−30 %", sens: "bas" });
    expect(evolution(499, 100).texte).toBe("+399 %");
    expect(evolution(500, 100)).toEqual({ texte: "5 fois plus", sens: "haut" });
    expect(evolution(91, 1).texte).toBe("91 fois plus");
  });
});

describe("des commandes à un prix cassé (alpha, console N110)", () => {
  const prix_casses = { n: 2, manque: 0, numeros: ["A-1", "A-2"] };
  test("à surveiller, jamais pour une démonstration", () => {
    const v = vigilances([ligne({ prix_casses })], MAINTENANT).find((x) => x.type === "prix-casse");
    expect(v?.texte).toBe("2 commandes à un prix corrigé depuis (A-1, A-2)");
    expect(v?.href).toEndWith("/diagnostic");
    expect(vigilances([ligne({ prix_casses, demonstration: true })], MAINTENANT).some((x) => x.type === "prix-casse")).toBe(false);
  });
});

describe("pas validée chez Google (alpha, console N115 : « 0 sur 6 » après sept semaines, et rien ne le disait)", () => {
  const depuis = (jours: number) => new Date(MAINTENANT - jours * 86_400_000).toISOString();
  const lu = (jours: number, valide = false, b: Partial<LignePilotage> = {}) =>
    vigilances([ligne(b)], MAINTENANT, { sante: [sante({ google: { valide, depuis: depuis(jours) } })] }).find((v) => v.type === "google");
  test("trois semaines : une information ; six : à surveiller", () => {
    expect(lu(20)).toBeUndefined();
    expect(lu(21)).toMatchObject({ niveau: "info", court: "3 semaines", href: "/referencement" });
    expect(lu(49)).toMatchObject({ niveau: "attention", texte: "ouverte depuis 7 semaines, pas encore validée chez Google" });
  });
  test("validée, démonstration, suspendue, ou à l'adresse de l'aperçu : rien", () => {
    expect(lu(49, true)).toBeUndefined();
    expect(lu(49, false, { demonstration: true })).toBeUndefined();
    expect(lu(49, false, { statut: "suspendue" })).toBeUndefined();
    expect(lu(49, false, { hote: "x.workers.dev" })).toBeUndefined();
  });
});
