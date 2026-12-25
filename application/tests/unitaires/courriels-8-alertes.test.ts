import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { courrielAlerte, duree, incidentsExemple, type IncidentAlerte } from "@/lib/courriels/alertes";

/* L'e-mail d'alerte de la surveillance, à l'équipe SkanEcom : le sujet qui dit
   le plus grave d'abord, les incidents ouverts et rétablis, les heures à Tunis
   (UTC+1, sans heure d'été), la durée de la panne. */

afterEach(() => setSystemTime());

const incident = (p: Partial<IncidentAlerte> = {}): IncidentAlerte => ({
  id: 1,
  genre: "page",
  cible: "maymar.tn",
  detail: null,
  echecs: 2,
  ouvert_le: "2026-10-12T14:06:00Z", // 15:06 à Tunis
  clos_le: null,
  boutique: { nom: "Maymar", slug: "maymar" },
  ...p,
});

describe("duree — combien de temps c'est resté cassé", () => {
  test("35 minutes s'écrivent « 35 min »", () => {
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T14:35:00Z")).toBe("35 min");
  });
  test("une panne de moins d'une minute compte pour « 1 min » (jamais « 0 min »)", () => {
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T14:00:00Z")).toBe("1 min");
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T14:00:20Z")).toBe("1 min");
  });
  test("une fin avant le début (horloges décalées) reste « 1 min »", () => {
    expect(duree("2026-10-12T14:10:00Z", "2026-10-12T14:00:00Z")).toBe("1 min");
  });
  test("les minutes s'arrondissent : 59 min 40 s font « 1 h »", () => {
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T14:59:40Z")).toBe("1 h");
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T14:59:20Z")).toBe("59 min");
  });
  test("une heure ronde s'écrit sans minutes : « 2 h »", () => {
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T16:00:00Z")).toBe("2 h");
  });
  test("2 h 10 et 2 h 05 : les minutes sur deux chiffres", () => {
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T16:10:00Z")).toBe("2 h 10");
    expect(duree("2026-10-12T14:00:00Z", "2026-10-12T16:05:00Z")).toBe("2 h 05");
  });
  test("jusqu'à 47 h 59, on compte en heures", () => {
    expect(duree("2026-10-10T00:00:00Z", "2026-10-11T23:59:00Z")).toBe("47 h 59");
  });
  test("à partir de 48 h, on compte en jours arrondis", () => {
    expect(duree("2026-10-10T00:00:00Z", "2026-10-12T00:00:00Z")).toBe("2 jours");
    expect(duree("2026-10-10T00:00:00Z", "2026-10-13T11:00:00Z")).toBe("3 jours"); // 83 h = 3,46 jours
    expect(duree("2026-10-01T00:00:00Z", "2026-10-11T00:00:00Z")).toBe("10 jours");
  });
});

