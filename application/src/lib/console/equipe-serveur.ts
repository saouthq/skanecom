import { adresseGestion } from "./portes";
import { cookies } from "next/headers";
import { parRequete } from "@/lib/par-requete";
import { clientService } from "./service";
import { COOKIE_LIEN, DUREE_COOKIE_LIEN, cheminEquipe, lienBienvenue, type LienRemis, type MembreEquipe, type TypeLien } from "./equipe";
import type { Offre } from "./formules";
import { phraseAVirer } from "./payer";
import { MARQUE_PLATEFORME, courrielAcces, courrielInvitation, courrielMotDePasse, marqueDeBoutique } from "@/lib/courriels/messages";
import type { Marque } from "@/lib/courriels/modele";
import { cadre } from "@/lib/boutique";
import { courrielsBranches, envoyer } from "@/lib/courriels/envoi";
import { origineLocale } from "@/lib/origine";

/* Côté serveur de la console : fabriquer un lien d'accès, et le faire
   arriver jusqu'à la page de l'équipe. */

type Boutique = { id: string; slug: string; nom: string; statut: string; demonstration?: boolean };

/** La boutique par son identifiant d'adresse (jamais par un champ du
 *  formulaire : la page d'une boutique n'agit que sur elle). */
export async function boutiqueDe(slug: string): Promise<Boutique | null> {
  const { data } = await clientService().rpc("console_boutique", { p_slug: slug });
  return data ? (data as { boutique: Boutique }).boutique : null;
}

export const equipeDe = parRequete("console.equipeDe", async function equipeDe(boutiqueId: string): Promise<MembreEquipe[]> {
  const { data, error } = await clientService().rpc("console_equipe", { p_boutique_id: boutiqueId });
  if (error) throw new Error(`Équipe illisible : ${error.message}`);
  return (data ?? []) as MembreEquipe[];
});

/** Demande à GoTrue un jeton à usage unique pour cette adresse (generateLink : GoTrue n'envoie rien).
 *  `invite` crée le compte s'il n'existe pas encore : il NAÎT alors de l'invitation de cette boutique
 *  (`boutique` ; null : de l'équipe SkanEcom), ce que la base note (public.console_noter_invitation) —
 *  seule cette boutique pourra lui remettre un lien, tant qu'il ne s'est jamais connecté (audit de
 *  sécurité du 07/12, migration …_comptes_et_codes). */
export async function jetonAcces(ip: string | null, email: string, type: TypeLien, naissance?: { boutique: string | null }):
  Promise<{ ok: true; userId: string; jeton: string } | { ok: false; message: string }> {
  const admin = clientService(ip).auth.admin;
  const { data, error } = type === "invite"
    ? await admin.generateLink({ type: "invite", email })
    : await admin.generateLink({ type: "recovery", email });
  if (error || !data?.user || !data.properties?.hashed_token) {
    console.error(`generateLink (${type}) : ${error?.status ?? ""} ${error?.message ?? "réponse incomplète"}`);
    return { ok: false, message: "Le serveur d'authentification n'a pas pu créer le lien : réessayez dans un instant." };
  }
  if (type === "invite" && naissance) {
    // La base ne note qu'un compte tout neuf, une seule fois ; sans réponse, aucun lien ne lui sera remis plus tard.
    const { error: e } = await clientService(ip).rpc("console_noter_invitation", { p_user_id: data.user.id, p_boutique_id: naissance.boutique });
    if (e) console.error(`console_noter_invitation : ${e.message}`);
  }
  return { ok: true, userId: data.user.id, jeton: data.properties.hashed_token };
}

/** Comment un lien d'accès arrive à la personne (audit de sécurité du 07/12, sessions.md constat 1) :
 *  · « courriel » : par e-mail, à elle seule — jamais montré à qui l'a demandé, qui pourrait l'ouvrir
 *    lui-même et choisir le mot de passe à sa place (« réserver » le compte d'autrui) ;
 *  · « afficher » : montré aussi à qui l'a demandé, comme avant, si la plateforme le permet (réglage
 *    « invitations.lien_affiche », Équipe SkanEcom → Sécurité ; le jeu de démo l'allume) ;
 *  · « impossible » : ni l'un ni l'autre — aucun fournisseur d'e-mails n'est branché. */
export type Remise = "afficher" | "courriel" | "impossible";

export async function modeRemise(): Promise<Remise> {
  let affiche = false;
  try {
    affiche = (await clientService().rpc("console_lien_affiche")).data === true;
  } catch { /* réglage illisible : le lien n'est pas montré */ }
  if (affiche) return "afficher";
  return courrielsBranches() ? "courriel" : "impossible";
}

