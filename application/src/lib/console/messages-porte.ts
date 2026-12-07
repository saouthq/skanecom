/* ============================================================================
   LES MESSAGES DES PAGES DE CONNEXION ET DE DOUBLE AUTHENTIFICATION (console
   et backoffice) — un lien vers ces pages ne porte qu'un CODE
   (« ?erreur=identifiants », « ?info=deconnecte »), traduit ici, côté
   serveur ; un code inconnu n'affiche rien. Un lien de hameçonnage ne peut
   donc plus écrire « Compte suspendu, appelez le … » sur la vraie adresse
   (audit de sécurité du 07/12). Les minutes d'attente voyagent à part
   (« ?attente=12 »), lues comme un entier borné. Vaut aussi pour la page du
   lien d'accès (/bienvenue), ouverte sans session.
   ========================================================================== */

import { LONGUEUR_MOT_DE_PASSE } from "./equipe";

const minutes = (n: number) => `${n} minute${n > 1 ? "s" : ""}`;

/** Le nombre de minutes porté par « ?attente= » : un entier de 1 à 60, sinon null. */
export function attenteLue(v: unknown): number | null {
  if (typeof v !== "string" || !/^[1-9]\d?$/.test(v)) return null;
  const n = Number(v);
  return n <= 60 ? n : null;
}

/* ---- La connexion ---- */

export type CodeConnexion = "identifiants" | "essais";

/** Le message d'erreur de la page de connexion, ou null (code absent ou inconnu). */
export function messageConnexion(code: unknown, attente?: unknown): string | null {
  switch (code) {
    case "identifiants":
      // Un seul message pour « inconnu » et « mauvais mot de passe » : on ne dit pas quelles adresses ont un compte.
      return "Adresse ou mot de passe incorrect.";
    case "essais": {
      const m = attenteLue(attente);
      return m
        ? `Trop d'essais : réessayez dans ${minutes(m)}, ou choisissez « Mot de passe oublié ».`
        : "Trop d'essais : réessayez dans quelques minutes, ou choisissez « Mot de passe oublié ».";
    }
    default:
      return null;
  }
}

export type InfoConnexion = "deconnecte";

/** L'information de la page de connexion, ou null. */
export function infoConnexion(code: unknown): string | null {
  return code === "deconnecte" ? "Déconnecté de tous vos appareils. Reconnectez-vous ici." : null;
}

/* ---- La double authentification ---- */

export type CodeDoubleAuth =
  | "format" | "code" | "essais" | "indisponible" | "mot_de_passe"
  | "secours_inconnu" | "secours_essais" | "secours_echec";

const DOUBLE_AUTH: Record<Exclude<CodeDoubleAuth, "essais">, string> = {
  format: "Le code fait six chiffres.",
  code: "Code incorrect ou expiré : réessayez avec le code suivant.",
  indisponible: "Le code n'a pas pu être vérifié : rechargez la page, puis réessayez.",
  mot_de_passe: "Votre compte est protégé par la double authentification : saisissez d'abord le code de votre application, puis choisissez votre nouveau mot de passe.",
  secours_inconnu: "Code de secours inconnu, ou déjà utilisé.",
  secours_essais: "Trop d'essais : réessayez dans un quart d'heure.",
  secours_echec: "Ce code n'a pas pu être vérifié : réessayez.",
};

/** Le message d'erreur de la page de double authentification, ou null (code absent ou inconnu). */
export function messageDoubleAuth(code: unknown, attente?: unknown): string | null {
  if (typeof code !== "string" || !code) return null;
  if (code === "essais") {
    const m = attenteLue(attente);
    return m ? `Trop d'essais : réessayez dans ${minutes(m)}.` : "Trop d'essais : réessayez dans quelques minutes.";
  }
  return Object.hasOwn(DOUBLE_AUTH, code) ? DOUBLE_AUTH[code as keyof typeof DOUBLE_AUTH] : null;
}

/** Les minutes d'attente dans le refus de la base (…_essais_double_auth : « Trop d'essais : réessayez
 *  dans 12 minutes. »), pour « ?attente= » ; null si la phrase n'en dit pas (ou plus d'une heure). */
export function attenteDuRefus(message: unknown): number | null {
  const m = typeof message === "string" ? /réessayez dans ([1-9]\d?) minutes?\b/.exec(message) : null;
  return m ? attenteLue(m[1]) : null;
}

/* ---- Le lien d'accès (/bienvenue : choisir son mot de passe) ---- */

export type CodeBienvenue = "longueur" | "differents" | "facile" | "identique" | "echec";

const BIENVENUE: Record<CodeBienvenue, string> = {
  longueur: `Le mot de passe doit faire ${LONGUEUR_MOT_DE_PASSE} caractères au moins.`,
  differents: "Les deux saisies ne sont pas identiques.",
  facile: "Ce mot de passe est trop facile à deviner : choisissez-en un autre.",
  identique: "C'est déjà votre mot de passe actuel : choisissez-en un autre.",
  echec: "Le mot de passe n'a pas pu être enregistré : réessayez.",
};

/** Le message d'erreur de la page du lien d'accès, ou null (code absent ou inconnu). */
export function messageBienvenue(code: unknown): string | null {
  return typeof code === "string" && Object.hasOwn(BIENVENUE, code) ? BIENVENUE[code as CodeBienvenue] : null;
}
