import { expect, test } from "bun:test";
import { FOULEE_MS, doubleAppui } from "@/lib/double-appui";

test("le second appui dans la foulée ne compte pas ; un autre article, ou plus tard, oui (N002)", () => {
  expect(doubleAppui("a", 1000)).toBe(false);
  expect(doubleAppui("a", 1200)).toBe(true);
  expect(doubleAppui("b", 1200)).toBe(false);
  // Trois appuis de suite : un seul ajout. Une pause : un ajout de plus.
  expect(doubleAppui("a", 1500)).toBe(true);
  expect(doubleAppui("a", 1500 + FOULEE_MS)).toBe(false);
  // L'horloge du téléphone recule : on n'empêche rien.
  expect(doubleAppui("a", 10)).toBe(false);
  expect(doubleAppui("c")).toBe(false);
});
