import { deNom } from "@/lib/console/libelles";
import { auSoir, enCoursDit, jourEntier, type EnCours } from "@/lib/console/depart";
import { phraseJoindre, type ContactSkanEcom } from "@/lib/console/joindre";
import { lignesPaiement, TIMBRE, type Paiement } from "@/lib/console/payer";
import { consigneDite, type Consigne } from "@/lib/console/relance";
import { montant } from "@/lib/console/skanfact";
import { t } from "@/lib/i18n";
import { formateMontant } from "@/lib/prix";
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
export function courrielAdresseNouvelle(lien: string, seule = false): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: "Confirmez votre nouvelle adresse SkanEcom",
    apercu: "C'est avec elle que vous vous connecterez.",
    titre: "Confirmez votre nouvelle adresse",
    paragraphes: [seule
      ? "Au téléphone, vous avez demandé à SkanEcom de vous connecter avec cette adresse, parce que vous n'ouvrez plus l'ancienne boîte. Confirmez-la ici : votre compte changera aussitôt, avec le même mot de passe."
      : "Vous avez demandé à vous connecter à SkanEcom avec cette adresse. Confirmez-la ici, puis dans l'e-mail envoyé à l'ancienne : il faut les deux."],
    bouton: { libelle: "Confirmer cette adresse", url: lien },
    lienSecours: c.lienSecours,
    notes: ["Ce lien vaut 24 heures.", c.ignorer],
    raison: "Vous recevez cet e-mail parce que cette adresse a été donnée pour un compte SkanEcom.",
  });
}

