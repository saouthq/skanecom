import { describe, expect, test } from "bun:test";
import { COOKIE_LIEN_ADMIN, LIBELLES_ROLE_PLATEFORME, ROLES_PLATEFORME } from "@/lib/console/equipe-plateforme";

/* L'équipe SkanEcom : deux rôles, leurs titres, et le cookie du dernier lien. */

describe("ROLES_PLATEFORME — les rôles de l'équipe SkanEcom", () => {
  test("deux rôles, le super-administrateur d'abord, puis le support", () => {
    expect(ROLES_PLATEFORME.map((r) => r.code)).toEqual(["super_admin", "support"]);
  });

  test("chaque rôle dit ce qu'il permet, en une phrase finie", () => {
    for (const r of ROLES_PLATEFORME) expect(r.aide.endsWith(".")).toBe(true);
  });
});

describe("LIBELLES_ROLE_PLATEFORME — le titre d'un rôle à partir de son code", () => {
  test("« super_admin » se lit « Super-administrateur », « support » « Support »", () => {
    expect(LIBELLES_ROLE_PLATEFORME).toEqual({ super_admin: "Super-administrateur", support: "Support" });
  });

  test("un code inconnu n'a pas de libellé (la page affiche alors le code)", () => {
    expect(LIBELLES_ROLE_PLATEFORME.lecture).toBeUndefined();
  });
});

describe("COOKIE_LIEN_ADMIN", () => {
  test("le cookie du lien d'invitation porte le préfixe de la plateforme", () => {
    expect(COOKIE_LIEN_ADMIN).toBe("skanecom_lien_admin");
  });
});
