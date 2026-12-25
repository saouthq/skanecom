import { describe, expect, test } from "bun:test";
import { ajouteLigne, changeQuantite, litPanier, metAuJour, notePrixPro, oubliePrixPro, PANIER_VIDE, serialisePanier, totalMillimes, type LigneDuJour, type LignePanier, type Panier } from "@/lib/panier-contrat";
import { auxPrixPro, prixAuPanier } from "@/lib/prix-pro";
import { fr } from "@/lib/i18n/fr";

/* Le panier au prix du jour (alpha, clients N076 et N073) : la robe mise au panier à 116,000 pendant la promotion en
   coûte 145,500 le lendemain, et le panier le dit ; un pro y voit ses prix, et lui seul. */

const ligne = (x: Partial<LignePanier> = {}): LignePanier => ({
  varianteId: "v1", produitSlug: "robe-longue", sku: "ROBE", libelle: "Robe longue · M", quantite: 1, prixMillimesAjout: 116_000, ajouteLe: "2027-01-30T10:00:00Z", ...x,
});
const panier = (...lignes: LignePanier[]): Panier => ({ version: 1, lignes, majLe: "" });
const duJour = (x: Partial<LigneDuJour> = {}): LigneDuJour => ({ variante_id: "v1", produit_id: "p1", prix_millimes: 145_500, quantite_min: 1, paliers: [], ...x });
const nu = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("metAuJour — le prix du jour, et celui qu'on avait montré", () => {
  test("la promotion finie : le prix monte, la ligne garde ce qu'elle disait ; le total est celui de la commande", () => {
    const p = metAuJour(panier(ligne()), [duJour()]);
    expect(p.lignes[0]).toMatchObject({ prixMillimesAjout: 145_500, prixAvant: 116_000, produitId: "p1" });
    expect(totalMillimes(p)).toBe(145_500);
    expect(nu(fr.panier.prixChange("116,000 TND", "145,500 TND"))).toBe("Cet article était à 116,000 TND, il est à 145,500 TND.");
  });
  test("dans l'autre sens aussi : il a baissé", () => {
    expect(metAuJour(panier(ligne({ prixMillimesAjout: 145_500 })), [duJour({ prix_millimes: 116_000 })]).lignes[0]).toMatchObject({ prixMillimesAjout: 116_000, prixAvant: 145_500 });
  });
  test("il rebouge : l'avant est le dernier prix montré, pas le premier", () => {
    const une = metAuJour(panier(ligne()), [duJour()]);
    expect(metAuJour(une, [duJour({ prix_millimes: 130_000 })]).lignes[0]).toMatchObject({ prixMillimesAjout: 130_000, prixAvant: 145_500 });
    // Rien n'a bougé depuis : la phrase reste, et rien n'est réécrit.
    expect(metAuJour(une, [duJour()])).toBe(une);
  });
  test("rien n'a changé : le même panier, rien à écrire ; une pièce qui n'est plus en vente ne bouge pas", () => {
    const p = panier(ligne({ produitId: "p1", prixMillimesAjout: 145_500 }));
    expect(metAuJour(p, [duJour()])).toBe(p);
    expect(metAuJour(p, [])).toBe(p);
    expect(metAuJour(p, [duJour({ prix_millimes: 0 })])).toBe(p);
  });
  test("le produit, le minimum et les prix par quantité du jour remplacent ceux de l'ajout, sans phrase", () => {
    const p = metAuJour(panier(ligne({ prixMillimesAjout: 145_500, quantiteMin: 5, paliers: [{ quantite: 3, prixMillimes: 300_000 }] })),
      [duJour({ quantite_min: 10, paliers: [{ quantite: 2, prix_millimes: 250_000 }] })]);
    expect(p.lignes[0]).toMatchObject({ produitId: "p1", quantiteMin: 10, paliers: [{ quantite: 2, prixMillimes: 250_000 }] });
    expect(p.lignes[0].prixAvant).toBeUndefined();
    const q = metAuJour(p, [duJour()]);
    expect(q.lignes[0].paliers).toBeUndefined();
    expect(q.lignes[0].quantiteMin).toBeUndefined();
  });
  test("remis au panier depuis sa fiche, il a vu le prix du jour : la phrase s'efface", () => {
    const p = metAuJour(panier(ligne({ prixPro: 90_000, dejaPris: 4 })), [duJour()]);
    const q = ajouteLigne(p, { ...ligne({ prixMillimesAjout: 145_500, produitId: "p1" }) }, 9);
    expect(q.lignes[0]).toMatchObject({ quantite: 2, prixMillimesAjout: 145_500 });
    for (const c of ["prixAvant", "prixPro", "prixProAvant", "dejaPris"] as const) expect(q.lignes[0][c]).toBeUndefined();
    expect(ajouteLigne(p, { ...ligne({ prixPro: 100_000, dejaPris: 40 }) }, 9).lignes[0]).toMatchObject({ prixPro: 100_000, dejaPris: 40 });
  });
});

