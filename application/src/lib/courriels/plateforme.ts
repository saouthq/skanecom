import { deNom } from "@/lib/console/libelles";
import { phraseJoindre, type ContactSkanEcom } from "@/lib/console/joindre";
import { t } from "@/lib/i18n";
import { envoyer } from "./envoi";
import { MARQUE_PLATEFORME } from "./messages";
import { rendre, type Courriel } from "./modele";

/* ============================================================================
   CE QUE SKANECOM ÉCRIT À UN COMMERÇANT SUR SON COMPTE ET SA BOUTIQUE — sa
   double authentification réinitialisée, son adresse de connexion qui change,
   sa boutique suspendue, fermée, rouverte, ses données bientôt effacées.
   Au nom de SkanEcom, jamais de la boutique : c'est à elle qu'on s'adresse.
   Chaque e-mail dit où nous joindre, si la console l'a réglé.
   ========================================================================== */

const c = t.courriels;

/** « Prévenez-nous au +216 71 000 000 ou à bonjour@skanecom.tn. » ; sans contact réglé, par son assistance. */
const prevenir = (k: ContactSkanEcom) => {
  const ou = phraseJoindre(k);
  return ou ? `Prévenez-nous tout de suite, ${ou}.` : "Prévenez-nous tout de suite, en répondant à cet e-mail.";
};
const question = (k: ContactSkanEcom) => {
  const ou = phraseJoindre(k);
  return ou ? `Une question ? Joignez-nous ${ou}.` : "Une question ? Répondez à cet e-mail.";
};

/** Envoyé au nom de SkanEcom ; dit seulement s'il est parti. */
export async function envoyerDeSkanEcom(a: string, m: Courriel): Promise<{ ok: true } | { ok: false; raison: string }> {
  return envoyer({ a, nom: MARQUE_PLATEFORME.nom, sujet: m.sujet, html: m.html, texte: m.texte, nature: "equipe" });
}

/* ---- La double authentification réinitialisée (…_double_auth_reinitialisee) ---- */

/** À la personne : le lien qui remplace son téléphone perdu, et « ce n'est pas vous ? ». */
export function courrielDoubleAuthReinitialisee(lien: string, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: "Votre double authentification est réinitialisée",
    apercu: "Choisissez un nouveau mot de passe, puis enregistrez votre nouveau téléphone.",
    titre: "Votre double authentification est réinitialisée",
    paragraphes: [
      "SkanEcom vient de réinitialiser la double authentification de votre compte, à la suite d'un appel : l'ancien téléphone ne vaut plus rien, et vos appareils sont déconnectés.",
      "Votre ancien mot de passe ne marche plus non plus. Ouvrez ce lien pour en choisir un nouveau ; vous enregistrerez ensuite votre nouvelle application d'authentification.",
    ],
    bouton: { libelle: "Reprendre mon compte", url: lien },
    lienSecours: c.lienSecours,
    encarts: [{ titre: "Si ce n'est pas vous qui avez appelé", lignes: [
      "Ne donnez ce lien à personne : sans lui, personne n'entre dans votre compte, même avec votre ancien mot de passe.",
      prevenir(k),
    ] }],
    notes: [c.lienUneHeure],
    raison: "Vous recevez cet e-mail parce que cette adresse ouvre un compte SkanEcom.",
  });
}

/** Aux autres propriétaires de sa boutique : un regard de plus. */
export function courrielDoubleAuthCollegue(qui: string, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: `Double authentification réinitialisée pour ${qui}`,
    apercu: "Un de vos collègues a demandé à la refaire.",
    titre: "Un compte de votre équipe a été réinitialisé",
    paragraphes: [
      `La personne qui utilise ${qui}, dans l'équipe de votre boutique, a dit avoir perdu son téléphone. SkanEcom a réinitialisé sa double authentification : un lien est parti à son adresse, et à elle seule.`,
      "Vous n'avez rien à faire si vous êtes au courant.",
    ],
    encarts: [{ titre: "Si cela vous étonne", lignes: ["Demandez-lui si c'est bien elle.", prevenir(k)] }],
    notes: [],
    raison: "Vous recevez cet e-mail parce que vous êtes propriétaire de cette boutique sur SkanEcom.",
  });
}

