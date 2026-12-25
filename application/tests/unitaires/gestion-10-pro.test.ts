import { describe, expect, test } from "bun:test";
import { accesDe, messageCompteOuvert, messageDecisionPro, CLASSES_STATUT_PRO, FILTRES_PRO, LIBELLES_STATUT_PRO, PEUT_DECIDER_PRO, lisSiege, messagePro, type StatutPro } from "@/lib/gestion/pro";

/* Les comptes professionnels au backoffice : filtres, statuts, qui décide,
   et les refus de la base. */

const STATUTS: StatutPro[] = ["demande", "valide", "refuse", "retire"];

describe("les filtres de la liste", () => {
  test("demandes, comptes ouverts, refusés ou retirés — dans cet ordre", () => {
    expect(FILTRES_PRO.map((f) => f.cle)).toEqual(["demandes", "valides", "refuses"]);
    expect(FILTRES_PRO.map((f) => f.libelle)).toEqual(["Demandes", "Comptes ouverts", "Refusés ou retirés"]);
  });

  test("chaque filtre a son message de liste vide, une phrase complète", () => {
    for (const f of FILTRES_PRO) expect(f.vide).toMatch(/^Aucun.*\.$/);
  });
});

describe("les statuts d'un compte pro", () => {
  test("chaque statut a son libellé et sa pastille", () => {
    for (const s of STATUTS) {
      expect(LIBELLES_STATUT_PRO[s].length).toBeGreaterThan(0);
      expect(CLASSES_STATUT_PRO[s]).toMatch(/^ui-etat/);
    }
  });

  test("une demande en attente est ambre, un compte ouvert vert, un refus rouge, un retrait neutre", () => {
    expect(LIBELLES_STATUT_PRO.demande).toBe("Demande en attente");
    expect(CLASSES_STATUT_PRO.demande).toContain("ui-etat-ambre");
    expect(LIBELLES_STATUT_PRO.valide).toBe("Compte ouvert");
    expect(CLASSES_STATUT_PRO.valide).toContain("ui-etat-vert");
    expect(LIBELLES_STATUT_PRO.refuse).toBe("Refusée");
    expect(CLASSES_STATUT_PRO.refuse).toContain("ui-etat-rouge");
    expect(LIBELLES_STATUT_PRO.retire).toBe("Retiré");
    expect(CLASSES_STATUT_PRO.retire).toBe("ui-etat");
  });
});

describe("qui décide d'un compte pro", () => {
  test("un compte pro ouvre des prix : propriétaire et administrateur seulement", () => {
    expect(PEUT_DECIDER_PRO).toEqual(["proprietaire", "admin"]);
  });
});

describe("messagePro — les refus de la base", () => {
  test("un rôle insuffisant : un compte professionnel ouvre des prix", () => {
    expect(messagePro("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste : un compte professionnel ouvre des prix, il revient à la direction.");
  });

  test("un compte changé entre-temps, un module coupé, un client inconnu", () => {
    expect(messagePro("change", "x")).toContain("Le compte a changé entre-temps");
    expect(messagePro("module", "x")).toBe("Le module des comptes professionnels n'est pas actif pour cette boutique.");
    expect(messagePro("client", "x")).toBe("Ce client n'existe pas dans cette boutique.");
  });

  test("un autre refus garde le message de la base", () => {
    expect(messagePro("matricule", "Matricule fiscal illisible")).toBe("Matricule fiscal illisible");
    for (const indice of ["nom", "telephone", "email", "raison_sociale", "bloque", "deja"]) expect(messagePro(indice, "La phrase de la base")).toBe("La phrase de la base.");
    expect(messagePro(undefined, "Erreur")).toBe("Erreur");
  });
});

describe("un compte ouvert par la boutique : comment il se connecte, et le lui dire", () => {
  test("son numéro, son adresse, ou l'un des deux ; sans adresse quand il en faut une, rien", () => {
    expect(accesDe("sms", "a@b.tn")).toBe("avec ce numéro");
    expect(accesDe("email", "a@b.tn")).toBe("avec l'adresse a@b.tn");
    expect(accesDe("email", null)).toBeNull();
    expect(accesDe("les_deux", "a@b.tn")).toBe("avec ce numéro ou l'adresse a@b.tn");
    expect(accesDe(null, null)).toBe("avec ce numéro");
  });
  test("le message WhatsApp prêt", () => {
    expect(messageCompteOuvert("Khelil", "Walid", "https://khelil.tn", "avec ce numéro")).toBe("Bonjour Walid, ici Khelil. Votre compte professionnel est ouvert : connectez-vous avec ce numéro sur https://khelil.tn/compte, et vos prix professionnels s'affichent partout.");
    expect(messageCompteOuvert("Khelil", "", null, null)).toBe("Bonjour, ici Khelil. Votre compte professionnel est ouvert : connectez-vous sur notre boutique en ligne, et vos prix professionnels s'affichent partout.");
  });
  test("aucun message n'a pu partir : celui de WhatsApp est prêt, ouvert ou refusé (alpha, clients N033)", () => {
    expect(messageDecisionPro("Khelil", "Karim", "https://khelil.tn", { statut: "valide", motif: null })).toBe("Bonjour Karim, ici Khelil. Votre compte professionnel est ouvert : connectez-vous sur https://khelil.tn/compte, et vos prix professionnels s'affichent partout.");
    expect(messageDecisionPro("Khelil", "Karim", null, { statut: "refuse", motif: "il manque votre matricule fiscal" })).toBe("Bonjour Karim, ici Khelil. Nous avons lu votre demande de compte professionnel, et nous ne pouvons pas l'ouvrir pour l'instant : il manque votre matricule fiscal. Vous pouvez nous répondre ici.");
    expect(messageDecisionPro("Khelil", "", null, { statut: "refuse", motif: null })).toContain("pour l'instant. Vous pouvez");
    expect(messageDecisionPro("Khelil", "Karim", null, { statut: "retire", motif: null })).toBeNull();
    expect(messageDecisionPro("Khelil", "Karim", null, { statut: "demande", motif: null })).toBeNull();
  });
  test("un refus de la base se lit tel quel", () => {
    expect(messagePro("raison_sociale", "La raison sociale : de 2 à 120 caractères")).toBe("La raison sociale : de 2 à 120 caractères.");
  });
});

describe("le siège d'une société (R1)", () => {
  const champs = (o: Record<string, string>) => ({ get: (cle: string) => o[cle] ?? null });
  test("trois champs vides : aucun siège", () => {
    expect(lisSiege(champs({}))).toBeNull();
    expect(lisSiege(champs({ ligne1: "  ", ville: "" }))).toBeNull();
  });
  test("sinon ce qui est écrit, sans les blancs : la base juge s'il manque la rue ou la ville", () => {
    expect(lisSiege(champs({ ligne1: " 12 rue de la République ", ville: "Gabès", code_postal: "6000" }))).toEqual({ ligne1: "12 rue de la République", ville: "Gabès", code_postal: "6000" });
    expect(lisSiege(champs({ ville: "Gabès" }))).toEqual({ ligne1: "", ville: "Gabès", code_postal: "" });
    expect(messagePro("adresse", "L'adresse du siège : la rue et la ville")).toContain("la rue et la ville");
  });
});
