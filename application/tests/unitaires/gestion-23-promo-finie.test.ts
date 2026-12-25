import { describe, expect, test } from "bun:test";
import { phraseDepasse, textesDepasses, type Promotion, type PromotionFinie } from "@/lib/gestion/promo-finie";
import { typographie } from "@/lib/typographie";
import type { SectionBrute } from "@/lib/gestion/accueil";

/* La promotion finie que l'accueil annonce encore (alpha, Nadia N104) : le 8 février, « −20 % sur les robes,
   jusqu'au 31 janvier inclus » en grand, et des clientes qui demandent leurs −20 %. */

const LE_8 = new Date("2027-02-08T09:00:00Z");
const HIVER: PromotionFinie = { nom: "Promotion d'hiver", pourcentage: 20, finieLe: "2027-01-31" };
const RAMADAN: Promotion = { nom: "Promotion de Ramadan", pourcentage: 25 };

const relit = (x: { sections?: SectionBrute[]; annonce?: string; annonceJusquau?: string; finies?: PromotionFinie[]; enCours?: Promotion[]; le?: Date }) =>
  textesDepasses({
    sections: x.sections ?? [], annonce: x.annonce ?? "", annonceJusquau: x.annonceJusquau ?? "", structure: "immersif",
    finies: x.finies ?? [], enCours: x.enCours ?? [], maintenant: x.le ?? LE_8,
  });
const ouverture = (textes: Record<string, string>, reste: Partial<SectionBrute> = {}): SectionBrute => ({ cle: "s0", type: "hero", textes, ...reste });

