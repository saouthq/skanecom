import { cadre as chargeCadre } from "@/lib/boutique";
import { hoteDe, resoudre } from "@/lib/annuaire";
import { courrielChangementEmail, courrielCode, courrielInvitation, courrielMotDePasse, marqueDeBoutique, MARQUE_PLATEFORME } from "./messages";
import type { Courriel, Marque } from "./modele";

/* ============================================================================
   DE L'ÉVÉNEMENT DE SUPABASE AUTH À L'E-MAIL — qui écrit (la boutique du lien
   de retour, sinon la plateforme), à qui, et quoi : le code, le lien.
   La vitrine demande le code avec son adresse pour lien de retour
   (Connexion.tsx) : l'e-mail part au nom de la boutique, à ses couleurs.
   ========================================================================== */

export type EvenementCourriel = {
  user: { email?: string; new_email?: string };
  email_data: {
    token?: string;
    token_hash?: string;
    token_new?: string;
    token_hash_new?: string;
    redirect_to?: string;
    site_url?: string;
    email_action_type?: string;
  };
};

export type Pret = {
  a: string; nom: string; courriel: Courriel; code: string | null;
  /** La boutique qui écrit (son id), pour compter l'envoi ; null : SkanEcom. */
  boutique: string | null;
  nature: "code" | "equipe";
  /** Un code de connexion demandé sans session (la porte d'une vitrine) : il ne part que pour une adresse
   *  annoncée par une vitrine, cinq par heure au plus (le crochet, /crochets/courriel). */
  connexion: boolean;
  /** Un lien d'accès que GoTrue envoie lui-même (POST /invite, /recover) : il ne part que s'il a été annoncé
   *  (public.console_annoncer_lien) ; l'application fabrique les siens et les envoie elle-même. */
  lien: "invite" | "recovery" | null;
};

async function qui(redirection: string | undefined): Promise<{ marque: Marque; boutique: string | null }> {
  if (redirection) {
    try {
      const url = new URL(redirection);
      const resolution = await resoudre(hoteDe(url.host));
      if (resolution.etat === "boutique") {
        const cadre = await chargeCadre(resolution.slug);
        return { marque: marqueDeBoutique(cadre, url.origin), boutique: cadre.boutique.id };
      }
    } catch {
      // adresse illisible ou boutique introuvable : la plateforme écrit
    }
  }
  return { marque: MARQUE_PLATEFORME, boutique: null };
}

/** Le lien d'accueil de la console : choisir son mot de passe (invitation ou oubli). */
function lienBienvenue(site: string, jeton: string, type: "invite" | "recovery", email: string): string {
  return `${site.replace(/\/+$/, "")}/bienvenue?${new URLSearchParams({ jeton, type, e: email })}`;
}

export async function composer(ev: EvenementCourriel): Promise<Pret | { erreur: string }> {
  const d = ev.email_data ?? {};
  const email = ev.user?.email ?? "";
  const type = d.email_action_type ?? "";
  const { marque, boutique } = await qui(d.redirect_to);
  const site = d.site_url ?? "";

  switch (type) {
    case "signup":
    case "magiclink":
    case "email":
    case "reauthentication": {
      if (!email || !d.token) return { erreur: "code ou adresse absents" };
      return { a: email, nom: marque.nom, courriel: courrielCode(marque, d.token, !boutique), code: d.token, boutique, nature: "code", connexion: type !== "reauthentication", lien: null };
    }
    case "invite": {
      if (!email || !d.token_hash || !site) return { erreur: "invitation incomplète" };
      return { a: email, nom: marque.nom, courriel: courrielInvitation(marque, lienBienvenue(site, d.token_hash, "invite", email)), code: null, boutique, nature: "equipe", connexion: false, lien: "invite" };
    }
    case "recovery": {
      if (!email || !d.token_hash || !site) return { erreur: "lien de mot de passe incomplet" };
      return { a: email, nom: marque.nom, courriel: courrielMotDePasse(marque, lienBienvenue(site, d.token_hash, "recovery", email)), code: null, boutique, nature: "equipe", connexion: false, lien: "recovery" };
    }
    case "email_change": {
      // La nouvelle adresse reçoit son code ; l'ancienne, si Supabase en envoie un aussi, le sien.
      const a = ev.user?.new_email || email;
      const code = ev.user?.new_email ? d.token_new || d.token : d.token;
      if (!a || !code) return { erreur: "changement d'adresse incomplet" };
      return { a, nom: marque.nom, courriel: courrielChangementEmail(marque, code, !boutique), code, boutique, nature: "code", connexion: false, lien: null };
    }
    default:
      return { erreur: `type d'e-mail inconnu : ${type || "aucun"}` };
  }
}
