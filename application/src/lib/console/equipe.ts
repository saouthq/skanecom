/* ============================================================================
   L'ÉQUIPE D'UNE BOUTIQUE (console C4) — donner l'accès au backoffice.

   La console ne connaît jamais le mot de passe de personne. Elle demande à
   GoTrue un jeton à usage unique (invitation pour un nouveau compte, mot de
   passe à rechoisir pour un compte existant) et en fait un LIEN vers
   /bienvenue, que l'administrateur transmet à la personne, par WhatsApp.

   Le lien n'agit pas quand on l'ouvre : il affiche le formulaire du mot de
   passe, et le jeton n'est consommé qu'à l'envoi de ce formulaire. L'aperçu
   que WhatsApp fabrique en visitant le lien ne le grille donc pas.
   ========================================================================== */

import { deNom } from "./libelles";

export type TypeLien = "invite" | "recovery";

export type MembreEquipe = {
  user_id: string;
  email: string | null;
  telephone: string | null;
  /** Son nom : celui qu'elle s'est donné, sinon celui que sa boutique lui donne. Absent d'une base d'avant. */
  nom?: string | null;
  /** Elle l'a écrit elle-même (« Mon compte ») : la boutique ne le change pas. */
  nom_choisi?: boolean;
  role: string;
  actif: boolean;
  depuis: string;
  derniere_connexion: string | null;
  /** Sa dernière visite du backoffice, plus récente que sa connexion : une session dure des semaines (alpha, N068). */
  vu_le?: string | null;
  en_attente: boolean;
  double_auth: boolean;
  /** Un lien d'accès peut-il lui être remis ? Seulement à un compte né d'une invitation de cette
   *  boutique, jamais connecté (migration …_comptes_et_codes) ; sinon « Mot de passe oublié ». */
  lien_possible?: boolean;
  /** Le seul lieu où cette personne travaille (plusieurs lieux de stock) ; null : tous. */
  lieu_id?: string | null;
};

/** Le nom envoyé par le patron, rangé (…_nom_des_membres.sql redit la même règle) : vide, on n'en donne pas. */
export function nomEnvoye(f: FormData): { nom: string | null } | { erreur: string } {
  const nom = String(f.get("nom") ?? "").replace(/\s+/g, " ").trim();
  if (!nom) return { nom: null };
  if (nom.length < 2 || nom.length > 60) return { erreur: "Son nom : entre 2 et 60 caractères." };
  if (/[<>@]|https?:/i.test(nom)) return { erreur: "Son nom : des lettres seulement, pas d'adresse." };
  return { nom };
}

/** Ce que l'écran répond une fois le nom enregistré. */
export function nomEnregistre(adresse: string | null, nom: string | null): string {
  const qui = adresse ?? "Cette personne";
  return nom ? `${qui} s'appelle désormais « ${nom} » dans le backoffice.` : `${qui} n'a plus de nom : son adresse signe ses gestes.`;
}

/** Pourquoi la liste ne propose pas de lien (le titre de la mention « Mot de passe oublié »). */
export const SANS_LIEN = "Ce compte s'est déjà connecté, ou n'est pas né d'une invitation de cette boutique : personne ne lui remet de lien, la personne choisit son mot de passe elle-même (« Mot de passe oublié », sur la page de connexion).";

/** Les rôles, dans l'ordre du formulaire, avec ce qu'ils permettent. */
export const ROLES_EQUIPE = [
  { code: "proprietaire", aide: "Tout le backoffice ; répond de la boutique. Double authentification conseillée." },
  { code: "admin", aide: "Tout le backoffice, sauf l'équipe (le propriétaire invite et retire). Double authentification conseillée." },
  { code: "confirmateur", aide: "Appelle les clients et confirme les commandes." },
  { code: "preparateur", aide: "Prépare et expédie les colis." },
  { code: "vendeur", aide: "Tient le magasin : vend au comptoir, prépare, remet les retraits, répond au client sur ses commandes et bouge le stock, sans ouvrir ni le fichier clients, ni les réglages, ni la vitrine." },
  { code: "comptable", aide: "Lit les commandes, enregistre les encaissements et les règlements, sort les factures, les reçus et les exports, sans voir ni les réglages, ni la vitrine, ni les prix d'achat et les marges (sauf si la boutique les lui ouvre, dans Réglages)." },
  { code: "lecture", aide: "Consulte, sans rien modifier." },
] as const;

/** Durée de validité d'un lien : l'expiration des jetons de GoTrue
 *  (GOTRUE_MAILER_OTP_EXP en local, « Email OTP Expiration » chez Supabase),
 *  réglée à une heure (aperçu et production : apercu.yml, production.yml — une
 *  heure suffit à ouvrir un lien reçu par WhatsApp ; les codes à 6 chiffres
 *  des acheteurs partagent ce réglage). Passé l'heure : « Nouveau lien ». */
export const VALIDITE_LIEN = "une heure";

/** Le cookie qui porte le dernier lien créé jusqu'à la page de l'équipe
 *  (HttpOnly, limité à cette page, un quart d'heure). */
export const COOKIE_LIEN = "skanecom_lien_equipe";
export const DUREE_COOKIE_LIEN = 15 * 60;

