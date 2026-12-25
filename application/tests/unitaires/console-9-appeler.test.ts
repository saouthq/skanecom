import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BoutonsAppeler, Urgent } from "@/components/console/Appeler";

/* Le téléphone et le WhatsApp de SkanEcom, chez le commerçant (alpha, console N096). */

const CONTACT = { email: "bonjour@skanecom.tn", telephone: "+21671000000", whatsapp: "+21620000000" };
const RIEN = { email: "bonjour@skanecom.tn", telephone: null, whatsapp: null };

describe("chez le commerçant", () => {
  test("sur l'Assistance : une phrase, chaque numéro à toucher", () => {
    const html = renderToStaticMarkup(createElement(Urgent, { contact: CONTACT, quand: "Votre vitrine ne s'ouvre plus" }));
    expect(html).toContain('href="tel:+21671000000"');
    expect(html).toContain('href="https://wa.me/21620000000"');
    expect(html).not.toContain("mailto:");
    expect(html.replace(/<[^>]+>/g, "")).toContain("Urgent ? Votre vitrine ne s&#x27;ouvre plus : joignez-nous au +216 71 000 000 ou sur WhatsApp au +216 20 000 000.");
  });
  test("sur l'Abonnement : deux boutons à côté d'« Écrire à SkanEcom »", () => {
    const html = renderToStaticMarkup(createElement(BoutonsAppeler, { contact: CONTACT }));
    expect(html.match(/<a /g)).toHaveLength(2);
    expect(html).toContain("Appeler le +216 71 000 000");
  });
  test("rien de réglé dans la console : rien ne se montre", () => {
    expect(renderToStaticMarkup(createElement(Urgent, { contact: RIEN, quand: "x" }))).toBe("");
    expect(renderToStaticMarkup(createElement(BoutonsAppeler, { contact: RIEN }))).toBe("");
  });
});