describe("courrielAlerte — le sujet dit le plus grave d'abord", () => {
  test("un seul incident ouvert : la boutique et ce qui casse", () => {
    expect(courrielAlerte([incident()], [], null).sujet).toBe("Alerte · Maymar : la vitrine ne répond plus");
  });
  test("un incident de la plateforme (sans boutique) est dit « La plateforme »", () => {
    const c = courrielAlerte([incident({ genre: "domaine_envoi", cible: "skanecom.tn", boutique: null })], [], null);
    expect(c.sujet).toBe("Alerte · La plateforme : le domaine d'envoi n'est plus vérifié");
  });
  test("chaque genre a sa phrase, sa majuscule de tête ramenée en minuscule après « : »", () => {
    const sujets = (["page", "courriels", "domaine_envoi", "erreurs"] as const)
      .map((genre) => courrielAlerte([incident({ genre })], [], null).sujet);
    expect(sujets).toEqual([
      "Alerte · Maymar : la vitrine ne répond plus",
      "Alerte · Maymar : des e-mails de commande s'entassent",
      "Alerte · Maymar : le domaine d'envoi n'est plus vérifié",
      "Alerte · Maymar : des erreurs de l'application s'enchaînent",
    ]);
  });
  test("le nom propre SkanFact garde ses majuscules dans le sujet et l'aperçu : seule l'initiale de la phrase passe en minuscule", () => {
    // QUOI.skanfact = « Des factures n'arrivent pas à SkanFact » ; seule l'initiale passe en minuscule.
    const ouvert = courrielAlerte([incident({ genre: "skanfact" })], [], null);
    expect(ouvert.sujet).toBe("Alerte · Maymar : des factures n'arrivent pas à SkanFact");
    expect(ouvert.html).toContain("Maymar : des factures n&#39;arrivent pas à SkanFact.");
    expect(ouvert.html).not.toContain("skanfact");
    expect(courrielAlerte([], [incident({ genre: "skanfact", clos_le: "2026-10-12T15:00:00Z" })], null).sujet)
      .toBe("Rétabli · Maymar : les factures arrivent de nouveau à SkanFact");
  });
  test("plusieurs incidents : leur nombre, au pluriel", () => {
    expect(courrielAlerte([incident(), incident({ id: 2 })], [], null).sujet).toBe("Alerte · 2 incidents");
  });
  test("un ouvert et un rétabli : « 1 incident, 1 rétabli », au singulier", () => {
    expect(courrielAlerte([incident()], [incident({ id: 2, clos_le: "2026-10-12T15:00:00Z" })], null).sujet).toBe("Alerte · 1 incident, 1 rétabli");
  });
  test("trois ouverts et deux rétablis : les deux pluriels", () => {
    const o = [incident(), incident({ id: 2 }), incident({ id: 3 })];
    const r = [incident({ id: 4 }), incident({ id: 5 })];
    expect(courrielAlerte(o, r, null).sujet).toBe("Alerte · 3 incidents, 2 rétablis");
  });
  test("un seul rétabli : ce qui est revenu, dit à l'endroit", () => {
    const c = courrielAlerte([], [incident({ genre: "courriels", clos_le: "2026-10-12T15:00:00Z" })], null);
    expect(c.sujet).toBe("Rétabli · Maymar : les e-mails de commande repartent");
  });
  test("plusieurs rétablis : leur nombre", () => {
    expect(courrielAlerte([], [incident(), incident({ id: 2 })], null).sujet).toBe("Rétabli · 2 incidents");
  });
  test("l'essai précède le sujet de « [Essai] » et le dit en premier paragraphe", () => {
    const c = courrielAlerte([incident()], [], null, true);
    expect(c.sujet).toBe("[Essai] Alerte · Maymar : la vitrine ne répond plus");
    expect(c.texte).toContain("Ceci est un essai : rien n'est cassé.");
  });
  test("hors essai, aucun paragraphe d'essai", () => {
    expect(courrielAlerte([incident()], [], null).texte).not.toContain("Ceci est un essai");
  });
});

describe("courrielAlerte — le titre, l'aperçu et le paragraphe", () => {
  test("un incident : « Un incident sur la plateforme », la surveillance réécrira au rétablissement", () => {
    const { texte } = courrielAlerte([incident()], [], null);
    expect(texte).toContain("\nUn incident sur la plateforme\n");
    expect(texte).toContain("Elle vous écrira de nouveau quand ce sera rétabli, pas à chaque passage.");
  });
  test("plusieurs incidents : « Des incidents sur la plateforme »", () => {
    expect(courrielAlerte([incident(), incident({ id: 2 })], [], null).texte).toContain("\nDes incidents sur la plateforme\n");
  });
  test("rien d'ouvert : « C'est rétabli », vérifié au dernier passage", () => {
    const { texte, html } = courrielAlerte([], [incident({ clos_le: "2026-10-12T15:00:00Z" })], null);
    expect(texte).toContain("\nC'est rétabli\n");
    expect(texte).toContain("La surveillance l'a vérifié à son dernier passage.");
    expect(html).toContain("Tout ce qui était cassé répond de nouveau.");
  });
  test("l'aperçu reprend le premier incident ouvert", () => {
    expect(courrielAlerte([incident()], [], null).html).toContain("Maymar : la vitrine ne répond plus.");
  });
  test("au nom de SkanEcom, avec la raison des alertes", () => {
    const { texte } = courrielAlerte([incident()], [], null);
    expect(texte.startsWith("SkanEcom\n")).toBe(true);
    expect(texte).toContain("votre adresse est dans les alertes de la surveillance (console, État technique)");
  });
});

