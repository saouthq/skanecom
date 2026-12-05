import { describe, expect, test } from "bun:test";
import { messageReception } from "@/lib/gestion/reception";

/* La réception d'un arrivage : les refus de public.gestion_reception, dits
   pour l'équipe ; un refus inconnu garde le message de la base ; rien du
   tout : « La réception a échoué. » */

describe("messageReception — les refus de la réception", () => {
  test("un rôle insuffisant : qui reçoit la marchandise", () => {
    expect(messageReception("role", "permission denied")).toBe("Seuls le propriétaire, l'administrateur et la préparation reçoivent la marchandise.");
  });

  test("aucune quantité, une quantité illisible, une déclinaison retirée, un doublon, une note trop longue", () => {
    expect(messageReception("lignes", "x")).toBe("Indiquez au moins une quantité reçue.");
    expect(messageReception("quantite", "x")).toBe("Une quantité est illisible : un nombre entier de pièces, de 1 à 100 000.");
    expect(messageReception("variante", "x")).toBe("Une déclinaison a été retirée de la vente entre-temps : la liste est à jour.");
    expect(messageReception("double", "x")).toBe("Une déclinaison apparaît deux fois.");
    expect(messageReception("commentaire", "x")).toBe("La note est trop longue (300 caractères).");
  });

  test("un refus que l'écran ne connaît pas garde le message de la base", () => {
    expect(messageReception("lieu", "Lieu de stock inconnu")).toBe("Lieu de stock inconnu");
    expect(messageReception(undefined, "Erreur réseau")).toBe("Erreur réseau");
  });

  test("ni indice connu ni message : « La réception a échoué. »", () => {
    expect(messageReception(undefined, "")).toBe("La réception a échoué.");
    expect(messageReception("inconnu", "")).toBe("La réception a échoué.");
    expect(messageReception("", "")).toBe("La réception a échoué.");
  });
});
