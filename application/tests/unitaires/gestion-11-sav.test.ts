import { describe, expect, test } from "bun:test";
import {
  ETAPES_SAV, ISSUES_REFUS, ISSUES_RESOLUE, LIBELLES_STATUT_SAV, PEUT_TRAITER_SAV, SOUHAITS_SAV, direFait, erreurSav, etapeSavDe, libelleIssue, messageSav,
  modeDepart, modesAuSav, valeurAuSav,
} from "@/lib/gestion/sav";

/* Le service après-vente : qui traite une demande, ses étapes, comment elle
   s'est close, le message WhatsApp au client et les mots des refus. */

describe("PEUT_TRAITER_SAV : qui traite une demande", () => {
  test("la direction, les appels et la préparation ; jamais la lecture seule", () => {
    expect(PEUT_TRAITER_SAV).toEqual(["proprietaire", "admin", "confirmateur", "preparateur"]);
    expect(PEUT_TRAITER_SAV).not.toContain("lecture");
  });
});

describe("ce que le client souhaite (alpha, clients N078)", () => {
  test("les mêmes trois réponses au client et à la boutique ; la quatrième ne s'enregistre pas", async () => {
    const { fr: t } = await import("@/lib/i18n/fr");
    const proposes = Object.entries(t.sav.souhaits).filter(([cle]) => cle);
    expect(Object.fromEntries(proposes)).toEqual(SOUHAITS_SAV);
    expect(t.sav.souhaits[""]).toBe("Je ne sais pas encore");
    expect(Object.keys(SOUHAITS_SAV).every((cle) => cle in ISSUES_RESOLUE)).toBe(true);
    expect(t.sav.souhaitDit(t.sav.souhaits.echange)).toBe("vous souhaitez un échange");
  });
});

describe("ce qui est proposé d'office quand on rembourse", () => {
  const tous: [string, string][] = [["especes", "En espèces"], ["virement", "Par virement"], ["avoir", "En avoir"]];
  test("déjà fait sur la commande, sinon le premier qui convient à la somme", () => {
    expect(modeDepart([["deja", "Déjà remboursé"], ...tous], ["especes"])).toBe("deja");
    expect(modeDepart(tous, ["avoir"])).toBe("avoir");
    expect(modeDepart(tous, [])).toBe("especes");
  });
  // Tout ce qu'il avait donné était déjà ressorti : la fiche de la demande répondait par une erreur 500.
  test("rien à rendre : aucun choix, et la page s'ouvre", () => {
    const r = { faits: [], rendre: { du_millimes: 0, dettes: [], recu_millimes: 0, argent_millimes: 0 } };
    expect(modesAuSav(r as never)).toEqual([]);
    expect(modeDepart(modesAuSav(r as never), [])).toBe("");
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

describe("« Remboursé » : ce que la fiche propose", () => {
  const r = { reste: 1, quantite: 1, prix_millimes: 189000, valeur_millimes: 189000, max_millimes: 196000, rendre: null as Parameters<typeof modesAuSav>[0]["rendre"], faits: [] };
  const plusTard = (x: Partial<NonNullable<typeof r.rendre>>) => ({ du_millimes: 0, dettes: [], recu_millimes: 0, argent_millimes: x.recu_millimes ?? 0, ...x });
  const cles = (x: Partial<typeof r> & { faits?: Parameters<typeof modesAuSav>[0]["faits"] }) => modesAuSav({ ...r, ...x }).map(([c]) => c);
  const fait = { quantite: 1, remis_en_stock: false, mode: "especes", montant_millimes: 50000, le: "2027-01-04T09:00:00Z", autres: false };

  test("payée : espèces, virement ou avoir", () => {
    expect(cles({})).toEqual(["especes", "virement", "avoir"]);
  });

  test("à échéance : on déduit d'abord, on ne rend que de l'argent reçu", () => {
    expect(cles({ rendre: plusTard({ du_millimes: 58000 }) })).toEqual(["deduit"]);
    expect(cles({ rendre: plusTard({ du_millimes: 38000, recu_millimes: 20000, argent_millimes: 0 }) })).toEqual(["deduit", "avoir", "especes", "virement"]);
    // Réglée en partie : ce qu'il doit se déduit, et le reste lui est rendu, dans le même geste.
    const enPartie = modesAuSav({ ...r, rendre: plusTard({ du_millimes: 8000, recu_millimes: 50000 }) });
    expect(enPartie).toEqual([["deduit", "Déduit de ce qu'il doit encore"], ["especes", "Déduit, et le reste en espèces"], ["virement", "Déduit, et le reste par virement"], ["avoir", "Déduit, et le reste en avoir"]]);
    expect(cles({ rendre: plusTard({ recu_millimes: 58000 }) })).toEqual(["especes", "virement", "avoir"]);
  });

  test("déjà remboursé sur la commande : proposé d'abord ; un échange ne compte pas", () => {
    expect(cles({ faits: [fait] })[0]).toBe("deja");
    expect(cles({ faits: [{ ...fait, mode: "echange", montant_millimes: 0, echange: "MAY-2026-00009" }] })).not.toContain("deja");
  });

  test("le montant : les pièces touchées au prix payé, sans dépasser la commande", () => {
    expect(valeurAuSav(r, 1)).toBe(189000);
    expect(valeurAuSav({ ...r, reste: 3, quantite: 3, valeur_millimes: 150000 }, 2)).toBe(100000);
    expect(valeurAuSav({ ...r, reste: 1, quantite: 3, valeur_millimes: 150000 }, 2)).toBe(50000);
    // Deux pièces à 23,333 en tout : la ligne entière, pas deux fois 11,667 ; une par une, la même somme.
    expect(valeurAuSav({ ...r, reste: 2, quantite: 2, valeur_millimes: 23333 }, 2)).toBe(23333);
    expect(valeurAuSav({ ...r, reste: 2, quantite: 2, valeur_millimes: 23333 }, 1) + valeurAuSav({ ...r, reste: 1, quantite: 2, valeur_millimes: 23333 }, 1)).toBe(23333);
    expect(valeurAuSav({ ...r, max_millimes: 100000 }, 1)).toBe(100000);
  });

  test("ce qui a été rendu, en une phrase", () => {
    expect(direFait(fait)).toBe("50,000 TND rendus en espèces");
    expect(direFait({ mode: "virement", montant_millimes: 50000 })).toBe("50,000 TND rendus par virement");
    expect(direFait({ mode: "avoir", montant_millimes: 50000 })).toBe("50,000 TND rendus en avoir");
    expect(direFait({ mode: "deduit", montant_millimes: 50000 })).toBe("50,000 TND déduits de ce qu'il devait");
    expect(direFait({ mode: "especes", montant_millimes: 50000, deduit_millimes: 8000 })).toBe("8,000 TND déduits de ce qu'il devait, 42,000 TND rendus en espèces");
    expect(direFait({ mode: "echange", montant_millimes: 0, echange: "X-1" })).toBe("Échangé contre une autre pièce");
    expect(direFait({ mode: "aucun", montant_millimes: 0 })).toBe("Repris, rien n'est rendu");
  });
});
