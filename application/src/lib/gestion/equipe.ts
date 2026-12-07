import { adresseGestion } from "@/lib/console/portes";
import { cookies } from "next/headers";
import { COOKIE_LIEN, DUREE_COOKIE_LIEN, lienBienvenue, type LienRemis, type MembreEquipe, type TypeLien } from "@/lib/console/equipe";
import { origineLocale } from "@/lib/origine";

/* ============================================================================
   L'ÉQUIPE AU BACKOFFICE (B7) — le propriétaire invite, change un rôle,
   retire un accès, remet un lien. Les règles sont en base
   (…_gestion_equipe.sql), communes avec la console ; le jeton d'accès vient
   de GoTrue (lib/console/equipe-serveur.ts, jetonAcces), comme pour la
   console : personne ne connaît jamais le mot de passe de personne.
   ========================================================================== */

export type MembreBoutique = MembreEquipe & { vous: boolean; lien_possible: boolean };

export function cheminEquipeBoutique(slug: string): string {
  return `/gestion/${slug}/equipe`;
}

/** Le lien remis, déposé dans un cookie HttpOnly limité à la page de
 *  l'équipe du backoffice, qui l'affiche avec de quoi le copier ou l'envoyer.
 *  Rend le message d'un refus, ou null. */
export async function deposerLien(req: Request, slug: string, contexte: {
  boutique: string; userId: string; email: string; jeton: string; type: TypeLien;
}): Promise<string | null> {
  // La porte des boutiques (lib/console/portes.ts), à son adresse réglée — jamais l'en-tête Origin, que
  // le client écrit (en local seulement, à défaut : lib/origine.ts).
  const origine = adresseGestion() ?? origineLocale(req);
  if (!origine) return "L'adresse du backoffice n'est pas réglée : aucun lien ne peut être fabriqué.";
  const remis: LienRemis = {
    email: contexte.email,
    lien: lienBienvenue(origine, contexte.jeton, contexte.type, contexte.email),
    type: contexte.type,
    boutique: contexte.boutique,
    userId: contexte.userId,
    emis: new Date().toISOString(),
  };
  (await cookies()).set(COOKIE_LIEN, encodeURIComponent(JSON.stringify(remis)), {
    httpOnly: true,
    sameSite: "strict",
    secure: origine.startsWith("https:"),
    path: cheminEquipeBoutique(slug),
    maxAge: DUREE_COOKIE_LIEN,
  });
  return null;
}

export function lienRemis(valeur: string | undefined): LienRemis | null {
  if (!valeur) return null;
  try {
    const l = JSON.parse(decodeURIComponent(valeur)) as LienRemis;
    return typeof l.lien === "string" && typeof l.email === "string" ? l : null;
  } catch {
    return null;
  }
}

/** Le lien n'est plus montré une fois qu'il a servi. */
export function lienEncoreUtile(l: LienRemis | null, equipe: MembreEquipe[]): LienRemis | null {
  if (!l) return null;
  const m = equipe.find((x) => x.user_id === l.userId);
  if (!m || !m.actif) return null;
  if (l.type === "invite") return m.en_attente ? l : null;
  return m.derniere_connexion && new Date(m.derniere_connexion) > new Date(l.emis) ? null : l;
}

export function messageEquipe(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Seul le propriétaire de la boutique gère son équipe.";
    case "ailleurs":
      // Audit de sécurité du 07/12 : un lien ne se remet qu'à un compte né de l'invitation de cette boutique, jamais connecté.
      return "Aucun lien ne se fabrique pour ce compte : il s'est déjà connecté, ou n'est pas né d'une invitation de votre boutique. La personne choisit son mot de passe elle-même, avec « Mot de passe oublié » sur la page de connexion.";
    case "membre":
    case "proprietaire":
      return message;
    case "role_inconnu":
      return "Choisissez un rôle.";
    default:
      return message;
  }
}
