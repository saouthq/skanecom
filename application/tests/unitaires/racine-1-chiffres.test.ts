import { describe, expect, test } from "bun:test";
import { chiffresLatins } from "@/lib/chiffres";

describe("chiffresLatins — les chiffres d'un clavier arabe ramenés aux chiffres latins", () => {
  test("les dix chiffres arabes orientaux ٠ à ٩ deviennent 0 à 9, dans l'ordre", () => {
    expect(chiffresLatins("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
  });

  test("les dix chiffres persans ۰ à ۹ deviennent 0 à 9, dans l'ordre", () => {
    expect(chiffresLatins("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
  });

  test("un numéro tunisien tapé en chiffres arabes garde son +216 et ses espaces", () => {
    expect(chiffresLatins("+٢١٦ ٩٨ ١٢٣ ٤٥٦")).toBe("+216 98 123 456");
  });

  test("un numéro à 8 chiffres tapé en persan se lit comme un numéro tunisien", () => {
    expect(chiffresLatins("۲۰۱۲۳۴۵۶")).toBe("20123456");
  });

  test("le séparateur décimal arabe ٫ devient la virgule française : ١٨٩٫٥ s'écrit 189,5", () => {
    expect(chiffresLatins("١٨٩٫٥")).toBe("189,5");
  });

  test("chaque séparateur décimal arabe est remplacé, pas seulement le premier", () => {
    expect(chiffresLatins("١٫٢ ٣٫٤")).toBe("1,2 3,4");
  });

  test("un texte déjà en chiffres latins ne change pas", () => {
    expect(chiffresLatins("+216 98 123 456")).toBe("+216 98 123 456");
    expect(chiffresLatins("189,000 TND")).toBe("189,000 TND");
  });

  test("un mélange de chiffres latins, arabes et persans est unifié", () => {
    expect(chiffresLatins("1٢۳")).toBe("123");
  });

  test("les lettres arabes et les accents ne sont pas touchés", () => {
    expect(chiffresLatins("حقيبة ٣ — Béja")).toBe("حقيبة 3 — Béja");
  });

  test("une chaîne vide reste vide", () => {
    expect(chiffresLatins("")).toBe("");
  });

  test("l'opération est idempotente : appliquée deux fois, le résultat ne change plus", () => {
    const une = chiffresLatins("+٢١٦ ۹٨ ١٢٣ ٤٥٦ ٫");
    expect(chiffresLatins(une)).toBe(une);
  });
});
