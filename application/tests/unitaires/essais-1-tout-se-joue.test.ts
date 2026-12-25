import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// La section 14 du parcours du backoffice n'était dans aucune des deux moitiés jouées en ligne : elle attendait encore une
// phrase changée depuis, et personne ne le voyait (25/12).
const APPLI = join(import.meta.dir, "..", "..");
const lis = (chemin: string) => readFileSync(join(APPLI, chemin), "utf8");
const FLUX = lis("../.github/workflows/vitrine.yml");
const uniques = (texte: string, motif: RegExp) => [...new Set([...texte.matchAll(motif)].map((m) => m[1]))].sort();

describe("ce qui est écrit est joué en ligne", () => {
  test("chaque section du parcours du backoffice, une fois et une seule", () => {
    const ecrites = uniques(lis("essais/parcours-gestion.mjs"), /^if \(section\("([^"]+)"\)/gm);
    const jouees = [...FLUX.matchAll(/script: "parcours:gestion".*sections: "([^"]+)"/g)].flatMap((m) => m[1].split(","));
    expect(ecrites.length).toBeGreaterThan(14);
    expect([...jouees].sort()).toEqual(ecrites);
  });

  test("chaque partie des parcours qui en ont est jouée d'office", () => {
    for (const nom of readdirSync(join(APPLI, "essais")).filter((n) => n.startsWith("parcours-"))) {
      const essai = lis(`essais/${nom}`);
      const parties = /process\.env\.PARTIES \?\? "([^"]+)"/.exec(essai)?.[1].split(",").sort();
      if (parties) expect(uniques(essai, /joue\("([^"]+)"\)/g)).toEqual(parties);
    }
  });

  test("chaque parcours écrit est lancé", () => {
    const scripts = Object.entries(JSON.parse(lis("package.json")).scripts as Record<string, string>);
    for (const nom of readdirSync(join(APPLI, "essais")).filter((n) => /^parcours-.+\.mjs$/.test(n))) {
      const script = scripts.find(([, c]) => c.includes(`essais/${nom}`))?.[0];
      expect(`${nom} : ${script && new RegExp(`script: "?${script}"?[, }]`).test(FLUX) ? "joué" : "jamais joué"}`).toBe(`${nom} : joué`);
    }
  });
});
