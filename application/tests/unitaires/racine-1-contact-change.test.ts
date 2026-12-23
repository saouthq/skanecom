import { expect, test } from "bun:test";
import { contactChange, contactQuiChange } from "@/lib/contact-change";

/* « Contact corrigé » : ce qui a bougé, sans redire le reste (historique, page du client, e-mail). */

const [H, H2, Z] = ["Hajer M., +216 98 204 517", "Hajer M., +216 98 204 518", "Zohra M., +216 55 310 882"];

test("seul celui qui reçoit a changé", () => {
  expect(contactChange(`${H} → ${H} (reçoit : ${Z})`)).toBe(`reçoit : la même personne → ${Z}`);
  expect(contactChange(`${H} (reçoit : ${Z}) → ${H}`)).toBe(`reçoit : ${Z} → la même personne`);
  expect(contactQuiChange(H, `${H} (reçoit : ${Z})`)).toEqual({ avant: "reçoit : la même personne", apres: `reçoit : ${Z}` });
});
test("seul qui commande a changé", () => {
  expect(contactChange(`${H} → ${H2}`)).toBe(`${H} → ${H2}`);
  expect(contactChange(`${H} (reçoit : ${Z}) → ${H2} (reçoit : ${Z})`)).toBe(`${H} → ${H2}`);
});
test("les deux, ou un texte qu'on ne sait pas lire : tel quel", () => {
  expect(contactChange(`${H} → ${H2} (reçoit : ${Z})`)).toBe(`${H} → ${H2} (reçoit : ${Z})`);
  expect(contactChange("autre chose")).toBe("autre chose");
});
