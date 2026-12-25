import { describe, expect, test } from "bun:test";
import { attendRendu } from "@/lib/console/attente-rendu";

/* Le geste en place attend la page que le serveur rend de nouveau (alpha, console N103 : ce que l'écran
   montre après « Effacer ses données »). */

function page(repere: string | null) {
  let previens = () => {};
  const etat = { repere, arrets: 0 };
  return {
    etat,
    pose: (r: string) => { etat.repere = r; previens(); },
    remue: () => previens(),
    attend: (delai: number) => attendRendu({
      avant: "1", delai, lire: () => etat.repere,
      observe: (change) => { previens = change; return () => { etat.arrets += 1; previens = () => {}; }; },
    }),
  };
}

describe("attendRendu", () => {
  test("la page neuve arrive : vrai, et l'on n'observe plus", async () => {
    const p = page("1");
    const attente = p.attend(1000);
    p.remue(); // un compteur qui bouge, sans nouveau rendu
    p.pose("2");
    expect(await attente).toBe(true);
    expect(p.etat.arrets).toBe(1);
  });
  test("elle tarde : faux, l'écran montre encore l'ancienne", async () => {
    const p = page("1");
    expect(await p.attend(5)).toBe(false);
    expect(p.etat.arrets).toBe(1);
  });
  test("arrivée entre deux attentes : la seconde le voit aussitôt", async () => {
    const p = page("1");
    expect(await p.attend(5)).toBe(false);
    p.etat.repere = "2"; // personne n'observait
    expect(await p.attend(60_000)).toBe(true);
  });
});
