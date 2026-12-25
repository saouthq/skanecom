import { describe, expect, test } from "bun:test";
import { compteSms } from "@/lib/gestion/sms";

/* Ce que le commerçant lit avant d'allumer les SMS (alpha, clients N063) : combien sont partis, combien sont compris,
   et le prix au-delà ; pas encore fixé, la phrase le dit. */
const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
describe("les SMS du mois", () => {
  test("compris, et le prix au-delà", () => {
    expect(clair(compteSms({ envoyes: 12, quota: 100, prix_millimes: 90 }))).toBe("12 SMS partis ce mois-ci, sur 100 compris dans votre formule. Au-delà, 0,090 TND l'un.");
    expect(clair(compteSms({ envoyes: 1, quota: 1000, prix_millimes: null }))).toBe("1 SMS parti ce mois-ci, sur 1 000 compris dans votre formule. Au-delà, leur prix n'est pas encore fixé, demandez-le à SkanEcom.");
  });
  test("aucun compris", () => {
    expect(clair(compteSms({ envoyes: 0, quota: 0, prix_millimes: 90 }))).toBe("Aucun SMS parti ce mois-ci. Votre formule n'en comprend aucun : 0,090 TND l'un.");
  });
  test("rien de fixé : on ne promet ni la gratuité, ni un prix", () => {
    expect(clair(compteSms({ envoyes: 1200, quota: null }))).toBe("1 200 SMS partis ce mois-ci, sans limite fixée pour l'instant. Demandez à SkanEcom ce qu'ils coûtent avant d'en envoyer beaucoup.");
  });
});
