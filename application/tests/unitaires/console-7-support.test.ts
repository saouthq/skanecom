import { describe, expect, test } from "bun:test";
import {
  DUREES_SUPPORT, MODES_SUPPORT, dureeSupport, finSupport, heureSupport, resteSupport, type AccesSupport,
} from "@/lib/console/support";

/* L'accès support (C7) : ses libellés, l'heure à Tunis (UTC+1, sans heure
   d'été), le temps qui reste et la durée réelle d'un accès. */

const acces = (a: Partial<AccesSupport> = {}): AccesSupport => ({
  id: 1, qui: "Skander", role: "lecture", motif: "Vérifier une commande", ouvert_le: "2026-12-05T13:00:00Z",
  expire_le: "2026-12-05T14:00:00Z", ferme_le: null, ferme_par: null, ouvert: false, fin: "2026-12-05T14:00:00Z", vous: false, ...a,
});

describe("heureSupport — l'heure à Tunis", () => {
  test("14:20 UTC s'écrit 15:20 à Tunis", () => {
    expect(heureSupport("2026-12-05T14:20:00Z")).toBe("15:20");
  });

  test("pas d'heure d'été en Tunisie : en juillet aussi, UTC + 1", () => {
    expect(heureSupport("2026-07-14T14:20:00Z")).toBe("15:20");
  });

  test("les heures et minutes sur deux chiffres, minuit compris", () => {
    expect(heureSupport("2026-12-05T08:05:00Z")).toBe("09:05");
    expect(heureSupport("2026-12-05T23:00:00Z")).toBe("00:00");
  });

  test("un instant avec décalage est ramené à Tunis", () => {
    expect(heureSupport("2026-12-05T16:20:00+02:00")).toBe("15:20");
  });
});

describe("resteSupport — le temps qui reste avant la fin de l'accès", () => {
  const maintenant = new Date("2026-12-05T13:00:00Z");
  const dans = (minutes: number) => new Date(maintenant.getTime() + minutes * 60_000).toISOString();

  test("moins d'une heure : « encore 42 min »", () => {
    expect(resteSupport(dans(42), maintenant)).toBe("encore 42 min");
  });

  test("une minute entamée compte pour une minute", () => {
    expect(resteSupport(dans(41.2), maintenant)).toBe("encore 42 min");
    expect(resteSupport(dans(0.1), maintenant)).toBe("encore 1 min");
  });

  test("59 minutes restent en minutes, 60 passent en heures", () => {
    expect(resteSupport(dans(59), maintenant)).toBe("encore 59 min");
    expect(resteSupport(dans(60), maintenant)).toBe("encore 1 h");
  });

  test("au-delà d'une heure : « encore 1 h 10 », les minutes sur deux chiffres", () => {
    expect(resteSupport(dans(70), maintenant)).toBe("encore 1 h 10");
    expect(resteSupport(dans(65), maintenant)).toBe("encore 1 h 05");
    expect(resteSupport(dans(240), maintenant)).toBe("encore 4 h");
  });

  test("une échéance passée ou à l'instant même dit encore une minute, jamais zéro ni un négatif", () => {
    expect(resteSupport(dans(0), maintenant)).toBe("encore 1 min");
    expect(resteSupport(dans(-30), maintenant)).toBe("encore 1 min");
  });

  test("sans heure donnée, le calcul part de l'instant présent", () => {
    const echeance = new Date(Date.now() + 30 * 60_000).toISOString();
    expect(resteSupport(echeance)).toMatch(/^encore (29|30) min$/);
  });
});