describe("textesDepasses — ce que la vitrine annonce encore et qui est fini", () => {
  test("l'accueil de Nadia le 8 février : le pourcentage de la promotion finie est relevé, avec elle", () => {
    const [r, ...autres] = relit({
      sections: [ouverture({ titre_fr: "−20 % sur les robes", chapo_fr: "Jusqu'au 31 janvier inclus." }), { cle: "s1", type: "rayons" }],
      finies: [HIVER], enCours: [RAMADAN],
    });
    expect(r).toEqual({ cle: "s0", ou: "« Ouverture », sur l'accueil,", mots: "−20 %", finieLe: "2027-01-31", promotion: "Promotion d'hiver" });
    expect(autres).toEqual([]);
    expect(phraseDepasse(r, LE_8)).toBe(typographie("« Ouverture », sur l'accueil, dit encore « −20 % », et la promotion « Promotion d'hiver » est finie depuis le 31 janvier. Changez ce texte, ou donnez-lui un dernier jour."));
  });

  test("sans promotion en base, la date passée suffit ; la phrase ne parle d'aucune promotion", () => {
    const [r] = relit({ sections: [ouverture({ titre_fr: "Les soldes", chapo_fr: "Partout, jusqu’au dimanche 31 janvier inclus" })] });
    expect(r).toMatchObject({ mots: "jusqu’au dimanche 31 janvier", finieLe: "2027-01-31", promotion: null });
    expect(phraseDepasse(r, LE_8)).toBe(typographie("« Ouverture », sur l'accueil, dit encore « jusqu’au dimanche 31 janvier » : ce jour est passé. Changez ce texte, ou donnez-lui un dernier jour."));
  });

  test("une date sans année est la plus proche du jour : l'année d'avant en janvier, celle qui vient en décembre", () => {
    const a = (texte: string, le: string) => relit({ annonce: texte, le: new Date(`${le}T09:00:00Z`) })[0]?.finieLe ?? null;
    expect(a("Offre jusqu'au 31 décembre", "2027-01-08")).toBe("2026-12-31");
    expect(a("Offre jusqu'au 5 janvier", "2026-12-28")).toBeNull();
    expect(a("Offre jusqu'au 5 mars", "2027-02-08")).toBeNull();
    // Le jour même est compris.
    expect(a("Offre jusqu'au 8 février", "2027-02-08")).toBeNull();
    expect(a("Offre jusqu'au 8 février", "2027-02-09")).toBe("2027-02-08");
  });

  test("les autres façons d'écrire une date : 31/01, 31/01/27, 1er mars 2026, du… au…", () => {
    const a = (texte: string) => relit({ annonce: texte })[0]?.finieLe ?? null;
    expect(a("Jusqu'au 31/01")).toBe("2027-01-31");
    expect(a("Jusqu'au 31/01/27")).toBe("2027-01-31");
    expect(a("Jusqu'au 1er mars 2026")).toBe("2026-03-01");
    expect(a("Jusqu'au 31/01/2028")).toBeNull();
    expect(a("Fermé du 24 au 31 décembre")).toBe("2026-12-31");
    // Un 30 février se lit au dernier jour du mois ; ce qui n'est pas une date n'en est pas une.
    expect(a("Jusqu'au 30 février 2026")).toBe("2026-02-28");
    expect(a("Jusqu'au 45/13")).toBeNull();
    expect(a("Du lundi au samedi, de 8 h à 18 h")).toBeNull();
    // Deux dates passées : la dernière ; une date encore à venir : le texte est juste.
    expect(a("Du 1er au 10 janvier, puis au 20 janvier")).toBe("2027-01-20");
    expect(a("Livré au 20 janvier, retours jusqu'au 28 février")).toBeNull();
  });

  test("un pourcentage n'est relevé que s'il parle d'une remise, et si aucune autre promotion en cours ne le donne", () => {
    const pull = [{ cle: "s2", type: "editorial", textes: { texte_fr: "20 % lin, 80 % coton." } } as SectionBrute];
    expect(relit({ sections: pull, finies: [HIVER] })).toEqual([]);
    expect(relit({ annonce: "20 % de remise sur les robes", finies: [HIVER] })[0]?.mots).toBe("20 %");
    expect(relit({ annonce: "-20% sur les robes", finies: [HIVER] })[0]?.mots).toBe("-20%");
    expect(relit({ annonce: "−20 % sur les hauts", finies: [HIVER], enCours: [{ nom: "Hauts", pourcentage: 20 }] })).toEqual([]);
    // « −120 % » ne contient pas « 20 % ».
    expect(relit({ annonce: "Promo : 120 % de sourires", finies: [HIVER] })).toEqual([]);
  });

  test("le nom d'une promotion finie, ou son code, tels qu'ils sont écrits ; pas s'il est repris par une en cours", () => {
    expect(relit({ annonce: "La PROMOTION D’HIVER continue", finies: [HIVER] })[0]).toMatchObject({ mots: "PROMOTION D’HIVER", promotion: "Promotion d'hiver" });
    expect(relit({ annonce: "Avec le code HIVER10", finies: [{ nom: "HIVER10", code: true, pourcentage: null, finieLe: "2027-01-31" }] })[0]?.mots).toBe("HIVER10");
    expect(relit({ annonce: "Promotion d'hiver", finies: [HIVER], enCours: [{ nom: "Promotion d'hiver", pourcentage: 30 }] })).toEqual([]);
    // Un nom de trois lettres se trouverait partout.
    expect(relit({ annonce: "Un été chez nous", finies: [{ nom: "Été", pourcentage: null, finieLe: "2027-01-31" }] })).toEqual([]);
  });

  test("un code ou un solde qui porte un mot de tous les jours : relevé si le texte parle d'une remise, pas sinon", () => {
    const LIVRAISON: PromotionFinie = { nom: "LIVRAISON", code: true, pourcentage: null, finieLe: "2027-01-31" };
    const ROBES: PromotionFinie = { nom: "Robes", pourcentage: 20, finieLe: "2027-01-31" };
    for (const annonce of ["Livraison partout en Tunisie", "Livraison à domicile, payez à la remise du colis", "Les robes du soir sont arrivées", "Robes : offrez un foulard", "Les robes, 20 % lin"]) {
      expect([annonce, relit({ annonce, finies: [LIVRAISON, ROBES] })]).toEqual([annonce, []]);
    }
    expect(relit({ annonce: "Livraison offerte avec le code LIVRAISON", finies: [LIVRAISON] })).toHaveLength(1);
    expect(relit({ annonce: "Robes à −30 %", finies: [ROBES] })).toHaveLength(1);
    expect(relit({ annonce: "HIVER10 au panier", finies: [{ nom: "HIVER10", code: true, pourcentage: 10, finieLe: "2027-01-31" }] })[0]?.mots).toBe("HIVER10");
  });

  test("« du 1/2 au 3/4 » : des pouces, pas le 3 avril", () => {
    expect(relit({ annonce: "Raccords laiton, du 1/2 au 3/4", le: new Date("2027-05-08T09:00:00Z") })).toEqual([]);
    expect(relit({ annonce: "Jusqu'au 5/2" })[0]?.finieLe).toBe("2027-02-05");
    expect(relit({ annonce: "Du 1/2/2027 au 5/2/2027" })[0]?.finieLe).toBe("2027-02-05");
  });

  test("ce qui ne s'affiche plus n'est plus dit : annonce, bloc et bannière datés ; une ouverture finie dit sa suite", () => {
    const vieux = { titre_fr: "Promotion d'hiver" };
    expect(relit({ annonce: "Promotion d'hiver", annonceJusquau: "2027-01-31", finies: [HIVER] })).toEqual([]);
    expect(relit({ sections: [{ cle: "s1", type: "texte", textes: vieux, jusquau: "2027-01-31" }], finies: [HIVER] })).toEqual([]);
    expect(relit({ sections: [{ cle: "s1", type: "bannieres", diapos: [{ textes: vieux, jusquau: "2027-01-31" }, { textes: { titre_fr: "Le printemps" } }] }], finies: [HIVER] })).toEqual([]);
    expect(relit({ sections: [ouverture(vieux, { jusquau: "2027-01-31" })], finies: [HIVER] })).toEqual([]);
    expect(relit({ sections: [ouverture({ titre_fr: "x" }, { jusquau: "2027-01-31", apres: { textes: vieux } })], finies: [HIVER] })).toHaveLength(1);
  });

  test("un relevé par bloc, l'annonce d'abord ; une bannière en cause parmi d'autres ; la description d'une photo ne compte pas", () => {
    const r = relit({
      annonce: "Promotion d'hiver : −20 %",
      sections: [
        ouverture({ image_alt_fr: "Affiche Promotion d'hiver", titre_fr: "Bienvenue" }),
        { cle: "s1", type: "bannieres", diapos: [{ textes: { titre_fr: "Neuf" } }, { textes: { titre_fr: "−20 %" } }, { textes: { titre_fr: "jusqu'au 31 janvier" } }] },
        { cle: "s2", type: "entrees", textes: {}, diapos: [{ textes: { titre_fr: "Promotion d'hiver" } }] },
        { type: "texte", textes: { titre_fr: "Promotion d'hiver" } },
      ],
      finies: [HIVER],
    });
    expect(r.map((x) => [x.cle, x.ou])).toEqual([
      [null, "L'annonce en tête du site"], ["s1", "« Bannières », sur l'accueil,"], ["s2", "« Entrées », sur l'accueil,"], [null, "« Texte », sur l'accueil,"],
    ]);
  });
});
