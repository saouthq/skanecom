import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  ETAPES_PROSPECT,
  LIBELLE_ETAPE,
  SOURCES_PROSPECT,
  aRelancer,
  aujourdhui,
  echeance,
  enCours,
  lienCreation,
  motDuProspect,
  type EtapeProspect,
  type Prospect,
} from "@/lib/console/prospects";

/* Les prospects (lib/console/prospects.ts) : les étapes d'une vente, ce qui
   est à relancer (au jour de Tunis), le lien vers la création de boutique. */

afterEach(() => {
  setSystemTime();
});

const prospect = (p: Partial<Prospect> = {}): Prospect => ({
  id: "c0ffee00-0000-4000-8000-000000000001", nom: "Bagagerie Sfax", contact_nom: null, telephone: null, email: null, ville: "Sfax",
  metier: null, metier_nom: null, source: "salon", etape: "contacte", prochaine_action: null, prochaine_le: null, motif_perte: null,
  note: null, boutique: null, cree_le: "2026-11-01T10:00:00Z", modifie_le: "2026-11-01T10:00:00Z", par: null, ...p,
});

describe("les étapes et les sources", () => {
  test("les six étapes, dans l'ordre d'une vente", () => {
    expect(ETAPES_PROSPECT.map((e) => e.code)).toEqual(["a_contacter", "contacte", "demo", "offre", "gagne", "perdu"]);
  });
  test("chaque étape a son libellé", () => {
    expect(LIBELLE_ETAPE).toEqual({
      a_contacter: "À contacter", contacte: "Contacté", demo: "Démonstration montrée", offre: "Offre faite", gagne: "Gagné", perdu: "Perdu",
    });
  });
  test("les sources se disent en mots", () => {
    expect(SOURCES_PROSPECT.bouche_a_oreille).toBe("Bouche-à-oreille");
    expect(Object.keys(SOURCES_PROSPECT)).toHaveLength(6);
  });
});

describe("enCours", () => {
  test("gagné ou perdu : la vente est close", () => {
    const etats = ETAPES_PROSPECT.map((e) => [e.code, enCours(prospect({ etape: e.code }))]);
    expect(Object.fromEntries(etats)).toEqual({ a_contacter: true, contacte: true, demo: true, offre: true, gagne: false, perdu: false });
  });
});

describe("aujourdhui", () => {
  test("le jour à Tunis : 23 h 30 UTC le 4 est déjà le 5", () => {
    expect(aujourdhui(new Date("2026-10-04T23:30:00Z"))).toBe("2026-10-05");
    expect(aujourdhui(new Date("2026-10-04T22:59:59Z"))).toBe("2026-10-04");
  });
  test("sans date : maintenant", () => {
    setSystemTime(new Date("2026-12-31T23:15:00Z"));
    expect(aujourdhui()).toBe("2027-01-01");
  });
});

describe("echeance", () => {
  const jour = "2026-12-05";
  test("passée : en retard ; le jour même : aujourd'hui ; plus tard : à venir", () => {
    expect(echeance(prospect({ prochaine_le: "2026-12-04" }), jour)).toBe("retard");
    expect(echeance(prospect({ prochaine_le: "2026-12-05" }), jour)).toBe("aujourdhui");
    expect(echeance(prospect({ prochaine_le: "2026-12-06" }), jour)).toBe("a_venir");
  });
  test("à cheval sur deux années, l'ordre des jours tient", () => {
    expect(echeance(prospect({ prochaine_le: "2026-12-31" }), "2027-01-02")).toBe("retard");
  });
  test("rien de prévu, ou vente close : null", () => {
    expect(echeance(prospect(), jour)).toBeNull();
    expect(echeance(prospect({ etape: "gagne", prochaine_le: "2026-01-01" }), jour)).toBeNull();
    expect(echeance(prospect({ etape: "perdu", prochaine_le: "2026-01-01" }), jour)).toBeNull();
  });
  test("sans jour donné : le jour de Tunis", () => {
    setSystemTime(new Date("2026-12-04T23:30:00Z"));
    expect(echeance(prospect({ prochaine_le: "2026-12-05" }))).toBe("aujourdhui");
  });
});