/** Trace le lien remis, et le dépose dans un cookie HttpOnly limité à la page
 *  de l'équipe, qui l'affiche avec de quoi le copier ou l'envoyer. */
export async function remettreLien(req: Request, contexte: {
  acteur: string; ip: string | null; boutique: Boutique; userId: string; email: string; jeton: string; type: TypeLien; offre?: string | null;
}): Promise<string | null> {
  // Le membre d'une boutique entre par la porte des boutiques, même invité depuis la console : à son
  // adresse réglée, jamais à l'en-tête Origin (en local seulement, à défaut : lib/origine.ts).
  const origine = adresseGestion() ?? origineLocale(req);
  if (!origine) return "L'adresse du backoffice n'est pas réglée : aucun lien ne peut être fabriqué.";
  const { error } = await clientService(contexte.ip).rpc("console_tracer_lien", {
    p_acteur: contexte.acteur, p_boutique_id: contexte.boutique.id, p_user_id: contexte.userId,
  });
  if (error) return error.message;
  const remis: LienRemis = {
    email: contexte.email,
    lien: lienBienvenue(origine, contexte.jeton, contexte.type, contexte.email),
    type: contexte.type,
    boutique: contexte.boutique.nom,
    userId: contexte.userId,
    emis: new Date().toISOString(),
    ...(contexte.offre ? { offre: contexte.offre } : {}),
  };
  (await cookies()).set(COOKIE_LIEN, encodeURIComponent(JSON.stringify(remis)), {
    httpOnly: true,
    sameSite: "strict",
    secure: origine.startsWith("https:"),
    path: cheminEquipe(contexte.boutique.slug),
    maxAge: DUREE_COOKIE_LIEN,
  });
  return null;
}

/** Ce que paiera le propriétaire qu'on invite, dit avec son lien ; rien pour un autre rôle, ni sans prix fixé. */
export async function offreInvitation(acteur: string, boutiqueId: string, role: string): Promise<string | null> {
  if (role !== "proprietaire") return null;
  const { data } = await clientService().rpc("console_offre", { p_acteur: acteur, p_boutique_id: boutiqueId });
  return phraseAVirer(data as Offre | null);
}

/** Qui écrit : la boutique (son nom, ses couleurs) pour son équipe, SkanEcom pour la sienne. */
async function marqueEquipe(boutique?: string): Promise<{ m: Marque; id: string | null }> {
  if (boutique) {
    try {
      const c = await cadre(boutique);
      return { m: marqueDeBoutique(c, null), id: c.boutique.id };
    } catch {
      // boutique suspendue ou introuvable : la plateforme écrit
    }
  }
  return { m: MARQUE_PLATEFORME, id: null };
}

/** Le lien remis (invitation ou mot de passe), envoyé par e-mail : au
 *  nom de la boutique et à ses couleurs pour l'équipe d'une boutique (c'est
 *  le nom que l'employé connaît), au nom de SkanEcom pour la sienne. L'envoi
 *  entre au journal des envois, réussi ou refusé. */
export async function envoyerLienParCourriel(l: { email: string; lien: string; type?: TypeLien; offre?: string | null }, boutique?: string): Promise<{ ok: true } | { ok: false; raison: string }> {
  const { m, id } = await marqueEquipe(boutique);
  // Une boutique en préparation n'a pas encore de marque à elle : SkanEcom écrit, mais dit de quelle boutique il s'agit.
  const nom = id ? null : boutique ? (await boutiqueDe(boutique))?.nom ?? null : null;
  const c = l.type === "recovery" ? courrielMotDePasse(m, l.lien) : courrielInvitation(m, l.lien, nom, l.offre ?? null);
  return envoyer({ a: l.email, nom: m.nom, sujet: c.sujet, html: c.html, texte: c.texte, boutique: id, nature: "equipe" });
}

/** Un compte qui existe déjà, ajouté à une équipe : un e-mail le lui dit, avec la page de connexion
 *  (`connexion`) — sans lien d'accès : personne d'autre que son titulaire n'en obtient pour lui. */
export async function envoyerAccesParCourriel(email: string, connexion: string, boutique?: string): Promise<{ ok: true } | { ok: false; raison: string }> {
  const { m, id } = await marqueEquipe(boutique);
  const c = courrielAcces(m, connexion);
  return envoyer({ a: email, nom: m.nom, sujet: c.sujet, html: c.html, texte: c.texte, boutique: id, nature: "equipe" });
}
