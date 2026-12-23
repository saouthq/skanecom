import { describe, expect, test } from "bun:test";
import { bilanEnvoi, bilanReception, ceQuiManque, pieceCochee, rappelEnvois, type PieceAttendue } from "@/lib/gestion/envois";

/* Entre magasins (alpha, Mourad N051) : une commande de Gabès dont des pièces
   sont à Sfax. Les phrases des listes, de la fiche et des bilans. */

const V = "0b0a4a52-6f0e-4c5b-9a3e-000000000001";
const piece = (p: Partial<PieceAttendue>): PieceAttendue => ({ variante_id: V, nom: "Gants", libelle: null, sku: null, photo: null, quantite: 1, lieu: "Magasin Sfax", en_route: false, envoye_le: null, ...p }) as PieceAttendue;

describe("rappelEnvois : ce qu'il y a à faire, en une phrase chacun", () => {
  test("à envoyer (et vers où), à recevoir", () => {
    expect(rappelEnvois({ a_envoyer: 2, vers: ["Magasin Gabès"], a_recevoir: 0, attendues: 0 })).toEqual([{ cle: "envoyer", nombre: 2, texte: "2 pièces à envoyer à Magasin Gabès" }]);
    expect(rappelEnvois({ a_envoyer: 1, vers: ["Magasin Gabès", "Dépôt", "Sousse"], a_recevoir: 1, attendues: 4 }).map((x) => x.texte))
      .toEqual(["1 pièce à envoyer à Magasin Gabès, Dépôt et Sousse", "1 pièce en route : à recevoir à l'arrivée"]);
    expect(rappelEnvois({ a_envoyer: 3, vers: null, a_recevoir: 0, attendues: 0 })[0].texte).toBe("3 pièces à envoyer à un autre magasin");
  });
  test("rien à faire, ou un seul lieu : rien", () => {
    expect(rappelEnvois(null)).toEqual([]);
    expect(rappelEnvois({ a_envoyer: 0, vers: null, a_recevoir: 0, attendues: 6 })).toEqual([]);
  });
});

describe("ceQuiManque : la raison, sur la fiche", () => {
  test("par magasin, puis ce qui est en route", () => {
    expect(ceQuiManque([piece({ quantite: 2 })])).toBe("2 pièces à Magasin Sfax");
    expect(ceQuiManque([piece({}), piece({ quantite: 2 }), piece({ lieu: "Dépôt" }), piece({ en_route: true })])).toBe("3 pièces à Magasin Sfax, 1 pièce à Dépôt, 1 en route");
    expect(ceQuiManque([piece({ en_route: true, quantite: 2 })])).toBe("2 pièces en route");
  });
});

describe("pieceCochee : la case cochée, relue", () => {
  test("le numéro et la version ; tout le reste est refusé", () => {
    expect(pieceCochee(`KHE-2026-00006|${V}`)).toEqual({ numero: "KHE-2026-00006", variante_id: V });
    for (const v of ["", "KHE-2026-00006", `|${V}`, `KHE-2026-00006|${V}|x`, "KHE-2026-00006|<script>", `kh'e|${V}`]) expect(pieceCochee(v)).toBeNull();
  });
});

describe("bilans : ce qui vient de se passer", () => {
  test("l'envoi", () => {
    expect(bilanEnvoi({ pieces: 2, deja: 0, vers: ["Magasin Gabès"] })).toBe("2 pièces en route vers Magasin Gabès.");
    expect(bilanEnvoi({ pieces: 1, deja: 1, vers: ["Magasin Gabès", "Dépôt"] })).toBe("1 pièce en route vers Magasin Gabès et Dépôt. Le reste était déjà envoyé, ou la commande a changé.");
    expect(bilanEnvoi({ pieces: 0, deja: 2, vers: [] })).toStartWith("Rien de plus à envoyer");
  });
  test("la réception, et les commandes qu'elle complète", () => {
    expect(bilanReception({ pieces: 1, completes: ["KHE-2026-00006"] })).toBe("1 pièce reçue. Complète, à préparer : KHE-2026-00006.");
    expect(bilanReception({ pieces: 3, completes: ["KHE-1", "KHE-2"] })).toBe("3 pièces reçues. Complètes, à préparer : KHE-1, KHE-2.");
    expect(bilanReception({ pieces: 2, completes: [] })).toBe("2 pièces reçues.");
    expect(bilanReception({ pieces: 0, completes: [] })).toBe("Déjà reçues : rien de plus à noter.");
  });
});