export type LienRemis = {
  email: string; lien: string; type: TypeLien; boutique: string; userId: string; emis: string;
  /** Le propriétaire : sa formule, son prix et la somme à virer, dits avec le lien (phraseAVirer). */
  offre?: string | null;
};

/** Le lien vers /bienvenue. L'adresse e-mail n'y sert qu'à l'affichage (et
 *  au gestionnaire de mots de passe) : seul le jeton ouvre la session. */
export function lienBienvenue(origine: string, jeton: string, type: TypeLien, email: string): string {
  return `${origine}/bienvenue?${new URLSearchParams({ jeton, type, e: email })}`;
}

export function cheminEquipe(slug: string): string {
  return `/boutiques/${slug}/equipe`;
}

/** Le message à envoyer par WhatsApp, lien compris. */
export function messageLien(l: LienRemis): string {
  const debut = l.type === "invite"
    ? `Bonjour, voici votre accès au backoffice ${deNom(l.boutique)}.`
    : `Bonjour, voici le lien pour choisir un nouveau mot de passe du backoffice ${deNom(l.boutique)}.`;
  return `${debut} Ouvrez-le pour choisir votre mot de passe (il sert une seule fois, pendant ${VALIDITE_LIEN}) :\n${l.lien}\nVotre identifiant : ${l.email}${l.type === "invite" && l.offre ? `\nVotre abonnement : ${l.offre}.` : ""}`;
}

/** `numero` : celui de la personne, si on le connaît (« +21698330412 ») ; sinon WhatsApp demande à qui l'envoyer. */
export function lienWhatsAppPartage(texte: string, numero: string | null = null): string {
  return `https://wa.me/${(numero ?? "").replace(/\D/g, "")}?${new URLSearchParams({ text: texte })}`;
}

/* ---------------------------------------------------------------------------
   CE QUE L'ÉCRAN DIT D'UNE INVITATION (audit de sécurité du 07/12) — le lien
   part par e-mail à la personne, et n'est montré à qui invite que si la
   plateforme le permet (réglage « invitations.lien_affiche ») ; sans e-mails
   branchés, l'invitation est enregistrée et attend. Par e-mail, l'écran dit
   la même chose qu'un compte existe déjà ou non : il n'apprend rien à qui
   invite (public.gestion_compte non plus).
   ------------------------------------------------------------------------- */

export type RemiseLien = "afficher" | "courriel" | "impossible";

/** Le dernier mot pour la console : où montrer le lien quand aucun e-mail ne part. */
export const ALLUMER_LIEN = "ou montrez le lien à qui invite (Équipe SkanEcom → Sécurité)";

/** Sans fournisseur d'e-mails : ce qui attend, et comment le faire partir. */
export function texteSansCourriel(quoi: string, console = false): string {
  return `${quoi} Aucun e-mail ne part encore de la plateforme : elle partira quand l'envoi des e-mails sera branché, avec « Nouvelle invitation »${console ? ` — ${ALLUMER_LIEN}` : ""}.`;
}

/** Après « Inviter » : { ok } ou { erreur }, selon la remise, le lien fabriqué ou non, l'e-mail parti ou non. */
export function texteInvitation(r: { email: string; libelle: string; remise: RemiseLien; lien: boolean; envoi?: { ok: boolean; raison?: string }; console?: boolean }):
  { ok: string } | { erreur: string } {
  const qui = `${r.email} (${r.libelle})`;
  if (r.remise === "afficher") {
    return r.lien
      ? { ok: `Invitation prête pour ${qui} : envoyez-lui le lien ci-dessous.` }
      : { ok: `${r.email} a rejoint l'équipe (${r.libelle}). Cette personne a déjà un compte : elle se connecte avec son mot de passe. Si elle n'en a pas encore (un compte client, par exemple) ou l'a oublié, « Mot de passe oublié » sur la page de connexion lui en fait choisir un, par e-mail.` };
  }
  if (r.remise === "impossible") return { ok: texteSansCourriel(`Invitation enregistrée pour ${qui}.`, r.console) };
  if (r.envoi?.ok) return { ok: `Invitation envoyée par e-mail à ${qui} : elle y trouvera de quoi entrer.` };
  return { erreur: `Invitation enregistrée pour ${qui}, mais l'e-mail n'est pas parti${r.envoi?.raison ? ` (${r.envoi.raison})` : ""} : réessayez avec « Nouvelle invitation ».` };
}

/** « Nouvelle invitation » ou « Lien de mot de passe », envoyé par e-mail. */
export function texteLienEnvoye(type: TypeLien, email: string): string {
  return type === "invite"
    ? `Nouvelle invitation envoyée par e-mail à ${email} : l'ancien lien ne marche plus.`
    : `Lien pour choisir un nouveau mot de passe envoyé par e-mail à ${email}. Son mot de passe actuel reste valable tant que le lien n'a pas servi.`;
}

/** Sans e-mails ni lien montré : rien ne se fabrique. */
export function texteLienImpossible(console = false): string {
  return `Aucun e-mail ne part encore de la plateforme : ce lien ne peut pas être envoyé. Il le sera quand l'envoi des e-mails sera branché${console ? ` — ${ALLUMER_LIEN}` : ""}.`;
}

/** Longueur minimale d'un mot de passe de l'équipe (GoTrue en exige moins). */
export const LONGUEUR_MOT_DE_PASSE = 10;