/* ---- L'adresse de connexion qui change (…_adresse_de_connexion) ---- */

/** À l'adresse d'aujourd'hui : c'est elle qui autorise le changement. */
export function courrielAdresseAncienne(nouvelle: string, lien: string, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: "Changer l'adresse de votre compte SkanEcom ?",
    apercu: `Votre compte passerait à ${nouvelle}.`,
    titre: "Changer l'adresse de votre compte ?",
    paragraphes: [
      `Vous avez demandé à vous connecter désormais avec ${nouvelle}. Confirmez-le ici, puis dans l'e-mail envoyé à la nouvelle adresse : il faut les deux.`,
    ],
    bouton: { libelle: "Confirmer le changement", url: lien },
    lienSecours: c.lienSecours,
    encarts: [{ titre: "Si vous n'avez rien demandé", lignes: [
      "Ne confirmez pas : votre adresse ne changera pas. Quelqu'un connaît sans doute votre mot de passe : changez-le.",
      prevenir(k),
    ] }],
    notes: ["Ce lien vaut 24 heures."],
    raison: "Vous recevez cet e-mail parce que cette adresse ouvre un compte SkanEcom.",
  });
}

/** À la nouvelle adresse : la preuve qu'elle existe, et qu'elle est bien à cette personne. */
export function courrielAdresseNouvelle(lien: string): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: "Confirmez votre nouvelle adresse SkanEcom",
    apercu: "C'est avec elle que vous vous connecterez.",
    titre: "Confirmez votre nouvelle adresse",
    paragraphes: ["Vous avez demandé à vous connecter à SkanEcom avec cette adresse. Confirmez-la ici, puis dans l'e-mail envoyé à l'ancienne : il faut les deux."],
    bouton: { libelle: "Confirmer cette adresse", url: lien },
    lienSecours: c.lienSecours,
    notes: ["Ce lien vaut 24 heures.", c.ignorer],
    raison: "Vous recevez cet e-mail parce que cette adresse a été donnée pour un compte SkanEcom.",
  });
}

/** À la nouvelle adresse, qui a déjà un compte : l'écran, lui, ne le dit pas à qui demande. */
export function courrielAdressePrise(connexion: string | null): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: "Cette adresse a déjà un compte SkanEcom",
    apercu: "Elle ne peut pas servir à un second compte.",
    titre: "Cette adresse a déjà un compte",
    paragraphes: [
      "Quelqu'un, vous peut-être, a voulu se connecter à un autre compte SkanEcom avec cette adresse. Elle ouvre déjà un compte : elle ne peut pas en ouvrir un second, et rien n'a changé.",
      "Pour réunir les deux, faites inviter cette adresse dans l'équipe de votre boutique : elle y entrera avec le mot de passe qu'elle a déjà.",
    ],
    bouton: connexion ? { libelle: "Ouvrir la page de connexion", url: connexion } : undefined,
    notes: [c.ignorer],
    raison: "Vous recevez cet e-mail parce que cette adresse a été donnée pour un compte SkanEcom.",
  });
}

/** À l'ancienne adresse, une fois fait : la dernière qu'elle reçoit de nous. */
export function courrielAdresseChangee(nouvelle: string, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: "L'adresse de votre compte SkanEcom a changé",
    apercu: `Vous vous connectez maintenant avec ${nouvelle}.`,
    titre: "C'est fait",
    paragraphes: [`Votre compte SkanEcom s'ouvre maintenant avec ${nouvelle}, et le même mot de passe. Cette adresse-ci ne sert plus.`],
    encarts: [{ titre: "Si ce n'est pas vous", lignes: [prevenir(k)] }],
    notes: [question(k)],
    raison: "Vous recevez cet e-mail parce que cette adresse ouvrait un compte SkanEcom.",
  });
}
