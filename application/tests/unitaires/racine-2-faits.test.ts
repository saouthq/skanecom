import { describe, expect, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import { assurancesPanier, bandeau, faitsDeService, lienConseil } from "@/lib/faits";

const COD = "Paiement à la livraison, partout en Tunisie";
const NBSP = " ";

type Options = {
  revendeurOfficiel?: string | null;
  cod?: boolean;
  delai?: string | null;
  seuil?: number | null;
  retrait?: boolean;
  garantieMois?: number | null;
  modules?: string[];
  whatsapp?: string | null;
  annonce?: string | null;
};
const cadre = (o: Options = {}): Cadre =>
  ({
    revendeurOfficiel: o.revendeurOfficiel ?? null,
    livraison: { frais: null, delai: o.delai ?? null, delaiJours: null, cod: o.cod ?? false, rappel: false },
    seuilGratuiteMillimes: o.seuil ?? null,
    retrait: o.retrait ? { adresse: "12 rue de Marseille", ville: "Tunis", horaires: null, delai_heures: 2 } : null,
    sav: o.garantieMois === undefined || o.garantieMois === null ? null : { garantieMois: o.garantieMois },
    modules: o.modules ?? [],
    whatsapp: o.whatsapp ?? null,
    annonce: o.annonce ?? null,
  }) as unknown as Cadre;

describe("faitsDeService : ce que la boutique a réglé, rien d'autre", () => {
  test("une boutique sans réglage n'annonce rien", () => {
    expect(faitsDeService(cadre())).toEqual([]);
  });
  test("tous les faits, dans l'ordre : revendeur, paiement, livraison offerte, retrait, garantie, conseil", () => {
    expect(
      faitsDeService(cadre({
        revendeurOfficiel: "Revendeur officiel DeWalt", cod: true, seuil: 200_000, delai: "Livré en 2 à 4 jours ouvrés",
        retrait: true, garantieMois: 24, modules: ["conseil_whatsapp"], whatsapp: "21620123456",
      })),
    ).toEqual([
      "Revendeur officiel DeWalt",
      COD,
      "Livraison offerte dès 200,000 TND d'achat",
      "Retrait en magasin",
      "Garantie 24 mois",
      "Conseil sur WhatsApp",
    ]);
  });
  test("le seuil de livraison offerte s'écrit au format tunisien, milliers séparés par une espace insécable", () => {
    expect(faitsDeService(cadre({ seuil: 1_500_000 }))).toEqual([`Livraison offerte dès 1${NBSP}500,000 TND d'achat`]);
  });
  test("sans seuil de gratuité, le délai est annoncé à sa place", () => {
    expect(faitsDeService(cadre({ delai: "Livré en 48 h" }))).toEqual(["Livré en 48 h"]);
  });
  test("le paiement à la livraison coupé n'est annoncé nulle part", () => {
    expect(faitsDeService(cadre({ cod: false, retrait: true }))).not.toContain(COD);
  });
  test("une garantie de 0 mois (aucune durée) n'est pas annoncée", () => {
    expect(faitsDeService(cadre({ garantieMois: 0 }))).toEqual([]);
  });
  test("le conseil WhatsApp exige le module ET le numéro", () => {
    expect(faitsDeService(cadre({ modules: ["conseil_whatsapp"] }))).toEqual([]);
    expect(faitsDeService(cadre({ whatsapp: "21620123456" }))).toEqual([]);
  });
});

describe("bandeau : l'annonce de la boutique, puis les faits qu'elle ne dit pas déjà", () => {
  test("sans annonce, le bandeau est la liste des faits", () => {
    expect(bandeau(cadre({ cod: true, retrait: true }))).toEqual([COD, "Retrait en magasin"]);
  });
  test("l'annonce passe en tête", () => {
    expect(bandeau(cadre({ annonce: "Soldes d'hiver : -30 %", cod: true }))).toEqual(["Soldes d'hiver : -30 %", COD]);
  });
  test("une annonce qui parle du paiement à la livraison retire ce fait (accents et casse ignorés)", () => {
    expect(bandeau(cadre({ annonce: "PAIEMENT À LA LIVRAISON dans les 24 gouvernorats", cod: true, retrait: true }))).toEqual([
      "PAIEMENT À LA LIVRAISON dans les 24 gouvernorats",
      "Retrait en magasin",
    ]);
  });
  test("« Livraison offerte dès 200 dinars… » retire la redite « Livraison offerte dès 200,000 TND d'achat »", () => {
    expect(bandeau(cadre({ annonce: "Livraison offerte dès 200 dinars d'achat", seuil: 200_000, cod: true }))).toEqual([
      "Livraison offerte dès 200 dinars d'achat",
      COD,
    ]);
  });
  test("« livraison gratuite » vaut « livraison offerte »", () => {
    expect(bandeau(cadre({ annonce: "Livraison GRATUITE ce week-end", seuil: 150_000 }))).toEqual(["Livraison GRATUITE ce week-end"]);
  });
  test("une annonce sans rapport ne retire rien", () => {
    expect(bandeau(cadre({ annonce: "Nouvelle collection", seuil: 200_000, cod: true }))).toEqual([
      "Nouvelle collection",
      COD,
      "Livraison offerte dès 200,000 TND d'achat",
    ]);
  });
  test("parler de livraison offerte sans seuil réglé ne retire pas le délai", () => {
    expect(bandeau(cadre({ annonce: "Livraison offerte aujourd'hui", delai: "Livré en 48 h" }))).toEqual(["Livraison offerte aujourd'hui", "Livré en 48 h"]);
  });
  test("une annonce vide compte comme pas d'annonce", () => {
    expect(bandeau(cadre({ annonce: "", cod: true }))).toEqual([COD]);
  });
});

describe("assurancesPanier : comment on paie, quand ça arrive, ce qui est garanti", () => {
  test("rien de réglé : rien à rappeler", () => {
    expect(assurancesPanier(cadre())).toEqual([]);
  });
  test("paiement, délai et garantie, chacun son icône", () => {
    expect(assurancesPanier(cadre({ cod: true, delai: "Livré en 48 h", garantieMois: 12, retrait: true }))).toEqual([
      { icone: "billets", texte: COD },
      { icone: "camion", texte: "Livré en 48 h" },
      { icone: "bouclier", texte: "Garantie 12 mois" },
    ]);
  });
  test("sans garantie, le retrait en magasin prend la troisième place", () => {
    expect(assurancesPanier(cadre({ cod: true, delai: "Livré en 48 h", retrait: true }))).toEqual([
      { icone: "billets", texte: COD },
      { icone: "camion", texte: "Livré en 48 h" },
      { icone: "magasin", texte: "Retrait en magasin" },
    ]);
  });
  test("trois au plus", () => {
    expect(assurancesPanier(cadre({ cod: true, delai: "x", garantieMois: 6, retrait: true })).length).toBeLessThanOrEqual(3);
  });
  test("le délai est rappelé même quand la livraison est offerte (contrairement au bandeau)", () => {
    expect(assurancesPanier(cadre({ delai: "Livré en 48 h", seuil: 100_000 }))).toEqual([{ icone: "camion", texte: "Livré en 48 h" }]);
  });
});

describe("lienConseil : le lien WhatsApp de conseil", () => {
  const actif = { modules: ["conseil_whatsapp"], whatsapp: "21620123456" };
  test("module coupé ou numéro absent : pas de lien", () => {
    expect(lienConseil(cadre({ whatsapp: "21620123456" }))).toBeNull();
    expect(lienConseil(cadre({ modules: ["conseil_whatsapp"] }))).toBeNull();
  });
  test("sans pièce : le lien nu", () => {
    expect(lienConseil(cadre(actif))).toBe("https://wa.me/21620123456");
  });
  test("depuis une fiche : le message part écrit avec le nom de la pièce", () => {
    const lien = lienConseil(cadre(actif), "Valise cabine 55 cm")!;
    expect(lien.startsWith("https://wa.me/21620123456?text=")).toBe(true);
    expect(new URL(lien).searchParams.get("text")).toBe("Bonjour, j'ai une question sur « Valise cabine 55 cm ».");
  });
  test("un nom de pièce avec « & » ou « # » reste entier dans le message", () => {
    const lien = lienConseil(cadre(actif), "Sac #1 & pochette")!;
    expect(new URL(lien).searchParams.get("text")).toBe("Bonjour, j'ai une question sur « Sac #1 & pochette ».");
  });
});
