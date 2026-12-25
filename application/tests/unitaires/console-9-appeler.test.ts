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
    // Le message porte déjà son icône : une seconde passait à la ligne, au-dessus de la phrase.
    expect(html).not.toContain("<svg");
    expect(html.replace(/<[^>]+>/g, "").replaceAll("\u00a0", " ")).toContain("Urgent ? Votre vitrine ne s&#x27;ouvre plus : joignez-nous au +216 71 000 000 ou sur WhatsApp au +216 20 000 000.");
  });
  test("sur l'Abonnement : deux boutons à côté d'« Écrire à SkanEcom »", () => {
    const html = renderToStaticMarkup(createElement(BoutonsAppeler, { contact: CONTACT }));
    expect(html.match(/<a /g)).toHaveLength(2);
    // D'un seul tenant : sur l'écran, WhatsApp passait seul à la ligne, loin de l'appel.
    expect(html.startsWith('<span class="sk-appeler">')).toBe(true);
    expect(html).toContain("Appeler le +216 71 000 000");
  });
  test("rien de réglé dans la console : rien ne se montre", () => {
    expect(renderToStaticMarkup(createElement(Urgent, { contact: RIEN, quand: "x" }))).toBe("");
    expect(renderToStaticMarkup(createElement(BoutonsAppeler, { contact: RIEN }))).toBe("");
  });
});
