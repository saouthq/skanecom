import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TableauFormules } from "@/components/site/TableauFormules";
import { comparatif } from "@/lib/site";

/* Le comparatif des formules se comprend seul, au téléphone aussi (constat S1) : trois lignes parlaient de facture
   sans dire la différence, et la phrase qui la disait était cachée sous 40rem. */

const formules = [{ code: "essentiel", nom: "Essentiel", description: null, prix_mensuel_millimes: null, droits: [] }, { code: "pro", nom: "Pro", description: null, prix_mensuel_millimes: null, droits: ["module.skanfact"] }];
const droits = [{ code: "module.skanfact", groupe: "modules", libelle: "Les factures toutes seules, avec SkanFact", description: "Aucun bouton à toucher." }, { code: "x", groupe: "modules", libelle: "Sans phrase", description: null }];
const html = renderToStaticMarkup(createElement(TableauFormules, { formules, tableaux: comparatif({ formules, droits }) }));

describe("le tableau des formules", () => {
  test("chaque fonction a sa phrase, sur une rangée à elle pour le téléphone", () => {
    expect(html).toContain('<tr class="sp-tableau-aide-rang"><td colSpan="3">Aucun bouton à toucher.</td></tr>');
    expect(html.match(/sp-tableau-aide-rang/g)?.length).toBe(5);
    expect(html).toContain('<tr data-aide=""><th scope="row">Les factures toutes seules, avec SkanFact');
    expect(html).toContain('<tr><th scope="row">Sans phrase</th>');
  });
  test("cette rangée se montre au téléphone, et seulement là", () => {
    const css = readFileSync(new URL("../../src/app/%5Fsite/site.css".replaceAll("%", "%25"), import.meta.url), "utf8");
    const telephone = css.slice(css.indexOf("@media (max-width: 40rem) {\n  .sp-defile"));
    expect(css).toContain(".sp-tableau-aide-rang { display: none; }");
    expect(telephone.slice(0, telephone.indexOf("\n}"))).toContain(".sp-tableau-aide-rang { display: table-row; }");
  });
  test("la facture de toutes les formules dit qu'elle se fait d'un bouton ; l'autre, toute seule", () => {
    expect(comparatif({ formules, droits })[0].lignes.find((l) => l.code === "factures")?.libelle).toBe("Une facture par commande, d'un bouton");
  });
});
