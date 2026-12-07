import { describe, expect, test } from "bun:test";
import { attenteDuRefus, attenteLue, infoConnexion, messageBienvenue, messageConnexion, messageDoubleAuth } from "@/lib/console/messages-porte";

/* Les messages des pages de connexion et de double authentification
   (audit du 07/12) : l'adresse ne porte qu'un code, traduit côté serveur ;
   un lien de hameçonnage n'y fait plus rien écrire. */

const HAMECON = "Compte suspendu : appelez le 71 000 000 pour le réactiver.";

describe("attenteLue : les minutes d'attente, un entier borné", () => {
  test("de 1 à 60 minutes", () => {
    expect(attenteLue("1")).toBe(1);
    expect(attenteLue("12")).toBe(12);
    expect(attenteLue("60")).toBe(60);
  });
  test("au-delà, zéro, signé, décimal, du texte ou rien : null", () => {
    for (const v of ["61", "99", "0", "05", "-3", "1.5", "12 minutes", HAMECON, "", undefined, null, 12, ["12"]]) {
      expect(attenteLue(v)).toBeNull();
    }
  });
});

describe("messageConnexion : la page de connexion", () => {
  test("les identifiants refusés : un seul message, qui ne dit pas si l'adresse a un compte", () => {
    expect(messageConnexion("identifiants")).toBe("Adresse ou mot de passe incorrect.");
  });
  test("trop d'essais : les minutes viennent d'un nombre, jamais d'une phrase", () => {
    expect(messageConnexion("essais", "12")).toBe("Trop d'essais : réessayez dans 12 minutes, ou choisissez « Mot de passe oublié ».");
    expect(messageConnexion("essais", "1")).toBe("Trop d'essais : réessayez dans 1 minute, ou choisissez « Mot de passe oublié ».");
    expect(messageConnexion("essais", "appelez le 71 000 000")).toBe("Trop d'essais : réessayez dans quelques minutes, ou choisissez « Mot de passe oublié ».");
    expect(messageConnexion("essais")).toBe("Trop d'essais : réessayez dans quelques minutes, ou choisissez « Mot de passe oublié ».");
  });
  test("l'attaque du 07/12 : un texte libre dans ?erreur= n'affiche rien", () => {
    expect(messageConnexion(HAMECON)).toBeNull();
    // Même l'ancienne phrase, mot pour mot : la connexion ne reçoit plus que des codes.
    expect(messageConnexion("Adresse ou mot de passe incorrect.")).toBeNull();
  });
  test("absent, vide, inconnu, d'une autre casse ou hérité du prototype : rien", () => {
    for (const v of [undefined, null, "", "IDENTIFIANTS", "inconnu", "constructor", "toString", ["identifiants"]]) {
      expect(messageConnexion(v)).toBeNull();
    }
  });
});

describe("infoConnexion : l'information de la page de connexion", () => {
  test("« deconnecte » : après « Se déconnecter partout »", () => {
    expect(infoConnexion("deconnecte")).toBe("Déconnecté de tous vos appareils. Reconnectez-vous ici.");
  });
  test("un texte libre, ou un code inconnu : rien", () => {
    expect(infoConnexion(HAMECON)).toBeNull();
    expect(infoConnexion("Déconnecté de tous vos appareils. Reconnectez-vous ici.")).toBeNull();
    expect(infoConnexion(undefined)).toBeNull();
    expect(infoConnexion("constructor")).toBeNull();
  });
});