describe("aRelancer", () => {
  test("compte ceux en cours dont la prochaine action est aujourd'hui ou passée", () => {
    const liste = [
      prospect({ prochaine_le: "2026-12-01" }),
      prospect({ prochaine_le: "2026-12-05" }),
      prospect({ prochaine_le: "2026-12-06" }),
      prospect({ prochaine_le: null }),
      prospect({ etape: "perdu", prochaine_le: "2026-11-01" }),
      prospect({ etape: "demo" as EtapeProspect, prochaine_le: "2026-11-30" }),
    ];
    expect(aRelancer(liste, "2026-12-05")).toBe(3);
  });
  test("une liste vide : personne", () => {
    expect(aRelancer([], "2026-12-05")).toBe(0);
  });
  test("sans jour donné : le jour de Tunis", () => {
    setSystemTime(new Date("2026-12-04T23:30:00Z"));
    expect(aRelancer([prospect({ prochaine_le: "2026-12-05" })])).toBe(1);
  });
});

describe("lienCreation", () => {
  const lis = (lien: string) => {
    expect(lien.startsWith("/nouvelle-boutique?")).toBe(true);
    return Object.fromEntries(new URLSearchParams(lien.split("?")[1]));
  };

  test("l'assistant de création, rempli du nom et de l'identifiant du prospect", () => {
    expect(lis(lienCreation(prospect()))).toEqual({ nom: "Bagagerie Sfax", prospect: "c0ffee00-0000-4000-8000-000000000001" });
  });

  test("le contact, le téléphone en « +216 98 123 456 » et le métier s'y ajoutent", () => {
    const p = prospect({ contact_nom: "Leïla Ben Ali", telephone: "21698123456", metier: "bagagerie" });
    expect(lis(lienCreation(p))).toEqual({
      nom: "Bagagerie Sfax", prospect: p.id, contact_nom: "Leïla Ben Ali", contact_telephone: "+216 98 123 456", metier: "bagagerie",
    });
  });

  test("son adresse e-mail suit : l'invitation n'a plus à la redemander", () => {
    expect(lis(lienCreation(prospect({ email: "leila@bagagerie.tn" }))).contact_email).toBe("leila@bagagerie.tn");
  });

  test("un numéro écrit à huit chiffres, avec ou sans +216, se remet au même format", () => {
    for (const telephone of ["98123456", "98 123 456", "+216 98 123 456", "+21698123456"]) {
      expect(lis(lienCreation(prospect({ telephone }))).contact_telephone).toBe("+216 98 123 456");
    }
  });

  test("un numéro étranger passe tel quel", () => {
    expect(lis(lienCreation(prospect({ telephone: "+33 6 12 34 56 78" }))).contact_telephone).toBe("+33 6 12 34 56 78");
  });

  test("accents, esperluette et espaces sont encodés : le lien ne casse pas", () => {
    const lien = lienCreation(prospect({ nom: "Électro & Fils #1" }));
    expect(lien).not.toContain(" ");
    expect(lien).not.toContain("#");
    expect(lis(lien).nom).toBe("Électro & Fils #1");
  });
});

describe("motDuProspect : ce qu'il a écrit se lit sans rien ouvrir (alpha, console N128)", () => {
  test("une demande du site : sans la ligne qui ne dit que d'où elle vient", () => {
    expect(motDuProspect("Demande laissée sur le site de SkanEcom.\nLe modèle qui lui plaît : Selma.\nSon message : « Je vends des bijoux à Sfax »"))
      .toBe("Le modèle qui lui plaît : Selma.\nSon message : « Je vends des bijoux à Sfax »");
  });
  test("deux demandes le même jour : les deux messages, séparés", () => {
    expect(motDuProspect("Demande laissée sur le site de SkanEcom.\nSon message : « A »\n\nDemande laissée sur le site de SkanEcom.\nSon message : « B »"))
      .toBe("Son message : « A »\n\nSon message : « B »");
  });
  test("une note de l'équipe telle quelle ; rien d'écrit, rien à montrer", () => {
    expect(motDuProspect("Vend des valises.")).toBe("Vend des valises.");
    expect(motDuProspect("Demande laissée sur le site de SkanEcom.")).toBeNull();
    expect(motDuProspect(null)).toBeNull();
  });
});