/** À l'ancienne adresse, dite perdue : si elle ne l'est pas, c'est ici que cela s'arrête. */
export function courrielAdresseAutorisee(nouvelle: string, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: "L'adresse de votre compte SkanEcom va changer",
    apercu: `Votre compte passerait à ${nouvelle}.`,
    titre: "L'adresse de votre compte va changer",
    paragraphes: [
      `À la suite d'un appel, SkanEcom a envoyé un lien à ${nouvelle} : quand il sera confirmé, votre compte s'ouvrira avec cette adresse, et plus avec celle-ci.`,
    ],
    encarts: [{ titre: "Si ce n'est pas vous qui avez appelé", lignes: [
      "Connectez-vous et annulez la demande dans « Mon compte », puis changez votre mot de passe.",
      prevenir(k),
    ] }],
    notes: [question(k)],
    raison: "Vous recevez cet e-mail parce que cette adresse ouvre un compte SkanEcom.",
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

/* ---- La boutique suspendue, fermée, rouverte, effacée (…_depart_d_une_boutique) ---- */

const RAISON_PROPRIETAIRE = "Vous recevez cet e-mail parce que vous êtes propriétaire de cette boutique sur SkanEcom.";
/** Ce qui attend encore quelqu'un : la vitrine s'arrête, pas les clients. */
const resteAFaire = (e: EnCours) => {
  const x = enCoursDit(e);
  return x.length ? [{ titre: "Ce qui reste à faire", lignes: [...x, "Votre backoffice reste ouvert pour les finir : vos clients attendent encore."] }] : [];
};
const leMot = (message: string | null) => (message ? [{ titre: "Le mot de SkanEcom", lignes: message.split(/\n+/) }] : []);

export type NouvelleBoutique = { nom: string; message: string | null; enCours: EnCours; lien: string };

/** `motif` null : « autre raison » ne dit rien au commerçant, on ne l'écrit pas ; le mot de SkanEcom, lui, est là. */
export function courrielSuspendue(b: NouvelleBoutique & { motif: string | null }, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: `La vitrine ${deNom(b.nom)} est suspendue`,
    apercu: `${b.motif ? `${b.motif}. ` : ""}Vos clients ne peuvent plus commander.`,
    titre: "Votre vitrine est suspendue",
    paragraphes: [
      `SkanEcom a suspendu la vitrine ${deNom(b.nom)}.${b.motif ? ` Raison : ${b.motif.charAt(0).toLowerCase()}${b.motif.slice(1)}.` : ""}`,
      "Vos clients ne la voient plus et ne peuvent plus commander. Rien n'est effacé : elle rouvre telle quelle.",
    ],
    encarts: [...leMot(b.message), ...resteAFaire(b.enCours)],
    bouton: { libelle: "Ouvrir mon backoffice", url: b.lien },
    notes: [question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/** Elle fermera à une date (…_fermer_a_une_date) : ce qu'il lui reste à finir, et ses données. */
export function courrielFermeturePrevue(b: NouvelleBoutique & { le: string }, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: `${b.nom} fermera ${auSoir(b.le)}`,
    apercu: "D'ici là, votre boutique marche comme d'habitude.",
    titre: `Votre boutique ferme ${auSoir(b.le)}`,
    paragraphes: [
      `Jusque-là, rien ne change : vos clients voient la vitrine ${deNom(b.nom)} et peuvent commander. Ensuite, elle ne sera plus en ligne.`,
      "Après la fermeture, vous pourrez encore ouvrir votre backoffice pour finir vos commandes et télécharger vos données.",
    ],
    encarts: [...leMot(b.message), ...resteAFaire(b.enCours)],
    bouton: { libelle: "Ouvrir mon backoffice", url: b.lien },
    notes: ["Vous avez changé d'avis ? Dites-le-nous avant cette date : il suffit d'un message.", question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/** La date annoncée ne tient plus : elle reste ouverte. */
export function courrielFermetureAnnulee(b: { nom: string; lien: string }, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: `${b.nom} ne ferme plus`,
    apercu: "Votre boutique reste ouverte.",
    titre: "Votre boutique reste ouverte",
    paragraphes: [`La fermeture ${deNom(b.nom)} est annulée. Rien ne change pour vous ni pour vos clients.`],
    bouton: { libelle: "Ouvrir mon backoffice", url: b.lien },
    notes: [question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

export function courrielFermee(b: NouvelleBoutique & { effacerAvant: string }, k: ContactSkanEcom): Courriel {
  const jour = jourEntier(b.effacerAvant);
  return rendre(MARQUE_PLATEFORME, {
    sujet: `${b.nom} est fermée : reprenez vos données avant le ${jour}`,
    apercu: `Elles seront effacées au plus tard le ${jour}.`,
    titre: "Votre boutique est fermée",
    paragraphes: [
      `La vitrine ${deNom(b.nom)} n'est plus en ligne. Vos données sont encore là, et elles sont à vous.`,
      `Téléchargez-les avant le ${jour} : ce jour-là au plus tard, SkanEcom les effacera.`,
    ],
    encarts: [
      ...leMot(b.message), ...resteAFaire(b.enCours),
      { titre: "Ce que vous pouvez emporter", lignes: ["Commandes, clients, catalogue, stock, avis, devis, pages : un seul fichier.", "Vos photos, rangées par produit."] },
    ],
    bouton: { libelle: "Télécharger mes données", url: b.lien },
    notes: ["Vous avez changé d'avis ? Tant que rien n'est effacé, la boutique peut rouvrir telle quelle.", question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/** Le jour où tout le monde la voit : la première fois seulement (bêta, Slim S006). */
export function courrielOuverte(b: { nom: string; lien: string; vitrine: string | null }, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: `C'est ouvert : ${b.nom} est en ligne`,
    apercu: "Tout le monde peut la voir et commander.",
    titre: "Votre boutique est ouverte",
    paragraphes: [
      `La vitrine ${deNom(b.nom)} est en ligne : tout le monde peut la voir et commander, dès maintenant.`,
      ...(b.vitrine ? [`Son adresse, à envoyer à vos clients : ${b.vitrine.replace(/^https?:\/\//, "")}`] : []),
    ],
    encarts: [{ titre: "Ce premier jour", lignes: [
      "Envoyez le lien à vos proches et à vos clients : « Partager ma boutique », en haut d'« Aujourd'hui ».",
      "Passez une commande vous-même, puis annulez-la : vous verrez ce que vos clients voient.",
      "Pour qu'une commande vous sonne dans la poche : Mon compte, « Être prévenu sur cet appareil ».",
    ] }],
    bouton: { libelle: "Ouvrir mon backoffice", url: b.lien },
    notes: [question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

export function courrielRouverte(b: { nom: string; lien: string }, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: `${b.nom} est de nouveau ouverte`,
    apercu: "Vos clients peuvent commander.",
    titre: "Votre boutique est rouverte",
    paragraphes: [`La vitrine ${deNom(b.nom)} est de nouveau en ligne, telle que vous l'aviez laissée. Vos clients peuvent commander dès maintenant.`],
    bouton: { libelle: "Ouvrir mon backoffice", url: b.lien },
    notes: ["Avant tout, vérifiez votre stock : il n'a pas bougé pendant la fermeture.", question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/** Trente jours, puis sept jours avant la date promise. */
export function courrielRappelEffacement(b: { nom: string; effacerAvant: string; jours: number; exportLe: string | null; lien: string }, k: ContactSkanEcom): Courriel {
  const jour = jourEntier(b.effacerAvant);
  return rendre(MARQUE_PLATEFORME, {
    sujet: `Les données ${deNom(b.nom)} seront effacées au plus tard le ${jour}`,
    apercu: b.exportLe ? "Vous les avez déjà téléchargées une fois." : "Vous ne les avez pas encore téléchargées.",
    titre: b.jours <= 1 ? "Dernier jour pour vos données" : `Il reste ${b.jours} jours pour vos données`,
    paragraphes: [
      `Votre boutique ${b.nom} est fermée. SkanEcom effacera ses données au plus tard le ${jour} : clients, commandes, catalogue, photos.`,
      b.exportLe
        ? `Vous les avez déjà téléchargées, le ${jourEntier(b.exportLe)}. Vérifiez que le fichier s'ouvre, et que vous avez aussi pris les photos.`
        : "Elles sont à vous, et vous ne les avez pas encore téléchargées. Après l'effacement, personne ne pourra vous les rendre.",
    ],
    bouton: { libelle: "Télécharger mes données", url: b.lien },
    notes: [question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/** Le dernier : son compte n'existe peut-être déjà plus. */
export function courrielEffacee(b: { nom: string }, k: ContactSkanEcom): Courriel {
  return rendre(MARQUE_PLATEFORME, {
    sujet: `Les données ${deNom(b.nom)} sont effacées`,
    apercu: "Ce qui est parti, et ce que nous gardons.",
    titre: "C'est fait",
    paragraphes: [
      `SkanEcom a effacé les données ${deNom(b.nom)} : clients, commandes, catalogue, réglages, accès de l'équipe. Les photos partent avec.`,
      "Nous gardons le relevé des ventes sans le nom des acheteurs (sauf celui d'une société à qui vous avez fait une facture), les conditions que vous avez acceptées, et le journal des gestes. Les copies de secours, elles, disparaissent d'elles-mêmes en cinq semaines au plus.",
    ],
    notes: [question(k)],
    raison: "Vous recevez cet e-mail parce que vous étiez propriétaire de cette boutique sur SkanEcom.",
  });
}

/* ---- Sa facture SkanEcom (…_payer_skanecom) ---- */

export type FactureEcrite = {
  nom: string; numero: string; date: string; echeance: string | null; devise: string | null;
  reste: string; objet: string | null; paiement: Paiement | null; lien: string;
};

/** À chaque facture émise : combien, avant quand, et où payer. Le document lui-même reste dans SkanFact (aucune
 *  copie par son API) : le commerçant la demande en répondant. */
export function courrielFacture(f: FactureEcrite, k: ContactSkanEcom): Courriel {
  const du = montant(f.reste, f.devise ?? "TND");
  const avant = f.echeance ? jourEntier(f.echeance) : null;
  return rendre(MARQUE_PLATEFORME, {
    sujet: `Votre facture SkanEcom ${f.numero} : ${du}`,
    apercu: avant ? `À régler au plus tard le ${avant}.` : "Comment la régler.",
    titre: `${du} à régler${avant ? ` au plus tard le ${avant}` : ""}`,
    paragraphes: [
      `SkanEcom vient d'émettre la facture ${f.numero} pour votre boutique ${f.nom}${f.objet ? ` : ${f.objet}` : ""}.`,
      // 236,810 annoncés, 237,810 facturés : le commerçant cherchait le dinar de trop (alpha, console N118).
      ...((f.devise ?? "TND") === "TND" ? [`Cette somme comprend la TVA et le timbre fiscal de l'État (${formateMontant(TIMBRE)} TND) : vous n'avez rien à ajouter.`] : []),
    ],
    encarts: [
      f.paiement
        ? { titre: "Où la régler, par virement", lignes: lignesPaiement(f.paiement, f.numero) }
        : { titre: "Où la régler", lignes: [phraseJoindre(k) ? `Demandez-nous comment, ${phraseJoindre(k)}.` : "Répondez à cet e-mail : nous vous dirons comment."] },
    ],
    bouton: { libelle: "Voir mes factures", url: f.lien },
    notes: ["Il vous faut la facture en PDF pour votre comptable ? Répondez à cet e-mail, nous vous l'envoyons.", question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/** La relance, telle que la console vient de la relire : le message écrit, et le chemin vers ses factures. */
export function courrielRelance(m: { sujet: string; texte: string; lien: string }, k: ContactSkanEcom): Courriel {
  const paragraphes = m.texte.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  return rendre(MARQUE_PLATEFORME, {
    sujet: m.sujet, apercu: paragraphes[1] ?? paragraphes[0] ?? m.sujet, titre: m.sujet, paragraphes,
    bouton: { libelle: "Voir mes factures", url: m.lien },
    notes: [question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/** « Ne la payez pas », « on la repousse », « finalement, elle est à payer » : dit au téléphone, et par écrit (alpha, mourad N066). */
export function courrielConsigne(m: { nom: string; numero: string; reste: string; devise: string | null; consigne: Consigne | null; echeance: string | null; lien: string }, k: ContactSkanEcom): Courriel {
  const du = montant(m.reste, m.devise ?? "TND");
  const g = m.consigne?.genre ?? null;
  const titre = g === "ne_pas_payer" ? `Ne payez pas la facture ${m.numero}` : g === "repoussee" && m.echeance ? `Facture ${m.numero} : vous avez jusqu'au ${jourEntier(m.echeance)}` : `Facture ${m.numero} : à payer, finalement`;
  return rendre(MARQUE_PLATEFORME, {
    sujet: titre, titre, apercu: `${du}, pour votre boutique ${m.nom}.`,
    paragraphes: [
      g ? `Facture ${m.numero} de ${du}, pour votre boutique ${m.nom}. ${consigneDite(m.consigne, m.echeance)}`
        : `Nous vous avions dit d'attendre pour la facture ${m.numero} de votre boutique ${m.nom}. Elle est de nouveau à payer : ${du}.`,
    ],
    bouton: { libelle: "Voir mes factures", url: m.lien },
    notes: [question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}

/* ---- Une nouvelle version des conditions de service (…_conditions_annoncees) ---- */

/** `deja_signe` : false à qui n'a jamais accepté une version. Rien ne « change » pour elle (alpha, console N103). */
export function courrielConditions(d: { nom: string; version: number; changements: string | null; lien: string; deja_signe?: boolean }, k: ContactSkanEcom): Courriel {
  const premiere = d.version === 1 || d.deja_signe === false;
  return rendre(MARQUE_PLATEFORME, {
    sujet: premiere ? "Les conditions de service de SkanEcom sont à lire" : "Les conditions de service de SkanEcom changent",
    apercu: premiere ? "À lire et à accepter dans votre backoffice." : "Ce qui change, et où les accepter.",
    titre: premiere ? "Nos conditions de service sont prêtes" : "Nos conditions de service changent",
    paragraphes: [
      premiere
        ? `Elles disent ce que SkanEcom fait pour ${d.nom}, ce que vous faites, et comment les données de vos clients sont traitées. Lisez-les, puis acceptez-les au nom de votre entreprise.`
        : `Une nouvelle version vient de paraître. Lisez-la, puis acceptez-la pour ${d.nom} : votre boutique continue de tourner entre-temps.`,
    ],
    encarts: d.changements && !premiere ? [{ titre: "Ce qui change", lignes: d.changements.split(/\n+/) }] : [],
    bouton: { libelle: "Lire les conditions", url: d.lien },
    notes: [...(premiere ? [] : ["La version que vous aviez acceptée reste à relire au même endroit."]), question(k)],
    raison: RAISON_PROPRIETAIRE,
  });
}
