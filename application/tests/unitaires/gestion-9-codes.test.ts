import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CODE_BARRES, articleDuCodeBarres } from "@/lib/gestion/codes";

/* Les codes-barres : leur forme, et la déclinaison qui porte un code scanné.
   La base est un faux client qui note chaque appel de la chaîne de requête. */

type Appel = [table: string, methode: string, ...args: unknown[]];
function fauxClient(variantes: unknown[] | null, produit: unknown) {
  const appels: Appel[] = [];
  const sb = {
    from: (table: string) => {
      const q = {
        select: (...a: unknown[]) => { appels.push([table, "select", ...a]); return q; },
        eq: (...a: unknown[]) => { appels.push([table, "eq", ...a]); return q; },
        ilike: (...a: unknown[]) => { appels.push([table, "ilike", ...a]); return q; },
        limit: async (n: number) => { appels.push([table, "limit", n]); return { data: variantes, error: null }; },
        maybeSingle: async () => { appels.push([table, "maybeSingle"]); return { data: produit, error: null }; },
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { sb, appels };
}

describe("CODE_BARRES : ce qu'une étiquette porte", () => {
  test("un EAN-13, un UPC, un code interne avec points et tirets", () => {
    for (const c of ["6191234567890", "012345678905", "DW-18V.2", "ABCD"]) expect(CODE_BARRES.test(c)).toBe(true);
  });

  test("de 4 à 40 caractères", () => {
    expect(CODE_BARRES.test("123")).toBe(false);
    expect(CODE_BARRES.test("1234")).toBe(true);
    expect(CODE_BARRES.test("9".repeat(40))).toBe(true);
    expect(CODE_BARRES.test("9".repeat(41))).toBe(false);
  });

  test("ni espace, ni accent, ni joker SQL, ni barre oblique", () => {
    for (const c of ["6191 2345", "ÉTIQ1234", "12%4", "12_45", "12\\45", "12/45", ""]) expect(CODE_BARRES.test(c)).toBe(false);
  });
});

describe("articleDuCodeBarres : la déclinaison d'un code scanné", () => {
  test("le code trouvé rend la déclinaison et le nom français de son produit", async () => {
    const { sb, appels } = fauxClient([{ id: "v1", produit_id: "p1", sku: "VAL-ABS-CAB-NOI" }], { nom_fr: "Valise rigide ABS", nom_ar: "حقيبة" });
    expect(await articleDuCodeBarres(sb, "b-1", "6191234567890")).toEqual({ id: "v1", produit_id: "p1", sku: "VAL-ABS-CAB-NOI", nom: "Valise rigide ABS" });
    // Toujours dans la boutique demandée, pour la déclinaison comme pour son produit.
    expect(appels).toContainEqual(["variantes", "eq", "boutique_id", "b-1"]);
    expect(appels).toContainEqual(["variantes", "ilike", "code_barres", "6191234567890"]);
    expect(appels).toContainEqual(["variantes", "limit", 1]);
    expect(appels).toContainEqual(["produits", "eq", "boutique_id", "b-1"]);
    expect(appels).toContainEqual(["produits", "eq", "id", "p1"]);
  });

  test("les espaces autour du code scanné sont retirés avant la recherche", async () => {
    const { sb, appels } = fauxClient([{ id: "v1", produit_id: "p1", sku: "S" }], { nom_fr: "X", nom_ar: null });
    await articleDuCodeBarres(sb, "b-1", "  DW-18V.2\n");
    expect(appels).toContainEqual(["variantes", "ilike", "code_barres", "DW-18V.2"]);
  });

  test("sans nom français, le nom arabe ; sans aucun nom, null", async () => {
    const ar = fauxClient([{ id: "v1", produit_id: "p1", sku: "S" }], { nom_fr: null, nom_ar: "زيت زيتون" });
    expect((await articleDuCodeBarres(ar.sb, "b", "1234"))!.nom).toBe("زيت زيتون");
    const aucun = fauxClient([{ id: "v1", produit_id: "p1", sku: "S" }], { nom_fr: null, nom_ar: null });
    expect((await articleDuCodeBarres(aucun.sb, "b", "1234"))!.nom).toBeNull();
    const sansProduit = fauxClient([{ id: "v1", produit_id: "p1", sku: "S" }], null);
    expect(await articleDuCodeBarres(sansProduit.sb, "b", "1234")).toEqual({ id: "v1", produit_id: "p1", sku: "S", nom: null });
  });

  test("un code inconnu : null, sans chercher de produit", async () => {
    const { sb, appels } = fauxClient([], null);
    expect(await articleDuCodeBarres(sb, "b", "0000000000000")).toBeNull();
    expect(appels.some(([t]) => t === "produits")).toBe(false);
    expect(await articleDuCodeBarres(fauxClient(null, null).sb, "b", "0000000000000")).toBeNull();
  });

  test("un texte qui n'a pas la forme d'un code-barres n'interroge pas la base", async () => {
    for (const c of ["", "   ", "123", "12%45", "valise cabine", "x".repeat(41)]) {
      const { sb, appels } = fauxClient([{ id: "v1", produit_id: "p1", sku: "S" }], null);
      expect(await articleDuCodeBarres(sb, "b", c)).toBeNull();
      expect(appels).toEqual([]);
    }
  });
});