describe("courrielAlerte — les encarts, heures à Tunis", () => {
  test("une vitrine ouverte : sa cible, le détail, depuis quand (heure de Tunis) et les passages manqués", () => {
    const { texte } = courrielAlerte([incident({ detail: "La vitrine répond 502", echecs: 3 })], [], null);
    expect(texte).toContain("Maymar :\nLa vitrine ne répond plus (maymar.tn)\nLa vitrine répond 502\nDepuis le 12/10 à 15:06 · 3 passages sans réponse\n");
  });
  test("une file qui s'entasse : ni cible ni passages, et pas de ligne de détail vide", () => {
    const { texte } = courrielAlerte([incident({ genre: "courriels", cible: "e-mails de commande", detail: null })], [], null);
    expect(texte).toContain("Maymar :\nDes e-mails de commande s'entassent\nDepuis le 12/10 à 15:06\n");
  });
  test("le domaine d'envoi dit son domaine entre parenthèses", () => {
    const { texte } = courrielAlerte([incident({ genre: "domaine_envoi", cible: "maymar.tn" })], [], null);
    expect(texte).toContain("Le domaine d'envoi n'est plus vérifié (maymar.tn)\n");
  });
  test("un rétabli le même jour : « En panne 1 h 04, le 12/10, de 15:06 à 16:10. »", () => {
    const { texte } = courrielAlerte([], [incident({ clos_le: "2026-10-12T15:10:00Z" })], null);
    expect(texte).toContain("Maymar · rétabli :\nLa vitrine répond de nouveau (maymar.tn).\nEn panne 1 h 04, le 12/10, de 15:06 à 16:10.\n");
  });
  test("un rétabli à cheval sur minuit (à Tunis) : « du 12/10 à 23:40 au 13/10 à 01:10 »", () => {
    const { texte } = courrielAlerte([], [incident({ genre: "skanfact", ouvert_le: "2026-10-12T22:40:00Z", clos_le: "2026-10-13T00:10:00Z" })], null);
    expect(texte).toContain("Les factures arrivent de nouveau à SkanFact.\nEn panne 1 h 30, du 12/10 à 23:40 au 13/10 à 01:10.\n");
  });
  test("deux dates UTC différentes mais le même jour à Tunis s'écrivent « le 13/10 »", () => {
    const { texte } = courrielAlerte([], [incident({ genre: "erreurs", ouvert_le: "2026-10-12T23:10:00Z", clos_le: "2026-10-13T01:00:00Z" })], null);
    expect(texte).toContain("Les erreurs de l'application ont cessé.\nEn panne 1 h 50, le 13/10, de 00:10 à 02:00.\n");
  });
  test("un rétabli sans heure de clôture se mesure jusqu'à maintenant", () => {
    setSystemTime(new Date("2026-10-12T14:41:00Z"));
    const { texte } = courrielAlerte([], [incident({ clos_le: null })], null);
    expect(texte).toContain("En panne 35 min, le 12/10, de 15:06 à 15:41.");
  });
  // Une cliente de plus servie, onze qui attendent : l'incident est clos, tout n'est pas traité (alpha, Dar Rim).
  test("des commandes reprises : combien attendent encore, sinon « de nouveau traitées »", () => {
    const repris = (restent: number | null) => courrielAlerte([], [incident({ genre: "commandes", cible: "commandes à traiter", restent, clos_le: "2026-10-12T15:10:00Z" })], null);
    expect(repris(12).sujet).toBe("Rétabli · Maymar : l'équipe s'y est remise, 12 commandes attendent encore");
    expect(repris(12).texte).toContain("Maymar · rétabli :\nL'équipe s'y est remise, 12 commandes attendent encore.\nLaissées 1 h 04, le 12/10, de 15:06 à 16:10.\n");
    expect(repris(12).html).toContain("L&#39;alerte est levée.");
    expect(repris(1).sujet).toBe("Rétabli · Maymar : l'équipe s'y est remise, 1 commande attend encore");
    for (const restent of [0, null]) expect(repris(restent).sujet).toBe("Rétabli · Maymar : les commandes sont de nouveau traitées");
  });
  test("une boutique fermée n'est pas « rétablie » : ni ses commandes traitées, ni sa vitrine revenue", () => {
    const ferme = (genre: IncidentAlerte["genre"]) => incident({ genre, restent: 3, boutique: { nom: "Librairie", slug: "librairie", fermee: true }, clos_le: "2026-10-12T15:10:00Z" });
    const seule = courrielAlerte([], [ferme("commandes")], null);
    expect(seule.sujet).toBe("Fin d'alerte · Librairie : la boutique est fermée, plus rien à surveiller");
    expect(seule.texte).toContain("\nL'alerte est levée\n");
    expect(seule.texte).toContain("Librairie · fermée :\nLa boutique est fermée, plus rien à surveiller.\n");
    const deux = courrielAlerte([], [ferme("page"), incident({ id: 2, clos_le: "2026-10-12T15:10:00Z" })], null);
    expect(deux.texte).toContain("Librairie · fermée :\nLa boutique est fermée, plus rien à surveiller (maymar.tn).\n");
    expect(deux.texte).toContain("\nC'est rétabli\n");
    expect(deux.html).toContain("Ces alertes sont levées.");
    // Ses e-mails, eux, partent encore : la file se dit comme avant.
    expect(courrielAlerte([], [ferme("courriels")], null).sujet).toBe("Rétabli · Librairie : les e-mails de commande repartent");
  });
  test("les ouverts viennent avant les rétablis", () => {
    const { texte } = courrielAlerte([incident({ boutique: { nom: "Dar Alia", slug: "dar-alia" } })], [incident({ clos_le: "2026-10-12T15:00:00Z" })], null);
    expect(texte.indexOf("Dar Alia :")).toBeLessThan(texte.indexOf("Maymar · rétabli :"));
  });
});

