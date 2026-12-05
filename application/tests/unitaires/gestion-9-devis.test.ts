import { describe, expect, test } from "bun:test";
import { CLASSES_STATUT_DEVIS, FILTRES_DEVIS, LIBELLES_STATUT_DEVIS, PEUT_CHIFFRER, messageDevis, type StatutDevis } from "@/lib/gestion/devis";

/* Les devis au backoffice : filtres, libellés et pastilles des statuts, qui
   chiffre, et les mots des refus. */

const STATUTS: StatutDevis[] = ["demande", "envoye", "accepte", "refuse", "annule", "expire"];

describe("les filtres de l'écran des devis", () => {
  test("quatre filtres, dans l'ordre de la vie d'un devis", () => {
    expect(FILTRES_DEVIS.map((f) => f.cle)).toEqual(["a_chiffrer", "envoyes", "acceptes", "clos"]);
  });

  test("le filtre « À chiffrer » porte le même mot que le statut d'une demande", () => {
    expect(FILTRES_DEVIS[0].libelle).toBe(LIBELLES_STATUT_DEVIS.demande);
  });

  test("le filtre « clos » regroupe refusés, annulés et expirés, comme son libellé le dit", () => {
    expect(FILTRES_DEVIS[3].libelle).toBe("Refusés, annulés, expirés");
  });

  test("chaque filtre a sa phrase pour la liste vide ; celle des demandes dit d'où elles viennent", () => {
    for (const f of FILTRES_DEVIS) expect(f.vide.length).toBeGreaterThan(0);
    expect(FILTRES_DEVIS[0].vide).toContain("« Demander un devis »");
  });
});

describe("statuts : libellés et pastilles", () => {
  test("chaque statut a son libellé et sa pastille, ni plus ni moins", () => {
    expect(Object.keys(LIBELLES_STATUT_DEVIS).sort()).toEqual([...STATUTS].sort());
    expect(Object.keys(CLASSES_STATUT_DEVIS).sort()).toEqual([...STATUTS].sort());
    for (const s of STATUTS) expect(CLASSES_STATUT_DEVIS[s].startsWith("ui-etat")).toBe(true);
  });

  test("un refus vient du client, et le libellé le dit", () => {
    expect(LIBELLES_STATUT_DEVIS.refuse).toBe("Refusé par le client");
  });

  test("à chiffrer en ambre, envoyé en violet, accepté en vert, expiré en rouge", () => {
    expect(CLASSES_STATUT_DEVIS.demande).toContain("ui-etat-ambre");
    expect(CLASSES_STATUT_DEVIS.envoye).toContain("ui-etat-violet");
    expect(CLASSES_STATUT_DEVIS.accepte).toContain("ui-etat-vert");
    expect(CLASSES_STATUT_DEVIS.expire).toContain("ui-etat-rouge");
    expect(CLASSES_STATUT_DEVIS.refuse).toBe("ui-etat");
    expect(CLASSES_STATUT_DEVIS.annule).toBe("ui-etat");
  });
});

describe("qui chiffre un devis", () => {
  test("un devis engage un prix : le propriétaire et l'administrateur seulement", () => {
    expect(PEUT_CHIFFRER).toEqual(["proprietaire", "admin"]);
  });
});

describe("messageDevis : les mots des refus", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageDevis("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste : un devis engage un prix, il revient à la direction.");
    expect(messageDevis("change", "x")).toBe("Le devis a changé entre-temps (un collègue) : il est à jour ci-dessous, vérifiez avant de recommencer.");
    expect(messageDevis("module", "x")).toBe("Le module des devis n'est pas actif pour cette boutique.");
  });

  test("un indice inconnu ou absent rend le message brut", () => {
    expect(messageDevis(undefined, "Brut")).toBe("Brut");
    expect(messageDevis("autre", "Brut")).toBe("Brut");
  });
});
