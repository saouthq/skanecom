/* ============================================================================
   LA CONNEXION DE L'ACHETEUR — par un code reçu par SMS ou par e-mail
   (réglage compte.verification de la boutique, migration 42) :
   · sms      : le code part par SMS, le numéro est vérifié ;
   · email    : le code part par e-mail, presque gratuit ; le numéro se saisit
     à la commande et se vérifie à l'appel de confirmation ;
   · les_deux : l'acheteur choisit, le SMS proposé d'abord. Par défaut.
   Un compte SMS et un compte e-mail sont deux comptes distincts : on se
   reconnecte comme on s'est inscrit.

   TANT QUE LA PLATEFORME N'ENVOIE PAS DE SMS (aucun fournisseur branché :
   NEXT_PUBLIC_CODES_SMS=non, posé par production.yml avec la connexion par
   téléphone coupée chez Supabase), tout code part par e-mail, quel que soit
   le réglage de la boutique — sinon l'acheteur se voyait proposer d'abord un
   SMS qui n'arrive jamais. Le réglage est gardé : il reprend son effet le
   jour où les SMS sont branchés.
   ========================================================================== */

/** La plateforme envoie-t-elle des codes par SMS ? */
export const SMS_BRANCHES = process.env.NEXT_PUBLIC_CODES_SMS !== "non";

export type Verification = "sms" | "email" | "les_deux";
export type Canal = "sms" | "email";

/** Les chiffres du code : six par SMS, huit par e-mail (Supabase Auth : sms_otp_length et
 *  mailer_otp_length — .github/workflows/production.yml, outils/api-locale.sh). Huit par e-mail : un
 *  code qui se devine cent fois moins vite (audit de sécurité du 07/12). */
export const CHIFFRES_CODE: Record<Canal, number> = { sms: 6, email: 8 };

/** Les essais laissés pour un même code (alpha, « Codes faux à volonté »). La vraie barrière est chez
 *  Supabase Auth (tant d'essais par adresse et par cinq minutes : supabase/config.toml, production.yml) ;
 *  ici, l'écran dit où l'on en est et, au bout, demande un nouveau code au lieu de laisser deviner. */
export const ESSAIS_CODE = 5;

/** Un code refusé : `reste` essais (null : rien à compter), ou `bloque` quand la vérification elle-même
 *  s'est fermée. Un refus pour trop d'essais n'est pas un code faux : le dire tel, c'est faire douter
 *  d'un code peut-être juste. Une coupure du réseau ne compte pas non plus. */
export type RefusCode = { raison: "faux"; essais: number; reste: number } | { raison: "trop"; essais: number } | { raison: "reseau"; essais: number };

export function refusDuCode(erreur: { status?: number; name?: string } | null, essais: number): RefusCode {
  if (erreur?.status === 429) return { raison: "trop", essais };
  if (erreur && (erreur.name === "AuthRetryableFetchError" || (erreur.status ?? 400) >= 500 || erreur.status === 0)) return { raison: "reseau", essais };
  return { raison: "faux", essais: essais + 1, reste: Math.max(0, ESSAIS_CODE - essais - 1) };
}

/** L'acheteur connecté : son numéro (compte SMS) ou son adresse (compte e-mail). */
export type SessionAcheteur = { telephone: string | null; email: string | null };

export function verificationDe(reglages: Record<string, unknown>): Verification {
  if (!SMS_BRANCHES) return "email";
  const v = reglages["compte.verification"];
  return v === "sms" || v === "email" ? v : "les_deux";
}

export function canauxDe(verification: Verification): Canal[] {
  if (verification === "sms") return ["sms"];
  if (verification === "email") return ["email"];
  return ["sms", "email"];
}

/** La session de supabase-js, ramenée à ce que la vitrine en lit. */
export function sessionAcheteur(u: { phone?: string | null; email?: string | null } | null | undefined): SessionAcheteur | null {
  if (!u) return null;
  const chiffres = (u.phone ?? "").replace(/\D/g, "");
  return { telephone: chiffres ? `+${chiffres}` : null, email: u.email || null };
}

/** Une adresse plausible : ce que la base de la commande accepte aussi. */
export function emailValide(saisie: string): boolean {
  const x = saisie.trim();
  return x.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(x);
}

/* Une faute dans le domaine (« gmial.com », « hotmial.fr », « gmail.con »,
   « yahoo ») : le code partirait vers une adresse qui n'existe pas, et
   l'on attendrait. On propose la correction, sans l'imposer. Les domaines
   courants en Tunisie ; un domaine connu proche d'un autre (mail.com,
   gmx.fr) n'est pas « corrigé ». */
const DOMAINES = ["gmail.com", "yahoo.fr", "yahoo.com", "hotmail.com", "hotmail.fr", "outlook.com", "outlook.fr", "live.fr", "live.com",
  "icloud.com", "topnet.tn", "gnet.tn", "planet.tn"];
const CONNUS = new Set([...DOMAINES, "mail.com", "gmx.fr", "gmx.com", "orange.fr", "free.fr", "sfr.fr", "laposte.net", "me.com", "msn.com", "aol.com", "proton.me", "protonmail.com", "googlemail.com"]);

/** Distance d'édition, une transposition comptant pour une (« gmial » → « gmail »). */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** L'adresse corrigée à proposer (« amel@gmail.com »), ou null. */
export function suggestionEmail(saisie: string): string | null {
  const x = saisie.trim().toLowerCase();
  const at = x.lastIndexOf("@");
  if (at < 1 || at === x.length - 1) return null;
  const local = x.slice(0, at);
  const domaine = x.slice(at + 1);
  if (CONNUS.has(domaine) || domaine.length < 4) return null;
  // « yahoo », « gmail » : l'extension oubliée.
  if (!domaine.includes(".")) {
    const d = DOMAINES.find((c) => c.split(".")[0] === domaine);
    return d ? `${local}@${d}` : null;
  }
  let meilleur: string | null = null;
  let min = 3;
  for (const c of DOMAINES) {
    const n = distance(domaine, c);
    if (n < min) { min = n; meilleur = c; }
  }
  return meilleur && min <= 2 ? `${local}@${meilleur}` : null;
}
