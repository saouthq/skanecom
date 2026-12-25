import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeuilleFacture } from "@/components/FeuilleFacture";
import type { FactureAEcrire } from "@/lib/courriels/factures";
import type { DocumentFacture } from "@/lib/factures";
import { messageFacture } from "@/lib/gestion/factures";
import { DOCUMENTS, RENDUS } from "./factures-figees";

// L'e-mail se rend ici, il ne part pas : la base n'est pas appelée, son adresse est seulement exigée au chargement.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { courrielFacture } = await import("@/lib/courriels/factures");
const { MARQUE_PLATEFORME } = await import("@/lib/courriels/messages");

/* ============================================================================
   UNE FACTURE FAITE NE CHANGE PLUS — ni à l'écran, ni sur le papier, ni dans
   l'e-mail qu'on renvoie. Le 1er mars, quatre testeurs ont rouvert leurs
   factures de janvier : même numéro, même date, un dinar de moins (alpha,
   Nadia N112, Mourad N099, clients N081, console N120). La table était figée,
   son rendu non.

   CE TEST NE SE MET PAS À JOUR. S'il échoue, c'est qu'une facture déjà donnée
   à un client ne se relit plus comme il l'a reçue : un contrôleur aurait deux
   papiers différents sous le même numéro. Ce n'est pas l'attendu qu'il faut
   corriger, c'est le changement :

   · une règle nouvelle prend une valeur ou une clé NOUVELLE dans contenu.regles
     (private.regles_de_facture), que seules les factures suivantes portent ;
   · l'ancien rendu reste dans le code, à côté du nouveau ;
   · et la nouvelle règle AJOUTE ici un document et son rendu.

   Les documents sont des contenus d'époque, écrits en clair, et leurs rendus à
   côté (factures-figees.ts). Ceux des « anciennes » viennent du code d'alors
   (commit 7da7bc2a^), joué sur ces mêmes contenus : mêmes mots, mêmes montants ;
   seuls le téléphone et l'e-mail du vendeur sont passés sur deux lignes.
   ========================================================================== */

/** La feuille, mot pour mot : une ligne par bloc, « | » entre les cases, le logo par son adresse. */
function feuille(d: DocumentFacture): string {
  const LOGO_DU_JOUR = { src: "https://f.tn/logo-d-aujourd-hui.png", image: true, ratio: 2 };
  return enClair(renderToStaticMarkup(createElement(FeuilleFacture, { d, logo: LOGO_DU_JOUR })));
}
const enClair = (html: string): string => html
  .replace(/<img[^>]*?src="([^"]*)"[^>]*?alt="([^"]*)"[^>]*?class="([^"]*)"[^>]*?>/g, (_, src, alt, classe) => `[${alt} : ${src.split("/").at(-1)}${/mono/.test(classe) ? ", en noir" : ""}]\n`)
  .replace(/<\/(p|tr|div|dl|header|section|table)>/g, "\n").replace(/<\/(td|th|dt|dd)>/g, " | ").replace(/<span class="fd-detail[^>]*>/g, " / ").replace(/<[^>]+>/g, "")
  .replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/[\u00a0\u202f]/g, " ")
  .split("\n").map((l) => l.replace(/\s+/g, " ").replace(/( \|)+ ?$/, "").trim()).filter(Boolean).join("\n");

/** L'e-mail, de l'objet au total. */
const courriel = (d: DocumentFacture): string => {
  const c = courrielFacture({ ...MARQUE_PLATEFORME, nom: "Khelil Matériaux" }, { ...d, nom: "Walid Gharbi", email: "walid@exemple.tn", boutique: { id: "b", slug: "khelil", nom: "Khelil Matériaux", ouverte: true } } as FactureAEcrire, "https://khelil.tn/facture/x");
  return `${c.sujet}\n${c.texte.split(/\nOuvrir l/)[0]}`.replace(/[\u00a0\u202f]/g, " ").trim();
};

describe("une facture faite se relit comme le jour où elle a été faite", () => {
  test("chaque document gardé a son rendu, et chaque rendu son document", () => {
    expect(Object.keys(RENDUS)).toEqual(Object.keys(DOCUMENTS));
  });
  for (const [quoi, d] of Object.entries(DOCUMENTS)) {
    test(`${quoi} : la feuille`, () => expect(feuille(d)).toBe(RENDUS[quoi].feuille.trim()));
    test(`${quoi} : l'e-mail renvoyé, et le message`, () => {
      expect(courriel(d)).toBe(RENDUS[quoi].courriel.trim());
      expect(messageFacture(d, "Khelil Matériaux", "https://x").replace(/[\u00a0\u202f]/g, " ")).toContain(RENDUS[quoi].message);
    });
  }
});