describe("courrielAlerte — le bouton vers État technique", () => {
  test("avec l'adresse de la console, le bouton « Ouvrir l'état technique »", () => {
    const { texte } = courrielAlerte([incident()], [], "https://console.skanecom.tn/etat#t-alertes");
    expect(texte).toContain("Ouvrir l'état technique : https://console.skanecom.tn/etat#t-alertes");
  });
  test("sans adresse, pas de bouton", () => {
    expect(courrielAlerte([incident()], [], null).texte).not.toContain("Ouvrir l'état technique");
  });
});

describe("incidentsExemple — l'essai depuis la console", () => {
  test("un incident ouvert il y a 65 min et un rétabli resté 2 h en panne, d'une boutique d'exemple", () => {
    setSystemTime(new Date("2026-10-12T12:00:00Z"));
    const x = incidentsExemple();
    expect(x.ouverts).toHaveLength(1);
    expect(x.retablis).toHaveLength(1);
    expect(x.ouverts[0]).toMatchObject({ genre: "page", echecs: 2, clos_le: null, ouvert_le: "2026-10-12T10:55:00.000Z" });
    expect(x.retablis[0]).toMatchObject({ genre: "courriels", ouvert_le: "2026-10-12T08:50:00.000Z", clos_le: "2026-10-12T10:50:00.000Z" });
    expect(x.ouverts[0].boutique?.nom).toBe("Boutique d'exemple");
  });
  test("l'e-mail d'essai qui en sort : « [Essai] Alerte · 1 incident, 1 rétabli », panne de 2 h", () => {
    setSystemTime(new Date("2026-10-12T12:00:00Z"));
    const x = incidentsExemple();
    const c = courrielAlerte(x.ouverts, x.retablis, null, true);
    expect(c.sujet).toBe("[Essai] Alerte · 1 incident, 1 rétabli");
    expect(c.texte).toContain("Depuis le 12/10 à 11:55 · 2 passages sans réponse");
    expect(c.texte).toContain("En panne 2 h, le 12/10, de 09:50 à 11:50.");
  });
});
