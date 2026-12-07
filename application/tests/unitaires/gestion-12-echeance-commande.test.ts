import { describe, expect, test } from "bun:test";
import { phraseEcheance, quandAVenir } from "@/lib/gestion/expiration";

/* L'échéance d'une commande jamais confirmée, sur sa fiche (…_echeance_commande) :
   la phrase, à l'heure de Tunis. */

// Le 7 décembre 2026 à 10:00 à Tunis (UTC+1).
const MAINTENANT = new Date("2026-12-07T09:00:00Z");

describe("quandAVenir : quand tombera l'échéance", () => {
  test("aujourd'hui, demain, puis la date", () => {
    expect(quandAVenir("2026-12-07T17:00:00Z", MAINTENANT)).toBe("aujourd'hui à 18:00");
    expect(quandAVenir("2026-12-08T08:30:00Z", MAINTENANT)).toBe("demain à 09:30");
    expect(quandAVenir("2026-12-09T13:00:00Z", MAINTENANT)).toBe("le 9 déc. à 14:00");
  });
  test("à l'heure de Tunis : 23:30 UTC le 7, c'est demain à 00:30", () => {
    expect(quandAVenir("2026-12-07T23:30:00Z", MAINTENANT)).toBe("demain à 00:30");
  });
});

describe("phraseEcheance : ce que dit la fiche", () => {
  test("à venir : quand, au bout de combien d'heures, et ce qui se passera", () => {
    expect(phraseEcheance({ echeance: "2026-12-09T13:00:00Z", heures: 48 }, MAINTENANT)).toBe(
      "Sans confirmation, elle sera annulée d'office le 9 déc. à 14:00 (au bout de 48 heures, réglage de la boutique) : ses pièces reviendront en stock et le client sera prévenu.",
    );
    expect(phraseEcheance({ echeance: "2026-12-07T10:00:00Z", heures: 1 }, MAINTENANT)).toContain("aujourd'hui à 11:00 (au bout de 1 heure,");
  });
  test("passée : la tâche de l'heure s'en charge", () => {
    expect(phraseEcheance({ echeance: "2026-12-07T08:00:00Z", heures: 24 }, MAINTENANT)).toBe(
      "Non confirmée depuis plus de 24 heures : elle sera annulée d'office dans l'heure, et ses pièces reviendront en stock.",
    );
  });
  test("pas concernée (réglage éteint, commande traitée…) : rien", () => {
    expect(phraseEcheance(null, MAINTENANT)).toBeNull();
    expect(phraseEcheance(undefined, MAINTENANT)).toBeNull();
    expect(phraseEcheance({ echeance: "2026-12-09T13:00:00Z", heures: 0 }, MAINTENANT)).toBeNull();
  });
  test("sans date de référence, maintenant", () => {
    expect(phraseEcheance({ echeance: new Date(Date.now() - 60_000).toISOString(), heures: 2 })).toContain("dans l'heure");
  });
});