describe("le prix pro, au panier — à lui, et à lui seul", () => {
  test("prixAuPanier garde le prix public, et le prix pro à part", () => {
    expect(prixAuPanier(145_500, 100_000)).toEqual({ prixMillimesAjout: 145_500, prixPro: 100_000 });
    expect(prixAuPanier(145_500, 145_500)).toEqual({ prixMillimesAjout: 145_500 });
  });
  test("sans prix redonné par la base, la ligne montre le prix public, jamais celui du pro d'avant", () => {
    const l = ligne({ prixMillimesAjout: 145_500, prixPro: 100_000, prixProAvant: 95_000 });
    expect(auxPrixPro({}, [l]).lignes[0]).toBe(l);
    expect(totalMillimes(panier(l))).toBe(145_500);
    expect(l.prixAvant).toBeUndefined();
  });
  test("connecté : son prix, et sa phrase à lui quand SON prix a changé ; le prix public qui bouge ne le regarde pas", () => {
    const vue = (x: Partial<LignePanier>) => auxPrixPro({ v1: 100_000 }, [ligne({ prixMillimesAjout: 145_500, ...x })]).lignes[0];
    expect(vue({ prixAvant: 116_000, prixPro: 100_000 })).toMatchObject({ prixMillimesAjout: 100_000, auPrixPro: true });
    expect(vue({ prixAvant: 116_000, prixPro: 100_000 }).prixAvant).toBeUndefined();
    expect(vue({ prixPro: 95_000 }).prixAvant).toBe(95_000);
    expect(vue({ prixPro: 100_000, prixProAvant: 95_000 }).prixAvant).toBe(95_000);
    expect(vue({}).prixAvant).toBeUndefined();
  });
  test("ce qu'il voit est noté une fois ; un prix pro qui change garde le précédent", () => {
    const p = panier(ligne({ prixMillimesAjout: 145_500 }), ligne({ varianteId: "v2" }));
    const q = notePrixPro(p, { v1: 100_000 });
    expect(q.lignes[0]).toMatchObject({ prixPro: 100_000 });
    expect(q.lignes[1]).toBe(p.lignes[1]);
    expect(notePrixPro(q, { v1: 100_000 })).toBe(q);
    expect(notePrixPro(q, { v1: 110_000 }).lignes[0]).toMatchObject({ prixPro: 110_000, prixProAvant: 100_000 });
    // Un « prix pro » qui n'est pas plus bas ne s'applique pas.
    expect(notePrixPro(p, { v1: 200_000 })).toBe(p);
  });
  test("une promotion passe sous son prix pro, puis finit : il lit chaque fois le prix qu'il payait", () => {
    // Public 145,500, le sien 100,000. La base ne redonne pas de prix pro tant que la promotion est plus basse.
    const avant = notePrixPro(panier(ligne({ prixMillimesAjout: 145_500, produitId: "p1" })), { v1: 100_000 });
    const pendant = metAuJour(avant, [duJour({ prix_millimes: 87_300 })]);
    expect(auxPrixPro({ v2: 5_000 }, pendant.lignes).lignes[0]).toMatchObject({ prixMillimesAjout: 87_300, prixAvant: 100_000 });
    expect(auxPrixPro({ v2: 5_000 }, pendant.lignes).lignes[0].auPrixPro).toBeUndefined();
    // Personne de connecté, ou pas encore su : le prix public d'avant, jamais le sien.
    expect(auxPrixPro({}, pendant.lignes).lignes[0].prixAvant).toBe(145_500);
    const apres = notePrixPro(metAuJour(litPanier(serialisePanier(pendant)), [duJour()]), { v1: 100_000 });
    expect(auxPrixPro({ v1: 100_000 }, apres.lignes).lignes[0]).toMatchObject({ prixMillimesAjout: 100_000, auPrixPro: true, prixAvant: 87_300 });
  });
  test("déconnecté : rien n'en reste dans le navigateur", () => {
    const p = panier(ligne({ prixPro: 100_000, prixProAvant: 95_000 }), ligne({ varianteId: "v2" }));
    expect(JSON.stringify(oubliePrixPro(p))).not.toContain("prixPro");
    const sans = panier(ligne());
    expect(oubliePrixPro(sans)).toBe(sans);
  });
});

describe("« Commander à nouveau » — il en reste moins", () => {
  test("la ligne dit ce qu'il en avait pris, tant qu'il n'a pas choisi sa quantité", () => {
    const p = ajouteLigne(PANIER_VIDE, { ...ligne({ quantite: 10, dejaPris: 40 }) }, 10);
    expect(p.lignes[0]).toMatchObject({ quantite: 10, dejaPris: 40 });
    expect(fr.panier.moinsQuAvant(40, 10)).toBe("Vous en aviez pris 40, il en reste 10.");
    expect(nu(fr.panier.moinsQuAvant(1200, 10))).toBe("Vous en aviez pris 1 200, il en reste 10.");
    expect(changeQuantite(p, "v1", 8, 999).lignes[0].dejaPris).toBeUndefined();
    const sans = panier(ligne());
    expect(changeQuantite(sans, "v1", 3, 999).lignes[0]).toMatchObject({ quantite: 3 });
  });
});

describe("litPanier — ce que le navigateur a gardé se relit, ou se jette", () => {
  test("les prix d'avant et la quantité d'avant, propres", () => {
    const l = ligne({ prixMillimesAjout: 145_500, prixAvant: 116_000, prixPro: 100_000, prixProAvant: 95_000, dejaPris: 40, quantite: 10 });
    expect(litPanier(serialisePanier(panier(l))).lignes[0]).toEqual(l);
  });
  test("un prix d'avant égal au prix, une valeur trafiquée, une quantité qui ne manque plus : jetés", () => {
    const relu = (x: Record<string, unknown>) => litPanier(serialisePanier(panier({ ...ligne(), ...x } as LignePanier))).lignes[0];
    expect(relu({ prixAvant: 116_000 }).prixAvant).toBeUndefined();
    expect(relu({ prixAvant: "cher" }).prixAvant).toBeUndefined();
    expect(relu({ prixPro: -1, prixProAvant: 5 })).not.toHaveProperty("prixProAvant");
    expect(relu({ prixPro: 5, prixProAvant: 5 })).not.toHaveProperty("prixProAvant");
    expect(relu({ dejaPris: 1 }).dejaPris).toBeUndefined();
    expect(relu({ dejaPris: 40.5 }).dejaPris).toBeUndefined();
  });
});