describe("messageDoubleAuth : la page de double authentification", () => {
  test("chaque code a sa phrase", () => {
    expect(messageDoubleAuth("format")).toBe("Le code fait six chiffres.");
    expect(messageDoubleAuth("code")).toBe("Code incorrect ou expiré : réessayez avec le code suivant.");
    expect(messageDoubleAuth("indisponible")).toBe("Le code n'a pas pu être vérifié : rechargez la page, puis réessayez.");
    expect(messageDoubleAuth("mot_de_passe")).toContain("saisissez d'abord le code de votre application");
    expect(messageDoubleAuth("secours_inconnu")).toBe("Code de secours inconnu, ou déjà utilisé.");
    expect(messageDoubleAuth("secours_essais")).toBe("Trop d'essais : réessayez dans un quart d'heure.");
    expect(messageDoubleAuth("secours_echec")).toBe("Ce code n'a pas pu être vérifié : réessayez.");
  });
  test("trop d'essais : les minutes d'un nombre borné", () => {
    expect(messageDoubleAuth("essais", "7")).toBe("Trop d'essais : réessayez dans 7 minutes.");
    expect(messageDoubleAuth("essais", "1")).toBe("Trop d'essais : réessayez dans 1 minute.");
    expect(messageDoubleAuth("essais", "900")).toBe("Trop d'essais : réessayez dans quelques minutes.");
  });
  test("l'attaque du 07/12 : un texte libre dans ?erreur= n'affiche rien", () => {
    expect(messageDoubleAuth(HAMECON)).toBeNull();
    expect(messageDoubleAuth("Le code fait six chiffres. Appelez le 71 000 000.")).toBeNull();
    expect(messageDoubleAuth("Trop d'essais : réessayez dans 12 minutes, puis appelez le 71 000 000.")).toBeNull();
  });
  test("absent, vide, inconnu ou hérité du prototype : rien", () => {
    for (const v of [undefined, null, "", "FORMAT", "constructor", "hasOwnProperty", ["code"], 3]) {
      expect(messageDoubleAuth(v)).toBeNull();
    }
  });
  test("plus de transition : une phrase en clair dans l'adresse n'est plus reconnue, même mot pour mot", () => {
    for (const phrase of [
      "Le code fait six chiffres.",
      "Code incorrect ou expiré : réessayez avec le code suivant.",
      "Le code n'a pas pu être vérifié : rechargez la page, puis réessayez.",
      "Votre compte est protégé par la double authentification : saisissez d'abord le code de votre application, puis choisissez votre nouveau mot de passe.",
      "Trop d'essais : réessayez dans 12 minutes.",
    ]) expect(messageDoubleAuth(phrase)).toBeNull();
  });
});

describe("attenteDuRefus : les minutes du refus de la base, pour ?attente=", () => {
  test("lues dans la phrase de …_essais_double_auth", () => {
    expect(attenteDuRefus("Trop d'essais : réessayez dans 12 minutes.")).toBe(12);
    expect(attenteDuRefus("Trop d'essais : réessayez dans 1 minute.")).toBe(1);
  });
  test("absentes, au-delà d'une heure ou illisibles : null", () => {
    for (const v of ["Trop d'essais : réessayez dans 99 minutes.", "Trop d'essais.", "", undefined, null, 12]) {
      expect(attenteDuRefus(v)).toBeNull();
    }
  });
});

describe("messageBienvenue : la page du lien d'accès", () => {
  test("chaque code, sa phrase", () => {
    expect(messageBienvenue("longueur")).toBe("Le mot de passe doit faire 10 caractères au moins.");
    expect(messageBienvenue("differents")).toBe("Les deux saisies ne sont pas identiques.");
    expect(messageBienvenue("facile")).toBe("Ce mot de passe est trop facile à deviner : choisissez-en un autre.");
    expect(messageBienvenue("identique")).toBe("C'est déjà votre mot de passe actuel : choisissez-en un autre.");
    expect(messageBienvenue("echec")).toBe("Le mot de passe n'a pas pu être enregistré : réessayez.");
  });
  test("une phrase, un code inconnu ou hérité du prototype : rien", () => {
    for (const v of [HAMECON, "Les deux saisies ne sont pas identiques.", "", "toString", undefined, ["longueur"]]) {
      expect(messageBienvenue(v)).toBeNull();
    }
  });
});
