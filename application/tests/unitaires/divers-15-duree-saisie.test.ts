import { describe, expect, test } from "bun:test";
import { SAISIE_MINIMUM_MS, dureeDeSaisie } from "@/lib/duree-saisie";
import { demandeDeRobot } from "@/lib/site";

/* Un formulaire public rempli très vite (le téléphone met le nom et le numéro tout seul) : la page attend
   le temps qui manque, et la demande n'est jamais prise pour celle d'un robot. */

describe("dureeDeSaisie", () => {
  test("rempli à l'instant : elle attend, et la demande passe", async () => {
    const depart = Date.now() - (SAISIE_MINIMUM_MS - 50);
    const duree = await dureeDeSaisie(depart);
    expect(duree).toBeGreaterThanOrEqual(SAISIE_MINIMUM_MS);
    expect(demandeDeRobot({ duree })).toBe(false);
  });

  test("rempli en prenant son temps : rien n'attend", async () => {
    const avant = Date.now();
    expect(await dureeDeSaisie(avant - 30000)).toBeGreaterThanOrEqual(30000);
    expect(Date.now() - avant).toBeLessThan(50);
  });

  test("juste sous le seuil : c'est un robot, comme avant", () => {
    expect(demandeDeRobot({ duree: SAISIE_MINIMUM_MS - 1 })).toBe(true);
    expect(demandeDeRobot({ duree: SAISIE_MINIMUM_MS })).toBe(false);
  });
});
