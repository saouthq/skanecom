import { describe, expect, test } from "bun:test";
import {
  ETAPES_SAV, ISSUES_REFUS, ISSUES_RESOLUE, LIBELLES_STATUT_SAV, PEUT_TRAITER_SAV, erreurSav, etapeSavDe, libelleIssue, messageSav,
} from "@/lib/gestion/sav";

/* Le service après-vente : qui traite une demande, ses étapes, comment elle
   s'est close, le message WhatsApp au client et les mots des refus. */

describe("PEUT_TRAITER_SAV : qui traite une demande", () => {
  test("la direction, les appels et la préparation ; jamais la lecture seule", () => {
    expect(PEUT_TRAITER_SAV).toEqual(["proprietaire", "admin", "confirmateur", "preparateur"]);
    expect(PEUT_TRAITER_SAV).not.toContain("lecture");
  });
});

describe("les étapes et les statuts", () => {
  test("trois onglets dans l'ordre : Nouvelles, En cours, Closes", () => {
    expect(ETAPES_SAV.map((e) => e.libelle)).toEqual(["Nouvelles", "En cours", "Closes"]);
    for (const e of ETAPES_SAV) expect(e.vide.endsWith(".")).toBe(true);
  });

  test("chaque statut a son libellé, accentué", () => {
    expect(LIBELLES_STATUT_SAV).toEqual({ nouvelle: "Nouvelle", en_cours: "En cours", resolue: "Résolue", refusee: "Refusée" });
  });

  test("etapeSavDe : nouvelle → Nouvelles, en_cours → En cours, le reste → Closes", () => {
    expect(etapeSavDe("nouvelle")).toBe("nouvelles");
    expect(etapeSavDe("en_cours")).toBe("en_cours");
    expect(etapeSavDe("resolue")).toBe("closes");
    expect(etapeSavDe("refusee")).toBe("closes");
    expect(etapeSavDe("")).toBe("closes");
  });

  test("chaque statut tombe dans un onglet qui existe", () => {
    const cles = ETAPES_SAV.map((e) => e.cle as string);
    for (const s of Object.keys(LIBELLES_STATUT_SAV)) expect(cles).toContain(etapeSavDe(s));
  });
});

describe("libelleIssue : comment une demande s'est close", () => {
  test("une demande résolue : Réparé, Échangé, Remboursé, Conseil donné", () => {
    expect(libelleIssue("resolue", "reparation")).toBe("Réparé");
    expect(libelleIssue("resolue", "echange")).toBe("Échangé");
    expect(libelleIssue("resolue", "remboursement")).toBe("Remboursé");
    expect(libelleIssue("resolue", "conseil")).toBe("Conseil donné");
  });

  test("une demande refusée : ses propres motifs", () => {
    expect(libelleIssue("refusee", "hors_garantie")).toBe("Hors garantie");
    expect(libelleIssue("refusee", "mauvaise_utilisation")).toBe("Mauvaise utilisation");
    expect(libelleIssue("refusee", "non_constate")).toBe("Défaut non constaté");
  });

  test("« autre » existe des deux côtés", () => {
    expect(libelleIssue("resolue", "autre")).toBe("Autre");
    expect(libelleIssue("refusee", "autre")).toBe(ISSUES_REFUS.autre);
    expect(ISSUES_RESOLUE.autre).toBe("Autre");
  });

  test("un motif de refus n'est pas lu comme une résolution (le code brut reste)", () => {
    expect(libelleIssue("resolue", "hors_garantie")).toBe("hors_garantie");
    expect(libelleIssue("refusee", "echange")).toBe("echange");
  });

  test("sans issue : rien", () => {
    expect(libelleIssue("resolue", null)).toBeNull();
    expect(libelleIssue("refusee", "")).toBeNull();
  });
});

describe("messageSav : le message WhatsApp au client", () => {
  test("le prénom, la boutique, le numéro de la demande et le produit, puis la question", () => {
    expect(messageSav({ prenom: "Leïla", boutique: "Dar Alia", numero: "SAV-0042", produit: "Valise cabine 55 cm" })).toBe(
      "Bonjour Leïla, c'est Dar Alia au sujet de votre demande SAV-0042 (Valise cabine 55 cm). "
        + "Pouvez-vous nous envoyer une photo du problème, et nous dire quand vous êtes disponible ?",
    );
  });

  test("le point d'interrogation est précédé d'une espace (typographie française)", () => {
    expect(messageSav({ prenom: "A", boutique: "B", numero: "C", produit: "D" })).toEndWith(" ?");
  });
});

describe("erreurSav : le refus de la base, pour l'équipe", () => {
  test("le rôle : la lecture seule ne traite pas les demandes", () => {
    expect(erreurSav("role", "x")).toBe("Votre rôle ne permet pas ce geste : la lecture seule ne traite pas les demandes.");
  });

  test("l'étape : un collègue a agi entre-temps", () => {
    expect(erreurSav("etape", "x")).toBe("La demande a changé entre-temps (un collègue a agi) : la fiche est à jour, relisez-la.");
  });

  test("un autre indice : le message de la base", () => {
    expect(erreurSav(undefined, "Demande introuvable")).toBe("Demande introuvable");
    expect(erreurSav("autre", "Demande introuvable")).toBe("Demande introuvable");
  });
});
