import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dateFr } from "@/lib/dates";

/* « 1er janvier », partout (bêta, Slim S009). */

describe("dateFr", () => {
  const f = dateFr({ weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  test("le premier du mois, et lui seul", () => {
    expect(f.format(new Date("2027-01-01T12:00:00Z"))).toBe("vendredi 1er janvier");
    expect(f.format(new Date("2027-01-11T12:00:00Z"))).toBe("lundi 11 janvier");
    expect(f.format(new Date("2027-01-21T12:00:00Z"))).toBe("jeudi 21 janvier");
  });
  test("aucun écran n'écrit une date à la main, sans passer par lui", () => {
    const fautes: string[] = [];
    const lit = (dossier: string) => {
      for (const e of readdirSync(dossier, { withFileTypes: true })) {
        const chemin = join(dossier, e.name);
        if (e.isDirectory()) lit(chemin);
        else if (/\.tsx?$/.test(e.name) && !chemin.endsWith("lib/dates.ts")) {
          for (const m of readFileSync(chemin, "utf8").matchAll(/(?:DateTimeFormat|toLocale(?:Date)?String)\("fr-FR",\s*\{[^{}]*\}/g)) {
            if (/day:\s*"numeric"/.test(m[0])) fautes.push(`${chemin} : ${m[0].slice(0, 60)}`);
          }
        }
      }
    };
    lit(join(import.meta.dir, "../../src"));
    expect(fautes).toEqual([]);
  });
});