describe("finSupport — comment l'accès a pris fin", () => {
  test("un accès encore ouvert dit jusqu'à quelle heure", () => {
    expect(finSupport(acces({ ouvert: true, expire_le: "2026-12-05T14:20:00Z" }))).toBe("ouvert jusqu'à 15:20");
  });

  test("fermé par quelqu'un avant l'échéance : « fermé à » l'heure de la fermeture", () => {
    expect(finSupport(acces({ ferme_par: "Skander", ferme_le: "2026-12-05T13:38:00Z" }))).toBe("fermé à 14:38");
  });

  test("arrivé à son échéance sans être fermé : « échu à » l'heure dite", () => {
    expect(finSupport(acces())).toBe("échu à 15:00");
  });

  test("une fermeture notée après l'échéance n'a rien fermé : l'accès était déjà échu", () => {
    expect(finSupport(acces({ ferme_par: "Skander", ferme_le: "2026-12-05T14:30:00Z" }))).toBe("échu à 15:00");
  });

  test("une fermeture à l'instant même de l'échéance compte comme échue", () => {
    expect(finSupport(acces({ ferme_par: "Skander", ferme_le: "2026-12-05T14:00:00Z" }))).toBe("échu à 15:00");
  });

  test("une heure de fermeture sans auteur ne suffit pas à dire « fermé »", () => {
    expect(finSupport(acces({ ferme_le: "2026-12-05T13:38:00Z" }))).toBe("échu à 15:00");
  });
});

describe("dureeSupport — la durée réelle d'un accès", () => {
  test("un accès clos : de l'ouverture à sa fin, « 38 min »", () => {
    expect(dureeSupport(acces({ fin: "2026-12-05T13:38:00Z" }))).toBe("38 min");
  });

  test("au-delà d'une heure : « 1 h 05 », « 2 h »", () => {
    expect(dureeSupport(acces({ fin: "2026-12-05T14:05:00Z" }))).toBe("1 h 05");
    expect(dureeSupport(acces({ fin: "2026-12-05T15:00:00Z" }))).toBe("2 h");
  });

  test("arrondie à la minute la plus proche", () => {
    expect(dureeSupport(acces({ fin: "2026-12-05T13:10:29Z" }))).toBe("10 min");
    expect(dureeSupport(acces({ fin: "2026-12-05T13:10:31Z" }))).toBe("11 min");
  });

  test("un accès de quelques secondes dure au moins une minute", () => {
    expect(dureeSupport(acces({ fin: "2026-12-05T13:00:10Z" }))).toBe("1 min");
    expect(dureeSupport(acces({ fin: "2026-12-05T13:00:00Z" }))).toBe("1 min");
  });

  test("un accès encore ouvert se mesure jusqu'à maintenant, pas jusqu'à son échéance", () => {
    const a = acces({ ouvert: true, fin: "2026-12-05T17:00:00Z" });
    expect(dureeSupport(a, new Date("2026-12-05T13:25:00Z"))).toBe("25 min");
    expect(dureeSupport(a, new Date("2026-12-05T14:15:00Z"))).toBe("1 h 15");
  });

  test("sans heure donnée, un accès ouvert se mesure jusqu'à l'instant présent", () => {
    const a = acces({ ouvert: true, ouvert_le: new Date(Date.now() - 20 * 60_000).toISOString() });
    expect(dureeSupport(a)).toBe("20 min");
  });
});

describe("les modes et les durées proposés", () => {
  test("deux modes : regarder, ou agir comme administrateur", () => {
    expect(Object.keys(MODES_SUPPORT)).toEqual(["lecture", "admin"]);
    expect(MODES_SUPPORT.lecture.titre).toBe("Regarder");
    expect(MODES_SUPPORT.admin.titre).toBe("Agir comme un administrateur");
  });

  test("chaque mode a un titre, une forme courte et une aide qui finit par un point", () => {
    for (const m of Object.values(MODES_SUPPORT)) {
      expect(m.titre.length).toBeGreaterThan(0);
      expect(m.court).toBe(m.court.toLowerCase());
      expect(m.aide).toMatch(/\.$/);
    }
  });

  test("les durées vont croissant, de 30 minutes à 4 heures", () => {
    const minutes = DUREES_SUPPORT.map((d) => d.minutes);
    expect(minutes).toEqual([30, 60, 120, 240]);
    expect([...minutes].sort((a, b) => a - b)).toEqual(minutes);
  });

  test("le libellé de chaque durée dit le même nombre de minutes", () => {
    for (const d of DUREES_SUPPORT) {
      const [n, unite] = d.libelle.split(" ");
      const minutes = unite.startsWith("heure") ? Number(n) * 60 : Number(n);
      expect(minutes).toBe(d.minutes);
      // « 1 heure », « 2 heures » : le pluriel suit le nombre.
      if (unite.startsWith("heure")) expect(unite).toBe(Number(n) > 1 ? "heures" : "heure");
    }
  });
});
